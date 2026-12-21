import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as Dialog from "../../common/components/Dialog";
import { DataTable, TableDialogContent } from "../../common/components/DataTable";
import { TableViewport } from "../../common/components/TableViewport";
import { TableCellValue } from "../../common/components/TableCellValue";
import { useUploadProgressFollow } from "./uploadProgressFollow";
import { Tooltip } from "../../common/components/Tooltip";
import { CircleXIcon } from "../../common/components/CircleXIcon";
import { uploadBytes } from "./uploadTransfer";
import { startUploadSession, type UploadRow, type UploadConnection } from "./uploadSessionRunner";

type Row = UploadRow;
function StateIcon({ state }: { state: Row["state"] | "admitting" }) {
  if (state === "pending") return <span className="upload-state-icon" aria-hidden="true" />;
  return (
    <span
      className={`upload-state-icon upload-state-icon--${state}`}
      role="img"
      aria-label={
        state === "completed"
          ? "Transferred"
          : state === "running"
            ? "Transferring"
            : state === "failed"
              ? "Failed"
              : state === "waiting"
                ? "Waiting for capacity"
                : state === "admitting"
                  ? "Waiting for transfer admission"
                  : "Interrupted"
      }
    >
      {state === "failed" ? (
        <CircleXIcon color="var(--status-error)" aria-hidden="true" />
      ) : (
        state !== "running" &&
        state !== "waiting" &&
        state !== "admitting" && (
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="8" fill="currentColor" />
            <path
              d={state === "completed" ? "M4.5 8L7 10.5L11.5 5.5" : "M6 5V11M10 5V11"}
              fill="none"
              stroke="#fff"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )
      )}
    </span>
  );
}
export function UploadDialog({
  files,
  csrfToken,
  onClose,
}: {
  files: readonly File[];
  csrfToken: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    files.map(() => ({ state: "pending", fraction: 0 })),
  );
  const [active, setActive] = useState(true),
    [canceling, setCanceling] = useState(false),
    [error, setError] = useState("");
  const [connection, setConnection] = useState<UploadConnection>("online");
  const [showReconnectNotice, setShowReconnectNotice] = useState(false);
  const [registrationReady, setRegistrationReady] = useState(false);
  const [registrationBusy, setRegistrationBusy] = useState(true);
  const [now, setNow] = useState(Date.now),
    start = useRef(Date.now());
  const scroll = useRef<HTMLDivElement>(null);
  const [highestStarted, setHighestStarted] = useState(-1);
  useUploadProgressFollow(
    scroll,
    highestStarted,
    rows[highestStarted]?.fraction ?? 0,
    files.length,
  );
  const controller = useRef<ReturnType<typeof startUploadSession> | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const requestId = useRef(crypto.randomUUID().replaceAll("-", "").toUpperCase());
  const [sizeSample, setSizeSample] = useState("");
  useLayoutEffect(() => {
    let active = true;
    const measure = () => {
      if (!active) return;
      let widest = 0,
        sample = "";
      for (const label of scroll.current?.querySelectorAll<HTMLElement>(".upload-size-value") ??
        []) {
        const range = document.createRange();
        range.selectNodeContents(label);
        const width = range.getBoundingClientRect?.().width ?? 0;
        if (width > widest) {
          widest = width;
          sample = label.textContent ?? "";
        }
      }
      setSizeSample(sample);
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    if (scroll.current) observer?.observe(scroll.current);
    document.fonts?.addEventListener("loadingdone", measure);
    void document.fonts?.ready.then(measure);
    return () => {
      active = false;
      observer?.disconnect();
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [files]);
  useEffect(() => {
    const runner = startUploadSession({
      files,
      requestId: requestId.current,
      csrf: csrfToken,
      row: (index, patch) =>
        setRows((previous) => previous.map((row, i) => (i === index ? { ...row, ...patch } : row))),
      started: (index) => {
        setHighestStarted((current) => Math.max(current, index));
      },
      connection: (state) => {
        setConnection(state);
        setShowReconnectNotice(
          (current) => state === "offline" || (state === "checking" && current),
        );
      },
      error: setError,
      settled: () => setActive(false),
      resumed: () => setActive(true),
      canceling: setCanceling,
      canceled: () => close.current(),
      registration: (state) => {
        setRegistrationBusy(state === "pending");
        if (state === "ready") setRegistrationReady(true);
        setActive(state !== "failed");
      },
    });
    controller.current = runner;
    return () => {
      runner.dispose();
      controller.current = null;
    };
  }, [files, csrfToken]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  const completed = rows.filter((row) => row.state === "completed").length,
    failed = rows.some((row) => row.state === "failed");
  const seconds = Math.max(0, Math.floor((now - start.current) / 1000)),
    duration =
      seconds >= 3600
        ? `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m ${seconds % 60}s`
        : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  const feedback = error
    ? undefined
    : showReconnectNotice
      ? "Network connection lost. Uploads are paused while the app tries to reconnect..."
      : connection === "online" && active && rows.some((row) => row.state === "waiting")
        ? "Waiting for temporary processing storage to become available on the server..."
        : undefined;
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <TableDialogContent
          className="dialog-content upload-dialog"
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <div className="dialog-heading">
            <Dialog.Title>Upload workout data</Dialog.Title>
            <Dialog.Description className="visually-hidden">
              Transfer selected workout exports. Transferred files are processed in the background.
            </Dialog.Description>
          </div>
          <div className="upload-dialog-body">
            <p className="upload-transfer-progress" role="status">
              <StateIcon
                state={
                  connection === "ended"
                    ? "failed"
                    : connection !== "online" ||
                        (active &&
                          rows.some((row) => row.state === "interrupted") &&
                          !rows.some((row) => row.state === "running"))
                      ? "interrupted"
                      : active &&
                          rows.some((row) => row.state === "waiting") &&
                          !rows.some((row) => row.state === "running")
                        ? "waiting"
                        : active
                          ? "running"
                          : failed
                            ? "failed"
                            : "completed"
                }
              />
              <span>
                {completed} of {files.length} files transferred — {duration} total
              </span>
            </p>
            {feedback && <p className="sync-feedback">{feedback}</p>}
            {error && (
              <p
                className={`sync-feedback${connection === "ended" && registrationReady ? " upload-terminal-error" : ""}`}
                role="alert"
              >
                {error}
              </p>
            )}
          </div>
          <TableViewport
            stickyHeader
            fitDialogRows
            previewPixels={files.length > 10 ? 8 : 0}
            scrollRef={scroll}
            scrollLabel="Workout upload files"
            className="data-table-scroll upload-file-scroll"
            rowSlots={Math.min(files.length, 10)}
            rowClassName="upload-file-row"
            rowSample={<span>HealthAutoExport-2000-00-00.json</span>}
            busy={active}
          >
            <DataTable className="upload-file-table" aria-label="Workout upload files">
              <colgroup>
                <col className="upload-file-column" />
                <col />
                <col className="upload-size-column" />
                <col className="upload-format-column" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">File</th>
                  <th scope="col">Name</th>
                  <th scope="col" className="numeric">
                    Size
                  </th>
                  <th scope="col">Format</th>
                </tr>
              </thead>
              <tbody>
                {files.map((file, index) => (
                  <tr key={index} className="upload-file-row" data-upload-row={index}>
                    <td>
                      <span className="upload-file-ordinal">
                        <span className="table-value-lane" data-width-sample={String(files.length)}>
                          <span className="workout-value-content">{index + 1}</span>
                        </span>
                        {rows[index].state === "waiting" ||
                        rows[index].failure ||
                        (rows[index].state === "running" && !rows[index].admitted) ? (
                          <Tooltip
                            asChild
                            className="upload-file-status-tooltip"
                            content={
                              rows[index].state === "waiting"
                                ? "Waiting for storage to become available"
                                : (rows[index].failure ?? "Waiting for server to admit transfer")
                            }
                          >
                            <span className="upload-file-status-help">
                              <StateIcon
                                state={
                                  rows[index].state === "running" && !rows[index].admitted
                                    ? "admitting"
                                    : rows[index].state
                                }
                              />
                            </span>
                          </Tooltip>
                        ) : (
                          <StateIcon state={rows[index].state} />
                        )}
                      </span>
                    </td>
                    <td className="upload-name-cell">
                      <div className="upload-name-content">
                        {rows[index].state === "running" && rows[index].admitted && (
                          <span className="upload-file-bar" aria-hidden="true">
                            <span
                              style={{
                                width: `${Math.min(100, Math.max(0, rows[index].fraction * 100))}%`,
                              }}
                            />
                          </span>
                        )}
                        <TableCellValue text={file.name} className="upload-file-name" dir="rtl" />
                        {rows[index].state === "running" && rows[index].admitted && (
                          <span
                            className="upload-file-name upload-file-name-fill"
                            dir="rtl"
                            aria-hidden="true"
                            style={{
                              clipPath: `inset(0 ${100 - Math.min(100, Math.max(0, rows[index].fraction * 100))}% 0 0)`,
                            }}
                          >
                            {file.name}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="numeric upload-size-cell">
                      <span className="table-value-lane" data-width-sample={sizeSample}>
                        <span className="workout-value-content">
                          <Tooltip content={`${file.size.toLocaleString("en-US")} bytes`}>
                            <span className="upload-size-value">{uploadBytes(file.size)}</span>
                          </Tooltip>
                        </span>
                      </span>
                    </td>
                    <td>Health Auto Export JSON</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </TableViewport>
          <div
            className={`dialog-actions${!registrationReady ? " upload-registration-actions" : ""}`}
          >
            {!registrationReady ? (
              <>
                <button
                  type="button"
                  className="secondary upload-dialog-action"
                  onClick={() => {
                    controller.current?.dispose();
                    onClose();
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="primary upload-dialog-action"
                  disabled={registrationBusy}
                  onClick={() => controller.current?.retryRegistration()}
                >
                  Retry
                </button>
              </>
            ) : active ? (
              <button
                type="button"
                className="secondary danger-button upload-dialog-action"
                disabled={canceling}
                onClick={() => void controller.current?.cancel()}
              >
                {canceling ? "Canceling..." : "Cancel"}
              </button>
            ) : (
              <button type="button" className="primary upload-dialog-action" onClick={onClose}>
                Done
              </button>
            )}
          </div>
        </TableDialogContent>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
