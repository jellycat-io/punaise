// An addition's attempt: its id, minted once and kept across a failure, and what it sent, so a
// retry whose first answer was lost returns the row that attempt made instead of adding a second.

export type Attempt<T> = { id: string; sent: T };

const same = <T extends Record<string, unknown>>(a: T, b: T) =>
  (Object.keys(a) as (keyof T)[]).every((key) => a[key] === b[key]);

/**
 * Whether `stored`, the row an addition returned, is the one its first try made before the person
 * changed the draft from `sent`: that row is left as it is, and the draft stays in its field, to add
 * as a row of its own. A draft unchanged since the first try is that row, whoever edited it since.
 */
export function madeBefore<T extends Record<string, unknown>>(draft: T, sent: T, stored: T): boolean {
  return !same(draft, sent) && !same(draft, stored);
}

export type Attempts<T> = {
  /** The attempt held for `key`, or a new one sending `sent`, held from now on. */
  take: (sent: T, key?: string) => Attempt<T>;
  /**
   * The addition is made, or its draft emptied: the next submit for `key` is a new addition. A
   * row already on the board is no sign: the board shows a row whose answer was lost. Given
   * `attempt`, only that one is dropped: a later attempt held for `key` meanwhile stays.
   */
  settle: (key?: string, attempt?: Attempt<T>) => void;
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
    settle: (key = '', attempt) => {
      if (!attempt || held.get(key)?.id === attempt.id) held.delete(key);
    },
    hold: (attempt, key = '') => {
      held.set(key, attempt);
    },
    clear: () => {
      held.clear();
    },
  };
}
