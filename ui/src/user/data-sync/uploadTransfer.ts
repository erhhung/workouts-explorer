import { ApiError, api, SESSION_EXPIRED_EVENT } from "../../common/api";

export const invalidUploadNames =
  "One or more upload files do not have a recognized filename pattern.";
export function recognizedUploadName(name: string) {
  const match = /^HealthAutoExport-([0-9]{4}-[0-9]{2}-[0-9]{2})\.json$/.exec(name);
  if (!match || match[1].startsWith("0000")) return false;
  const date = new Date(match[1] + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === match[1];
}
export interface UploadFileReceipt {
  id: string;
  batchId: string;
  ordinal: number;
  name: string;
  format: string;
  bytes: number;
  receivedBytes: number;
  transferState: "pending" | "receiving" | "accepted" | "failed" | "canceled";
  processingState: string;
  failure?: string;
  retryAvailable?: boolean;
}
export interface UploadSessionReceipt {
  id: string;
  state: string;
  maxConcurrentUploads: number;
  maxRetriesPerFile?: number;
  abandonedTTLSeconds?: number;
  expiresAt?: string;
  serverTime?: string;
  files: UploadFileReceipt[];
}
export function uploadBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}
export async function registerUpload(
  files: readonly File[],
  requestId: string,
  csrf: string,
  signal: AbortSignal,
) {
  return api<UploadSessionReceipt>(
    "/api/uploads",
    {
      method: "POST",
      signal,
      body: JSON.stringify({
        requestId,
        files: files.map((file) => ({ name: file.name, bytes: file.size })),
      }),
    },
    csrf,
  );
}
export function transferUpload(
  session: string,
  receipt: UploadFileReceipt,
  file: File,
  csrf: string,
  signal: AbortSignal,
  progress: (fraction: number) => void,
  retryRequestId?: string,
) {
  return new Promise<UploadFileReceipt>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    xhr.open("PUT", `/api/uploads/${session}/files/${receipt.id}`);
    xhr.withCredentials = true;
    xhr.timeout = 16 * 60 * 1000;
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-CSRF-Token", csrf);
    if (retryRequestId) xhr.setRequestHeader("X-Upload-Retry-ID", retryRequestId);
    xhr.setRequestHeader("Accept", "application/json, application/problem+json");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) progress(event.loaded / event.total);
    };
    const cleanup = () => signal.removeEventListener("abort", abort);
    xhr.onload = () => {
      cleanup();
      let body;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = {};
      }
      if (xhr.status === 200 && body.transferState === "accepted") resolve(body);
      else {
        if (xhr.status === 401) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        reject(new ApiError(xhr.status, body));
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(new Error("The transfer connection was interrupted."));
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(new Error("The file transfer timed out."));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException("Transfer canceled", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      cleanup();
      reject(new DOMException("Transfer canceled", "AbortError"));
    } else xhr.send(file);
  });
}
