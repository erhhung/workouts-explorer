import { useCallback, useEffect, useRef, useState } from "react";

export type CurrentLocation = {
  longitude: number;
  latitude: number;
  accuracy: number;
  heading: number | null;
  timestamp: number;
};

const HEALTH_PERIOD = 30_000;
const POSITION_TIMEOUT = 15_000;
const RETRY_DELAY = 5_000;
const HEADING_MAX_AGE = 5_000;
const PUBLISH_PERIOD = 1_000;

type CompassEvent = DeviceOrientationEvent & {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
};
type OrientationAPI = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<string>;
};

function degrees(value: number): number {
  return ((value % 360) + 360) % 360;
}

function movedBeyondAccuracy(previous: CurrentLocation, current: CurrentLocation): boolean {
  const radians = Math.PI / 180;
  const latitude = (current.latitude - previous.latitude) * radians;
  const longitude = (current.longitude - previous.longitude) * radians;
  const arc =
    Math.sin(latitude / 2) ** 2 +
    Math.cos(previous.latitude * radians) *
      Math.cos(current.latitude * radians) *
      Math.sin(longitude / 2) ** 2;
  const distance = 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(arc)));
  return distance > Math.max(10, previous.accuracy + current.accuracy);
}

function compassHeading(event: CompassEvent): number | null {
  let heading: number;
  if (
    typeof event.webkitCompassHeading === "number" &&
    Number.isFinite(event.webkitCompassHeading) &&
    typeof event.webkitCompassAccuracy === "number" &&
    Number.isFinite(event.webkitCompassAccuracy) &&
    event.webkitCompassAccuracy >= 0 &&
    event.webkitCompassAccuracy <= 50
  ) {
    heading = event.webkitCompassHeading;
  } else if (
    (event.absolute || event.type === "deviceorientationabsolute") &&
    typeof event.alpha === "number" &&
    Number.isFinite(event.alpha)
  ) {
    heading = 360 - event.alpha;
  } else {
    return null;
  }
  // Sensor headings refer to the device's natural top, not the rotated screen's top.
  const angle = window.screen?.orientation?.angle ?? window.orientation ?? 0;
  return degrees(heading + (Number.isFinite(angle) ? angle : 0));
}

