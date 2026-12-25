// A part's own attempts (src/lib/attempt.ts), kept for as long as the part is on screen.
import { useState } from 'react';
import { attempts, type Attempts } from '@/lib/attempt.ts';

export function useAttempt<T>(): Attempts<T> {
  return useState(() => attempts<T>())[0];
}
