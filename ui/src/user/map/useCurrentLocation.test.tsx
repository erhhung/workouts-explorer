import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useCurrentLocation } from "./useCurrentLocation";

type Watch = { success: PositionCallback; error: PositionErrorCallback | null | undefined };
let watches: Watch[];
let probes: Watch[];
let visibility: DocumentVisibilityState;
let permission: EventTarget & { state: PermissionState };
let watchPosition: ReturnType<typeof vi.fn<Geolocation["watchPosition"]>>;
let clearWatch: ReturnType<typeof vi.fn<Geolocation["clearWatch"]>>;
let getCurrentPosition: ReturnType<typeof vi.fn<Geolocation["getCurrentPosition"]>>;
let query: ReturnType<typeof vi.fn<Permissions["query"]>>;

function browser(
  geolocation: unknown = { watchPosition, clearWatch, getCurrentPosition },
  permissions: unknown = { query },
) {
  vi.stubGlobal(
    "navigator",
    Object.create(navigator, {
      geolocation: { value: geolocation, configurable: true },
      permissions: { value: permissions, configurable: true },
    }),
  );
}

function position(
  coords: Partial<GeolocationCoordinates> = {},
  timestamp = Date.now(),
): GeolocationPosition {
  return {
    coords: {
      longitude: 12,
      latitude: 34,
      accuracy: 8,
      heading: null,
      altitude: null,
      altitudeAccuracy: null,
      speed: null,
      ...coords,
    },
    timestamp,
  } as GeolocationPosition;
}

function fix(
  coords: Partial<GeolocationCoordinates> = {},
  index = watches.length - 1,
  timestamp = Date.now(),
) {
  act(() => watches[index].success(position(coords, timestamp)));
}

function error(code: number, index = watches.length - 1) {
  act(() => watches[index].error?.({ code } as GeolocationPositionError));
}

function probeFix(
  coords: Partial<GeolocationCoordinates> = {},
  timestamp = Date.now(),
  index = probes.length - 1,
) {
  act(() => probes[index].success(position(coords, timestamp)));
}

function probeError(code: number, index = probes.length - 1) {
  act(() => probes[index].error?.({ code } as GeolocationPositionError));
}

function advance(ms: number) {
  act(() => vi.advanceTimersByTime(ms));
}

function visible(state: DocumentVisibilityState) {
  visibility = state;
  fireEvent(document, new Event("visibilitychange"));
}

function changePermission(state: PermissionState) {
  act(() => {
    permission.state = state;
    permission.dispatchEvent(new Event("change"));
  });
}

function heading(values: Record<string, unknown>, type = "deviceorientation") {
  const event = new Event(type);
  Object.defineProperties(
    event,
    Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }])),
  );
  fireEvent(window, event);
}

