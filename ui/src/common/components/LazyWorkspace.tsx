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

export class ModuleLoadBoundary extends Component<
  { children: ReactNode; workspace?: boolean },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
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
        <h1>Application components could not be loaded.</h1>
        <p role="alert">Check your connection, then reload to try again.</p>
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
            {label ? (
              <>
                <Mark />
                <p className="content-state-message" role="status">
                  {label}
                </p>
              </>
            ) : (
              <ApplicationLoadingMessage>
                <Mark />
              </ApplicationLoadingMessage>
            )}
          </main>
        }
      >
        <ReadyWorkspace restoreFocus={restoreFocus}>{children}</ReadyWorkspace>
      </Suspense>
    </ModuleLoadBoundary>
  );
}
