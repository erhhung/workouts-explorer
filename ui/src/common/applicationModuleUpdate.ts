import { buildInfo } from "./buildInfo";

export function isApplicationModuleError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading (?:css )?chunk|unable to preload css/i.test(
      error.message,
    )
  );
}

export async function hasNewerApplicationBuild(signal: AbortSignal): Promise<boolean> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) return false;
  signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 2000);
  try {
    const response = await fetch("/build-info.json", {
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (!response.ok || !response.headers.get("Content-Type")?.includes("application/json"))
      return false;
    const current = await response.json();
    return (
      !controller.signal.aborted &&
      typeof current?.version === "string" &&
      typeof current.builtAt === "string" &&
      Number.isFinite(Date.parse(current.builtAt)) &&
      Date.parse(current.builtAt) > Date.parse(buildInfo.builtAt)
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}
