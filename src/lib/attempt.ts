// An addition's attempt: its id, minted once and kept across a failure, and what it sent, so a
// retry whose first answer was lost returns the row that attempt made instead of adding a second.

export type Attempt<T> = { id: string; sent: T };

/**
 * What to update after an addition returned `stored`, the row its first attempt made, when the
 * person changed the draft from `first` to `draft` before retrying: each field they changed, as
 * long as the stored field is still what the first attempt sent. A field someone else changed
 * meanwhile is theirs, and stays.
 */
export function followUp<T extends Record<string, unknown>>(draft: T, first: T, stored: T): Partial<T> {
  const change: Partial<T> = {};
  for (const key of Object.keys(draft) as (keyof T)[]) {
    if (draft[key] !== first[key] && stored[key] === first[key]) change[key] = draft[key];
  }
  return change;
}

/** Whether `followUp` found anything to write. */
export const hasChange = (change: object): boolean => Object.keys(change).length > 0;

export type Attempts<T> = {
  /** The attempt held for `key`, or a new one sending `sent`, held from now on. */
  take: (sent: T, key?: string) => Attempt<T>;
  /**
   * The addition is made, or its draft emptied: the next submit for `key` is a new addition. A
   * row already on the board is no sign: the board shows a row whose answer was lost.
   */
  settle: (key?: string) => void;
  /** Holds `attempt` for `key` again, for a draft that went on to other additions meanwhile. */
  hold: (attempt: Attempt<T>, key?: string) => void;
  /** Drops every attempt: their drafts are gone, as at sign-out. */
  clear: () => void;
};

/**
 * Attempts held from an addition's first submit until it is confirmed made, so a retry, or a second
 * submit while the first is out, sends the same id and makes one row. One per draft, named by
 * `key` where one store serves several drafts.
 */
export function attempts<T>(): Attempts<T> {
  const held = new Map<string, Attempt<T>>();
  return {
    take: (sent, key = '') => {
      const attempt = held.get(key) ?? { id: crypto.randomUUID(), sent };
      held.set(key, attempt);
      return attempt;
    },
    settle: (key = '') => {
      held.delete(key);
    },
    hold: (attempt, key = '') => {
      held.set(key, attempt);
    },
    clear: () => {
      held.clear();
    },
  };
}
