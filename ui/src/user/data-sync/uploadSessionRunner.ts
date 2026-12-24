import { ApiError, api } from "../../common/api";
import {
  registerUpload,
  transferUpload,
  type UploadFileReceipt,
  type UploadSessionReceipt,
} from "./uploadTransfer";

export type UploadRow = {
  state: "pending" | "running" | "completed" | "failed" | "interrupted" | "waiting";
  fraction: number;
  failure?: string;
  admitted?: boolean;
};
export type UploadConnection = "online" | "offline" | "checking" | "ended";
export type UploadRegistration = "pending" | "failed" | "ready";
const transferFailureHelp = "Transfer failed | Upload again to retry";
const startupFailure = "Upload could not be started. Please try again.";
const invalidSession = "Invalid upload session. Select the files again to start a new upload.";
const expiredSession = "Upload session expired. Select the files again to start a new upload.";
const cancellationFailure = "Cancellation was not acknowledged. Please try again.";

export function startUploadSession(options: {
  files: readonly File[];
  requestId: string;
  csrf: string;
  row: (index: number, patch: Partial<UploadRow>) => void;
  started: (index: number) => void;
  connection: (state: UploadConnection) => void;
  error: (message: string) => void;
  settled: () => void;
  resumed?: () => void;
  canceling: (value: boolean) => void;
  canceled: () => void;
  registration?: (state: UploadRegistration) => void;
}) {
  let disposed = false,
    stopped = false,
    finished = false,
    paused = false,
    ended = false,
    provisionalExpiry = false;
  let session: UploadSessionReceipt | undefined;
  let registrationState: UploadRegistration = "pending";
  let registrationRetry: (() => void) | undefined;
  let cancellationAttempts = 0;
  let cancellationPending = false;
  let recovery: Promise<boolean> | undefined;
  let heartbeat: number | undefined,
    heartbeatPending = false;
  let networkEpoch = 0;
  let ttlMs = 0,
    serverDeadline = Infinity,
    acceptedActivity = 0;
  let expiryTimer: number | undefined;
  const possibleActivity = new Map<number, number>();
  const assumed = new Set<number>();
  const rowSnapshots = new Map<number, UploadRow>();
  const retryIds = new Map<number, string>();
  const resolved = new Set<number>();
  const lifetime = new AbortController();
  const active = new Map<number, AbortController>(),
    lastProgress = new Map<number, number>(),
    running = new Set<number>(),
    interrupted = new Set<number>();
  const row = (index: number, patch: Partial<UploadRow>) => {
    if (patch.state === "failed" && patch.failure !== "Transfer interrupted")
      patch = { ...patch, failure: transferFailureHelp };
    rowSnapshots.set(index, {
      state: "pending",
      fraction: 0,
      ...rowSnapshots.get(index),
      ...patch,
    });
    if (patch.state === "completed" || patch.state === "failed") {
      resolved.add(index);
      assumed.delete(index);
    }
    if (!disposed && !(provisionalExpiry && assumed.has(index))) options.row(index, patch);
  };
  const delay = (ms: number) =>
    new Promise<void>((resolve) => {
      if (disposed) return resolve();
      const done = () => {
        clearTimeout(timer);
        lifetime.signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      lifetime.signal.addEventListener("abort", done, { once: true });
    });
  const request = async <T>(path: string, mutation = false, body: object = {}): Promise<T> => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    lifetime.signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 10_000);
    try {
      return await api<T>(
        path,
        {
          ...(mutation ? { method: "POST", body: JSON.stringify(body) } : {}),
          signal: controller.signal,
        },
        mutation ? options.csrf : undefined,
      );
    } finally {
      clearTimeout(timer);
      lifetime.signal.removeEventListener("abort", abort);
    }
  };
  const watchAdmission = async (
    file: UploadFileReceipt,
    index: number,
    controller: AbortController,
  ) => {
    await delay(500);
    while (!disposed && !stopped && active.get(index) === controller && !interrupted.has(index)) {
      try {
        const receipt = await request<UploadFileReceipt>(
          `/api/uploads/${session!.id}/files/${file.id}`,
        );
        if (active.get(index) !== controller || interrupted.has(index) || disposed || stopped)
          return;
        if (["receiving", "accepted"].includes(receipt.transferState)) {
          row(index, { state: "running", admitted: true, failure: undefined });
          return;
        }
        if (
          receipt?.transferState === "pending" &&
          Date.now() - (lastProgress.get(index) ?? Date.now()) >= 30_000
        ) {
          // A healthy heartbeat cannot rescue a single PUT stuck before admission.
          controller.abort();
          return;
        }
      } catch {
        // Admission is advisory UI feedback; the transfer receipt remains authoritative.
      }
      await delay(2000);
    }
  };
  const markInterrupted = (index: number) => {
    if (ended || resolved.has(index)) return;
    interrupted.add(index);
    row(index, {
      state: "interrupted",
      failure: "Transfer interrupted | Waiting to reconnect",
    });
  };
  const pauseAdmissions = () => {
    if (disposed || stopped || finished || !session) return;
    if (!paused) networkEpoch += 1;
    paused = true;
    if (!provisionalExpiry) options.connection(navigator.onLine === false ? "offline" : "checking");
  };
  const pauseTransfers = () => {
    if (disposed || stopped || finished) return;
    pauseAdmissions();
    for (const index of active.keys()) markInterrupted(index);
    for (const controller of active.values()) controller.abort();
  };
  const end = (message: string) => {
    if (disposed || ended) return;
    ended = true;
    stopped = true;
    provisionalExpiry = false;
    if (heartbeat) clearInterval(heartbeat);
    if (expiryTimer) clearInterval(expiryTimer);
    for (const index of new Set([...running, ...interrupted, ...assumed])) {
      if (!resolved.has(index))
        row(index, {
          state: "failed",
          fraction: 0,
          admitted: false,
          failure: "Transfer interrupted",
        });
    }
    interrupted.clear();
    assumed.clear();
    for (const controller of active.values()) controller.abort();
    if (!disposed) {
      options.connection("ended");
      options.error(message);
      options.settled();
    }
  };
  const terminalError = (failure: unknown) =>
    failure instanceof ApiError && [401, 403, 404, 409].includes(failure.status);
  const checkSession = (receipt: UploadSessionReceipt) => {
    if (disposed || stopped) return false;
    const seconds = receipt.abandonedTTLSeconds;
    const remaining = Date.parse(receipt.expiresAt ?? "") - Date.parse(receipt.serverTime ?? "");
    if (seconds && Number.isFinite(seconds) && Number.isFinite(remaining)) {
      ttlMs = seconds * 1000;
      serverDeadline = Date.now() + remaining;
      acceptedActivity = 0;
      for (const index of possibleActivity.keys()) {
        if (!active.has(index) || active.get(index)!.signal.aborted) possibleActivity.delete(index);
      }
    }
    const live =
      ["receiving", "finished"].includes(receipt.state) &&
      (receipt.state === "finished" || !Number.isFinite(remaining) || remaining > 0);
    if (live && provisionalExpiry) {
      provisionalExpiry = false;
      paused = false;
      for (const index of assumed) {
        const saved = rowSnapshots.get(index);
        if (saved) options.row(index, saved);
      }
      assumed.clear();
      options.error("");
      options.resumed?.();
      options.connection("online");
    }
    for (const file of receipt.files) {
      const index = file.ordinal - 1;
      if (file.transferState === "accepted" && rowSnapshots.get(index)?.state !== "completed") {
        row(index, { state: "completed", fraction: 1, admitted: false, failure: undefined });
        interrupted.delete(index);
        active.get(index)?.abort();
      } else if (
        ["failed", "canceled"].includes(file.transferState) &&
        rowSnapshots.has(index) &&
        !resolved.has(index)
      ) {
        row(index, {
          state: "failed",
          fraction: 0,
          admitted: false,
          failure:
            file.transferState === "canceled"
              ? "Transfer interrupted"
              : file.failure || transferFailureHelp,
        });
      }
    }
    if (live) return true;
    end(receipt.state === "abandoned" || remaining <= 0 ? expiredSession : invalidSession);
    return false;
  };
  const estimateExpiry = () => {
    if (
      disposed ||
      stopped ||
      finished ||
      provisionalExpiry ||
      !session ||
      session.state === "finished" ||
      !ttlMs ||
      (!paused && navigator.onLine !== false)
    )
      return;
    const deadline = Math.max(
      serverDeadline,
      acceptedActivity ? acceptedActivity + ttlMs : -Infinity,
      ...Array.from(possibleActivity, ([index, time]) =>
        rowSnapshots.get(index)?.admitted ? time + ttlMs : -Infinity,
      ),
    );
    if (Date.now() < deadline) return;
    pauseTransfers();
    provisionalExpiry = true;
    for (const index of new Set([...running, ...interrupted])) {
      if (!resolved.has(index)) {
        assumed.add(index);
        options.row(index, {
          state: "failed",
          fraction: 0,
          admitted: false,
          failure: "Transfer interrupted",
        });
      }
    }
    options.connection("ended");
    options.error(expiredSession);
    options.settled();
  };
  const reconcileTerminal = async (failure: unknown) => {
    const wasProvisional = provisionalExpiry;
    let expiryProven =
      failure instanceof ApiError &&
      /^upload session expired(?:[.;]|$)/i.test(failure.problem.detail?.trim() ?? "");
    if (session) {
      try {
        const receipt = await request<UploadSessionReceipt>(`/api/uploads/${session.id}`);
        if (disposed || stopped) return false;
        const live = checkSession(receipt);
        session = receipt;
        if (live && (wasProvisional || receipt.state === "finished")) {
          paused = false;
          return true;
        }
        if (!live) return false;
        expiryProven = false;
      } catch {
        /* A terminal rejection can still be shown if the final receipt is unavailable. */
      }
    }
    end(expiryProven ? expiredSession : invalidSession);
    return false;
  };
  const connected = (): Promise<boolean> => {
    if (disposed || stopped) return Promise.resolve(false);
    if (navigator.onLine === false) pauseTransfers();
    if (!paused) return Promise.resolve(true);
    if (recovery) return recovery;
    recovery = (async () => {
      let failedProbes = 0;
      while (!disposed && !stopped) {
        if (navigator.onLine === false && !provisionalExpiry) {
          options.connection("offline");
          await delay(1000);
          continue;
        }
        if (!provisionalExpiry) options.connection("checking");
        try {
          const receipt = await request<UploadSessionReceipt>(
            `/api/uploads/${session!.id}/heartbeat`,
            true,
          );
          if (!checkSession(receipt) || stopped || disposed) return false;
          session = receipt;
          paused = false;
          options.connection("online");
          return true;
        } catch (failure) {
          if (terminalError(failure)) {
            return await reconcileTerminal(failure);
          }
          if (++failedProbes >= 2) {
            for (const [index, controller] of active) {
              if (Date.now() - (lastProgress.get(index) ?? Date.now()) >= 30_000) {
                markInterrupted(index);
                controller.abort();
              }
            }
          }
          await delay(2000);
        }
      }
      return false;
    })().finally(() => {
      recovery = undefined;
    });
    return recovery;
  };
  const recoverFile = async (receipt: UploadFileReceipt, index: number): Promise<boolean> => {
    markInterrupted(index);
    let reservationId: string | undefined;
    while (!disposed && !stopped) {
      if (!(await connected())) return false;
      try {
        const current = await request<UploadFileReceipt>(
          `/api/uploads/${session!.id}/files/${receipt.id}/${reservationId ? "retry" : "interruption"}`,
          true,
          reservationId ? { requestId: reservationId } : { allowRetry: true },
        );
        if (disposed || stopped) return false;
        if (current.transferState === "accepted") {
          row(index, { state: "completed", fraction: 1, failure: undefined });
          interrupted.delete(index);
          return false;
        }
        if (current.transferState === "pending") {
          if (reservationId) {
            retryIds.set(index, reservationId);
            interrupted.delete(index);
            row(index, { state: "running", fraction: 0, admitted: false, failure: undefined });
            return true;
          }
          if (current.retryAvailable) {
            reservationId = crypto.randomUUID().replaceAll("-", "").toUpperCase();
            continue;
          }
        }
        if (["failed", "canceled"].includes(current.transferState)) {
          row(index, {
            state: "failed",
            failure:
              current.transferState === "canceled"
                ? "Transfer interrupted"
                : current.failure || transferFailureHelp,
          });
          interrupted.delete(index);
          return false;
        }
        await delay(1000);
      } catch (failure) {
        if (disposed || stopped) return false;
        if (terminalError(failure)) {
          if (await reconcileTerminal(failure)) continue;
          return false;
        }
        if (navigator.onLine === false) pauseTransfers();
        else pauseAdmissions();
        await delay(2000);
      }
    }
    return false;
  };
  const registerOnce = () =>
    registerUpload(options.files, options.requestId, options.csrf, lifetime.signal);
  const registration = (state: UploadRegistration) => {
    registrationState = state;
    options.registration?.(state);
  };
  const manifest = (async () => {
    while (!disposed && !stopped) {
      registration("pending");
      for (let attempt = 0; attempt < 3 && !disposed && !stopped; attempt++) {
        if (navigator.onLine === false) break;
        if (disposed || stopped) break;
        try {
          const receipt = await registerOnce();
          if (disposed || stopped) break;
          if (
            !receipt ||
            typeof receipt.id !== "string" ||
            !receipt.id ||
            !Array.isArray(receipt.files) ||
            receipt.files.length !== options.files.length ||
            !Number.isInteger(receipt.maxConcurrentUploads) ||
            receipt.maxConcurrentUploads < 1 ||
            receipt.maxConcurrentUploads > 5
          )
            throw new Error("Invalid registration response");
          registration("ready");
          return receipt;
        } catch (failure) {
          if (failure instanceof ApiError && failure.status < 500) break;
          await delay(500);
        }
      }
      if (disposed || stopped) break;
      const retry = new Promise<void>((resolve) => {
        const done = () => {
          registrationRetry = undefined;
          lifetime.signal.removeEventListener("abort", done);
          resolve();
        };
        registrationRetry = done;
        lifetime.signal.addEventListener("abort", done, { once: true });
      });
      registration("failed");
      options.connection("ended");
      options.error(startupFailure);
      options.settled();
      await retry;
    }
    throw new DOMException("Registration stopped", "AbortError");
  })();
  const online = () => {
    if (session && !stopped && !finished) void connected();
  };
  window.addEventListener("offline", pauseTransfers);
  window.addEventListener("online", online);
  void (async () => {
    try {
      session = await manifest;
      if (disposed || stopped || !checkSession(session)) return;
      expiryTimer = window.setInterval(estimateExpiry, 1000);
      if (navigator.onLine === false) pauseTransfers();
      else options.connection("online");
      heartbeat = window.setInterval(() => {
        if (disposed || stopped || finished || paused || heartbeatPending) return;
        heartbeatPending = true;
        const epoch = networkEpoch;
        void request<UploadSessionReceipt>(`/api/uploads/${session!.id}/heartbeat`, true)
          .then((receipt) => {
            if (!disposed && !stopped) {
              checkSession(receipt);
              session = receipt;
            }
          })
          .catch(async (failure) => {
            if (disposed || stopped || epoch !== networkEpoch) return;
            if (terminalError(failure)) await reconcileTerminal(failure);
            else if (navigator.onLine === false) pauseTransfers();
            else if (!(failure instanceof ApiError)) pauseAdmissions();
          })
          .finally(() => {
            heartbeatPending = false;
          });
      }, 15000);
      for (const batch of new Set(session.files.map((file) => file.batchId))) {
        const inputs = session.files.filter((file) => file.batchId === batch);
        let cursor = 0;
        await Promise.all(
          Array.from(
            { length: Math.min(session.maxConcurrentUploads, inputs.length) },
            async () => {
              while (!disposed && !stopped && cursor < inputs.length) {
                if (!(await connected())) return;
                if (disposed || stopped || cursor >= inputs.length) return;
                const receipt = inputs[cursor++],
                  index = receipt.ordinal - 1;
                if (receipt.transferState === "accepted") {
                  row(index, { state: "completed", fraction: 1 });
                  continue;
                }
                running.add(index);
                options.started(index);
                row(index, { state: "running", fraction: 0, failure: undefined });
                try {
                  while (!disposed && !stopped) {
                    if (interrupted.has(index)) {
                      if (await recoverFile(receipt, index)) continue;
                      break;
                    }
                    if (!(await connected())) return;
                    const controller = new AbortController();
                    active.set(index, controller);
                    lastProgress.set(index, Date.now());
                    row(index, { admitted: false });
                    void watchAdmission(receipt, index, controller);
                    const epoch = networkEpoch;
                    let sentFraction = 0;
                    try {
                      await transferUpload(
                        session!.id,
                        receipt,
                        options.files[index],
                        options.csrf,
                        controller.signal,
                        (fraction) => {
                          if (fraction > sentFraction) {
                            lastProgress.set(index, Date.now());
                            possibleActivity.set(index, Date.now());
                            sentFraction = fraction;
                          }
                          row(index, {
                            fraction,
                          });
                        },
                        retryIds.get(index),
                      );
                      acceptedActivity = Math.max(
                        acceptedActivity,
                        possibleActivity.get(index) ?? 0,
                      );
                      possibleActivity.delete(index);
                      row(index, { state: "completed", fraction: 1, failure: undefined });
                      interrupted.delete(index);
                      break;
                    } catch (failure) {
                      if (disposed || stopped) return;
                      if (
                        failure instanceof ApiError &&
                        (failure.status === 429 ||
                          (failure.status === 409 &&
                            failure.problem.detail?.includes("earlier upload batch")))
                      ) {
                        interrupted.delete(index);
                        possibleActivity.delete(index);
                        active.delete(index);
                        lastProgress.delete(index);
                        row(index, {
                          state: "waiting",
                          fraction: 0,
                          admitted: false,
                          failure: failure.problem.detail || "Waiting for receiving capacity.",
                        });
                        await delay(1000);
                        continue;
                      }
                      if (epoch === networkEpoch && navigator.onLine === false) pauseTransfers();
                      if (await recoverFile(receipt, index)) continue;
                      break;
                    } finally {
                      active.delete(index);
                      lastProgress.delete(index);
                    }
                  }
                } finally {
                  running.delete(index);
                }
              }
            },
          ),
        );
        if (disposed || stopped) return;
      }
      finished = true;
      if (heartbeat) clearInterval(heartbeat);
      if (expiryTimer) clearInterval(expiryTimer);
      if (!disposed) {
        options.connection("online");
        options.settled();
      }
    } catch {
      if (!disposed && !stopped) end(invalidSession);
    }
  })();
  return {
    retryRegistration: () => {
      if (disposed || stopped || registrationState !== "failed" || !registrationRetry) return;
      const retry = registrationRetry;
      registration("pending");
      options.error("");
      options.connection("online");
      retry();
    },
    cancel: async () => {
      if (disposed || ended || cancellationPending || cancellationAttempts >= 2) return;
      cancellationPending = true;
      cancellationAttempts++;
      stopped = true;
      registrationRetry?.();
      for (const index of running) markInterrupted(index);
      for (const controller of active.values()) controller.abort();
      options.canceling(true);
      if (cancellationAttempts === 1) options.error("");
      try {
        if (!session) {
          if (!disposed) options.canceled();
          return;
        }
        const canceled = await request<UploadSessionReceipt>(
          `/api/uploads/${session.id}/cancellation`,
          true,
        );
        if (!["cancel-requested", "canceled", "abandoned"].includes(canceled.state))
          throw new Error("Cancellation was not acknowledged.");
        if (!disposed) options.canceled();
      } catch {
        if (!disposed) {
          options.canceling(false);
          if (cancellationAttempts >= 2) end(cancellationFailure);
          else options.error(cancellationFailure);
        }
      } finally {
        cancellationPending = false;
      }
    },
    dispose: () => {
      disposed = true;
      stopped = true;
      lifetime.abort();
      for (const controller of active.values()) controller.abort();
      if (heartbeat) clearInterval(heartbeat);
      if (expiryTimer) clearInterval(expiryTimer);
      window.removeEventListener("offline", pauseTransfers);
      window.removeEventListener("online", online);
    },
  };
}
