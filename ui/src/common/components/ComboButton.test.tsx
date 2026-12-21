import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ComboButton } from "./ComboButton";

afterEach(cleanup);

test("primary and alternate actions dispatch their own values without changing the default", async () => {
  const action = vi.fn();
  render(
    <ComboButton
      label="Start sync"
      value="sync"
      menuLabel="More actions"
      alternatives={[{ label: "Upload files", value: "upload" }]}
      onAction={action}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Start sync" }));
  expect(action).toHaveBeenLastCalledWith("sync");
  await userEvent.click(screen.getByRole("button", { name: "More actions" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Upload files" }));
  expect(action).toHaveBeenLastCalledWith("upload");
  expect(action).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: "Start sync" })).toBeEnabled();
});

test("a disabled default action leaves alternatives accessible and only submit actions submit the form", async () => {
  const submit = vi.fn((event) => event.preventDefault()),
    action = vi.fn();
  render(
    <form onSubmit={submit}>
      <ComboButton
        label="Post"
        value="post"
        type="submit"
        primaryDisabled
        menuLabel="Save options"
        alternatives={[{ label: "Save as draft", value: "draft" }]}
        onAction={action}
      />
    </form>,
  );
  expect(screen.getByRole("button", { name: "Post" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Save options" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Save as draft" }));
  expect(action).toHaveBeenCalledWith("draft");
  expect(submit).not.toHaveBeenCalled();
});
