import { expect, test } from "vitest";
import { trimRecoveryIdentifier, validRecoveryIdentifier } from "./recoveryIdentifier";

test.each([
  "admin",
  "user.name-1",
  "a_b",
  "Stra\u00dfe",
  "\uff26\uff4f\uff4f",
  "E\u0301LAN",
  "\u00dfx",
  "  admin\u00a0",
  "User+tag@example.com",
  "User@b\u00fccher.example",
  "user@xn--bcher-kva.example",
  "user@localhost",
  "user@123",
  `${"a".repeat(64)}@example.com`,
])("valid recovery identifier %s", (value) => {
  expect(validRecoveryIdentifier(value)).toBe(true);
});
test.each([
  "",
  " ",
  "a",
  "ab",
  ".admin",
  "_admin",
  "user name",
  "user/name",
  "a".repeat(33),
  "@example.com",
  "user@",
  "user@@example.com",
  "Name <user@example.com>",
  '"user"@example.com',
  "user@[127.0.0.1]",
  "user@example.com.",
  "user@example..com",
  "user@.example.com",
  "user@-example.com",
  "user@example-.com",
  "user@example.com/path",
  "user@example.com:443",
  "user@exam_ple.com",
  "a..b@example.com",
  "user@exa mple.com",
  `${"a".repeat(65)}@example.com`,
  `user@${"a".repeat(64)}.com`,
  "\ufeffadmin",
  "\ud800abc",
])("invalid recovery identifier %s", (value) => {
  expect(validRecoveryIdentifier(value)).toBe(false);
});
test("uses the backend's whitespace boundary without silently discarding a BOM", () => {
  expect(trimRecoveryIdentifier("\u0085 admin\u3000")).toBe("admin");
  expect(trimRecoveryIdentifier("\ufeffadmin")).toBe("\ufeffadmin");
});
