// The chips multi-select: picking from the list, removing by a chip's named button or Backspace,
// Escape that never clears the picks, and the polite count.
import { describe, expect, test } from 'bun:test';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MultiSelect, type MultiSelectOption } from '@/components/multi-select.tsx';

const OPTIONS: MultiSelectOption[] = [
  { value: 'bug', label: 'bug' },
  { value: 'ui', label: 'ui' },
  { value: 'docs', label: 'docs', disabled: true },
];

/** The field as a form holds it, with what each change reported. */
function Field({ initial = [] as string[], changes = [] as string[][] }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="labels">Labels</label>
      <MultiSelect
        id="labels"
        options={OPTIONS}
        value={value}
        onChange={(next) => {
          changes.push(next);
          setValue(next);
        }}
        count={(n) => (n === 0 ? '' : `${n} picked`)}
        placeholder="Pick labels"
      />
    </>
  );
}

describe('multi-select', () => {
  test('typing filters the list, a pick becomes a named chip, and the count is announced', async () => {
    const user = userEvent.setup();
    render(<Field />);
    const field = screen.getByRole('combobox', { name: 'Labels' });
    await user.click(field);
    await user.type(field, 'u');
    expect(screen.getByRole('option', { name: 'ui' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'docs' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'ui' }));
    expect(screen.getByRole('button', { name: 'Remove ui' })).toBeInTheDocument();
    expect(screen.getByText('1 picked')).toHaveAttribute('aria-live', 'polite');
  });

  test("a chip's remove button takes that pick out and nothing else", async () => {
    const user = userEvent.setup();
    const changes: string[][] = [];
    render(<Field initial={['bug', 'ui']} changes={changes} />);
    await user.click(screen.getByRole('button', { name: 'Remove bug' }));
    expect(changes.at(-1)).toEqual(['ui']);
    expect(screen.queryByRole('button', { name: 'Remove bug' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove ui' })).toBeInTheDocument();
  });

  test('Backspace in the empty field takes the last pick out', async () => {
    const user = userEvent.setup();
    const changes: string[][] = [];
    render(<Field initial={['bug', 'ui']} changes={changes} />);
    await user.click(screen.getByRole('combobox', { name: 'Labels' }));
    await user.keyboard('{Backspace}');
    expect(changes.at(-1)).toEqual(['bug']);
    expect(screen.getByText('1 picked')).toBeInTheDocument();
  });

  test('Escape closes the list and keeps every pick', async () => {
    const user = userEvent.setup();
    const changes: string[][] = [];
    render(<Field initial={['bug', 'ui']} changes={changes} />);
    const field = screen.getByRole('combobox', { name: 'Labels' });
    await user.click(field);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.keyboard('{Escape}');
    expect(changes).toEqual([]);
    expect(screen.getByText('2 picked')).toBeInTheDocument();
  });

  test('a disabled option cannot be picked', async () => {
    const user = userEvent.setup();
    const changes: string[][] = [];
    render(<Field changes={changes} />);
    await user.click(screen.getByRole('combobox', { name: 'Labels' }));
    const docs = screen.getByRole('option', { name: 'docs' });
    expect(docs).toHaveAttribute('aria-disabled', 'true');
    await user.click(docs);
    expect(changes).toEqual([]);
  });
});
