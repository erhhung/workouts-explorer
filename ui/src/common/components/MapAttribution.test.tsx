import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { MapAttribution } from "./MapAttribution";

describe("configured map attribution", () => {
  test("embeds the Alidade Smooth links without repeating its configured credits", () => {
    const text = "Stadia Maps, OpenMapTiles, and OpenStreetMap contributors";
    const links = [
      { label: "Stadia Maps", url: "https://stadiamaps.com/" },
      { label: "OpenMapTiles", url: "https://openmaptiles.org/" },
      { label: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" },
    ];
    const { container } = render(<MapAttribution attribution={{ text, links }} />);
    expect(container.textContent).toBe(text);
    expect(screen.getAllByRole("link")).toHaveLength(3);
    for (const link of links) {
      const node = screen.getByRole("link", { name: link.label });
      expect(node).toHaveAttribute("href", link.url);
      expect(node).toHaveAttribute("target", "_blank");
      expect(node).toHaveAttribute("rel", "noreferrer");
    }
  });
  test("appends only labels missing from the attribution, in configured order", () => {
    const { container } = render(
      <MapAttribution
        attribution={{
          text: "Tiles by Stadia Maps",
          links: [
            { label: "OpenStreetMap", url: "https://www.openstreetmap.org/" },
            { label: "Stadia Maps", url: "https://stadiamaps.com/" },
            { label: "OpenMapTiles", url: "https://openmaptiles.org/" },
          ],
        }}
      />,
    );
    expect(container.textContent).toBe("Tiles by Stadia Maps | OpenStreetMap | OpenMapTiles");
    expect(screen.getAllByRole("link").map((node) => node.textContent)).toEqual([
      "Stadia Maps",
      "OpenStreetMap",
      "OpenMapTiles",
    ]);
  });
  test("preserves punctuation and escapes configured text as text", () => {
    const { container } = render(
      <MapAttribution
        attribution={{
          text: "<script>Map data & maps</script>",
          links: [{ label: "Map data", url: "https://example.test/credits" }],
        }}
      />,
    );
    expect(container.textContent).toBe("<script>Map data & maps</script>");
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByRole("link", { name: "Map data" })).toHaveAttribute(
      "href",
      "https://example.test/credits",
    );
  });
  test("links repeated occurrences without appending duplicates", () => {
    const { container } = render(
      <MapAttribution
        attribution={{
          text: "Maps: Maps",
          links: [{ label: "Maps", url: "https://example.test/" }],
        }}
      />,
    );
    expect(container.textContent).toBe("Maps: Maps");
    expect(screen.getAllByRole("link", { name: "Maps" })).toHaveLength(2);
  });
  test("uses the longest overlapping label and keeps every configured destination reachable", () => {
    const { container } = render(
      <MapAttribution
        attribution={{
          text: "OpenStreetMap contributors",
          links: [
            { label: "OpenStreetMap", url: "https://example.test/short" },
            { label: "OpenStreetMap contributors", url: "https://example.test/long" },
          ],
        }}
      />,
    );
    expect(container.textContent).toBe("OpenStreetMap contributors | OpenStreetMap");
    expect(container.querySelector("a a")).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });
  test("updates when the current base map changes", () => {
    const { container, rerender } = render(
      <MapAttribution attribution={{ text: "Road map", links: [] }} />,
    );
    expect(container.textContent).toBe("Road map");
    rerender(
      <MapAttribution
        attribution={{
          text: "Map data",
          links: [{ label: "Map data", url: "https://example.test/" }],
        }}
      />,
    );
    expect(container.textContent).toBe("Map data");
    expect(screen.getByRole("link", { name: "Map data" })).toBeInTheDocument();
  });
});
