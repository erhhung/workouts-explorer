import {
  createPropertyExpression,
  latest,
  validateStyleMin,
} from "@maplibre/maplibre-gl-style-spec";
import type { Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import { expect, test, vi } from "vitest";
import { applyMapLabelLanguage, localizeMapTextField, preferredName } from "./mapLabelLanguage";

function evaluate(expression: unknown, properties: Record<string, string>): unknown {
  if (!Array.isArray(expression)) return expression;
  const [operator, ...arguments_] = expression;
  if (operator === "get") return properties[String(arguments_[0])] ?? null;
  if (operator === "==")
    return evaluate(arguments_[0], properties) === evaluate(arguments_[1], properties);
  if (operator === "!=")
    return evaluate(arguments_[0], properties) !== evaluate(arguments_[1], properties);
  if (operator === "typeof") return typeof evaluate(arguments_[0], properties);
  if (operator === "all") return arguments_.every((value) => evaluate(value, properties));
  if (operator === "case") {
    for (let index = 0; index < arguments_.length - 1; index += 2)
      if (evaluate(arguments_[index], properties))
        return evaluate(arguments_[index + 1], properties);
    return evaluate(arguments_.at(-1), properties);
  }
  if (operator === "coalesce")
    return (
      arguments_
        .map((value) => evaluate(value, properties))
        .find((value) => value !== null && value !== undefined) ?? null
    );
  if (operator === "concat") return arguments_.map((value) => evaluate(value, properties)).join("");
  if (operator === "format")
    return arguments_
      .filter((_, index) => index % 2 === 0)
      .map((value) => evaluate(value, properties))
      .join("");
  throw Error("unsupported fixture expression " + operator);
}

test("map labels choose the requested language with real-name rather than romanization fallback", () => {
  for (const original of [
    "{name}",
    "{name:latin}\n{name:nonlatin}",
    ["get", "name:latin"],
    ["coalesce", ["get", "name:en"], ["get", "name"]],
    ["format", ["get", "name:latin"], {}, "\n", {}, ["get", "name:nonlatin"], {}],
  ]) {
    expect(
      evaluate(localizeMapTextField(original, true), {
        name: "中正路",
        "name:en": "Zhongzheng Road",
        "name:latin": "Zhongzheng Lu",
      }),
    ).toBe("Zhongzheng Road");
    expect(
      evaluate(localizeMapTextField(original, false), {
        name: "中正路",
        "name:en": "Zhongzheng Road",
      }),
    ).toBe("中正路");
    expect(
      evaluate(localizeMapTextField(original, true), {
        name: "中正路",
        "name:en": "",
        "name:latin": "Zhongzheng Lu",
      }),
    ).toBe("中正路");
    expect(evaluate(localizeMapTextField(original, false), { name_en: "Zhongzheng Road" })).toBe(
      "Zhongzheng Road",
    );
  }
  expect(
    evaluate(localizeMapTextField("{ref} — {name}", true), {
      ref: "1",
      name: "中正路",
      "name:en": "Zhongzheng Road",
    }),
  ).toBe("1 — Zhongzheng Road");
  expect(localizeMapTextField(["get", "ref"], true)).toEqual(["get", "ref"]);
  expect(evaluate(localizeMapTextField("{name:fr}", true), { "name:fr": "Parisien" })).toBe(
    "Parisien",
  );
  expect(
    evaluate(localizeMapTextField(["coalesce", ["get", "name"], ["get", "ref"]], true), {
      ref: "1",
    }),
  ).toBe("1");
});

test("localized provider expressions retain valid MapLibre syntax, zoom and reference expressions", () => {
  const originals: unknown[] = [
    ["get", "name"],
    ["format", ["get", "name:latin"], {}, "\n", {}, ["get", "name:nonlatin"], {}],
    ["coalesce", ["get", "name"], ["get", "ref"]],
    ["step", ["zoom"], ["get", "name"], 12, ["concat", ["get", "ref"], " ", ["get", "name"]]],
    ["case", ["==", ["get", "class"], "capital"], ["get", "name:en"], ["get", "name"]],
  ];
  for (const original of originals)
    for (const preferEnglish of [false, true]) {
      const style = {
        version: 8,
        sources: { labels: { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
        glyphs: "https://example.invalid/{fontstack}/{range}.pbf",
        layers: [
          {
            id: "labels",
            type: "symbol",
            source: "labels",
            layout: {
              "text-field": localizeMapTextField(original, preferEnglish),
              "text-font": ["Noto Sans Regular"],
            },
          },
        ],
      };
      expect(validateStyleMin(style as StyleSpecification).map((error) => error.message)).toEqual(
        [],
      );
      const compiled = createPropertyExpression(
        localizeMapTextField(original, preferEnglish),
        latest.layout_symbol["text-field"],
      );
      expect(compiled.result).toBe("success");
      if (compiled.result === "success") {
        const value = compiled.value.evaluate(
          { zoom: 13 },
          {
            type: 1,
            properties: {
              name: "中正路",
              "name:en": "Zhongzheng Road",
              ref: "1",
              class: "capital",
            },
          },
        );
        expect(String(value)).toContain(preferEnglish ? "Zhongzheng Road" : "中正路");
      }
    }
  const compiled = createPropertyExpression(
    localizeMapTextField(["coalesce", ["get", "name"], ["get", "ref"]], true),
    latest.layout_symbol["text-field"],
  );
  expect(compiled.result).toBe("success");
  if (compiled.result === "success")
    expect(
      String(compiled.value.evaluate({ zoom: 13 }, { type: 1, properties: { ref: "1" } })),
    ).toBe("1");
});

test("base style label changes are reversible, idempotent and recaptured after a style replacement", () => {
  let layers = [
    {
      id: "city",
      type: "symbol",
      layout: { "text-field": ["get", "name"], "text-font": ["Bundled Font"] },
    },
    { id: "shield", type: "symbol", layout: { "text-field": ["get", "ref"] } },
  ];
  const setLayoutProperty = vi.fn((id: string, property: string, value: unknown) => {
    Object.assign(layers.find((layer) => layer.id === id)!.layout, { [property]: value });
  });
  const map = {
    getStyle: () => ({ layers }),
    getLayer: (id: string) => layers.find((layer) => layer.id === id),
    setLayoutProperty,
  } as unknown as MapLibreMap;
  for (let i = 0; i < 10; i++) applyMapLabelLanguage(map, i % 2 === 0);
  const calls = setLayoutProperty.mock.calls.length;
  applyMapLabelLanguage(map, false);
  expect(setLayoutProperty).toHaveBeenCalledTimes(calls);
  expect(layers[0].layout["text-font"]).toEqual(["Bundled Font"]);
  expect(layers[1].layout["text-field"]).toEqual(["get", "ref"]);
  layers = [
    {
      id: "city",
      type: "symbol",
      layout: { "text-field": ["get", "name_en"], "text-font": ["Other Font"] },
    },
  ];
  applyMapLabelLanguage(map, true);
  expect(evaluate(layers[0].layout["text-field"], { name: "臺北市", name_en: "Taipei" })).toBe(
    "Taipei",
  );
});

test("table and popup name pairs are symmetric and omit duplicate/missing alternatives", () => {
  expect(preferredName("臺北市", "Taipei", false)).toEqual({ text: "臺北市", alternate: "Taipei" });
  expect(preferredName("臺北市", "Taipei", true)).toEqual({ text: "Taipei", alternate: "臺北市" });
  expect(preferredName("  Main Street  ", "Main Street", true)).toEqual({
    text: "Main Street",
    alternate: undefined,
  });
  expect(preferredName(null, "Taipei", false)).toEqual({ text: "Taipei", alternate: undefined });
});
