import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { UploadDialog } from "./UploadDialog";
import { ApiError } from "../../common/api";
import {
  recognizedUploadName,
  uploadBytes,
  type UploadFileReceipt,
  type UploadSessionReceipt,
} from "./uploadTransfer";

const { transfer } = vi.hoisted(() => ({ transfer: vi.fn() }));
vi.mock("./uploadTransfer", async (original) => ({
  ...(await original<typeof import("./uploadTransfer")>()),
  transferUpload: transfer,
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  transfer.mockReset();
  vi.useRealTimers();
});
const files = ["2026-12-17", "2026-12-16", "2026-12-15"].map(
  (day) => new File(["{}"], `HealthAutoExport-${day}.json`),
);
function session(): UploadSessionReceipt {
  return {
    id: "A".repeat(32),
    state: "receiving",
    maxConcurrentUploads: 2,
    files: files.map((file, i) => ({
      id: String(i + 1).repeat(32),
      batchId: "B".repeat(32),
      ordinal: i + 1,
      name: file.name,
      format: "health-auto-export-json",
      bytes: file.size,
      receivedBytes: 0,
      transferState: "pending",
      processingState: "pending",
    })),
  };
}
function response(value: unknown) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

test("recognizes exact filenames and real calendar dates, and formats binary transfer sizes", () => {
  expect(recognizedUploadName("HealthAutoExport-2024-02-29.json")).toBe(true);
  for (const name of [
    "HealthAutoExport-2025-02-29.json",
    "HealthAutoExport-0000-01-01.json",
    "HealthAutoExport-2026-12-17.JSON",
    "../HealthAutoExport-2026-12-17.json",
    "other.json",
  ])
    expect(recognizedUploadName(name)).toBe(false);
  expect(uploadBytes(1023)).toBe("1023 B");
  expect(uploadBytes(1024)).toBe("1 KiB");
  expect(uploadBytes(1048576)).toBe("1.0 MiB");
});

test("starts at most the captured concurrency and waits for durable receipts before Done", async () => {
  const receipt = session(),
    pending = receipt.files.map(() => deferred<UploadFileReceipt>());
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(response(receipt));
  transfer.mockImplementation((_id, file) => pending[file.ordinal - 1].promise);
  const close = vi.fn();
  render(<UploadDialog files={files} csrfToken="csrf" onClose={close} />);
  await waitFor(() => expect(transfer).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("dialog", { name: "Upload workout data" })).toBeInTheDocument();
  expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
    "File",
    "Name",
    "Size",
    "Format",
  ]);
  expect(screen.queryByRole("img", { name: "Waiting" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
  await userEvent.keyboard("{Escape}");
  expect(close).not.toHaveBeenCalled();
  await act(async () =>
    pending[0].resolve({ ...receipt.files[0], transferState: "accepted", receivedBytes: 2 }),
  );
  await waitFor(() => expect(transfer).toHaveBeenCalledTimes(3));
  expect(screen.getByRole("status")).toHaveTextContent("1 of 3 files transferred");
  expect(screen.getByRole("img", { name: "Transferred" }).querySelector("path")).toHaveAttribute(
    "stroke",
    "#fff",
  );
  await act(async () => {
    pending[1].resolve({ ...receipt.files[1], transferState: "accepted", receivedBytes: 2 });
    pending[2].resolve({ ...receipt.files[2], transferState: "accepted", receivedBytes: 2 });
  });
  await userEvent.click(await screen.findByRole("button", { name: "Done" }));
  expect(close).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][1]?.headers).toBeInstanceOf(Headers);
});

test("Cancel aborts scheduling but dismisses only after server acknowledgement", async () => {
  const receipt = session(),
    canceled = deferred<Response>();
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((path) =>
      String(path).endsWith("/cancellation")
        ? canceled.promise
        : Promise.resolve(response(receipt)),
    );
  transfer.mockImplementation(() => new Promise(() => {}));
  const close = vi.fn();
  render(<UploadDialog files={files} csrfToken="csrf" onClose={close} />);
  await waitFor(() => expect(transfer).toHaveBeenCalledTimes(2));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("button", { name: "Canceling..." })).toBeDisabled();
  expect(close).not.toHaveBeenCalled();
  await act(async () => canceled.resolve(response({ ...receipt, state: "canceled" })));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(transfer).toHaveBeenCalledTimes(2);
  const init = fetch.mock.calls.find(([path]) => String(path).endsWith("/cancellation"))![1]!;
  expect((init.headers as Headers).get("X-CSRF-Token")).toBe("csrf");
});

test("a rejected cancellation keeps the dialog open and allows retry", async () => {
  const receipt = session();
  vi.spyOn(globalThis, "fetch").mockImplementation((path) =>
    Promise.resolve(
      String(path).endsWith("/cancellation")
        ? new Response("{}", { status: 503 })
        : response(receipt),
    ),
  );
  transfer.mockImplementation(() => new Promise(() => {}));
  const close = vi.fn();
  render(<UploadDialog files={files} csrfToken="csrf" onClose={close} />);
  await waitFor(() => expect(transfer).toHaveBeenCalledTimes(2));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Cancellation was not acknowledged. Please try again.",
  );
  expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
  expect(close).not.toHaveBeenCalled();
});