async function flushPermission() {
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
  watches = [];
  probes = [];
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  permission = Object.assign(new EventTarget(), { state: "granted" as PermissionState });
  watchPosition = vi.fn<Geolocation["watchPosition"]>((success, error) => {
    watches.push({ success, error });
    return watches.length - 1;
  });
  clearWatch = vi.fn<Geolocation["clearWatch"]>();
  getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>((success, error) => {
    probes.push({ success, error });
  });
  query = vi.fn<Permissions["query"]>().mockResolvedValue(permission as PermissionStatus);
  browser();
  vi.stubGlobal("DeviceOrientationEvent", class extends Event {});
  vi.stubGlobal("screen", { orientation: { angle: 0 } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("granted permission starts one configured watch and publishes the first valid fix immediately", async () => {
  const { result, rerender, unmount } = renderHook(({ active }) => useCurrentLocation(active), {
    initialProps: { active: true },
  });
  expect(result.current.location).toBeUndefined();
  await flushPermission();
  expect(query).toHaveBeenCalledWith({ name: "geolocation" });
  expect(watchPosition).toHaveBeenCalledExactlyOnceWith(
    expect.any(Function),
    expect.any(Function),
    {
      enableHighAccuracy: true,
      maximumAge: 1_000,
      timeout: 15_000,
    },
  );
  fix({ longitude: 0, latitude: 0, accuracy: 0, heading: 0 });
  expect(result.current.location).toEqual({
    longitude: 0,
    latitude: 0,
    accuracy: 0,
    heading: 0,
    timestamp: Date.now(),
  });
  const request = result.current.requestHeadingPermission;
  rerender({ active: true });
  expect(watchPosition).toHaveBeenCalledOnce();
  expect(result.current.requestHeadingPermission).toBe(request);
  unmount();
  expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);
  expect(vi.getTimerCount()).toBe(0);
});

test("inactive and initially hidden hooks do not watch; hide, deactivate and unmount retire callbacks", async () => {
  const { result, rerender, unmount } = renderHook(({ active }) => useCurrentLocation(active), {
    initialProps: { active: false },
  });
  expect(query).not.toHaveBeenCalled();
  expect(watchPosition).not.toHaveBeenCalled();
  visible("hidden");
  rerender({ active: true });
  await flushPermission();
  expect(watchPosition).not.toHaveBeenCalled();
  visible("visible");
  await flushPermission();
  expect(watchPosition).toHaveBeenCalledOnce();
  fix();
  advance(100);
  fix({ longitude: 13 });
  visible("hidden");
  expect(clearWatch).toHaveBeenCalledWith(0);
  expect(result.current.location).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  visible("visible");
  expect(watchPosition).toHaveBeenCalledTimes(2);
  fix({ longitude: 99 }, 0);
  error(1, 0);
  expect(result.current.location?.longitude).toBe(13);
  expect(clearWatch).toHaveBeenCalledTimes(1);
  fix({ longitude: 14 });
  advance(1_000);
  expect(result.current.location?.longitude).toBe(14);
  rerender({ active: false });
  expect(result.current.location).toBeUndefined();
  expect(clearWatch).toHaveBeenCalledWith(1);
  fix({ longitude: 99 }, 1);
  rerender({ active: true });
  await flushPermission();
  expect(watchPosition).toHaveBeenCalledTimes(3);
  expect(result.current.location?.longitude).toBe(14);
  fix({ longitude: 15 });
  advance(1_000);
  expect(result.current.location?.longitude).toBe(15);
  unmount();
  fix({ longitude: 99 });
  error(1);
  visible("hidden");
  visible("visible");
  expect(clearWatch.mock.calls).toEqual([[0], [1], [2]]);
  expect(watchPosition).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
});

test("denial suppresses state and watches until a permission change restores access", async () => {
  permission.state = "denied";
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  expect(watchPosition).not.toHaveBeenCalled();
  expect(result.current.location).toBeUndefined();
  visible("hidden");
  visible("visible");
  expect(watchPosition).not.toHaveBeenCalled();
  changePermission("granted");
  fix();
  expect(result.current.location).toBeDefined();
  error(1);
  expect(result.current.location).toBeUndefined();
  expect(clearWatch).toHaveBeenCalledWith(0);
  visible("hidden");
  visible("visible");
  expect(watchPosition).toHaveBeenCalledOnce();
  changePermission("prompt");
  expect(watchPosition).toHaveBeenCalledTimes(2);
  fix();
  changePermission("denied");
  expect(result.current.location).toBeUndefined();
  fix({ longitude: 99 }, 0);
  fix({ longitude: 99 }, 1);
  expect(result.current.location).toBeUndefined();
  changePermission("granted");
  expect(watchPosition).toHaveBeenCalledTimes(3);
});

test.each([undefined, {}, { watchPosition: undefined }])(
  "missing geolocation API %s leaves location absent",
  async (api) => {
    browser(api === undefined ? null : api);
    const { result } = renderHook(() => useCurrentLocation(true));
    await flushPermission();
    act(() => result.current.requestHeadingPermission());
    expect(result.current.location).toBeUndefined();
    expect(query).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  },
);

test.each(["missing", "reject", "throw"])(
  "geolocation works with a %s Permissions API",
  async (mode) => {
    if (mode === "missing") browser({ watchPosition, clearWatch }, null);
    if (mode === "reject") query.mockRejectedValue(new Error("Unsupported permission"));
    if (mode === "throw")
      query.mockImplementation(() => {
        throw new Error("Unsupported permission");
      });
    const { result } = renderHook(() => useCurrentLocation(true));
    await flushPermission();
    expect(watchPosition).toHaveBeenCalledOnce();
    fix();
    expect(result.current.location?.longitude).toBe(12);
  },
);

test("synchronous watch throws and synchronous denial callbacks are safely cleaned up", async () => {
  watchPosition.mockImplementationOnce(() => {
    throw new Error("Geolocation unavailable");
  });
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  expect(result.current.location).toBeUndefined();
  expect(clearWatch).not.toHaveBeenCalled();
  watchPosition.mockImplementationOnce((_success, failure) => {
    failure?.({ code: 1 } as GeolocationPositionError);
    return 42;
  });
  visible("hidden");
  visible("visible");
  expect(clearWatch).toHaveBeenCalledExactlyOnceWith(42);
  expect(vi.getTimerCount()).toBe(0);
  visible("hidden");
  visible("visible");
  expect(watchPosition).toHaveBeenCalledTimes(2);
});

test("late permission queries and detached permission listeners cannot revive a retired effect", async () => {
  let resolve!: (value: PermissionStatus) => void;
  query.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { rerender, unmount } = renderHook(({ active }) => useCurrentLocation(active), {
    initialProps: { active: true },
  });
  rerender({ active: false });
  await act(async () => resolve(permission as PermissionStatus));
  expect(watchPosition).not.toHaveBeenCalled();
  rerender({ active: true });
  await flushPermission();
  expect(watchPosition).toHaveBeenCalledOnce();
  unmount();
  changePermission("granted");
  expect(watchPosition).toHaveBeenCalledOnce();
});

test("StrictMode effect replay still owns only one live watch", async () => {
  const { result, unmount } = renderHook(() => useCurrentLocation(true), {
    wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
  });
  await flushPermission();
  expect(watchPosition).toHaveBeenCalledOnce();
  fix();
  expect(result.current.location).toBeDefined();
  unmount();
  expect(clearWatch).toHaveBeenCalledOnce();
});

test("throttling publishes the latest sample at most once per second, without losing trailing fixes", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix({ longitude: 1 });
  const first = result.current.location;
  advance(100);
  fix({ longitude: 2 });
  advance(800);
  fix({ longitude: 3 });
  expect(result.current.location).toBe(first);
  advance(99);
  expect(result.current.location).toBe(first);
  advance(1);
  expect(result.current.location?.longitude).toBe(3);
  expect(result.current.location?.timestamp).toBe(Date.now() - 100);
  fix({ longitude: 4 });
  advance(999);
  expect(result.current.location?.longitude).toBe(3);
  advance(1);
  expect(result.current.location?.longitude).toBe(4);
});

test.each([
  { longitude: NaN },
  { longitude: Infinity },
  { longitude: 181 },
  { longitude: -181 },
  { latitude: NaN },
  { latitude: Infinity },
  { latitude: 91 },
  { latitude: -91 },
  { accuracy: NaN },
  { accuracy: Infinity },
  { accuracy: -1 },
])("invalid coordinates %j never become a location", async (coords) => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix(coords);
  expect(result.current.location).toBeUndefined();
  expect(vi.getTimerCount()).toBe(1);
  fix({ longitude: -180, latitude: 90 });
  expect(result.current.location).toBeDefined();
});

