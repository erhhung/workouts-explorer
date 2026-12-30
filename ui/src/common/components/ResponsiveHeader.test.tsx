import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";
import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Mark } from "./Mark";
import { ResponsiveHeader } from "./ResponsiveHeader";

const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalFonts) Object.defineProperty(document, "fonts", originalFonts);
  else Reflect.deleteProperty(document, "fonts");
});

function measurements(initialWidth: number, intrinsicTrigger = false) {
  let width = initialWidth;
  let tabWidth = 400;
  let glyphWidth = 10;
  const observers = new Map<() => void, Set<Element>>();
  const fonts = Object.assign(new EventTarget(), { ready: Promise.resolve() });
  Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly targets = new Set<Element>();
      constructor(readonly callback: () => void) {
        observers.set(callback, this.targets);
      }
      observe(target: Element) {
        this.targets.add(target);
      }
      unobserve(target: Element) {
        this.targets.delete(target);
      }
      disconnect() {
        observers.delete(this.callback);
      }
    },
  );
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    element.classList.contains("app-header")
      ? ({ paddingLeft: "12px", paddingRight: "12px", columnGap: "12px" } as CSSStyleDeclaration)
      : computed(element),
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const fit = Number(this.closest<HTMLElement>(".app-header")?.dataset.headerFit ?? 0);
    const size = this.classList.contains("app-header")
      ? width
      : this.classList.contains("wordmark")
        ? fit >= 4
          ? 0
          : fit >= 2
            ? 92
            : 220
        : this.classList.contains("header-account")
          ? fit === 5
            ? 0
            : fit >= 1
              ? 68
              : 320
          : this.classList.contains("header-tabs")
            ? tabWidth
            : this.classList.contains("header-tab-trigger")
              ? intrinsicTrigger
                ? Math.max(
                    ...[
                      ...this.querySelectorAll(
                        ".header-tab-width-samples .header-tab-face > span:first-child",
                      ),
                    ].map((sample) => (sample.textContent?.length ?? 0) * glyphWidth),
                    (this.querySelector(".header-tab-current > span:first-child")?.textContent
                      ?.length ?? 0) * glyphWidth,
                  ) + 34
                : 160
              : 0;
    const x = this.classList.contains("wordmark")
      ? 12
      : this.classList.contains("header-account")
        ? width - 12 - size
        : this.classList.contains("header-tabs") || this.classList.contains("header-tab-trigger")
          ? (width - size) / 2
          : 0;
    return new DOMRect(
      x,
      this.classList.contains("app-header") ? 0 : 13.5,
      size,
      this.classList.contains("app-header") ? 72 : 44,
    );
  });
  return {
    resize(next: number) {
      width = next;
      // Container-only resizing must work without a window resize event.
      observers.forEach((targets, notify) => {
        if ([...targets].some((element) => element.classList.contains("app-header"))) notify();
      });
    },
    loadFont(next: number) {
      tabWidth = next;
      glyphWidth = next / 40;
      fonts.dispatchEvent(new Event("loadingdone"));
    },
  };
}

function Fixture({
  administrator = false,
  onNavigate = vi.fn(),
}: {
  administrator?: boolean;
  onNavigate?: (href: string) => void;
}) {
  const [current, setCurrent] = useState(0);
  const destinations = administrator
    ? [
        ["/admin/accounts/users", "Accounts"],
        ["/admin/osm/storage", "OSM Maps"],
        ["/admin/operations/announcements", "Operations"],
        ["/admin/settings/configuration", "Settings"],
      ]
    : [
        ["/", "Summary"],
        ["/map", "Map"],
        ["/stats", "Stats"],
        ["/data-sync", "Data Sync"],
      ];
  return (
    <ResponsiveHeader
      home={administrator ? "/admin" : "/"}
      onBrandNavigate={() => onNavigate(administrator ? "/admin" : "/")}
      brand={
        <>
          <Mark compact />
          <span>Workouts Explorer</span>
        </>
      }
      navigationLabel={administrator ? "Administration" : "Primary"}
      tabs={destinations.map(([href, label], index) => ({
        href,
        label,
        current: index === current,
        onNavigate: () => {
          onNavigate(href);
          setCurrent(index);
        },
      }))}
      account={
        <button className="avatar-trigger">
          Account<span className="avatar-name">Full Name</span>
        </button>
      }
    />
  );
}