test("malformed registration responses remain retryable without sending file data", async () => {
  vi.useFakeTimers();
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    response({ detail: "invalid upload manifest" }),
  );
  render(<UploadDialog files={files} csrfToken="csrf" onClose={vi.fn()} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1600);
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Upload could not be started. Please try again.",
  );
  expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveClass("danger-button");
  expect(transfer).not.toHaveBeenCalled();
});

test("losing connectivity during registration does not show transfer-pause feedback", async () => {
  vi.useFakeTimers();
  let online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  const pending = deferred<Response>();
  vi.spyOn(globalThis, "fetch").mockImplementation(() => pending.promise);
  render(<UploadDialog files={files} csrfToken="csrf" onClose={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveClass("danger-button");
  online = false;
  act(() => window.dispatchEvent(new Event("offline")));
  expect(screen.queryByText(/Network connection lost/)).not.toBeInTheDocument();
  await act(async () => {
    pending.resolve(new Response("{}", { status: 503 }));
    await vi.advanceTimersByTimeAsync(600);
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Upload could not be started. Please try again.",
  );
  expect(transfer).not.toHaveBeenCalled();
});

test("starting while offline offers registration Retry and dismissible normal Cancel, not paused transfers", async () => {
  vi.useFakeTimers();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Offline"));
  const close = vi.fn();
  render(<UploadDialog files={files} csrfToken="csrf" onClose={close} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Upload could not be started. Please try again.",
  );
  expect(screen.getByRole("alert")).toHaveClass("sync-feedback");
  expect(screen.queryByText(/Network connection lost/)).not.toBeInTheDocument();
  expect(
    document.querySelectorAll(
      ".upload-file-row .upload-state-icon--interrupted,.upload-file-row .upload-state-icon--running",
    ),
  ).toHaveLength(0);
  expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveClass("danger-button");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Upload could not be started. Please try again.",
  );
  expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(close).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
  expect(transfer).not.toHaveBeenCalled();
});

test.each([false, true])(
  "red Cancel has only one retry and preserves its framed notice (%s)",
  async (acknowledged) => {
    const receipt = session(),
      retry = deferred<Response>();
    let attempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (path) =>
      String(path).endsWith("/cancellation")
        ? ++attempts === 1
          ? new Response("{}", { status: 503 })
          : retry.promise
        : response(receipt),
    );
    transfer.mockImplementation(() => new Promise(() => {}));
    const close = vi.fn();
    render(<UploadDialog files={files} csrfToken="csrf" onClose={close} />);
    await waitFor(() => expect(transfer).toHaveBeenCalledTimes(2));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Cancellation was not acknowledged. Please try again.",
    );
    expect(screen.getByRole("alert")).toHaveClass("sync-feedback");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Cancellation was not acknowledged. Please try again.",
    );
    expect(screen.getByRole("button", { name: "Canceling..." })).toBeDisabled();
    await act(async () => {
      retry.resolve(
        acknowledged
          ? response({ ...receipt, state: "canceled" })
          : new Response("{}", { status: 503 }),
      );
    });
    expect(attempts).toBe(2);
    if (acknowledged) expect(close).toHaveBeenCalledOnce();
    else {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Cancellation was not acknowledged. Please try again.",
      );
      expect(screen.getByRole("alert")).toHaveClass("sync-feedback", "upload-terminal-error");
      expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(close).toHaveBeenCalledOnce();
      expect(attempts).toBe(2);
    }
  },
);

test("registration failures offer Cancel/Retry, preserve idempotency and hide technical server details", async () => {
  vi.useFakeTimers();
  let registrations = 0;
  const receipt = session(),
    ready = deferred<Response>();
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    if (String(path) === "/api/uploads") {
      registrations++;
      if (registrations <= 2)
        return new Response(
          JSON.stringify({
            detail:
              registrations === 1
                ? "invalid upload manifest"
                : "requestId already belongs to a different upload manifest",
          }),
          { status: 400, headers: { "Content-Type": "application/problem+json" } },
        );
      return ready.promise;
    }
    return response(receipt);
  });
  transfer.mockImplementation(() => new Promise(() => {}));
  const close = vi.fn();
  render(<UploadDialog files={files} csrfToken="csrf" onClose={close} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Upload could not be started. Please try again.",
  );
  expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveClass("danger-button");
  expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  expect(transfer).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(registrations).toBe(2);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Upload could not be started. Please try again.",
  );
  expect(screen.queryByText(/invalid upload manifest|requestId already/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(registrations).toBe(3);
  expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveClass("danger-button");
  await act(async () => {
    ready.resolve(response(receipt));
  });
  expect(transfer).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveClass("danger-button");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  const bodies = fetch.mock.calls
    .filter(([path]) => String(path) === "/api/uploads")
    .map(([, init]) => init?.body);
  expect(bodies).toHaveLength(3);
  expect(new Set(bodies).size).toBe(1);
  expect(close).not.toHaveBeenCalled();
});

