const whitespace =
  "\\u0009-\\u000d\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const edgeWhitespace = new RegExp(`^[${whitespace}]+|[${whitespace}]+$`, "gu");
const emailLocal = /^[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+)*$/;

export function trimRecoveryIdentifier(value: string) {
  return value.replace(edgeWhitespace, "");
}

// This is a format gate only. Account existence and canonical identity remain server-owned.
export function validRecoveryIdentifier(value: string) {
  const identifier = trimRecoveryIdentifier(value);
  if (!identifier.includes("@")) {
    const normalized = identifier
      .normalize("NFKC")
      .toUpperCase()
      .toLowerCase()
      .replaceAll("\u00df", "ss")
      .normalize("NFKC");
    const length = Array.from(normalized).length;
    return (
      length >= 3 &&
      length <= 32 &&
      new TextEncoder().encode(normalized).length <= 128 &&
      /^[\p{L}\p{Nd}][\p{L}\p{Nd}\p{M}._-]*$/u.test(normalized)
    );
  }
  const parts = identifier.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (
    !local ||
    local.length > 64 ||
    !emailLocal.test(local) ||
    !domain ||
    /[\\/?:%#\[\]@\p{White_Space}\p{Cs}]/u.test(domain)
  )
    return false;
  try {
    // A final letter label avoids URL's special conversion of numeric DNS names to IPv4.
    const host = new URL(`https://${domain}.x/`).hostname.slice(0, -2);
    return (
      host.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) &&
      local.length + 1 + host.length <= 254
    );
  } catch {
    return false;
  }
}