function pointerEvent(
  target: HTMLElement,
  type: string,
  pointerType: string,
  clientX: number,
  clientY: number,
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX,
    clientY,
  });
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    pointerId: { value: 1 },
    isPrimary: { value: true },
  });
  fireEvent(target, event);
  return event;
}

function nativeTrigger(trigger: HTMLElement) {
  const box = new DOMRect(157.828125, 13.5, 124.34375, 44);
  vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(box);
  // jsdom does not evaluate @supports; emulate only the iOS policy's two maxima.
  trigger.style.setProperty("--header-trigger-hit-inline", "20px");
  trigger.style.setProperty("--header-trigger-hit-block", "12px");
  return box;
}

function matchesPolicy(element: Element, source: string) {
  // jsdom rejects nested logical pseudos. Evaluate those and ancestor relations
  // from the real selector AST, leaving simple selectors to the DOM matcher.
  const matches = (candidate: Element, selector: selectorParser.Selector): boolean => {
    const groups: { nodes: selectorParser.Node[]; combinator: string }[] = [
      { nodes: [], combinator: "" },
    ];
    for (const node of selector.nodes) {
      if (node.type === "combinator") groups.push({ nodes: [], combinator: node.value.trim() });
      else groups[groups.length - 1].nodes.push(node);
    }
    const at = (target: Element, index: number): boolean => {
      const group = groups[index];
      if (
        !group.nodes.every((node) => {
          if (node.type === "pseudo" && [":is", ":where", ":not"].includes(node.value)) {
            const included = node.nodes.some((branch) => matches(target, branch));
            return node.value === ":not" ? !included : included;
          }
          return target.matches(node.toString());
        })
      )
        return false;
      if (index === 0) return true;
      if (group.combinator === ">")
        return Boolean(target.parentElement && at(target.parentElement, index - 1));
      if (group.combinator !== "")
        throw new Error(`Unsupported policy combinator: ${group.combinator}`);
      for (let parent = target.parentElement; parent; parent = parent.parentElement)
        if (at(parent, index - 1)) return true;
      return false;
    };
    return at(candidate, groups.length - 1);
  };
  return selectorParser()
    .astSync(source)
    .nodes.some((selector) => matches(element, selector));
}

