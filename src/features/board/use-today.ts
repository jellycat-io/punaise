// The viewer's local date, `YYYY-MM-DD`, kept current past midnight: checked each minute.
import { useEffect, useState } from 'react';
import { localDate } from '@/domain/due.ts';

export function useToday(): string {
  const [today, setToday] = useState(() => localDate(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setToday(localDate(new Date())), 60_000);
    return () => clearInterval(timer);
  }, []);
  return today;
}
