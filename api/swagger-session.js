async function swaggerSessionRequest(request) {
  const url = new URL(request.url, window.location.href);
  if (url.origin !== window.location.origin) return request;

  request.credentials = "same-origin";
  const method = (request.method ?? "GET").toUpperCase();
  if (!url.pathname.startsWith("/api/") || ["GET", "HEAD", "OPTIONS"].includes(method))
    return request;

  if (
    method === "POST" &&
    [
      "/api/session",
      "/api/session-tokens",
      "/api/registrations",
      "/api/password-reset-requests",
      "/api/password-resets",
    ].includes(url.pathname)
  )
    return request;

  const headers = (request.headers ??= {});
  if (
    Object.entries(headers).some(
      ([name, value]) => ["authorization", "x-csrf-token"].includes(name.toLowerCase()) && value,
    )
  )
    return request;

  // Read the current role's token so session renewal cannot leave cached CSRF stale.
  const sessionPath = url.pathname.startsWith("/api/admin/")
    ? "/api/admin/session"
    : "/api/session";
  try {
    const response = await fetch(sessionPath, {
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: request.signal,
    });
    if (response.ok) {
      const session = await response.json();
      if (typeof session.csrfToken === "string" && session.csrfToken)
        headers[
          Object.keys(headers).find((name) => name.toLowerCase() === "x-csrf-token") ??
            "X-CSRF-Token"
        ] = session.csrfToken;
    }
  } catch {
    // Let the operation return its normal authentication/CSRF failure.
  }
  return request;
}
