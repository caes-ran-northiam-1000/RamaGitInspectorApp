import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError } from "../../services/git-api/client";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Repository data is refreshed by backend events and window focus, not by polling.
      staleTime: 5_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // Don't retry on auth or permission errors
        if (error instanceof ApiError &&
            ['not_allowed', 'authentication', 'permission', 'not_a_repository'].includes(error.core.kind)) {
          return false;
        }
        return failureCount < 2; // Retry up to 2 times
      },
      retryDelay: 500,
    },
    mutations: { retry: false },
  },
});

export function QueryProvider({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
