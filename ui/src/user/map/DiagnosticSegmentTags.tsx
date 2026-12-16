import { useLayoutEffect, useMemo, useRef } from "react";

export function DiagnosticSegmentTags({ tags }: { tags?: Record<string, string> }) {
  const container = useRef<HTMLDivElement>(null);
  const entries = useMemo(
    () => Object.entries(tags ?? {}).sort(([a], [b]) => a.localeCompare(b, "en")),
    [tags],
  );
  useLayoutEffect(() => {
    const host = container.current;
    if (!host) return;
    const items = [...host.querySelectorAll<HTMLElement>(".coverage-diagnostic-tag")];
    const measure = () => {
      let previousTop: number | undefined;
      for (const item of items) {
        const first = item.offsetTop !== previousTop;
        item.toggleAttribute("data-line-start", first);
        previousTop = item.offsetTop;
      }
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(host);
    items.forEach((item) => observer?.observe(item));
    return () => observer?.disconnect();
  }, [entries]);
  if (!entries.length) return null;
  return (
    <div
      ref={container}
      className="coverage-diagnostic-tags"
      role="list"
      aria-label="OSM segment tags"
    >
      {entries.map(([key, value], index) => (
        <span
          className="coverage-diagnostic-tag"
          role="listitem"
          key={key}
          data-line-start={index === 0 ? "" : undefined}
        >
          <span className="coverage-diagnostic-tag-separator" aria-hidden="true">
            |
          </span>
          <span className="coverage-diagnostic-tag-label">
            <span className="coverage-diagnostic-tag-key">{key} = </span>
            <span className="coverage-diagnostic-emphasis coverage-diagnostic-tag-value">
              {value}
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}
