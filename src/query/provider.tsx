// Provides the app's query cache, and empties it when the person signs out or another signs in on
// the tab, so one person's data never shows for the next.
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase.ts';
import { createQueryClient } from './client.ts';

export function QueryProvider({ client, children }: { client?: QueryClient; children: ReactNode }) {
  const [queryClient] = useState(() => client ?? createQueryClient());
  useEffect(() => {
    let userId: string | null | undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (userId !== undefined && next !== userId) queryClient.clear();
      userId = next;
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient]);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
