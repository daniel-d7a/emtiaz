import { MutationCache, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { localizeError } from './errors';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 } },
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.options.onError) return;
      toast.error(localizeError(error));
    },
  }),
});