test("cached timestamps are accepted honestly; invalid, future and out-of-order fixes are rejected", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  for (const timestamp of [NaN, Infinity, -1, Date.now() + 60_000]) {
    fix({}, 0, timestamp);
    expect(result.current.location).toBeUndefined();
  }
  const acquired = Date.now() - 120_000;
  fix({}, 0, acquired);
  const accepted = result.current.location;
  advance(1_000);
  fix({ longitude: 99 }, 0, acquired - 1);
  expect(result.current.location).toBe(accepted);
  advance(120_000);
  expect(result.current.location).toBe(accepted);
  expect(result.current.location?.timestamp).toBe(acquired);
  fix({ longitude: 15 });
  expect(result.current.location?.longitude).toBe(15);
});

test.each([2, 3])(
  "transient watch error %s retains the last fix and recovers through a probe and replacement watch",
  async (code) => {
    const { result } = renderHook(() => useCurrentLocation(true));
    await flushPermission();
    fix();
    const acquired = result.current.location!.timestamp;
    advance(20_000);
    error(code);
    fix({ latitude: NaN });
    advance(4_999);
    expect(result.current.location).toBeDefined();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    advance(1);
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    expect(clearWatch).not.toHaveBeenCalled();
    probeFix({}, acquired);
    expect(result.current.location?.timestamp).toBe(acquired);
    expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);
    expect(watchPosition).toHaveBeenCalledTimes(2);
    fix({ longitude: 99 }, 0);
    error(1, 0);
    expect(result.current.location?.longitude).toBe(12);
    fix({ longitude: 14 });
    advance(1_000);
    expect(result.current.location?.longitude).toBe(14);
  },
);

test("a stationary fix survives minutes of silence; health probes are single-flight and preserve acquisition time", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  const acquired = Date.now() - 120_000;
  fix({}, 0, acquired);
  const initial = result.current.location;
  advance(29_999);
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(result.current.location).toBe(initial);
  advance(1);
  expect(getCurrentPosition).toHaveBeenCalledExactlyOnceWith(
    expect.any(Function),
    expect.any(Function),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
  );
  advance(180_000);
  expect(result.current.location).toBe(initial);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  probeFix({}, acquired);
  expect(result.current.location?.timestamp).toBe(acquired);
  for (let i = 0; i < 5; i++) {
    advance(29_999);
    expect(getCurrentPosition).toHaveBeenCalledTimes(i + 1);
    advance(1);
    expect(getCurrentPosition).toHaveBeenCalledTimes(i + 2);
    probeFix({}, acquired);
    expect(result.current.location?.timestamp).toBe(acquired);
    expect(vi.getTimerCount()).toBe(1);
  }
  expect(watchPosition).toHaveBeenCalledOnce();
  expect(clearWatch).not.toHaveBeenCalled();
});

