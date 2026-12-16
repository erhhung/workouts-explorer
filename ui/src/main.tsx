import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installFocusVisibility } from "./common/focusVisibility";
import { installScrollHoldStop } from "./common/scrollHoldStop";
import "./common/styles.css";

const queryClient = new QueryClient();
const disposeFocusVisibility = installFocusVisibility();
const disposeScrollHoldStop = installScrollHoldStop();
import.meta.hot?.dispose(disposeFocusVisibility);
import.meta.hot?.dispose(disposeScrollHoldStop);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
