import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { TextField } from "./FormFields";

function expectCredentialAttributes(input: HTMLElement) {
  expect(input).toHaveAttribute("autocapitalize", "none");
  expect(input).toHaveAttribute("autocorrect", "off");
  expect(input).toHaveAttribute("spellcheck", "false");
}

test.each([
  ["text", "username"],
  ["password", undefined],
  ["password", "current-password"],
  ["password", "new-password"],
  ["text", "section-login username webauthn"],
])("credential type=%s autocomplete=%s renders exact keyboard attributes", (type, autoComplete) => {
  render(
    <TextField label="Credential" name="credential" type={type} autoComplete={autoComplete} />,
  );
  const input = screen.getByLabelText("Credential");
  expectCredentialAttributes(input);
  expect(input).toHaveAttribute("type", type);
  expect(input).toHaveAttribute("name", "credential");
  expect(input).toHaveAttribute("id", "credential");
  if (autoComplete) expect(input).toHaveAttribute("autocomplete", autoComplete);
  else expect(input).not.toHaveAttribute("autocomplete");
});

test.each([
  ["current-password", "Password", "password"],
  ["new-password", "Password", "password"],
  ["new-password", "Confirm password", "passwordConfirmation"],
])(
  "revealing and hiding a %s %s field preserves credential attributes and its value",
  (autoComplete, label, name) => {
    const field = (type: string) => (
      <TextField
        label={label}
        name={name}
        type={type}
        autoComplete={autoComplete}
        defaultValue=" Unchanged synthetic password! "
      />
    );
    const { rerender } = render(field("password"));
    const input = screen.getByLabelText(label);
    for (const type of ["password", "text", "password"]) {
      rerender(field(type));
      expect(screen.getByLabelText(label)).toBe(input);
      expectCredentialAttributes(input);
      expect(input).toHaveAttribute("type", type);
      expect(input).toHaveAttribute("autocomplete", autoComplete);
      expect(input).toHaveValue(" Unchanged synthetic password! ");
    }
  },
);

test.each(["name", "off", undefined])(
  "a noncredential field with autocomplete=%s retains native editing defaults",
  (autoComplete) => {
    render(<TextField label="Full name" name="fullName" autoComplete={autoComplete} />);
    const input = screen.getByLabelText("Full name");
    expect(input).not.toHaveAttribute("autocapitalize");
    expect(input).not.toHaveAttribute("autocorrect");
    expect(input).not.toHaveAttribute("spellcheck");
  },
);
