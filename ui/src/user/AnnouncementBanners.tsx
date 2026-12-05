import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../common/api";
import { CircledIcon } from "../common/components/CircledIcon";
import { NoticeDismissButton } from "../common/components/NoticeDismissButton";

type Banner = {
  id: string;
  revision: number;
  importance: "informational" | "attention";
  message: string;
  expiresAt: string;
};
type BannerProps = {
  sessionId: string;
  polling: number;
  enabled: boolean;
};
const DISMISSALS_KEY = "workouts:announcement-dismissals";
function readDismissals(sessionId: string): Set<string> {
  try {
    const stored = JSON.parse(sessionStorage.getItem(DISMISSALS_KEY) ?? "null");
    if (stored?.sessionId === sessionId && Array.isArray(stored.keys))
      return new Set(stored.keys.filter((key: unknown) => typeof key === "string"));
  } catch {}
  return new Set();
}
export function AnnouncementBanners(props: BannerProps) {
  return <SessionAnnouncementBanners key={props.sessionId} {...props} />;
}
function SessionAnnouncementBanners({ sessionId, polling, enabled }: BannerProps) {
  const [dismissed, setDismissed] = useState(() => readDismissals(sessionId));
  function dismiss(key: string) {
    const next = new Set(dismissed).add(key);
    setDismissed(next);
    try {
      sessionStorage.setItem(DISMISSALS_KEY, JSON.stringify({ sessionId, keys: [...next] }));
    } catch {}
  }
  const query = useQuery({
    queryKey: ["owner-announcements", sessionId],
    queryFn: ({ signal }) => api<{ items: Banner[] }>("/api/announcements", { signal }),
    enabled,
    refetchInterval: enabled ? Math.max(5, polling) * 1000 : false,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const [expiryTick, setExpiryTick] = useState(0);
  const items = (query.data?.items ?? []).filter(
    (item) =>
      Date.parse(item.expiresAt) > Date.now() && !dismissed.has(`${item.id}:${item.revision}`),
  );
  useEffect(() => {
    const next = Math.min(
      ...(query.data?.items ?? [])
        .map((item) => Date.parse(item.expiresAt))
        .filter((value) => value > Date.now()),
    );
    if (!Number.isFinite(next)) return;
    const timeout = setTimeout(
      () => setExpiryTick((value) => value + 1),
      Math.min(2147483647, Math.max(1, next - Date.now() + 1)),
    );
    return () => clearTimeout(timeout);
  }, [query.data, expiryTick]);
  return (
    <div className="owner-announcements" aria-label="Service announcements">
      {enabled &&
        items.map((item) => (
          <div
            key={`${item.id}:${item.revision}`}
            className="owner-announcement"
            role={item.importance === "attention" ? "alert" : "status"}
          >
            <div className="owner-announcement-content">
              <CircledIcon
                kind={item.importance === "attention" ? "attention" : "info"}
                className="owner-announcement-icon"
                role="img"
                aria-label={item.importance === "attention" ? "Attention!" : "Informational"}
              />
              <span>{item.message}</span>
            </div>
            <NoticeDismissButton
              circled
              label="Dismiss announcement"
              onDismiss={() => dismiss(`${item.id}:${item.revision}`)}
            />
          </div>
        ))}
    </div>
  );
}