test.each([false, true])(
  "Cancel dismisses an unstarted registration without another request (%s)",
  async (cancelWhileRetrying) => {
    vi.useFakeTimers();
    const late = deferred<Response>();
    let registrations = 0;
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () =>
        ++registrations === 1 ? new Response("{}", { status: 400 }) : late.promise,
      );
    const close = vi.fn();
    const view = render(<UploadDialog files={files} csrfToken="csrf" onClose={close} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    if (cancelWhileRetrying) {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
    }
    const count = fetch.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(close).toHaveBeenCalledOnce();
    await act(async () => {
      late.resolve(response(session()));
      await vi.advanceTimersByTimeAsync(30000);
    });
    expect(fetch).toHaveBeenCalledTimes(count);
    expect(transfer).not.toHaveBeenCalled();
    view.unmount();
  },
);

test.each([
  {
    status: 401,
    detail: "invalid upload manifest",
    proof: "missing",
    expected: "Invalid upload session.",
  },
  {
    status: 403,
    detail: "requestId already belongs to a different upload manifest",
    proof: "missing",
    expected: "Invalid upload session.",
  },
  {
    status: 404,
    detail: "session unavailable",
    proof: "missing",
    expected: "Invalid upload session.",
  },
  {
    status: 409,
    detail: "file transfer attempt is fenced",
    proof: "missing",
    expected: "Invalid upload session.",
  },
  {
    status: 409,
    detail: "upload session expired or stopped; select the files again",
    proof: "missing",
    expected: "Invalid upload session.",
  },
  {
    status: 409,
    detail: "request rejected",
    proof: "receiving",
    expected: "Invalid upload session.",
  },
  {
    status: 409,
    detail: "upload session expired; select the files again",
    proof: "missing",
    expected: "Upload session expired.",
  },
  {
    status: 409,
    detail: "request rejected",
    proof: "abandoned",
    expected: "Upload session expired.",
  },
  {
    status: 409,
    detail: "request rejected",
    proof: "canceled",
    expected: "Invalid upload session.",
  },
])(
  "terminal rejection uses evidence instead of status alone ($status, $proof)",
  async (fixture) => {
    vi.useFakeTimers();
    const receipt = session();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (path, init) => {
      if (String(path).endsWith("/heartbeat"))
        return new Response(JSON.stringify({ detail: fixture.detail }), {
          status: fixture.status,
          headers: { "Content-Type": "application/problem+json" },
        });
      if (String(path).endsWith(receipt.id) && !init?.method)
        return fixture.proof === "missing"
          ? new Response("{}", { status: 503 })
          : response({ ...receipt, state: fixture.proof });
      return response(receipt);
    });
    transfer.mockImplementation(() => new Promise(() => {}));
    render(<UploadDialog files={files} csrfToken="csrf" onClose={vi.fn()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15100);
    });
    expect(screen.getByRole("alert")).toHaveTextContent(fixture.expected);
    expect(
      screen.queryByText(/invalid upload manifest|requestId already|attempt is fenced/),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  },
);

