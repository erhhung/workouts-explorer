import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installFocusVisibility } from "./common/focusVisibility";
import "./common/styles.css";

const queryClient = new QueryClient();
const disposeFocusVisibility = installFocusVisibility();
import.meta.hot?.dispose(disposeFocusVisibility);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