test("same cached watch receipts reset health without inventing a newer timestamp", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  const acquired = Date.now() - 60_000;
  fix({}, 0, acquired);
  advance(20_000);
  fix({}, 0, acquired);
  advance(29_999);
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(result.current.location?.timestamp).toBe(acquired);
  advance(1);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
});

test.each([2, 3])(
  "quiet-watch probe error %s retries after five seconds without restarting a healthy watch",
  async (code) => {
    const { result } = renderHook(() => useCurrentLocation(true));
    await flushPermission();
    fix();
    const initial = result.current.location;
    advance(30_000);
    probeError(code);
    expect(result.current.location).toBe(initial);
    expect(clearWatch).not.toHaveBeenCalled();
    advance(4_999);
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    advance(1);
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    probeFix();
    expect(result.current.location).toBeDefined();
    expect(watchPosition).toHaveBeenCalledOnce();
    advance(29_999);
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    advance(1);
    expect(getCurrentPosition).toHaveBeenCalledTimes(3);
  },
);

test("an initial timeout recovers before any fix, with bounded retries and retired-watch guards", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  advance(15_000);
  for (let i = 0; i < 100; i++) error(3);
  advance(4_999);
  expect(getCurrentPosition).not.toHaveBeenCalled();
  advance(1);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  advance(15_000);
  probeError(3);
  expect(result.current.location).toBeUndefined();
  expect(watchPosition).toHaveBeenCalledTimes(2);
  expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);
  fix({ longitude: 99 }, 0);
  error(1, 0);
  expect(result.current.location).toBeUndefined();
  advance(4_999);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  advance(1);
  expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  const acquired = Date.now() - 120_000;
  probeFix({}, acquired);
  expect(result.current.location?.timestamp).toBe(acquired);
  expect(watchPosition).toHaveBeenCalledTimes(2);
});

test("a granted but unresponsive initial watch receives a health probe without displaying an invented fix", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  advance(30_000);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  expect(result.current.location).toBeUndefined();
  probeError(2);
  expect(watchPosition).toHaveBeenCalledOnce();
  advance(5_000);
  probeFix();
  expect(result.current.location?.longitude).toBe(12);
});

test("a watch that recovers during the retry delay cancels recovery and keeps its ID", async () => {
  renderHook(() => useCurrentLocation(true));
  await flushPermission();
  error(3);
  advance(4_000);
  fix();
  advance(29_999);
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(clearWatch).not.toHaveBeenCalled();
  advance(1);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
});

test("watch and probe results follow acquisition ordering even when their callbacks interleave", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  const probeAcquired = Date.now();
  advance(1_000);
  fix({ longitude: 13 });
  probeFix({ longitude: 99 }, probeAcquired);
  expect(result.current.location?.longitude).toBe(13);
  expect(clearWatch).not.toHaveBeenCalled();
  advance(29_999);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  advance(1);
  expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  advance(1_000);
  fix({ longitude: 14 });
  advance(1_000);
  probeFix({ longitude: 15 });
  expect(result.current.location?.longitude).toBe(15);
  expect(watchPosition).toHaveBeenCalledOnce();
});

test("a current probe's actual denial clears even a more recently received watch fix", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  advance(1_000);
  fix({ longitude: 13 });
  probeError(1);
  expect(result.current.location).toBeUndefined();
  expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);
  expect(vi.getTimerCount()).toBe(0);
  changePermission("granted");
  fix();
  expect(result.current.location).toBeDefined();
});

test("a temporary probe error after a fresh watch receipt defers to that receipt's health deadline", async () => {
  renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  advance(1_000);
  fix();
  probeError(3);
  advance(29_999);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  expect(clearWatch).not.toHaveBeenCalled();
  advance(1);
  expect(getCurrentPosition).toHaveBeenCalledTimes(2);
});

test("movement discovered after a quiet watch restarts that stalled watch, not its healthy replacement", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  probeFix({ longitude: 13 });
  expect(result.current.location?.longitude).toBe(13);
  expect(watchPosition).toHaveBeenCalledTimes(2);
  expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);
  fix({ longitude: 99 }, 0);
  error(1, 0);
  advance(1_000);
  fix({ longitude: 13 });
  advance(30_000);
  probeFix({ longitude: 13 });
  expect(watchPosition).toHaveBeenCalledTimes(2);
});

