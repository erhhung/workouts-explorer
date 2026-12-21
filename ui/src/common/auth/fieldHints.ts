export const USERNAME_HINT = "3-32 letters, numbers, dots, underscores or hyphens";

export function passwordFieldHint(minimum: number) {
  return `At least ${minimum} letters, numbers, punctuations or spaces`;
}
