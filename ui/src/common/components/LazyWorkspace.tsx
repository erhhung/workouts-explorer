import {
  Component,
  Suspense,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { ContentBackground } from "./ContentBackground";
import { Mark } from "./Mark";
import { useTabActive } from "./RetainedTab";
import { ApplicationLoadingMessage } from "./ApplicationLoadingState";
import { hasNewerApplicationBuild, isApplicationModuleError } from "../applicationModuleUpdate";

export class ModuleLoadBoundary extends Component<
  { children: ReactNode; workspace?: boolean },
  { failed: boolean; newerBuild: boolean }
> {
  state = { failed: false, newerBuild: false };
  private updateCheck?: AbortController;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    if (!isApplicationModuleError(error)) return;
    this.updateCheck?.abort();
    const check = new AbortController();
    this.updateCheck = check;
    void hasNewerApplicationBuild(check.signal).then((newerBuild) => {
      if (!check.signal.aborted) this.setState({ newerBuild });
    });
  }

  componentWillUnmount() {
    this.updateCheck?.abort();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main
        className={`center-state${this.props.workspace ? " workspace-state content-background" : ""}`}
        data-app-content
        tabIndex={-1}
      >
        {this.props.workspace && <ContentBackground />}
        <h1 className="module-load-error-heading">Application components could not be loaded.</h1>
        <p className="module-load-error-message" role="alert">
          {this.state.newerBuild
            ? "The application has been updated. Please reload your browser to use the new version."
            : "Check your connection, then reload to try again."}
        </p>
        <button className="secondary" onClick={() => window.location.reload()}>
          Reload application
        </button>
      </main>
    );
  }
}

function ReadyWorkspace({
  children,
  restoreFocus,
}: {
  children: ReactNode;
  restoreFocus: RefObject<boolean>;
}) {
  const active = useTabActive();
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!active || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
    marker.current
      ?.closest("[data-app-tab]")
      ?.querySelector<HTMLElement>("[data-app-content]")
      ?.focus({ preventScroll: true });
  }, [active, restoreFocus]);
  return (
    <>
      <span ref={marker} hidden />
      {children}
    </>
  );
}

export function LazyWorkspace({ children, label }: { children: ReactNode; label?: string }) {
  const restoreFocus = useRef(false);
  return (
    <ModuleLoadBoundary workspace>
      <Suspense
        fallback={
          <main
            className="center-state workspace-state content-background"
            aria-busy="true"
            data-app-content
            tabIndex={-1}
            onFocus={() => (restoreFocus.current = true)}
          >
            <ContentBackground />
            <ApplicationLoadingMessage label={label}>
              <Mark />
            </ApplicationLoadingMessage>
          </main>
        }
      >
        <ReadyWorkspace restoreFocus={restoreFocus}>{children}</ReadyWorkspace>
      </Suspense>
    </ModuleLoadBoundary>
  );
}