test("a newer stationary or within-accuracy probe does not restart a quiet watch", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  probeFix();
  expect(result.current.location?.timestamp).toBe(Date.now());
  advance(30_000);
  probeFix({ longitude: 12.00001 });
  expect(result.current.location?.longitude).toBe(12.00001);
  expect(watchPosition).toHaveBeenCalledOnce();
  expect(clearWatch).not.toHaveBeenCalled();
});

test("invalid and out-of-order probe data cannot replace the latest fix and uses a bounded retry", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  const initial = result.current.location;
  const acquired = initial!.timestamp;
  advance(30_000);
  probeFix({ longitude: 99 }, acquired - 1);
  expect(result.current.location).toBe(initial);
  advance(5_000);
  probeFix({ accuracy: Infinity });
  expect(result.current.location).toBe(initial);
  advance(5_000);
  probeFix({}, acquired);
  expect(result.current.location?.timestamp).toBe(acquired);
  expect(getCurrentPosition).toHaveBeenCalledTimes(3);
  expect(watchPosition).toHaveBeenCalledOnce();
});

test.each(["hidden", "inactive"])(
  "%s pauses all work but resumes the session's latest fix immediately",
  async (mode) => {
    const { result, rerender, unmount } = renderHook(({ active }) => useCurrentLocation(active), {
      initialProps: { active: true },
    });
    await flushPermission();
    const acquired = Date.now();
    fix({ heading: 70 });
    heading({ alpha: 0, absolute: true });
    advance(100);
    fix({ longitude: 13 }, 0, acquired);
    if (mode === "hidden") visible("hidden");
    else rerender({ active: false });
    expect(result.current.location).toBeUndefined();
    expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);
    expect(vi.getTimerCount()).toBe(0);
    advance(180_000);
    fix({ longitude: 99 }, 0);
    error(1, 0);
    heading({ alpha: 90, absolute: true });
    expect(vi.getTimerCount()).toBe(0);
    if (mode === "hidden") visible("visible");
    else rerender({ active: true });
    expect(result.current.location).toEqual({
      longitude: 13,
      latitude: 34,
      accuracy: 8,
      heading: null,
      timestamp: acquired,
    });
    expect(watchPosition).toHaveBeenCalledTimes(2);
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    unmount();
    probeFix({ longitude: 99 });
    error(1);
    expect(vi.getTimerCount()).toBe(0);
  },
);

test.each(["hidden", "inactive"])(
  "an in-flight probe across %s cannot publish or overlap a resumed request",
  async (mode) => {
    const { result, rerender } = renderHook(({ active }) => useCurrentLocation(active), {
      initialProps: { active: true },
    });
    await flushPermission();
    fix();
    const acquired = result.current.location!.timestamp;
    advance(30_000);
    if (mode === "hidden") visible("hidden");
    else rerender({ active: false });
    expect(vi.getTimerCount()).toBe(0);
    advance(1_000);
    if (mode === "hidden") visible("visible");
    else rerender({ active: true });
    expect(result.current.location?.timestamp).toBe(acquired);
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    probeFix({ longitude: 99 });
    expect(result.current.location?.longitude).toBe(12);
    advance(0);
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    probeError(1, 0);
    probeFix({ longitude: 13 });
    advance(1_000);
    expect(result.current.location?.longitude).toBe(13);
  },
);

test("denial clears retained fixes and invalidates probes; regrant restores access without a reload", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  changePermission("denied");
  expect(result.current.location).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  advance(180_000);
  changePermission("granted");
  expect(result.current.location).toBeUndefined();
  expect(watchPosition).toHaveBeenCalledTimes(2);
  probeFix({ longitude: 99 });
  expect(result.current.location).toBeUndefined();
  fix({ longitude: 14 });
  expect(result.current.location?.longitude).toBe(14);
});

test("probe callbacks received while hidden neither publish nor retain their data", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  visible("hidden");
  probeFix({ longitude: 99 });
  probeError(1);
  expect(result.current.location).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  visible("visible");
  expect(result.current.location?.longitude).toBe(12);
  expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  probeFix({ longitude: 13 });
  advance(1_000);
  expect(result.current.location?.longitude).toBe(13);
});

test("permission changes are observed while inactive so denial cannot leak a retained fix on resume", async () => {
  const { result, rerender } = renderHook(({ active }) => useCurrentLocation(active), {
    initialProps: { active: true },
  });
  await flushPermission();
  fix();
  rerender({ active: false });
  changePermission("denied");
  changePermission("granted");
  expect(watchPosition).toHaveBeenCalledOnce();
  rerender({ active: true });
  expect(result.current.location).toBeUndefined();
  expect(watchPosition).toHaveBeenCalledTimes(2);
  expect(getCurrentPosition).not.toHaveBeenCalled();
});