describe("ResponsiveHeader", () => {
  test.each(
    [false, true].flatMap((administrator) =>
      ["touch", "pen"].map((pointerType) => ({ administrator, pointerType })),
    ),
  )(
    "native $pointerType edge hits retain one popup without changing its measured trigger (admin $administrator)",
    async ({ administrator, pointerType }) => {
      measurements(440);
      const navigated = vi.fn();
      render(<Fixture administrator={administrator} onNavigate={navigated} />);
      const trigger = screen.getByRole("combobox");
      const box = nativeTrigger(trigger);
      const user = userEvent.setup();
      trigger.focus();
      await user.keyboard("{ArrowDown}");
      const popup = screen.getByRole("listbox");
      const changes: MutationRecord[] = [];
      const observer = new MutationObserver((records) => changes.push(...records));
      observer.observe(trigger, {
        attributes: true,
        attributeFilter: ["aria-expanded"],
        attributeOldValue: true,
      });
      try {
        expect(trigger.style.getPropertyValue("--header-trigger-hit-left")).toBe("20px");
        expect(trigger.style.getPropertyValue("--header-trigger-hit-right")).toBe("20px");
        expect(trigger.style.getPropertyValue("--header-trigger-hit-top")).toBe("12px");
        for (const [x, y] of [
          [148, 38],
          [156, 53],
          [283, 38],
          [298, 53],
          [155, 8],
          [284, 8],
          [207, 34],
        ]) {
          const down = pointerEvent(document.body, "pointerdown", pointerType, x, y);
          expect(down.defaultPrevented).toBe(false);
          expect(trigger).toHaveAttribute("aria-expanded", "true");
          pointerEvent(document.body, "pointerup", pointerType, x, y);
          fireEvent.click(trigger, { clientX: x, clientY: y, detail: 1 });
          expect(screen.getByRole("listbox")).toBe(popup);
          expect(trigger.getBoundingClientRect()).toEqual(box);
        }
        await act(async () => {
          await Promise.resolve();
        });
        changes.push(...observer.takeRecords());
        expect(changes).toHaveLength(0);
        expect(navigated).not.toHaveBeenCalled();
      } finally {
        observer.disconnect();
      }
      await user.keyboard("{Escape}");
      await waitFor(() => expect(trigger).toHaveFocus());
      await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
      await waitFor(() =>
        expect(navigated).toHaveBeenCalledExactlyOnceWith(
          administrator ? "/admin/osm/storage" : "/map",
        ),
      );
    },
  );

  test.each(
    [false, true].flatMap((administrator) =>
      ["touch", "pen"].map((pointerType) => ({ administrator, pointerType })),
    ),
  )(
    "outside $pointerType dismissal cannot reopen through a retargeted click (admin $administrator)",
    async ({ administrator, pointerType }) => {
      measurements(440);
      const navigated = vi.fn();
      const outside = vi.fn();
      render(
        <>
          <Fixture administrator={administrator} onNavigate={navigated} />
          <button onClick={outside}>Other action</button>
        </>,
      );
      const trigger = screen.getByRole("combobox");
      const box = nativeTrigger(trigger);
      const user = userEvent.setup();
      for (const [x, y] of [
        [box.left - 20.5, 38],
        [box.right + 20.5, 38],
        [220, 1],
        [400, 150],
      ]) {
        trigger.focus();
        await user.keyboard("{ArrowDown}");
        pointerEvent(document.body, "pointerdown", pointerType, x, y);
        expect(trigger).toHaveAttribute("aria-expanded", "false");
        pointerEvent(document.body, "pointerup", pointerType, x, y);
        // Safari may retarget the activation, including its click coordinates, to the trigger.
        expect(fireEvent.click(trigger, { clientX: 220, clientY: 38, detail: 1 })).toBe(false);
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
        await waitFor(() => expect(trigger).toHaveFocus());
      }
      expect(navigated).not.toHaveBeenCalled();
      pointerEvent(trigger, "pointerdown", pointerType, 220, 38);
      pointerEvent(trigger, "pointerup", pointerType, 220, 38);
      fireEvent.click(trigger, { clientX: 220, clientY: 38, detail: 1 });
      expect(screen.getByRole("listbox")).toBeInTheDocument();
      await waitFor(() =>
        expect(
          screen.getByRole("option", { name: administrator ? "Accounts" : "Summary" }),
        ).toHaveFocus(),
      );
      pointerEvent(document.body, "pointerdown", pointerType, 400, 150);
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      await waitFor(() => expect(trigger).toHaveFocus());
      // A new gesture elsewhere clears the trigger-only token and is never consumed.
      const other = screen.getByRole("button", { name: "Other action" });
      pointerEvent(other, "pointerdown", pointerType, 400, 180);
      fireEvent.click(other, { detail: 1 });
      expect(outside).toHaveBeenCalledOnce();
      expect(fireEvent.click(trigger, { detail: 0 })).toBe(true);
      expect(screen.getByRole("listbox")).toBeInTheDocument();
    },
  );

  test("touch padding is clipped to brand/avatar boundaries and real mouse edges still dismiss", async () => {
    measurements(440);
    const navigated = vi.fn();
    const view = render(<Fixture onNavigate={navigated} />);
    const trigger = screen.getByRole("combobox");
    nativeTrigger(trigger);
    const brand = view.container.querySelector<HTMLElement>(".wordmark")!;
    const account = view.container.querySelector<HTMLElement>(".header-account")!;
    vi.spyOn(brand, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 13.5, 50, 44));
    vi.spyOn(account, "getBoundingClientRect").mockReturnValue(new DOMRect(288, 13.5, 50, 44));
    const user = userEvent.setup();
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(parseFloat(trigger.style.getPropertyValue("--header-trigger-hit-left"))).toBeCloseTo(
      7.828125,
    );
    expect(parseFloat(trigger.style.getPropertyValue("--header-trigger-hit-right"))).toBeCloseTo(
      5.828125,
    );
    pointerEvent(brand, "pointerdown", "touch", 148, 38);
    await waitFor(() => expect(trigger).toHaveFocus());
    fireEvent.click(brand, { clientX: 148, clientY: 38, detail: 1 });
    expect(navigated).not.toHaveBeenCalled();
    pointerEvent(brand, "pointerdown", "touch", 148, 38);
    pointerEvent(brand, "pointerup", "touch", 148, 38);
    fireEvent.click(brand, { clientX: 148, clientY: 38, detail: 1 });
    expect(navigated).toHaveBeenCalledExactlyOnceWith("/");
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    pointerEvent(document.body, "pointerdown", "touch", 294, 38);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    // The pseudo-element can be hit on hybrid devices; it does not enlarge mouse ownership.
    pointerEvent(trigger, "pointerdown", "mouse", 155, 38);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(fireEvent.click(trigger, { detail: 1 })).toBe(false);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  test("the single iOS policy covers strip captions without changing its editor/data exceptions", () => {
    const root = postcss.parse(readFileSync("src/common/styles.css", "utf8"));
    const policies: postcss.AtRule[] = [];
    root.walkAtRules("supports", (rule) => {
      if (rule.params === "(-webkit-touch-callout: none)") policies.push(rule);
    });
    expect(policies).toHaveLength(1);
    const fixture = document.createElement("div");
    fixture.innerHTML = `<button class="navigation-pane-rail"><span class="navigation-pane-rail-title"><b>WORKOUT ROUTES</b><input value="editable"></span></button>
      <div class="menu-content"><div role="menuitem"><input value="editor"><textarea>editor</textarea><div contenteditable="true"><b>editor</b></div></div></div>
      <input class="announcement-audience-trigger" readonly role="combobox" aria-haspopup="dialog">
      <button class="table-cell-link" aria-haspopup="dialog">Selectable data</button><input readonly value="Selectable data">`;
    const declarations = (element: Element) => {
      const result: Record<string, string> = {};
      for (const rule of policies[0].nodes ?? [])
        if (
          rule.type === "rule" &&
          !rule.selector.includes("::") &&
          matchesPolicy(element, rule.selector)
        )
          rule.walkDecls((declaration) => {
            result[declaration.prop] = declaration.value;
          });
      return result;
    };
    for (const element of fixture.querySelectorAll(
      ".navigation-pane-rail-title, .navigation-pane-rail-title b, .announcement-audience-trigger",
    )) {
      expect(declarations(element)).toMatchObject({
        "-webkit-user-select": "none",
        "user-select": "none",
        "-webkit-touch-callout": "none",
      });
    }
    for (const element of fixture.querySelectorAll(
      ".menu-content input, textarea, [contenteditable], [contenteditable] b, .navigation-pane-rail-title input",
    )) {
      expect(declarations(element)).toMatchObject({
        "-webkit-user-select": "text",
        "user-select": "text",
        "-webkit-touch-callout": "default",
      });
    }
    for (const element of fixture.querySelectorAll(
      ".table-cell-link, input[readonly]:not(.announcement-audience-trigger)",
    ))
      expect(declarations(element)["user-select"]).toBeUndefined();
    const button = document.createElement("button");
    button.className = "header-tab-trigger";
    button.dataset.state = "open";
    expect(declarations(button)).toMatchObject({
      "pointer-events": "auto",
      "--header-trigger-hit-inline": "20px",
      "--header-trigger-hit-block": "12px",
    });
    button.dataset.state = "closed";
    expect(declarations(button)["--header-trigger-hit-inline"]).toBeUndefined();
  });

  test("a fresh native editor gesture owns focus after outside dismissal, even before the old close handoff", async () => {
    measurements(440);
    render(
      <>
        <Fixture />
        <input aria-label="Native notes" defaultValue="Editable text" />
      </>,
    );
    const trigger = screen.getByRole("combobox");
    nativeTrigger(trigger);
    trigger.focus();
    await userEvent.keyboard("{ArrowDown}");
    pointerEvent(document.body, "pointerdown", "touch", 400, 600);
    pointerEvent(document.body, "pointerup", "touch", 400, 600);
    const editor = screen.getByLabelText("Native notes");
    pointerEvent(editor, "pointerdown", "touch", 400, 600);
    editor.focus();
    pointerEvent(editor, "pointerup", "touch", 400, 600);
    fireEvent.click(editor, { detail: 1 });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(editor).toHaveFocus();
    (editor as HTMLInputElement).select();
    expect((editor as HTMLInputElement).selectionEnd).toBe("Editable text".length);
    expect(fireEvent.copy(editor)).toBe(true);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test.each(
    [false, true].flatMap((administrator) =>
      ["touch", "pen", "mouse"].map((pointerType) => ({ administrator, pointerType })),
    ),
  )(
    "repeated $pointerType trigger interactions never close or recreate an open popup (admin $administrator)",
    async ({ administrator, pointerType }) => {
      measurements(440);
      const onNavigate = vi.fn();
      render(<Fixture administrator={administrator} onNavigate={onNavigate} />);
      const user = userEvent.setup();
      const trigger = screen.getByRole("combobox");
      // A non-origin rectangle proves ownership uses viewport client coordinates.
      vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(new DOMRect(140, 20, 160, 44));
      trigger.focus();
      await user.keyboard("{ArrowDown}");
      const popup = screen.getByRole("listbox");
      const options = screen.getAllByRole("option");
      expect(document.body.style.pointerEvents).toBe("none");
      const changes: MutationRecord[] = [];
      const observer = new MutationObserver((records) => changes.push(...records));
      observer.observe(trigger, {
        attributes: true,
        attributeFilter: ["aria-expanded"],
        attributeOldValue: true,
      });
      try {
        const label = trigger.querySelector<HTMLElement>(".header-tab-current > span:first-child")!;
        for (const target of [trigger, label, document.body, document.body]) {
          pointerEvent(target, "pointerdown", pointerType, 220, 42);
          expect(trigger).toHaveAttribute("aria-expanded", "true");
          expect(popup.isConnected).toBe(true);
          pointerEvent(target, "pointerup", pointerType, 220, 42);
          // Include Safari's possible compatibility click on the restored trigger.
          fireEvent.click(trigger, { clientX: 220, clientY: 42 });
          expect(trigger).toHaveAttribute("aria-expanded", "true");
          expect(screen.getByRole("listbox")).toBe(popup);
          expect(screen.getAllByRole("option")).toEqual(options);
        }
        await act(async () => {
          await Promise.resolve();
        });
        changes.push(...observer.takeRecords());
        expect(changes).toHaveLength(0);
        expect(onNavigate).not.toHaveBeenCalled();
      } finally {
        observer.disconnect();
      }
      await user.keyboard("{Escape}");
      await waitFor(() => expect(trigger).toHaveFocus());
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      await user.keyboard("{ArrowDown}");
      await user.click(screen.getByRole("option", { name: administrator ? "OSM Maps" : "Map" }));
      await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"));
      expect(onNavigate).toHaveBeenCalledExactlyOnceWith(
        administrator ? "/admin/osm/storage" : "/map",
      );
    },
  );

  test.each(
    [false, true].flatMap((administrator) =>
      ["touch", "pen", "mouse"].map((pointerType) => ({ administrator, pointerType })),
    ),
  )(
    "real outside $pointerType input dismisses without suppressing later interactions (admin $administrator)",
    async ({ administrator, pointerType }) => {
      measurements(440);
      const onNavigate = vi.fn();
      const outside = vi.fn();
      render(
        <>
          <Fixture administrator={administrator} onNavigate={onNavigate} />
          <button onClick={outside}>Outside action</button>
        </>,
      );
      const user = userEvent.setup();
      const trigger = screen.getByRole("combobox");
      vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(new DOMRect(140, 20, 160, 44));
      for (const [clientX, clientY] of [
        [360, 100],
        [300, 42],
        [220, 64],
      ]) {
        trigger.focus();
        await user.keyboard("{ArrowDown}");
        pointerEvent(document.body, "pointerdown", pointerType, clientX, clientY);
        pointerEvent(document.body, "pointerup", pointerType, clientX, clientY);
        fireEvent.click(document.body, { clientX, clientY });
        await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
        await waitFor(() => expect(trigger).toHaveFocus());
      }
      expect(onNavigate).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Outside action" }));
      expect(outside).toHaveBeenCalledOnce();
    },
  );

  test.each([
    "zero width",
    "zero height",
    "hidden attribute",
    "display none",
    "visibility hidden",
    "inert ancestor",
  ])("a %s trigger cannot claim body input as its own", async (hidden) => {
    measurements(440);
    render(<Fixture />);
    const user = userEvent.setup();
    const trigger = screen.getByRole("combobox");
    const bounds = vi
      .spyOn(trigger, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(140, 20, 160, 44));
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    if (hidden === "zero width") bounds.mockReturnValue(new DOMRect(140, 20, 0, 44));
    if (hidden === "zero height") bounds.mockReturnValue(new DOMRect(140, 20, 160, 0));
    if (hidden === "hidden attribute") trigger.hidden = true;
    if (hidden === "display none") trigger.style.display = "none";
    if (hidden === "visibility hidden") trigger.style.visibility = "hidden";
    if (hidden === "inert ancestor") trigger.parentElement!.setAttribute("inert", "");
    pointerEvent(document.body, "pointerdown", "touch", 220, 42);
    pointerEvent(document.body, "pointerup", "touch", 220, 42);
    fireEvent.click(document.body, { clientX: 220, clientY: 42 });
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test.each([false, true])(
    "reserves every tab label with intrinsic trigger typography through selection, fonts and mode changes (admin %s)",
    async (administrator) => {
      const measure = measurements(440, true);
      const view = render(<Fixture administrator={administrator} />);
      const user = userEvent.setup();
      const header = view.container.querySelector("header")!;
      const labels = administrator
        ? ["Accounts", "OSM Maps", "Operations", "Settings"]
        : ["Summary", "Map", "Stats", "Data Sync"];
      const width = () => screen.getByRole("combobox").getBoundingClientRect().width;
      const initial = width();
      for (const label of labels) {
        const trigger = screen.getByRole("combobox");
        const samples = trigger.querySelector(".header-tab-width-samples")!;
        expect(samples).toHaveAttribute("aria-hidden", "true");
        expect(
          [...samples.querySelectorAll(".header-tab-face > span:first-child")].map(
            (sample) => sample.textContent,
          ),
        ).toEqual(labels);
        expect(samples.querySelectorAll("button,a,[tabindex]")).toHaveLength(0);
        await user.click(trigger);
        expect(screen.getAllByRole("option")).toHaveLength(labels.length);
        await user.click(screen.getByRole("option", { name: label }));
        await waitFor(() =>
          expect(trigger).toHaveAccessibleName(new RegExp(`navigation: ${label}$`)),
        );
        expect(trigger.querySelector(".header-tab-current > span:first-child")).toHaveTextContent(
          label,
        );
        expect(width()).toBe(initial);
        expect(header).toHaveAttribute("data-header-fit", "3");
      }
      act(() => measure.loadFont(600));
      expect(width()).toBeGreaterThan(initial);
      const loaded = width();
      act(() => measure.resize(1200));
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
      act(() => measure.resize(440));
      expect(width()).toBe(loaded);
      act(() => measure.loadFont(400));
      expect(width()).toBe(initial);
    },
  );

  test.each([false, true])(
    "progressively fits and restores every composition (admin %s)",
    (administrator) => {
      const measure = measurements(1200);
      const view = render(<Fixture administrator={administrator} />);
      const header = view.container.querySelector("header")!;
      for (const [width, fit] of [
        [1200, 0],
        [1000, 1],
        [700, 2],
        [440, 3],
        [370, 4],
        [300, 5],
        [440, 3],
        [700, 2],
        [1000, 1],
        [1200, 0],
      ]) {
        act(() => measure.resize(width));
        expect(header).toHaveAttribute("data-header-fit", String(fit));
        const navigation = screen.getByRole("navigation");
        if (fit >= 3) {
          expect(within(navigation).getByRole("combobox")).toBeInTheDocument();
          expect(within(navigation).queryByRole("link")).not.toBeInTheDocument();
        } else {
          expect(within(navigation).getAllByRole("link")).toHaveLength(4);
          expect(within(navigation).queryByRole("combobox")).not.toBeInTheDocument();
        }
      }
    },
  );

  test("remeasures font loads and retains original link hooks while compact", () => {
    const measure = measurements(700);
    const onNavigate = vi.fn();
    const view = render(<Fixture onNavigate={onNavigate} />);
    const header = view.container.querySelector("header")!;
    expect(header).toHaveAttribute("data-header-fit", "2");
    act(() => measure.loadFont(700));
    expect(header).toHaveAttribute("data-header-fit", "3");
    fireEvent.click(header.querySelector('nav a[href="/stats"]')!);
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/stats");
    expect(screen.getByRole("combobox")).toHaveAccessibleName("Primary navigation: Stats");
    act(() => measure.loadFont(400));
    expect(header).toHaveAttribute("data-header-fit", "2");
    expect(screen.getByRole("link", { name: "Stats" })).toHaveAttribute("aria-current", "page");
  });

  test.each([false, true])(
    "supports selected state, arrows, Escape and typeahead (admin %s)",
    async (administrator) => {
      measurements(440);
      const onNavigate = vi.fn();
      render(<Fixture administrator={administrator} onNavigate={onNavigate} />);
      const user = userEvent.setup();
      const trigger = screen.getByRole("combobox");
      trigger.focus();
      await user.keyboard("{ArrowDown}");
      const options = await screen.findAllByRole("option");
      expect(options[0]).toHaveAttribute("aria-current", "page");
      await user.keyboard("{ArrowDown}{Enter}");
      expect(onNavigate).toHaveBeenCalledExactlyOnceWith(
        administrator ? "/admin/osm/storage" : "/map",
      );
      await waitFor(() => expect(trigger).toHaveFocus());
      expect(trigger).toHaveTextContent(administrator ? "OSM Maps" : "Map");
      await user.keyboard("{ArrowDown}{Escape}");
      await waitFor(() => expect(trigger).toHaveFocus());
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      await user.keyboard("{ArrowDown}s{Enter}");
      expect(onNavigate).toHaveBeenLastCalledWith(
        administrator ? "/admin/settings/configuration" : "/stats",
      );
    },
  );

  test("hands focused navigation across mode changes and closes an obsolete popup", async () => {
    const measure = measurements(1200);
    render(<Fixture />);
    screen.getByRole("link", { name: "Map" }).focus();
    act(() => measure.resize(440));
    const trigger = screen.getByRole("combobox");
    expect(trigger).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await screen.findByRole("listbox");
    act(() => measure.resize(1200));
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Summary" })).toHaveFocus();
  });

  test("activates the current tab's hook without treating canceled typeahead as selection", async () => {
    measurements(440);
    const onNavigate = vi.fn();
    render(<Fixture onNavigate={onNavigate} />);
    const user = userEvent.setup();
    screen.getByRole("combobox").focus();
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/"));
    await user.keyboard("{ArrowDown}s {Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    expect(onNavigate).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "Summary" }));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(2));
    expect(onNavigate).toHaveBeenLastCalledWith("/");
  });

  test("keeps the caller's content focus handoff after dropdown navigation", async () => {
    measurements(440);
    render(
      <>
        <Fixture onNavigate={() => screen.getByRole("main").focus()} />
        <main tabIndex={-1}>Retained content</main>
      </>,
    );
    const user = userEvent.setup();
    screen.getByRole("combobox").focus();
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