test.each([
  { acceptedDuringLoss: false, outageMs: 120_000 },
  { acceptedDuringLoss: true, outageMs: 120_000 },
  { acceptedDuringLoss: false, outageMs: 600_000 },
  { acceptedDuringLoss: true, outageMs: 600_000 },
])(
  "an outage ($outageMs ms, accepted receipt $acceptedDuringLoss) pauses, reconciles and continues remaining files",
  async ({ acceptedDuringLoss, outageMs }) => {
    vi.useFakeTimers();
    let online = true;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    const selected = Array.from(
      { length: 6 },
      (_, i) =>
        new File(["{}"], `HealthAutoExport-2026-12-${String(17 - i).padStart(2, "0")}.json`),
    );
    const receipt = {
      ...session(),
      files: selected.map((file, i) => ({
        ...session().files[0],
        id: String(i + 1).repeat(32),
        ordinal: i + 1,
        name: file.name,
      })),
    };
    const retried = new Set<number>();
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
      if (!online) throw new TypeError("Network unavailable");
      const url = String(path);
      if (url.endsWith("/interruption")) {
        const item = receipt.files.find((file) => url.includes(file.id))!;
        item.transferState = acceptedDuringLoss && item.ordinal === 2 ? "accepted" : "pending";
        return response({ ...item, retryAvailable: true });
      }
      if (url.endsWith("/retry")) {
        const item = receipt.files.find((file) => url.includes(file.id))!;
        retried.add(item.ordinal);
        return response({ ...item, transferState: "pending", retryAvailable: false });
      }
      return response(receipt);
    });
    transfer.mockImplementation((_id, file, _body, _csrf, signal: AbortSignal) => {
      if ((file.ordinal === 2 || file.ordinal === 3) && !retried.has(file.ordinal))
        return new Promise((_resolve, reject) =>
          signal.addEventListener(
            "abort",
            () => reject(new DOMException("Interrupted", "AbortError")),
            { once: true },
          ),
        );
      const item = receipt.files[file.ordinal - 1];
      item.transferState = "accepted";
      return Promise.resolve({ ...item, receivedBytes: 2 });
    });
    render(<UploadDialog files={selected} csrfToken="csrf" onClose={vi.fn()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(transfer).toHaveBeenCalledTimes(3);
    online = false;
    act(() => window.dispatchEvent(new Event("offline")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(outageMs);
    });
    expect(screen.getByText(/Uploads are paused/)).toBeVisible();
    expect(screen.queryByRole("img", { name: "Transferring" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: "Interrupted" }).length).toBeGreaterThanOrEqual(2);
    expect(transfer).toHaveBeenCalledTimes(3);
    online = true;
    act(() => window.dispatchEvent(new Event("online")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(transfer).toHaveBeenCalledTimes(acceptedDuringLoss ? 7 : 8);
    expect(transfer.mock.calls.filter(([, file]) => file.ordinal === 2)).toHaveLength(
      acceptedDuringLoss ? 1 : 2,
    );
    expect(transfer.mock.calls.filter(([, file]) => file.ordinal === 3)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("6 of 6 files transferred");
    expect(screen.queryByRole("img", { name: "Transferring" })).not.toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith("/interruption"))).toBe(true);
  },
);

test("reconnection keeps one stable outage notice, then reconciles files without an internal checking notice", async () => {
  let online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  vi.useFakeTimers();
  const receipt = session(),
    probe = deferred<Response>(),
    reconcile = deferred<void>();
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    const url = String(path);
    if (!online) throw new TypeError("Offline");
    if (url.endsWith("/heartbeat")) return probe.promise;
    if (url.endsWith("/interruption")) {
      await reconcile.promise;
      return response({
        ...receipt.files.find((file) => url.includes(file.id))!,
        transferState: "accepted",
      });
    }
    return response(receipt);
  });
  transfer.mockImplementation((_id, file, _body, _csrf, signal) =>
    file.ordinal === 1
      ? Promise.resolve({ ...file, transferState: "accepted" })
      : new Promise((_resolve, reject) =>
          signal.addEventListener(
            "abort",
            () => reject(new DOMException("Offline", "AbortError")),
            { once: true },
          ),
        ),
  );
  render(<UploadDialog files={files} csrfToken="csrf" onClose={vi.fn()} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  online = false;
  act(() => window.dispatchEvent(new Event("offline")));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  const notice = screen.getByText(
    "Network connection lost. Uploads are paused while the app tries to reconnect...",
  );
  expect(notice).toBeVisible();
  expect(
    document.querySelectorAll('[data-upload-row="1"] .upload-file-ordinal [tabindex="0"]'),
  ).toHaveLength(1);
  online = true;
  act(() => window.dispatchEvent(new Event("online")));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(fetch.mock.calls.some(([path]) => String(path).endsWith("/heartbeat"))).toBe(true);
  expect(notice).toHaveTextContent(
    "Network connection lost. Uploads are paused while the app tries to reconnect...",
  );
  expect(document.querySelectorAll(".upload-dialog-body > .sync-feedback")).toHaveLength(1);
  expect(screen.queryByText(/Checking the connection/)).not.toBeInTheDocument();
  await act(async () => {
    probe.resolve(response(receipt));
  });
  expect(document.querySelectorAll(".upload-dialog-body > .sync-feedback")).toHaveLength(0);
  expect(screen.queryByText(/Checking the connection/)).not.toBeInTheDocument();
  await act(async () => {
    reconcile.resolve(undefined);
  });
  expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
  expect(screen.getByRole("status")).toHaveTextContent("3 of 3 files transferred");
});