/** Memory-only foreground location; call requestHeadingPermission directly from a user gesture. */
export function useCurrentLocation(active: boolean): {
  location: CurrentLocation | undefined;
  requestHeadingPermission: () => void;
} {
  const [location, setLocation] = useState<CurrentLocation>();
  const requestHeading = useRef<() => void>(() => {});
  const setActive = useRef<(active: boolean) => void>(() => {});
  const headingGranted = useRef(false);
  const requestHeadingPermission = useCallback(() => requestHeading.current(), []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof navigator === "undefined") return;

    let disposed = false;
    let enabled = false;
    let generation = 0;
    let running = false;
    type Watch = { geo: Geolocation; id?: number; valid: boolean };
    type Probe = { generation: number; revision: number };
    let watch: Watch | undefined;
    let probe: Probe | undefined;
    let watchFailed = false;
    let watchResponded = false;
    let watchFix: CurrentLocation | undefined;
    let lastWatchReceipt = -Infinity;
    let lastValidReceipt = -Infinity;
    let revision = 0;
    let permission: PermissionStatus | undefined;
    let permissionState: PermissionState | undefined;
    let blocked = false;
    let permissionReady = false;
    let queryingPermission = false;
    let requestingHeading = false;
    let fix: CurrentLocation | undefined;
    let compass: { heading: number; timestamp: number } | undefined;
    let lastPublished = -Infinity;
    let publishTimer: ReturnType<typeof setTimeout> | undefined;
    let healthTimer: ReturnType<typeof setTimeout> | undefined;
    let healthDue = Infinity;
    let headingTimer: ReturnType<typeof setTimeout> | undefined;
    let removeHeadingListeners = () => {};
    const orientation = window.DeviceOrientationEvent as OrientationAPI | undefined;
    const isCurrent = (token: number) =>
      !disposed &&
      enabled &&
      running &&
      generation === token &&
      document.visibilityState !== "hidden";

    function publish() {
      publishTimer = undefined;
      if (!isCurrent(generation) || !fix) return;
      lastPublished = Date.now();
      const heading =
        compass && Date.now() - compass.timestamp < HEADING_MAX_AGE ? compass.heading : fix.heading;
      setLocation({ ...fix, heading });
    }

    function schedulePublish() {
      if (!isCurrent(generation) || !fix || publishTimer !== undefined) return;
      const remaining = lastPublished + PUBLISH_PERIOD - Date.now();
      if (remaining <= 0) publish();
      else publishTimer = setTimeout(publish, remaining);
    }

    function expireHeading() {
      headingTimer = undefined;
      if (!compass) return;
      const remaining = compass.timestamp + HEADING_MAX_AGE - Date.now();
      if (remaining > 0) {
        headingTimer = setTimeout(expireHeading, remaining);
        return;
      }
      compass = undefined;
      schedulePublish();
    }

    function listenForHeading(token: number) {
      removeHeadingListeners();
      if (!isCurrent(token) || !orientation) return;
      if (typeof orientation.requestPermission === "function" && !headingGranted.current) return;
      const onHeading = (event: DeviceOrientationEvent) => {
        if (!isCurrent(token)) return;
        const heading = compassHeading(event);
        if (heading === null) return;
        compass = { heading, timestamp: Date.now() };
        if (headingTimer === undefined) headingTimer = setTimeout(expireHeading, HEADING_MAX_AGE);
        schedulePublish();
      };
      removeHeadingListeners = () => {
        for (const type of ["deviceorientation", "deviceorientationabsolute"] as const) {
          try {
            window.removeEventListener(type, onHeading);
          } catch {
            // Retired listeners also have a generation guard.
          }
        }
      };
      try {
        window.addEventListener("deviceorientation", onHeading);
        window.addEventListener("deviceorientationabsolute", onHeading);
      } catch {
        removeHeadingListeners();
      }
    }

    function clearWatch() {
      if (!watch) return true;
      watch.valid = false;
      // A synchronous callback can retire a watch before watchPosition returns its ID.
      if (watch.id === undefined) return false;
      try {
        watch.geo.clearWatch(watch.id);
        watch = undefined;
        return true;
      } catch {
        // Keep ownership of the ID: never overlap it with a replacement if clearing failed.
        return false;
      }
    }

    function stop(clearFix = false) {
      running = false;
      generation++;
      clearWatch();
      removeHeadingListeners();
      clearTimeout(publishTimer);
      clearTimeout(healthTimer);
      clearTimeout(headingTimer);
      publishTimer = healthTimer = headingTimer = undefined;
      healthDue = Infinity;
      compass = undefined;
      if (clearFix) {
        fix = watchFix = undefined;
        lastValidReceipt = lastWatchReceipt = -Infinity;
        watchResponded = false;
      }
      lastPublished = -Infinity;
      setLocation(undefined);
    }

    function deny() {
      blocked = true;
      stop(true);
    }

    function geolocation() {
      try {
        const geo = navigator.geolocation;
        if (typeof geo?.watchPosition === "function") return geo;
      } catch {
        // An unavailable API is equivalent to an absent one.
      }
      stop(true);
      return undefined;
    }

    function scheduleHealth(delay: number, replace = true) {
      if (!isCurrent(generation) || (permissionState !== "granted" && !watchResponded)) return;
      const due = Date.now() + Math.max(0, delay);
      if (!replace && healthDue <= due) return;
      clearTimeout(healthTimer);
      healthDue = due;
      healthTimer = setTimeout(
        () => {
          healthTimer = undefined;
          healthDue = Infinity;
          refresh();
        },
        Math.max(0, due - Date.now()),
      );
    }

    function acceptPosition({ coords, timestamp }: GeolocationPosition) {
      const { longitude, latitude, accuracy, heading } = coords;
      if (
        !Number.isFinite(longitude) ||
        Math.abs(longitude) > 180 ||
        !Number.isFinite(latitude) ||
        Math.abs(latitude) > 90 ||
        !Number.isFinite(accuracy) ||
        accuracy < 0 ||
        !Number.isFinite(timestamp) ||
        timestamp < 0 ||
        timestamp > Date.now() + 1_000 ||
        (fix && timestamp < fix.timestamp)
      )
        return false;
      fix = {
        longitude,
        latitude,
        accuracy,
        heading: typeof heading === "number" && Number.isFinite(heading) ? degrees(heading) : null,
        timestamp,
      };
      // Acquisition time belongs to the browser. Only receipt time drives local health checks.
      lastValidReceipt = Date.now();
      revision++;
      watchResponded = true;
      schedulePublish();
      scheduleHealth(HEALTH_PERIOD);
      return true;
    }

    function startWatch(geo: Geolocation) {
      if (watch?.valid || !isCurrent(generation)) return;
      if (!clearWatch()) {
        scheduleHealth(RETRY_DELAY);
        return;
      }
      const token = generation;
      const current: Watch = { geo, valid: true };
      watch = current;
      watchFailed = false;
      const currentWatch = () => isCurrent(token) && watch === current && current.valid;
      try {
        current.id = geo.watchPosition(
          (position) => {
            if (!currentWatch() || !acceptPosition(position)) return;
            watchFailed = false;
            watchFix = fix;
            lastWatchReceipt = Date.now();
          },
          (error) => {
            if (!currentWatch()) return;
            if (error.code === 1) {
              deny();
              return;
            }
            watchFailed = watchResponded = true;
            scheduleHealth(RETRY_DELAY, false);
          },
          { enableHighAccuracy: true, maximumAge: 1_000, timeout: POSITION_TIMEOUT },
        );
        if (!currentWatch()) clearWatch();
      } catch {
        if (watch === current) watch = undefined;
        if (isCurrent(token)) stop(true);
      }
    }

    function restartWatch(geo: Geolocation) {
      if (!clearWatch()) {
        scheduleHealth(RETRY_DELAY);
        return;
      }
      startWatch(geo);
      if (healthTimer === undefined) scheduleHealth(HEALTH_PERIOD);
    }

    function refresh() {
      if (!isCurrent(generation) || blocked) return;
      const geo = geolocation();
      if (!geo) return;
      // Native one-shots cannot be cancelled. Keep the lock even across a foreground pause;
      // their configured timeout settles them without starting overlapping requests.
      if (probe) return;
      let getPosition: Geolocation["getCurrentPosition"];
      try {
        getPosition = geo.getCurrentPosition;
      } catch {
        scheduleHealth(RETRY_DELAY);
        return;
      }
      if (typeof getPosition !== "function") {
        restartWatch(geo);
        return;
      }
      const current: Probe = { generation, revision };
      probe = current;
      const finish = () => {
        if (probe !== current) return false;
        probe = undefined;
        if (isCurrent(current.generation)) return true;
        if (isCurrent(generation))
          scheduleHealth(Math.max(0, lastValidReceipt + HEALTH_PERIOD - Date.now()), false);
        return false;
      };
      const retry = () => {
        const delay =
          revision !== current.revision && !watchFailed && watch?.valid
            ? lastValidReceipt + HEALTH_PERIOD - Date.now()
            : RETRY_DELAY;
        scheduleHealth(delay, false);
      };
      const failure = (error?: GeolocationPositionError) => {
        if (!finish()) return;
        if (error?.code === 1) {
          deny();
          return;
        }
        // A temporary probe error says nothing about the health of a quiet watch.
        if (watchFailed || !watch?.valid) restartWatch(geo);
        retry();
      };
      try {
        getPosition.call(
          geo,
          (position) => {
            if (!finish()) return;
            if (!acceptPosition(position)) {
              retry();
              return;
            }
            const stalled =
              fix &&
              watchFix &&
              Date.now() - lastWatchReceipt >= HEALTH_PERIOD &&
              fix.timestamp > watchFix.timestamp &&
              movedBeyondAccuracy(watchFix, fix);
            // Movement found only by a probe is evidence of a stalled watch; silence alone isn't.
            if (watchFailed || stalled || !watch?.valid) restartWatch(geo);
          },
          failure,
          { enableHighAccuracy: true, maximumAge: 0, timeout: POSITION_TIMEOUT },
        );
      } catch {
        failure();
      }
    }

    function start() {
      if (
        disposed ||
        !enabled ||
        running ||
        blocked ||
        !permissionReady ||
        document.visibilityState === "hidden"
      )
        return;
      const geo = geolocation();
      if (!geo) return;
      running = true;
      const token = ++generation;
      listenForHeading(token);
      publish();
      const receipt = lastValidReceipt;
      startWatch(geo);
      if (fix && receipt === lastValidReceipt) {
        // The new watch itself requests data when the optional one-shot API is absent.
        try {
          if (typeof geo.getCurrentPosition === "function") refresh();
          else scheduleHealth(HEALTH_PERIOD);
        } catch {
          scheduleHealth(RETRY_DELAY);
        }
      } else if (healthTimer === undefined) scheduleHealth(HEALTH_PERIOD);
    }

    requestHeading.current = () => {
      if (!running || document.visibilityState === "hidden" || requestingHeading) return;
      if (typeof orientation?.requestPermission !== "function" || headingGranted.current) return;
      const token = generation;
      requestingHeading = true;
      try {
        // Keep this invocation synchronous so iOS retains the caller's user activation.
        void orientation.requestPermission().then(
          (result) => {
            requestingHeading = false;
            if (!isCurrent(token) || result !== "granted") return;
            headingGranted.current = true;
            listenForHeading(token);
          },
          () => {
            requestingHeading = false;
          },
        );
      } catch {
        requestingHeading = false;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
      else onForeground();
    };
    const onPermission = () => {
      if (disposed) return;
      const previous = permissionState;
      permissionState = permission?.state;
      if (permissionState === "denied") {
        deny();
        return;
      }
      blocked = false;
      // Returning to prompt withdraws the previous authorization; granting it does not
      // invalidate a fix or replace a watch already waiting on that same prompt.
      if (permissionState === "prompt" && previous === "granted") stop(true);
      activate();
      if (running && healthTimer === undefined) scheduleHealth(HEALTH_PERIOD);
    };
    const withoutPermissionAPI = () => {
      if (disposed) return;
      permissionReady = true;
      queryingPermission = false;
      start();
    };
    const onForeground = () => {
      if (disposed) return;
      // Without Permissions there is no change event; retry authorization on foreground entry.
      if (!permission) blocked = false;
      if (permission && permission.state !== permissionState) onPermission();
      else activate();
    };

    function activate() {
      if (disposed || !enabled || document.visibilityState === "hidden") return;
      if (!geolocation()) return;
      if (permissionReady) {
        start();
        return;
      }
      if (queryingPermission) return;
      queryingPermission = true;
      try {
        if (typeof navigator.permissions?.query === "function") {
          void navigator.permissions.query({ name: "geolocation" }).then((status) => {
            if (disposed) return;
            permission = status;
            permissionReady = true;
            queryingPermission = false;
            try {
              permission.addEventListener("change", onPermission);
            } catch {
              // Foreground entry still rechecks the status if change events are unavailable.
            }
            onPermission();
          }, withoutPermissionAPI);
        } else withoutPermissionAPI();
      } catch {
        withoutPermissionAPI();
      }
    }

    setActive.current = (next) => {
      enabled = next;
      if (enabled) onForeground();
      else stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onForeground);

    return () => {
      disposed = true;
      setActive.current = () => {};
      requestHeading.current = () => {};
      try {
        permission?.removeEventListener("change", onPermission);
      } catch {
        // Disposal and generation guards also retire callbacks from a broken event API.
      }
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onForeground);
      stop(true);
    };
  }, []);

  useEffect(() => setActive.current(active), [active]);

  return { location: active ? location : undefined, requestHeadingPermission };
}
