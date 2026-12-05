import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { HeaderBrandLink } from "./HeaderBrandLink";
import { Mark } from "./AccountMenu";

function setup(home: string) {
  const navigate = vi.fn();
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  render(
    <HeaderBrandLink home={home} onNavigate={navigate}>
      <Mark compact />
      <span>Workouts Explorer</span>
    </HeaderBrandLink>,
  );
  return { navigate, open, link: screen.getByRole("link", { name: "Workouts Explorer" }) };
}

describe.each(["/", "/admin"])("header brand at %s", (home) => {
  test.each([".mark span", ".wordmark > span"])(
    "Shift-clicking %s opens Swagger without navigating the workspace",
    (selector) => {
      const { navigate, open, link } = setup(home);
      fireEvent.click(document.querySelector(selector)!, { shiftKey: true, button: 0 });
      expect(open).toHaveBeenCalledExactlyOnceWith("/swagger", "_blank", "noopener,noreferrer");
      expect(navigate).not.toHaveBeenCalled();
      expect(link).toHaveAttribute("href", home);
    },
  );

  test("ordinary activation navigates home without opening a new tab", () => {
    const { navigate, open, link } = setup(home);
    fireEvent.click(link);
    expect(navigate).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });

  test.each(["ctrlKey", "metaKey", "altKey"])("%s retains native link behavior", (modifier) => {
    const { navigate, open, link } = setup(home);
    let prevented: boolean | undefined;
    document.addEventListener(
      "click",
      (event) => {
        prevented = event.defaultPrevented;
        // Observe React's result, then stop jsdom's unsupported native navigation.
        event.preventDefault();
      },
      { once: true },
    );
    fireEvent.click(link, { [modifier]: true });
    expect(prevented).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