test("without reported timing, an expired session ends after reconnection without restarting queued files", async () => {
  vi.useFakeTimers();
  let online = true,
    expired = false;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    if (!online) throw new TypeError("Offline");
    if (expired && String(path).endsWith("/heartbeat"))
      return new Response(JSON.stringify({ detail: "Upload session expired" }), {
        status: 409,
        headers: { "Content-Type": "application/problem+json" },
      });
    if (expired && String(path).endsWith(session().id))
      return response({ ...session(), state: "abandoned" });
    return response(session());
  });
  transfer.mockImplementation(
    (_id, _file, _body, _csrf, signal: AbortSignal) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Interrupted", "AbortError")),
          { once: true },
        ),
      ),
  );
  render(<UploadDialog files={files} csrfToken="csrf" onClose={vi.fn()} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  online = false;
  act(() => window.dispatchEvent(new Event("offline")));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(31 * 60_000);
  });
  online = true;
  expired = true;
  act(() => window.dispatchEvent(new Event("online")));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Upload session expired. Select the files again to start a new upload.",
  );
  expect(screen.getByRole("alert")).toHaveClass("sync-feedback", "upload-terminal-error");
  expect(screen.getAllByRole("img", { name: "Failed" })).toHaveLength(3);
  expect(screen.queryByRole("img", { name: "Interrupted" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Done" })).toBeVisible();
  expect(screen.queryByRole("img", { name: "Transferring" })).not.toBeInTheDocument();
  expect(transfer).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
});

test.each(["dismiss", "receiving", "abandoned"] as const)(
  "offline expiry uses reported TTL and reconciles assumed rows (%s)",
  async (outcome) => {
    vi.useFakeTimers();
    let online = true,
      reconnected = false;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    const serverNow = Date.now() + 2 * 60 * 60_000;
    const receipt: UploadSessionReceipt = {
      ...session(),
      abandonedTTLSeconds: 3,
      serverTime: new Date(serverNow).toISOString(),
      expiresAt: new Date(serverNow + 3000).toISOString(),
    };
    const finalTransfer = deferred<UploadFileReceipt>();
    const attempts = new Map<number, number>();
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
      if (!online) throw new TypeError("Offline");
      const url = String(path);
      if (reconnected && outcome === "abandoned" && url.endsWith("/heartbeat"))
        return new Response(JSON.stringify({ detail: "Upload session expired" }), {
          status: 409,
          headers: { "Content-Type": "application/problem+json" },
        });
      if (url.endsWith("/interruption")) {
        const file = receipt.files.find((file) => url.includes(file.id))!;
        return response({ ...file, retryAvailable: file.transferState === "pending" });
      }
      if (url.endsWith("/retry")) return response({ ...receipt.files[2], retryAvailable: false });
      if (url.includes("/files/"))
        return response(receipt.files.find((file) => url.endsWith(file.id)));
      return response(receipt);
    });
    transfer.mockImplementation((_id, file, _body, _csrf, signal, progress) => {
      const attempt = (attempts.get(file.ordinal) ?? 0) + 1;
      attempts.set(file.ordinal, attempt);
      if (file.ordinal === 1) return Promise.resolve({ ...file, transferState: "accepted" });
      if (file.ordinal === 3 && attempt === 2) return finalTransfer.promise;
      progress(0.4);
      return new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(new DOMException("Offline", "AbortError")), {
          once: true,
        }),
      );
    });
    const close = vi.fn();
    const view = render(<UploadDialog files={files} csrfToken="csrf" onClose={close} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    online = false;
    act(() => window.dispatchEvent(new Event("offline")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1900);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Upload session expired. Select the files again to start a new upload.",
    );
    expect(screen.getByRole("alert")).toHaveClass("upload-terminal-error");
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
    expect(document.querySelectorAll(".upload-file-row .upload-state-icon--failed")).toHaveLength(
      2,
    );
    expect(screen.queryByText(/Network connection lost/)).not.toBeInTheDocument();
    const calls = fetch.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(fetch.mock.calls.length).toBeGreaterThan(calls);
    if (outcome === "dismiss") {
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(close).toHaveBeenCalledOnce();
      view.unmount();
      const stopped = fetch.mock.calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(fetch).toHaveBeenCalledTimes(stopped);
      return;
    }
    receipt.serverTime = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    receipt.abandonedTTLSeconds = outcome === "receiving" ? 30 : 3;
    receipt.expiresAt = new Date(
      Date.now() + 2 * 60 * 60_000 + (outcome === "receiving" ? 30_000 : -1000),
    ).toISOString();
    receipt.state = outcome;
    receipt.files[0].transferState = "accepted";
    receipt.files[1].transferState = "accepted";
    receipt.files[2].transferState = outcome === "abandoned" ? "canceled" : "pending";
    if (outcome === "abandoned")
      receipt.files[2].failure = "The file transfer was interrupted by a lost connection.";
    reconnected = true;
    online = true;
    act(() => window.dispatchEvent(new Event("online")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(
      document.querySelectorAll(".upload-file-row .upload-state-icon--completed"),
    ).toHaveLength(2);
    expect(attempts.get(2)).toBe(1);
    if (outcome === "receiving") {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
      expect(attempts.get(3)).toBe(2);
      await act(async () => {
        finalTransfer.resolve({ ...receipt.files[2], transferState: "accepted" });
      });
      expect(screen.getByRole("status")).toHaveTextContent("3 of 3 files transferred");
    } else {
      expect(screen.getByRole("alert")).toHaveTextContent("Upload session expired.");
      expect(document.querySelectorAll(".upload-file-row .upload-state-icon--failed")).toHaveLength(
        1,
      );
      expect(
        document.querySelector('[data-upload-row="2"] .upload-file-status-help')!,
      ).toHaveAccessibleDescription("Transfer interrupted");
      const stopped = fetch.mock.calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(fetch).toHaveBeenCalledTimes(stopped);
    }
  },
);

test("known capacity rejections do not push the offline expiry estimate forward", async () => {
  vi.useFakeTimers();
  let online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  const now = Date.now();
  const receipt = {
    ...session(),
    abandonedTTLSeconds: 3,
    serverTime: new Date(now).toISOString(),
    expiresAt: new Date(now + 3000).toISOString(),
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    if (!online) throw new TypeError("Offline");
    return response(String(path).includes("/files/") ? receipt.files[2] : receipt);
  });
  transfer.mockImplementation((_id, file, _body, _csrf, signal, progress) => {
    if (file.ordinal === 1) return Promise.resolve({ ...file, transferState: "accepted" });
    if (file.ordinal === 2) {
      progress(1);
      return Promise.reject(new ApiError(429, { detail: "scratch storage busy" }));
    }
    return new Promise((_resolve, reject) =>
      signal.addEventListener("abort", () => reject(new DOMException("Offline", "AbortError")), {
        once: true,
      }),
    );
  });
  render(<UploadDialog files={files} csrfToken="csrf" onClose={vi.fn()} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2900);
  });
  online = false;
  act(() => window.dispatchEvent(new Event("offline")));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1200);
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Upload session expired.");
  expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
});

