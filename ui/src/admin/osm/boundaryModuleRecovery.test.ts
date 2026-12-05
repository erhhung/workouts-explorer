import { afterEach, expect, test, vi } from "vitest";
import { buildInfo } from "../../common/buildInfo";
import {
  clearBoundaryView,
  readBoundaryView,
  recoverBoundaryModule,
  rememberBoundaryView,
  type BoundaryRecoveryView,
} from "./boundaryModuleRecovery";

const view: BoundaryRecoveryView = {
  sessionId: "admin-session",
  regionId: "geofabrik:norcal",
  search: "california",
  showAll: true,
  page: 3,
  sort: { field: "name", direction: "desc" },
};
const newer = {
  ...buildInfo,
  builtAt: new Date(Date.parse(buildInfo.builtAt) + 1000).toISOString(),
};
afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});
function environment(body: unknown = newer) {
  return {
    fetch: vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } }),
      ),
    storage: sessionStorage,
    reload: vi.fn(),
    now: Date.now,
  };
}
test("recovers a newer module graph once, retaining the session-bound read-only view", async () => {
  const env = environment();
  expect(await recoverBoundaryModule(view, () => true, env)).toBe(true);
  expect(env.reload).toHaveBeenCalledOnce();
  expect(env.fetch).toHaveBeenCalledWith(
    "/build-info.json",
    expect.objectContaining({ cache: "no-store" }),
  );
  expect(readBoundaryView(view.sessionId)).toMatchObject(view);
  expect(readBoundaryView("different-session")).toBeUndefined();
  expect(await recoverBoundaryModule(view, () => true, env)).toBe(false);
  expect(env.reload).toHaveBeenCalledOnce();
  clearBoundaryView();
  expect(readBoundaryView(view.sessionId)).toBeUndefined();
});
test.each([
  buildInfo,
  { ...buildInfo, builtAt: new Date(Date.parse(buildInfo.builtAt) - 1000).toISOString() },
  { version: buildInfo.version },
  null,
])("does not reload unchanged, older or invalid metadata %j", async (body) => {
  const env = environment(body);
  expect(await recoverBoundaryModule(view, () => true, env)).toBe(false);
  expect(env.reload).not.toHaveBeenCalled();
});
test("does not reload offline, after dismissal, or when recovery storage is blocked", async () => {
  const offline = environment();
  offline.fetch.mockRejectedValue(new TypeError("offline"));
  expect(await recoverBoundaryModule(view, () => true, offline)).toBe(false);
  const closed = environment();
  expect(await recoverBoundaryModule(view, () => false, closed)).toBe(false);
  const blocked = {
    ...environment(),
    storage: {
      getItem: () => {
        throw Error("blocked");
      },
      setItem: () => {
        throw Error("blocked");
      },
    },
  };
  expect(await recoverBoundaryModule(view, () => true, blocked)).toBe(false);
  for (const env of [offline, closed, blocked]) expect(env.reload).not.toHaveBeenCalled();
});
test("ignores expired or malformed recovery views", () => {
  rememberBoundaryView(view, sessionStorage, Date.now() - 6 * 60 * 1000);
  expect(readBoundaryView(view.sessionId)).toBeUndefined();
  rememberBoundaryView({ ...view, page: 0 });
  expect(readBoundaryView(view.sessionId)).toBeUndefined();
});
