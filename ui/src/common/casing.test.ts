import { expect, expectTypeOf, test } from "vitest";
import { toCamelCase, toKebabCase } from "./casing";

test.each([
  ["heart-rate", "heartRate"],
  ["elevation-gain", "elevationGain"],
  ["all-time-first", "allTimeFirst"],
  ["duration", "duration"],
  ["", ""],
])("converts column identifier %s to key %s and back", (identifier, key) => {
  expect(toCamelCase(identifier)).toBe(key);
  expect(toKebabCase(key)).toBe(identifier);
});

test("keeps existing camelCase keys and separates acronym boundaries", () => {
  expect(toCamelCase("heartRate")).toBe("heartRate");
  expect(toKebabCase("OSMRegionID")).toBe("osm-region-id");
  expect(toKebabCase("route2Count")).toBe("route2-count");
});

test("retains literal key types for record access", () => {
  expectTypeOf(toCamelCase("heart-rate")).toEqualTypeOf<"heartRate">();
  expectTypeOf(toCamelCase("elevation-gain")).toEqualTypeOf<"elevationGain">();
});