test.each([false, true])(
  "an isolated transfer gets only one retry without aborting healthy peers (%s)",
  async (retryFails) => {
    vi.useFakeTimers();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const selected = Array.from(
      { length: 6 },
      (_, i) =>
        new File(["{}"], `HealthAutoExport-2026-12-${String(17 - i).padStart(2, "0")}.json`),
    );
    const receipt = {
      ...session(),
      maxConcurrentUploads: 5,
      files: selected.map((file, i) => ({
        ...session().files[0],
        id: String(i + 1).repeat(32),
        ordinal: i + 1,
        name: file.name,
      })),
    };
    let reserved = false;
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
      if (String(path).endsWith("/retry")) {
        reserved = true;
        return response({ ...receipt.files[0], transferState: "pending", retryAvailable: false });
      }
      if (String(path).endsWith("/interruption"))
        return response({
          ...receipt.files[0],
          transferState: reserved ? "failed" : "pending",
          retryAvailable: !reserved,
          failure: reserved
            ? "The file could not be transferred. Upload it again to retry."
            : undefined,
        });
      return response(receipt);
    });
    const release = new Map<number, () => void>(),
      aborted: number[] = [];
    transfer.mockImplementation((_id, file, _body, _csrf, signal: AbortSignal) => {
      if (file.ordinal === 1 && (!reserved || retryFails))
        return Promise.reject(new TypeError("One request transport reset"));
      if (file.ordinal === 1) return Promise.resolve({ ...file, transferState: "accepted" });
      return new Promise((resolve, reject) => {
        release.set(file.ordinal, () =>
          resolve({ ...file, transferState: "accepted", receivedBytes: 2 }),
        );
        signal.addEventListener(
          "abort",
          () => {
            aborted.push(file.ordinal);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      });
    });
    render(<UploadDialog files={selected} csrfToken="csrf" onClose={vi.fn()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(aborted).toEqual([]);
    expect(
      fetch.mock.calls.filter(([path]) => String(path).endsWith("/interruption")),
    ).toHaveLength(retryFails ? 2 : 1);
    expect(fetch.mock.calls.filter(([path]) => String(path).endsWith("/heartbeat"))).toHaveLength(
      0,
    );
    await act(async () => {
      for (const complete of release.values()) complete();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      `${retryFails ? 5 : 6} of 6 files transferred`,
    );
    expect(transfer.mock.calls.filter(([, file]) => file.ordinal === 1)).toHaveLength(2);
    expect(
      transfer.mock.calls.find(([, file, , , , , retryId]) => file.ordinal === 1 && retryId)?.[6],
    ).toMatch(/^[0-9A-F]{32}$/);
    expect(aborted).toEqual([]);
    if (retryFails)
      expect(
        document.querySelector('[data-upload-row="0"] .upload-file-status-help'),
      ).toHaveAccessibleDescription("Transfer failed | Upload again to retry");
  },
);

test.each([
  "The file could not be transferred. Upload it again to retry.",
  "The file transfer was interrupted by a lost connection. Upload it again to retry.",
  "Connection was lost during file transfer. Upload it again to retry.",
  "File could not be transferred | Upload again to retry",
  "invalid upload manifest",
  "requestId already belongs to a different upload manifest",
  undefined,
])("generic upload failures share user-facing help (%s)", async (failure) => {
  vi.useFakeTimers();
  const receipt = { ...session(), files: [session().files[0]] };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) =>
    String(path).endsWith("/interruption")
      ? response({ ...receipt.files[0], transferState: "failed", failure })
      : response(receipt),
  );
  transfer.mockRejectedValue(new Error("Interrupted transfer"));
  render(<UploadDialog files={[files[0]]} csrfToken="csrf" onClose={vi.fn()} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
  expect(
    document.querySelector('[data-upload-row="0"] .upload-file-status-help'),
  ).toHaveAccessibleDescription("Transfer failed | Upload again to retry");
});

test("terminal expiry fails interrupted and capacity-waiting rows without changing accepted, failed or unstarted rows", async () => {
  vi.useFakeTimers();
  let online = true,
    expired = false;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  const selected = Array.from(
    { length: 7 },
    (_, i) => new File(["{}"], `HealthAutoExport-2026-12-${String(17 - i).padStart(2, "0")}.json`),
  );
  const receipt = {
    ...session(),
    maxConcurrentUploads: 3,
    files: selected.map((file, i) => ({
      ...session().files[0],
      id: String(i + 1).repeat(32),
      ordinal: i + 1,
      name: file.name,
    })),
  };
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    if (!online) throw new TypeError("Offline");
    if (expired && String(path).endsWith("/heartbeat"))
      return new Response(JSON.stringify({ detail: "Upload session expired" }), {
        status: 409,
        headers: { "Content-Type": "application/problem+json" },
      });
    if (expired && String(path).endsWith(receipt.id))
      return response({ ...receipt, state: "abandoned" });
    if (String(path).endsWith("/interruption"))
      return response({
        ...receipt.files[1],
        transferState: "failed",
        failure: "Original file failure",
      });
    return response(receipt);
  });
  transfer.mockImplementation((_id, file, _body, _csrf, signal: AbortSignal) => {
    if (file.ordinal === 1) return Promise.resolve({ ...file, transferState: "accepted" });
    if (file.ordinal === 2) return Promise.reject(new Error("One file failed"));
    if (file.ordinal === 4)
      return Promise.reject(new ApiError(429, { detail: "scratch storage is busy" }));
    return new Promise((_resolve, reject) =>
      signal.addEventListener(
        "abort",
        () => reject(new DOMException("Interrupted", "AbortError")),
        { once: true },
      ),
    );
  });
  render(<UploadDialog files={selected} csrfToken="csrf" onClose={vi.fn()} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(
    document.querySelector('[data-upload-row="3"] .upload-state-icon--waiting'),
  ).toBeInTheDocument();
  online = false;
  act(() => window.dispatchEvent(new Event("offline")));
  expect(
    screen.getByText(
      "Network connection lost. Uploads are paused while the app tries to reconnect...",
    ),
  ).toBeVisible();
  const pausedHelp = document.querySelector('[data-upload-row="2"] .upload-file-status-help')!;
  expect(pausedHelp).toHaveAccessibleDescription("Transfer interrupted | Waiting to reconnect");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(31 * 60_000);
  });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  online = true;
  expired = true;
  act(() => window.dispatchEvent(new Event("online")));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Upload session expired. Select the files again to start a new upload.",
  );
  expect(screen.getByRole("alert")).toHaveClass("sync-feedback", "upload-terminal-error");
  expect(
    document.querySelector('[data-upload-row="0"] .upload-state-icon--completed'),
  ).toBeInTheDocument();
  for (const i of [1, 2, 3, 4])
    expect(
      document.querySelector(`[data-upload-row="${i}"] .upload-state-icon--failed`),
    ).toBeInTheDocument();
  for (const i of [5, 6])
    expect(document.querySelector(`[data-upload-row="${i}"] .upload-state-icon`)).toHaveAttribute(
      "class",
      "upload-state-icon",
    );
  expect(
    document.querySelectorAll(
      ".upload-state-icon--interrupted,.upload-state-icon--waiting,.upload-state-icon--running,.upload-file-bar",
    ),
  ).toHaveLength(0);
  expect(pausedHelp).toHaveAccessibleDescription("Transfer interrupted");
  expect(
    document.querySelector('[data-upload-row="1"] .upload-file-status-help')!,
  ).toHaveAccessibleDescription("Transfer failed | Upload again to retry");
  const calls = fetch.mock.calls.length;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(fetch).toHaveBeenCalledTimes(calls);
  expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
});

