import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 10_000,
    },
  },
});

export async function resetQueryCache(): Promise<void> {
  await queryClient.cancelQueries();
  queryClient.clear();
}