test("an initial permission prompt gets no parallel probe or replacement, and its grant preserves the watch", async () => {
  permission.state = "prompt";
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  advance(180_000);
  expect(watchPosition).toHaveBeenCalledOnce();
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  const acquired = Date.now() - 120_000;
  fix({}, 0, acquired);
  const initial = result.current.location;
  changePermission("granted");
  expect(result.current.location).toBe(initial);
  expect(watchPosition).toHaveBeenCalledOnce();
  advance(30_000);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  changePermission("prompt");
  expect(result.current.location).toBeUndefined();
  expect(watchPosition).toHaveBeenCalledTimes(2);
  probeFix({ longitude: 99 });
  expect(result.current.location).toBeUndefined();
  advance(180_000);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
});

test("granting a pending initial prompt arms health without duplicating the waiting watch", async () => {
  permission.state = "prompt";
  renderHook(() => useCurrentLocation(true));
  await flushPermission();
  advance(120_000);
  changePermission("granted");
  expect(watchPosition).toHaveBeenCalledOnce();
  expect(getCurrentPosition).not.toHaveBeenCalled();
  advance(30_000);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  expect(watchPosition).toHaveBeenCalledOnce();
});

test("missing Permissions API waits for the initial prompt, retries timeouts, and rechecks denial on foreground entry", async () => {
  browser({ watchPosition, clearWatch, getCurrentPosition }, null);
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  advance(180_000);
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(watchPosition).toHaveBeenCalledOnce();
  error(3);
  advance(5_000);
  probeFix();
  expect(result.current.location).toBeDefined();
  expect(watchPosition).toHaveBeenCalledTimes(2);
  error(1);
  expect(result.current.location).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  fireEvent(window, new Event("focus"));
  expect(watchPosition).toHaveBeenCalledTimes(3);
  expect(result.current.location).toBeUndefined();
  fix();
  expect(result.current.location).toBeDefined();
});

test("missing one-shot API uses bounded watch restarts, preserving fixes and rejecting obsolete callbacks", async () => {
  browser({ watchPosition, clearWatch });
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  const acquired = result.current.location!.timestamp;
  advance(29_999);
  expect(watchPosition).toHaveBeenCalledOnce();
  advance(1);
  expect(watchPosition).toHaveBeenCalledTimes(2);
  expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);
  fix({ longitude: 99 }, 0);
  error(1, 0);
  expect(result.current.location?.timestamp).toBe(acquired);
  advance(30_000);
  expect(watchPosition).toHaveBeenCalledTimes(3);
  visible("hidden");
  expect(vi.getTimerCount()).toBe(0);
  advance(120_000);
  visible("visible");
  expect(watchPosition).toHaveBeenCalledTimes(4);
  expect(result.current.location?.timestamp).toBe(acquired);
  error(3);
  advance(5_000);
  expect(watchPosition).toHaveBeenCalledTimes(5);
  fix({ longitude: 15 });
  advance(1_000);
  expect(result.current.location?.longitude).toBe(15);
});

test("missing one-shot API recovers an initial timeout without duplicating an unanswered prompt", async () => {
  permission.state = "prompt";
  browser({ watchPosition, clearWatch });
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  advance(120_000);
  expect(watchPosition).toHaveBeenCalledOnce();
  expect(result.current.location).toBeUndefined();
  error(3);
  advance(4_999);
  expect(watchPosition).toHaveBeenCalledOnce();
  advance(1);
  expect(watchPosition).toHaveBeenCalledTimes(2);
  fix();
  expect(result.current.location).toBeDefined();
});