test.each([false, true])(
  "capacity backpressure is a wait rather than a failed or interrupted transfer (%s)",
  async (outage) => {
    vi.useFakeTimers();
    let online = true,
      attempts = 0;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      if (!online) throw new TypeError("Offline");
      return response(session());
    });
    transfer.mockImplementation((_id, file) => {
      if (file.ordinal === 1 && attempts++ === 0)
        return Promise.reject(
          new ApiError(429, {
            detail: "scratch storage is busy; waiting for processing to free space",
          }),
        );
      return Promise.resolve({ ...file, transferState: "accepted", receivedBytes: 2 });
    });
    render(<UploadDialog files={files} csrfToken="csrf" onClose={vi.fn()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(
      screen.getByText(
        "Waiting for temporary processing storage to become available on the server...",
      ),
    ).toBeVisible();
    expect(
      document.querySelector('[data-upload-row="0"] .upload-file-bar'),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: "Waiting for capacity" }).length).toBeGreaterThan(0);
    if (outage) {
      online = false;
      act(() => window.dispatchEvent(new Event("offline")));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000);
      });
      online = true;
      act(() => window.dispatchEvent(new Event("online")));
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("3 of 3 files transferred");
    expect(
      fetch.mock.calls.filter(([path]) => String(path).endsWith("/interruption")),
    ).toHaveLength(0);
  },
);

test("a receipt-check error pauses admission without aborting a healthy peer or failing its 429 slot", async () => {
  vi.useFakeTimers();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  let checks = 0,
    secondAttempts = 0;
  let rejectSecond!: (error: unknown) => void;
  const aborted: number[] = [];
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    if (String(path).endsWith("/interruption")) {
      if (checks++ === 0) throw new TypeError("One receipt check failed");
      return response({ ...session().files[0], transferState: "failed" });
    }
    return response(session());
  });
  transfer.mockImplementation((_id, file, _body, _csrf, signal: AbortSignal) => {
    if (file.ordinal === 1) return Promise.reject(new TypeError("Single transfer error"));
    if (file.ordinal === 2 && secondAttempts++ === 0)
      return new Promise((_resolve, reject) => {
        rejectSecond = reject;
        signal.addEventListener(
          "abort",
          () => {
            aborted.push(file.ordinal);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      });
    return Promise.resolve({ ...file, transferState: "accepted", receivedBytes: 2 });
  });
  render(<UploadDialog files={files} csrfToken="csrf" onClose={vi.fn()} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(aborted).toEqual([]);
  await act(async () => {
    rejectSecond(new ApiError(429, { detail: "scratch storage is busy" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(aborted).toEqual([]);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4000);
  });
  expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
  expect(screen.getByRole("status")).toHaveTextContent("2 of 3 files transferred");
  expect(aborted).toEqual([]);
  expect(
    fetch.mock.calls.filter(
      ([path]) =>
        String(path).includes("/interruption") && !String(path).includes(session().files[0].id),
    ),
  ).toHaveLength(0);
});

test("a lost retry-reservation response reuses its ID without another transfer or retry announcement", async () => {
  vi.useFakeTimers();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const receipt = { ...session(), files: [session().files[0]] };
  let reservations = 0;
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    if (String(path).endsWith("/interruption"))
      return response({ ...receipt.files[0], retryAvailable: true });
    if (String(path).endsWith("/retry")) {
      if (++reservations === 1) throw new TypeError("Reservation acknowledgement lost");
      return response(receipt.files[0]);
    }
    return response(receipt);
  });
  transfer
    .mockRejectedValueOnce(new TypeError("Single transfer error"))
    .mockResolvedValueOnce({ ...receipt.files[0], transferState: "accepted" });
  render(<UploadDialog files={[files[0]]} csrfToken="csrf" onClose={vi.fn()} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4000);
  });
  expect(screen.getByRole("status")).toHaveTextContent("1 of 1 files transferred");
  const retries = fetch.mock.calls.filter(([path]) => String(path).endsWith("/retry"));
  expect(retries).toHaveLength(2);
  expect(retries[0][1]?.body).toEqual(retries[1][1]?.body);
  expect(transfer).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls.filter(([path]) => String(path).endsWith("/interruption"))).toHaveLength(
    1,
  );
  expect(screen.queryByText(/retry|tries|attempts/i)).not.toBeInTheDocument();
});

