// The board's drag: what it accepts as the pointer enters an element and moves over it, and that a
// drag it did not start is never taken for one of its own.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import { cardTargetAt, useDrag, type DropTarget } from '@/features/board/use-drag.ts';

const dataTransfer = { setData: () => {}, setDragImage: () => {}, effectAllowed: '', dropEffect: '' };

function Lane({ onDrop }: { onDrop: (id: string, target: DropTarget) => void }) {
  const { start, target } = useDrag('card', cardTargetAt, onDrop);
  return (
    <>
      <p draggable onDragStart={(event) => start(event, 'card-1')}>
        Write docs
      </p>
      <section data-column-id="done" aria-label="Done">
        {target && 'slot'}
      </section>
      <footer>Footer</footer>
    </>
  );
}

const done = () => screen.getByRole('region', { name: 'Done' });

/** The card picked up, past the frame after which the board follows its drag. */
async function pickUp() {
  fireEvent.dragStart(screen.getByText('Write docs'), { dataTransfer });
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
}

// fireEvent answers false when the page accepted the event, by preventing its default.
for (const event of ['dragEnter', 'dragOver'] as const) {
  test(`${event} over a column accepts the dragged card, and a release right then lands it`, async () => {
    const onDrop = mock();
    render(<Lane onDrop={onDrop} />);
    await pickUp();
    expect(fireEvent[event](done(), { dataTransfer })).toBe(false);
    expect(done().textContent).toBe('slot');
    fireEvent.drop(done(), { dataTransfer });
    expect(onDrop.mock.calls).toEqual([['card-1', { columnId: 'done', index: 0 }]]);
  });

  test(`${event} where a card cannot land is refused`, async () => {
    const onDrop = mock();
    render(<Lane onDrop={onDrop} />);
    await pickUp();
    fireEvent[event](done(), { dataTransfer });
    expect(fireEvent[event](screen.getByText('Footer'), { dataTransfer })).toBe(true);
    expect(done().textContent).toBe('');
  });

  test(`${event} of a drag the board did not start, a file say, is not accepted`, async () => {
    const onDrop = mock();
    render(<Lane onDrop={onDrop} />);
    const outside = () => {
      expect(fireEvent[event](done(), { dataTransfer })).toBe(true);
      expect(done().textContent).toBe('');
      fireEvent.drop(done(), { dataTransfer });
      expect(onDrop).not.toHaveBeenCalled();
    };
    outside();
    // Nor once a drag of the board's own has ended with no drop.
    await pickUp();
    fireEvent.dragEnd(screen.getByText('Write docs'), { dataTransfer });
    outside();
  });
}
