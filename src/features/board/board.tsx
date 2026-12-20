import { Plus } from 'lucide-react';
import { useState, type DragEvent, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createCard, moveCard, type Card, type Column } from '@/db/board.ts';
import { navigate } from '@/app/navigation.ts';
import { supabase } from '@/lib/supabase.ts';
import { CardPanel } from './card-panel.tsx';
import { useBoard } from './use-board.ts';

export function Board({ workspaceId, cardId }: { workspaceId: string; cardId: string | null }) {
  const { data, error, reload, setData } = useBoard(workspaceId, cardId);
  const [failure, setFailure] = useState<string | null>(null);

  if (error) return <p className="p-8 text-sm text-destructive">{error}</p>;
  if (!data) return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;

  async function drop(column: Column, cardIdDropped: string) {
    const card = data?.cards.find((c) => c.id === cardIdDropped);
    if (!data || !card || card.column_id === column.id) return;
    // Optimistic: the card moves now, the reload that the activity row triggers confirms it.
    setData({ ...data, cards: data.cards.map((c) => (c.id === card.id ? { ...c, column_id: column.id } : c)) });
    try {
      await moveCard(supabase, card.id, column.id);
    } catch (e) {
      setFailure((e as Error).message);
      void reload();
    }
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 px-6 pt-5 pb-3">
          <h1 className="text-lg font-semibold">{data.workspace.name}</h1>
          {failure && <p className="text-sm text-destructive">{failure}</p>}
        </div>
        <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto px-6 pb-6">
          {data.columns.map((column) => (
            <BoardColumn
              key={column.id}
              column={column}
              cards={data.cards.filter((c) => c.column_id === column.id)}
              openCardId={cardId}
              onOpen={(card) => navigate(`/w/${workspaceId}/c/${card.id}`)}
              onDrop={(id) => void drop(column, id)}
              onCreate={async (title) => {
                const card = await createCard(supabase, { workspaceId, title, columnId: column.id });
                await reload();
                navigate(`/w/${workspaceId}/c/${card.id}`);
              }}
            />
          ))}
        </div>
      </div>
      {cardId && (
        <CardPanel
          key={cardId}
          card={data.open}
          columns={data.columns}
          onChanged={reload}
          onClose={() => navigate(`/w/${workspaceId}`)}
        />
      )}
    </div>
  );
}

function BoardColumn(props: {
  column: Column;
  cards: Card[];
  openCardId: string | null;
  onOpen: (card: Card) => void;
  onDrop: (cardId: string) => void;
  onCreate: (title: string) => Promise<void>;
}) {
  const [over, setOver] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    await props.onCreate(title.trim());
    setTitle('');
    setAdding(false);
  }

  const accept = (event: DragEvent) => {
    event.preventDefault();
    setOver(true);
  };

  return (
    <section
      aria-label={props.column.name}
      onDragOver={accept}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        props.onDrop(event.dataTransfer.getData('text/card-id'));
      }}
      className={`flex w-72 shrink-0 flex-col rounded-xl bg-column p-2 ${over ? 'ring-2 ring-ring' : ''}`}
    >
      <h2 className="flex items-center justify-between px-2 py-1.5 text-sm font-semibold">
        {props.column.name}
        <span className="text-xs font-normal text-muted-foreground">{props.cards.length}</span>
      </h2>
      <ul className="flex flex-col gap-2 overflow-y-auto">
        {props.cards.map((card) => (
          <li key={card.id}>
            <button
              type="button"
              draggable
              onDragStart={(event) => event.dataTransfer.setData('text/card-id', card.id)}
              onClick={() => props.onOpen(card)}
              className={`w-full cursor-grab rounded-lg border bg-card px-3 py-2.5 text-left text-sm shadow-xs hover:border-primary ${
                props.openCardId === card.id ? 'border-primary' : ''
              }`}
            >
              {card.title}
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <form className="mt-2 space-y-2" onSubmit={(e) => void submit(e)}>
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Card title"
            maxLength={200}
            onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              Pin card
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 justify-start text-muted-foreground"
          onClick={() => setAdding(true)}
        >
          <Plus /> Add a card
        </Button>
      )}
    </section>
  );
}
