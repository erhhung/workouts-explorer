import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { NoticeDismissButton } from "./NoticeDismissButton";

test("pending notice dismissal stays blocked and restores its accessible keyboard action", async () => {
  const onDismiss = vi.fn();
  const view = render(
    <NoticeDismissButton label="Dismiss warning" pending onDismiss={onDismiss} />,
  );
  const pending = screen.getByRole("button", { name: "Dismissing..." });
  expect(pending).toBeDisabled();
  expect(pending).toHaveAttribute("aria-busy", "true");
  await userEvent.click(pending);
  expect(onDismiss).not.toHaveBeenCalled();
  view.rerender(<NoticeDismissButton label="Dismiss warning" onDismiss={onDismiss} />);
  const button = screen.getByRole("button", { name: "Dismiss warning" });
  expect(button).toHaveTextContent("×");
  expect(button).not.toHaveAttribute("title");
  button.focus();
  await userEvent.keyboard("{Enter}");
  expect(onDismiss).toHaveBeenCalledOnce();
});
