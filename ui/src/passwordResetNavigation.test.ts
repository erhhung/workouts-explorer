import { expect, test } from "vitest";
import { ownerResetReturnTo } from "./passwordResetNavigation";

test.each([
  "https://outside.test/map",
  "//outside.test/map",
  "/admin",
  "/login",
  "/account/reset-password",
  "/reset-password?token=secret",
  "/map/../login",
  "/unknown",
])("owner reset rejects invalid return page %s", (path) => {
  expect(ownerResetReturnTo(path)).toBe("/");
});
test.each([
  "/",
  "/map?workoutId=A",
  "/stats?report=consistency",
  "/data-sync",
  `/data-sync/jobs/${"a".repeat(32)}`,
])("owner reset retains its valid originating page %s", (path) => {
  expect(ownerResetReturnTo(path)).toBe(path);
});
