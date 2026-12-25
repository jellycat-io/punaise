// One copy button's state: whether the last copy worked, back to idle two seconds after it did.
import { useEffect, useState } from 'react';
import { copyText } from '@/lib/copy-text.ts';

export type CopyState = 'idle' | 'copied' | 'failed';

/** The state of one copy button and its action. `field`, when the text is in one, is left selected on a refusal. */
export function useCopy(text: string, field?: { current: HTMLTextAreaElement | null }) {
  const [state, setState] = useState<CopyState>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const id = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(id);
  }, [state]);
  const copy = async () => setState((await copyText(text, field?.current)) ? 'copied' : 'failed');
  return { state, copy };
}