test.each([false, true])(
  "an unadmitted stalled PUT reconciles within 30 seconds without a heartbeat failure (%s)",
  async (retryFails) => {
    vi.useFakeTimers();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const receipt = { ...session(), files: session().files.slice(0, 2) };
    let attempts = 0;
    const peer = deferred<UploadFileReceipt>();
    let peerSignal!: AbortSignal;
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
      const url = String(path);
      if (url.endsWith("/interruption"))
        return response({
          ...receipt.files[0],
          transferState: attempts === 1 ? "pending" : "failed",
          retryAvailable: attempts === 1,
        });
      if (url.endsWith("/retry")) return response(receipt.files[0]);
      if (url.includes("/files/"))
        return response(
          url.endsWith(receipt.files[0].id)
            ? receipt.files[0]
            : { ...receipt.files[1], transferState: "receiving" },
        );
      return response(receipt);
    });
    transfer.mockImplementation((_, file, _body, _csrf, signal, progress) => {
      if (file.ordinal === 2) {
        peerSignal = signal;
        progress(0.5);
        return peer.promise;
      }
      if (++attempts === 2 && !retryFails)
        return Promise.resolve({ ...file, transferState: "accepted" });
      return new Promise((_resolve, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Stalled admission", "AbortError")),
          { once: true },
        ),
      );
    });
    render(<UploadDialog files={files.slice(0, 2)} csrfToken="csrf" onClose={vi.fn()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(
      document.querySelector('[data-upload-row="0"] .upload-state-icon--admitting'),
    ).toHaveAccessibleName("Waiting for transfer admission");
    expect(
      document.querySelector('[data-upload-row="0"] .upload-file-status-help'),
    ).toHaveAccessibleDescription("Waiting for server to admit transfer");
    expect(
      document.querySelector('[data-upload-row="0"] .upload-file-status-help'),
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-upload-row="0"] .upload-file-bar'),
    ).not.toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30000);
    });
    expect(attempts).toBe(2);
    expect(peerSignal.aborted).toBe(false);
    expect(
      fetch.mock.calls.filter(
        ([path]) =>
          String(path).includes("/files/") &&
          !String(path).endsWith("/interruption") &&
          !String(path).endsWith("/retry"),
      ),
    ).toHaveLength(retryFails ? 18 : 17);
    expect(
      fetch.mock.calls.filter(([path, init]) => String(path).endsWith(receipt.id) && !init?.method),
    ).toHaveLength(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(32000);
      peer.resolve({ ...receipt.files[1], transferState: "accepted" });
    });
    expect(attempts).toBe(2);
    expect(peerSignal.aborted).toBe(false);
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      `${retryFails ? 1 : 2} of 2 files transferred`,
    );
  },
);

test("capacity retries keep their spinner and hide byte progress until server-confirmed admission", async () => {
  vi.useFakeTimers();
  const receipt = { ...session(), files: [session().files[0]] };
  const complete = deferred<UploadFileReceipt>();
  let progress!: (fraction: number) => void;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) =>
    response(String(path).includes("/files/") ? receipt.files[0] : receipt),
  );
  transfer
    .mockRejectedValueOnce(new ApiError(429, { detail: "scratch storage is busy" }))
    .mockImplementationOnce((_id, _file, _body, _csrf, _signal, changed) => {
      progress = changed;
      return complete.promise;
    });
  render(<UploadDialog files={[files[0]]} csrfToken="csrf" onClose={vi.fn()} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1100);
  });
  act(() => progress(0.75));
  expect(
    document.querySelector('[data-upload-row="0"] .upload-state-icon--waiting'),
  ).toBeInTheDocument();
  expect(document.querySelector('[data-upload-row="0"] .upload-file-bar')).not.toBeInTheDocument();
  receipt.files[0].transferState = "receiving";
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2500);
  });
  expect(
    document.querySelector('[data-upload-row="0"] .upload-state-icon--running'),
  ).toBeInTheDocument();
  expect(document.querySelector('[data-upload-row="0"] .upload-file-bar > span')).toHaveStyle({
    width: "75%",
  });
  await act(async () => complete.resolve({ ...receipt.files[0], transferState: "accepted" }));
  expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
});
