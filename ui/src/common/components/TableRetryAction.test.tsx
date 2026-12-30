import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { expect, test, vi } from "vitest";
import { TableRetryAction } from "./TableRetryAction";

test.each(["light", "dark"])(
  "Retry uses the standard primary action in %s and activates once by keyboard",
  async (theme) => {
    document.documentElement.dataset.theme = theme;
    const retry = vi.fn(),
      focus = createRef<HTMLButtonElement>();
    render(
      <>
        <button ref={focus}>Return target</button>
        <TableRetryAction onRetry={retry} focusRef={focus} />
      </>,
    );
    const button = screen.getByRole("button", { name: "Retry" });
    expect(button).toHaveClass("primary", "table-retry-action");
    expect(button).not.toHaveClass("secondary", "status-badge");
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(retry).toHaveBeenCalledOnce();
    expect(focus.current).toHaveFocus();
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledOnce();
  },
);

test("duplicate clicks are locked until a new failure identity is supplied", () => {
  const retry = vi.fn(),
    first = new Error("First failure"),
    second = new Error("Same message");
  const view = render(<TableRetryAction onRetry={retry} retryKey={first} />);
  const button = screen.getByRole("button", { name: "Retry" });
  act(() => {
    fireEvent.click(button);
    fireEvent.click(button);
  });
  expect(retry).toHaveBeenCalledOnce();
  expect(button).toBeDisabled();
  view.rerender(<TableRetryAction onRetry={retry} retryKey={first} />);
  fireEvent.click(button);
  expect(retry).toHaveBeenCalledOnce();
  view.rerender(<TableRetryAction onRetry={retry} retryKey={second} />);
  fireEvent.click(button);
  expect(retry).toHaveBeenCalledTimes(2);
});

test("a disabled or retired action cannot replay a stale callback", () => {
  const old = vi.fn(),
    current = vi.fn();
  const view = render(<TableRetryAction onRetry={old} disabled />);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(old).not.toHaveBeenCalled();
  view.rerender(<TableRetryAction key="old" onRetry={old} />);
  const retired = screen.getByRole("button", { name: "Retry" });
  view.rerender(<TableRetryAction key="new" onRetry={current} />);
  fireEvent.click(retired);
  expect(old).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(current).toHaveBeenCalledOnce();
});

test("rejected retries and recovery completing during editing do not steal focus", async () => {
  const focus = createRef<HTMLButtonElement>(),
    rejected = vi.fn(() => false);
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const view = render(
    <>
      <button ref={focus}>Return target</button>
      <input aria-label="Editor" />
      <TableRetryAction onRetry={rejected} focusRef={focus} />
    </>,
  );
  const retry = screen.getByRole("button", { name: "Retry" });
  retry.focus();
  fireEvent.click(retry);
  expect(retry).toHaveFocus();
  expect(retry).toBeEnabled();
  view.rerender(
    <>
      <button ref={focus}>Return target</button>
      <input aria-label="Editor" />
      <TableRetryAction onRetry={() => pending} focusRef={focus} />
    </>,
  );
  const editor = screen.getByRole("textbox", { name: "Editor" });
  editor.focus();
  fireEvent.click(retry);
  await act(async () => finish());
  expect(editor).toHaveFocus();
  view.rerender(
    <>
      <button ref={focus}>Return target</button>
      <input aria-label="Editor" />
      <TableRetryAction key="handoff" onRetry={() => editor.focus()} focusRef={focus} />
    </>,
  );
  const handoff = screen.getByRole("button", { name: "Retry" });
  handoff.focus();
  fireEvent.click(handoff);
  expect(editor).toHaveFocus();
});
