import { buildInfo } from "../../common/buildInfo";
import { REGION_COLUMNS, type RegionSort } from "./osmRegions";

export type BoundaryRecoveryView = {
  sessionId: string;
  regionId: string;
  search: string;
  showAll: boolean;
  page: number;
  sort: { field: RegionSort; direction: "asc" | "desc" };
};
const VIEW_KEY = "workouts:admin:boundary-recovery";
const RELOAD_KEY = "workouts:admin:boundary-module-reload";
const MAX_AGE = 5 * 60 * 1000;
type Environment = {
  fetch: typeof fetch;
  storage: Pick<Storage, "getItem" | "setItem">;
  reload: () => void;
  now: () => number;
};

export function rememberBoundaryView(
  view: BoundaryRecoveryView,
  storage: Pick<Storage, "setItem"> = sessionStorage,
  now = Date.now(),
) {
  storage.setItem(VIEW_KEY, JSON.stringify({ ...view, at: now }));
}
export function readBoundaryView(sessionId: string): BoundaryRecoveryView | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? "null");
    if (
      !value ||
      value.sessionId !== sessionId ||
      !Number.isFinite(value.at) ||
      Date.now() - value.at < 0 ||
      Date.now() - value.at > MAX_AGE ||
      typeof value.regionId !== "string" ||
      !value.regionId ||
      value.regionId.length > 1024 ||
      typeof value.search !== "string" ||
      value.search.length > 4096 ||
      typeof value.showAll !== "boolean" ||
      !Number.isSafeInteger(value.page) ||
      value.page < 1 ||
      !REGION_COLUMNS.some(
        (column) => column.field !== "generation" && column.field === value.sort?.field,
      ) ||
      !["asc", "desc"].includes(value.sort?.direction)
    )
      return;
    return value;
  } catch {
    return;
  }
}
export function clearBoundaryView() {
  try {
    sessionStorage.removeItem(VIEW_KEY);
  } catch {
    /* Recovery remains optional. */
  }
}

// Reload only a confirmed newer build, at most once while a rollout is settling.
export async function recoverBoundaryModule(
  view: BoundaryRecoveryView,
  isCurrent: () => boolean,
  environment?: Environment,
): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const env = environment ?? {
      fetch: fetch.bind(globalThis),
      storage: sessionStorage,
      reload: () => location.reload(),
      now: Date.now,
    };
    const response = await env.fetch("/build-info.json", {
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (!response.ok || !response.headers.get("Content-Type")?.includes("application/json"))
      return false;
    const current = await response.json();
    if (
      typeof current.version !== "string" ||
      typeof current.builtAt !== "string" ||
      !Number.isFinite(Date.parse(current.builtAt)) ||
      Date.parse(current.builtAt) <= Date.parse(buildInfo.builtAt) ||
      !isCurrent()
    )
      return false;
    const previous = JSON.parse(env.storage.getItem(RELOAD_KEY) ?? "null");
    const now = env.now();
    if (
      previous &&
      Number.isFinite(previous.at) &&
      now - previous.at >= 0 &&
      now - previous.at < MAX_AGE
    )
      return false;
    rememberBoundaryView(view, env.storage, now);
    env.storage.setItem(RELOAD_KEY, JSON.stringify({ at: now }));
    env.reload();
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
