import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as Dialog from "./Dialog";
import { TextField } from "./FormFields";
import { PreferenceSelect } from "./PreferenceSelect";

const stylesheet = postcss.parse(readFileSync("src/common/styles.css", "utf8"));
let labelStyles: HTMLStyleElement;
beforeEach(() => {
  // Exercise hit testing with the production label rules, including Radix's body pointer lock.
  labelStyles = document.createElement("style");
  stylesheet.walkRules((rule) => {
    if (rule.parent?.type === "root" && rule.selector.includes(".preference-select-label"))
      labelStyles.textContent += rule.toString();
  });
  document.head.append(labelStyles);
});
afterEach(() => labelStyles.remove());

function Field({ disabled = false }: { disabled?: boolean }) {
  return (
    <PreferenceSelect
      id="theme"
      name="theme"
      label="Theme"
      defaultValue="dark"
      disabled={disabled}
      options={[
        { value: "system", label: "System" },
        { value: "light", label: "Light" },
        { value: "dark", label: "Dark" },
      ]}
    />
  );
}

async function released(trigger: HTMLElement) {
  await waitFor(() => {
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
    expect(document.body.style.pointerEvents).toBe("");
    expect(document.querySelector("[data-radix-focus-guard]")).toBeNull();
  });
}

test.each([
  ["light", "mouse"],
  ["dark", "mouse"],
  ["light", "touch"],
  ["dark", "touch"],
] as const)(
  "%s theme: actual %s label activation opens and closes exactly once",
  async (theme, input) => {
    document.documentElement.dataset.theme = theme;
    const user = userEvent.setup();
    const { container } = render(
      <form>
        <Field />
      </form>,
    );
    const trigger = screen.getByRole("combobox", { name: "Theme" });
    const label = screen.getByText("Theme", { selector: "label" });
    const forwarded = vi.fn();
    trigger.addEventListener("click", forwarded);
    expect((label as HTMLLabelElement).control).toBe(trigger);
    expect(label).not.toHaveAttribute("tabindex");
    expect(new FormData(container.querySelector("form")!).get("theme")).toBe("dark");
    const press = input === "mouse" ? "[MouseLeft>]" : "[TouchA>]";
    const release = input === "mouse" ? "[/MouseLeft]" : "[/TouchA]";

    await user.pointer([
      { target: label, keys: press },
      { target: label, keys: release },
    ]);
    const menu = screen.getByRole("listbox", { name: "Theme" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("option", { name: "Dark" })).toHaveAttribute("data-state", "checked");
    expect(document.body.style.pointerEvents).toBe("none");
    expect(getComputedStyle(label).pointerEvents).toBe("auto");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const changes: Array<string | null> = [];
    const observer = new MutationObserver((records) => {
      changes.push(...records.map((record) => record.oldValue));
    });
    observer.observe(trigger, {
      attributes: true,
      attributeFilter: ["aria-expanded"],
      attributeOldValue: true,
    });
    try {
      // A press alone must not dismiss before the same gesture's click toggles the label.
      await user.pointer({ target: label, keys: press });
      expect(screen.getByRole("listbox")).toBe(menu);
      expect(trigger).toHaveAttribute("aria-expanded", "true");
      expect(changes).toEqual([]);
      await user.pointer({ target: label, keys: release });
      await released(trigger);
      expect(changes).toEqual(["true"]);
      expect(forwarded).not.toHaveBeenCalled();
    } finally {
      observer.disconnect();
    }
    // A fresh completed activation can reopen; no delayed dismissal or focus trap survives.
    await user.pointer([
      { target: label, keys: press },
      { target: label, keys: release },
    ]);
    expect(screen.getByRole("listbox")).not.toBe(menu);
    await user.keyboard("{Escape}");
    await released(trigger);
  },
);

test("label activation after a genuine mouse trigger press still opens, with no forwarded click", async () => {
  const user = userEvent.setup();
  render(<Field />);
  const trigger = screen.getByRole("combobox", { name: "Theme" });
  await user.click(trigger);
  await user.keyboard("{Escape}");
  await released(trigger);
  await user.click(screen.getByText("Theme", { selector: "label" }));
  expect(screen.getByRole("listbox", { name: "Theme" })).toBeInTheDocument();
  await user.click(screen.getByRole("option", { name: "Light" }));
  await released(trigger);
  expect(trigger).toHaveTextContent("Light");
});

test.each(["mouse", "touch"])(
  "%s outside dismissal releases the select and preserves native editing/copy",
  async (input) => {
    const user = userEvent.setup();
    render(
      <>
        <Field />
        <TextField name="notes" label="Notes" defaultValue="Copy these notes" />
      </>,
    );
    const trigger = screen.getByRole("combobox", { name: "Theme" });
    await user.click(screen.getByText("Theme", { selector: "label" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // The document surface remains hit-testable while Select blocks the body underneath it.
    await user.pointer({
      target: document.documentElement,
      keys: input === "mouse" ? "[MouseLeft]" : "[TouchA]",
    });
    await released(trigger);
    const editor = screen.getByRole("textbox", { name: "Notes" });
    await user.click(editor);
    await user.keyboard("{Control>}a{/Control}");
    expect((editor as HTMLInputElement).selectionStart).toBe(0);
    expect((editor as HTMLInputElement).selectionEnd).toBe("Copy these notes".length);
    expect(fireEvent.copy(editor)).toBe(true);
    await user.keyboard("Replacement");
    expect(editor).toHaveValue("Replacement");
    expect(editor).toHaveFocus();
  },
);

test("keyboard focus, closed/open typeahead, arrow selection and form values stay native to Select", async () => {
  const user = userEvent.setup();
  const changed = vi.fn();
  function Form() {
    const [value, setValue] = useState("dark");
    return (
      <form>
        <button type="button">Before</button>
        <PreferenceSelect
          id="theme"
          name="theme"
          label="Theme"
          defaultValue="dark"
          value={value}
          onValueChange={(next) => {
            setValue(next);
            changed(next);
          }}
          options={[
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
        />
        <button type="button">After</button>
      </form>
    );
  }
  const { container } = render(<Form />);
  const trigger = screen.getByRole("combobox", { name: "Theme" });
  await user.tab();
  expect(screen.getByRole("button", { name: "Before" })).toHaveFocus();
  await user.tab();
  expect(trigger).toHaveFocus();
  await user.keyboard("l");
  expect(trigger).toHaveTextContent("Light");
  await user.keyboard("{ArrowDown}");
  await waitFor(() => expect(screen.getByRole("option", { name: "Light" })).toHaveFocus());
  await user.keyboard("d");
  await waitFor(() => expect(screen.getByRole("option", { name: "Dark" })).toHaveFocus());
  await user.keyboard("{ArrowUp}{Enter}");
  await released(trigger);
  expect(trigger).toHaveTextContent("Light");
  expect(new FormData(container.querySelector("form")!).get("theme")).toBe("light");
  expect(changed).toHaveBeenCalledTimes(1);
  await user.tab();
  expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  await user.tab({ shift: true });
  await user.keyboard("{Enter}");
  expect(screen.getByRole("listbox")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await released(trigger);
});

test.each(["prop", "fieldset"])(
  "a %s-disabled select cannot be activated through its label",
  async (mode) => {
    const user = userEvent.setup();
    render(
      <fieldset disabled={mode === "fieldset"}>
        <Field disabled={mode === "prop"} />
      </fieldset>,
    );
    await user.click(screen.getByText("Theme", { selector: "label" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Theme" })).toBeDisabled();
  },
);

test("touch label toggling releases the nested Select focus scope back to its owning dialog", async () => {
  const user = userEvent.setup();
  render(
    <Dialog.Root>
      <Dialog.Trigger>Preferences</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Content aria-describedby={undefined}>
          <Dialog.Title>Preferences editor</Dialog.Title>
          <Field />
          <TextField name="notes" label="Notes" />
          <Dialog.Close>Cancel</Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>,
  );
  const launcher = screen.getByRole("button", { name: "Preferences" });
  await user.click(launcher);
  const trigger = screen.getByRole("combobox", { name: "Theme" });
  const label = screen.getByText("Theme", { selector: "label" });
  for (let cycle = 0; cycle < 2; cycle++) {
    await user.pointer({ target: label, keys: "[TouchA]" });
    expect(screen.getByRole("listbox", { name: "Theme" })).toBeInTheDocument();
    await user.pointer({ target: label, keys: "[TouchA]" });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(trigger).toHaveFocus();
    });
    expect(screen.getByRole("dialog", { name: "Preferences editor" })).toBeInTheDocument();
    expect(document.body.style.pointerEvents).toBe("none");
    await user.click(screen.getByRole("textbox", { name: "Notes" }));
    await user.keyboard("x");
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("x".repeat(cycle + 1));
  }
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(launcher).toHaveFocus();
    expect(document.body.style.pointerEvents).toBe("");
    expect(document.querySelector("[data-radix-focus-guard]")).toBeNull();
  });
});

test("only select labels suppress tap highlight/selection and their text keeps the shared theme color", () => {
  const declarations = (selector: string) => {
    const values: Record<string, string> = {};
    stylesheet.walkRules((rule) => {
      if (rule.selector === selector)
        rule.walkDecls((decl) => {
          values[decl.prop] = decl.value;
        });
    });
    return values;
  };
  expect(declarations(".preference-select-label")).toEqual({
    cursor: "pointer",
    "-webkit-tap-highlight-color": "transparent",
  });
  expect(declarations('.preference-select-label[data-state="open"]')).toEqual({
    "pointer-events": "auto",
  });
  expect(declarations(".field label,\n.field-label").color).toBe("var(--text)");
  let scopedSelection = false;
  stylesheet.walkAtRules("supports", (supports) => {
    if (supports.params !== "(-webkit-touch-callout: none)") return;
    supports.walkRules((rule) => {
      if (!rule.selector.includes(".preference-select-label")) return;
      scopedSelection = true;
      expect(rule.selector).not.toMatch(/(?:^|,)\s*label(?:\s|,|$)/);
      const values: Record<string, string> = {};
      rule.walkDecls((decl) => {
        values[decl.prop] = decl.value;
      });
      expect(values).toEqual({
        "-webkit-user-select": "none",
        "user-select": "none",
        "-webkit-touch-callout": "none",
      });
    });
  });
  expect(scopedSelection).toBe(true);
});
