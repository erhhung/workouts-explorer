import { cleanup, fireEvent, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { AccountMenu } from "./AccountMenu";

afterEach(cleanup);
test.each([
  ["demo user", "D"],
  ["  éloïse north", "É"],
  ["ßandra Stone", "S"],
])("fallback avatar for %s uses one uppercase character", (fullName, initial) => {
  const { container } = render(
    <AccountMenu
      profile={{ id: "owner", fullName, username: "demo", email: "demo@example.test" }}
      theme="dark"
      triggerRef={createRef()}
      onPreferences={vi.fn()}
      onSwitchTheme={vi.fn()}
      onAbout={vi.fn()}
      onSignout={vi.fn()}
      signingOut={false}
    />,
  );
  fireEvent.error(container.querySelector("img")!);
  expect(container.querySelector(".avatar-visual > span")).toHaveTextContent(initial);
  expect(Array.from(container.querySelector(".avatar-visual > span")!.textContent!)).toHaveLength(
    1,
  );
});