test("a disappearing geolocation API clears the fix and retires outstanding work", async () => {
  const { result, unmount } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  browser(null);
  advance(30_000);
  expect(result.current.location).toBeUndefined();
  expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);
  expect(vi.getTimerCount()).toBe(0);
  fix({ longitude: 99 }, 0);
  expect(result.current.location).toBeUndefined();
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("throwing one-shots retry with no watch churn, and synchronous success settles the single-flight lock", async () => {
  getCurrentPosition.mockImplementationOnce(() => {
    throw new Error("Temporarily unavailable");
  });
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  expect(result.current.location).toBeDefined();
  expect(watchPosition).toHaveBeenCalledOnce();
  getCurrentPosition.mockImplementationOnce((success) => success(position()));
  advance(5_000);
  expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  expect(result.current.location?.timestamp).toBe(Date.now());
  advance(30_000);
  expect(getCurrentPosition).toHaveBeenCalledTimes(3);
});

test("throwing API getters and permission listeners cannot prevent recovery or cleanup", async () => {
  vi.spyOn(permission, "addEventListener").mockImplementation(() => {
    throw new Error("Permission events unavailable");
  });
  vi.spyOn(permission, "removeEventListener").mockImplementation(() => {
    throw new Error("Permission events unavailable");
  });
  const geo = {
    watchPosition,
    clearWatch,
    get getCurrentPosition(): Geolocation["getCurrentPosition"] {
      throw new Error("One-shot unavailable");
    },
  };
  browser(geo);
  const { result, unmount } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  expect(result.current.location).toBeDefined();
  expect(vi.getTimerCount()).toBe(1);
  permission.state = "denied";
  fireEvent(window, new Event("focus"));
  expect(result.current.location).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  permission.state = "granted";
  fireEvent(window, new Event("focus"));
  expect(watchPosition).toHaveBeenCalledTimes(2);
  fix();
  unmount();
  expect(vi.getTimerCount()).toBe(0);
  expect(clearWatch.mock.calls).toEqual([[0], [1]]);
});

test("throwing clearWatch cannot overlap replacements or prevent timer cleanup", async () => {
  browser({ watchPosition, clearWatch });
  clearWatch.mockImplementation(() => {
    throw new Error("Cannot clear yet");
  });
  const { result, unmount } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  expect(watchPosition).toHaveBeenCalledOnce();
  expect(result.current.location).toBeDefined();
  fix({ longitude: 99 }, 0);
  error(1, 0);
  advance(20_000);
  expect(watchPosition).toHaveBeenCalledOnce();
  expect(result.current.location?.longitude).toBe(12);
  expect(vi.getTimerCount()).toBe(1);
  visible("hidden");
  expect(vi.getTimerCount()).toBe(0);
  clearWatch.mockImplementation(() => {});
  visible("visible");
  expect(watchPosition).toHaveBeenCalledTimes(2);
  heading({ alpha: 0, absolute: true });
  fix();
  clearWatch.mockImplementation(() => {
    throw new Error("Cannot clear on disposal");
  });
  unmount();
  expect(vi.getTimerCount()).toBe(0);
  advance(120_000);
  expect(watchPosition).toHaveBeenCalledTimes(2);
});

test("unmount retires an in-flight probe, its duplicate callbacks, permission events and every timer", async () => {
  const { unmount } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix();
  advance(30_000);
  heading({ alpha: 0, absolute: true });
  fix({ longitude: 13 });
  unmount();
  expect(vi.getTimerCount()).toBe(0);
  probeFix({ longitude: 99 });
  probeError(1);
  fix({ longitude: 99 });
  error(1);
  changePermission("granted");
  fireEvent(window, new Event("focus"));
  advance(180_000);
  expect(watchPosition).toHaveBeenCalledOnce();
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test.each([
  [null, null],
  [NaN, null],
  [Infinity, null],
  [0, 0],
  [-10, 350],
  [725, 5],
])("travel heading %s becomes %s", async (input, expected) => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix({ heading: input });
  expect(result.current.location?.heading).toBe(expected);
});

test("relative alpha is ignored; absolute headings are normalized and corrected for screen rotation", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix({ heading: 45 });
  heading({ alpha: 100, absolute: false });
  advance(1_000);
  expect(result.current.location?.heading).toBe(45);
  heading({ alpha: 0, absolute: true });
  expect(result.current.location?.heading).toBe(0);
  vi.stubGlobal("screen", { orientation: { angle: 90 } });
  heading({ alpha: 30, absolute: true });
  advance(1_000);
  expect(result.current.location?.heading).toBe(60);
  heading({ alpha: 450 }, "deviceorientationabsolute");
  advance(1_000);
  expect(result.current.location?.heading).toBe(0);
});

test.each([-1, 51, NaN, Infinity, undefined])(
  "invalid WebKit compass accuracy %s cannot replace travel heading",
  async (accuracy) => {
    const { result } = renderHook(() => useCurrentLocation(true));
    await flushPermission();
    heading({
      webkitCompassHeading: 0,
      webkitCompassAccuracy: accuracy,
      alpha: 10,
      absolute: false,
    });
    fix({ heading: 80 });
    expect(result.current.location?.heading).toBe(80);
  },
);

test("fresh WebKit compass wins over travel, uses bounded timers and expires back to travel or null", async () => {
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  heading({ webkitCompassHeading: 0, webkitCompassAccuracy: 0 });
  fix({ heading: 75 });
  expect(result.current.location?.heading).toBe(0);
  advance(1_000);
  for (let i = 0; i < 200; i++) {
    heading({ webkitCompassHeading: -10, webkitCompassAccuracy: 20 });
  }
  expect(result.current.location?.heading).toBe(350);
  expect(vi.getTimerCount()).toBeLessThanOrEqual(3);
  advance(4_999);
  expect(result.current.location?.heading).toBe(350);
  advance(1);
  expect(result.current.location?.heading).toBe(75);
  heading({ webkitCompassHeading: 10, webkitCompassAccuracy: 10 });
  fix({ heading: null });
  advance(1_000);
  expect(result.current.location?.heading).toBe(10);
  advance(4_000);
  expect(result.current.location?.heading).toBeNull();
  expect(result.current.location?.longitude).toBe(12);
});

test("iOS permission is requested synchronously only by the exposed user-gesture callback", async () => {
  let grant!: (result: string) => void;
  const requestPermission = vi.fn(
    () =>
      new Promise<string>((resolve) => {
        grant = resolve;
      }),
  );
  vi.stubGlobal(
    "DeviceOrientationEvent",
    Object.assign(class extends Event {}, { requestPermission }),
  );
  function Fixture() {
    const { location, requestHeadingPermission } = useCurrentLocation(true);
    return (
      <>
        <button onClick={requestHeadingPermission}>Recenter</button>
        <output>{location?.heading ?? "unknown"}</output>
      </>
    );
  }
  render(<Fixture />);
  await flushPermission();
  expect(requestPermission).not.toHaveBeenCalled();
  fix({ heading: 70 });
  heading({ alpha: 0, absolute: true });
  advance(1_000);
  expect(screen.getByRole("status")).toHaveTextContent("70");
  fireEvent.click(screen.getByRole("button", { name: "Recenter" }));
  expect(requestPermission).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Recenter" }));
  expect(requestPermission).toHaveBeenCalledOnce();
  await act(async () => grant("granted"));
  heading({ webkitCompassHeading: 0, webkitCompassAccuracy: 10 });
  expect(screen.getByRole("status")).toHaveTextContent("0");
  visible("hidden");
  visible("visible");
  fix({ heading: 70 });
  heading({ alpha: 90, absolute: true });
  advance(1_000);
  expect(screen.getByRole("status")).toHaveTextContent("270");
  expect(requestPermission).toHaveBeenCalledOnce();
});

test.each(["denied", "reject", "throw", "unavailable"])(
  "orientation %s leaves a valid position and travel heading intact",
  async (mode) => {
    const requestPermission = vi.fn(() => {
      if (mode === "throw") throw new Error("Orientation unavailable");
      if (mode === "reject") return Promise.reject(new Error("Orientation unavailable"));
      return Promise.resolve("denied");
    });
    vi.stubGlobal(
      "DeviceOrientationEvent",
      mode === "unavailable"
        ? undefined
        : Object.assign(class extends Event {}, { requestPermission }),
    );
    const { result } = renderHook(() => useCurrentLocation(true));
    await flushPermission();
    fix({ heading: 40 });
    act(() => result.current.requestHeadingPermission());
    await flushPermission();
    heading({ alpha: 0, absolute: true });
    advance(1_000);
    expect(result.current.location?.heading).toBe(40);
    expect(result.current.location?.longitude).toBe(12);
    expect(clearWatch).not.toHaveBeenCalled();
  },
);

test("a late iOS permission response and old sensor callback cannot affect a restarted watch", async () => {
  let grant!: (result: string) => void;
  const requestPermission = vi.fn(
    () =>
      new Promise<string>((resolve) => {
        grant = resolve;
      }),
  );
  vi.stubGlobal(
    "DeviceOrientationEvent",
    Object.assign(class extends Event {}, { requestPermission }),
  );
  const { result } = renderHook(() => useCurrentLocation(true));
  await flushPermission();
  fix({ heading: 50 });
  act(() => result.current.requestHeadingPermission());
  visible("hidden");
  visible("visible");
  await act(async () => grant("granted"));
  heading({ alpha: 0, absolute: true });
  fix({ heading: 50 });
  expect(result.current.location?.heading).toBe(50);
  const addListener = vi.spyOn(window, "addEventListener");
  act(() => result.current.requestHeadingPermission());
  await act(async () => grant("granted"));
  const listener = addListener.mock.calls.find(
    ([type]) => type === "deviceorientation",
  )![1] as EventListener;
  visible("hidden");
  visible("visible");
  const stale = new Event("deviceorientation");
  Object.defineProperties(stale, { alpha: { value: 0 }, absolute: { value: true } });
  act(() => listener(stale));
  fix({ heading: 60 });
  advance(1_000);
  expect(result.current.location?.heading).toBe(60);
});
