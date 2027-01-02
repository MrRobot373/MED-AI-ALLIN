import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { AppearanceProvider, useAppearance } from "./appearance";

function ThemedToaster() {
  const { resolvedTheme } = useAppearance();
  // top right, under the header: at the bottom they covered the buttons people press next (Round 1, S27-4 / S29-2)
  return <Toaster theme={resolvedTheme} position="top-right" offset={96} duration={3500} richColors closeButton toastOptions={{ className: "font-sans" }} />;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            refetchOnWindowFocus: false,
            retry: (count, err) => !(err instanceof ApiError && [401, 403, 404].includes(err.status)) && count < 2,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <AppearanceProvider>
        <TooltipProvider delayDuration={250}>
          {children}
          <ThemedToaster />
        </TooltipProvider>
      </AppearanceProvider>
    </QueryClientProvider>
  );
}
