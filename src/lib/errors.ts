// What a failure says to the reader: the refusal in their language, a message already written in
// it, or a plain "try again" for anything else (a network failure, a raw database message).
import type { TFunction } from 'i18next';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { BoardError, NotFoundError } from '@/db/refusal.ts';
import { sentence } from './utils.ts';

/** A failure whose message is already in the reader's language, such as "your session ended". */
export class ShownError extends Error {}

/**
 * An answer a retry won't change: a refusal the database meant, a row that isn't there (or that
 * RLS hides, a workspace gone included), or words already meant for the person. Network failures
 * and unknown errors get one retry.
 */
export function isFinal(error: unknown): boolean {
  return (
    error instanceof ShownError || error instanceof NotFoundError || (error instanceof BoardError && !!error.refusal)
  );
}

/** The sentence to show for a caught failure, whatever was thrown. */
export function errorMessage(t: TFunction<['refusals', 'common']>, e: unknown): string {
  if (e instanceof ShownError) return e.message;
  if (e instanceof BoardError && e.refusal) {
    // A code read at run time has no static values type; a refusal carries its own message's values.
    const say = t as unknown as (key: string, values: Record<string, string>) => string;
    // The database names a claim holder without a profile "someone", in English.
    const { values } = e.refusal;
    const named = values.holder === 'someone' ? { ...values, holder: t('common:errors.someone') } : values;
    return sentence(say(`refusals:${e.refusal.code}`, named));
  }
  return t('common:errors.failed');
}

/** `errorMessage` in the page's language; the same function until the language changes. */
export function useErrorMessage(): (e: unknown) => string {
  const { t } = useTranslation(['refusals', 'common']);
  return useCallback((e: unknown) => errorMessage(t, e), [t]);
}
