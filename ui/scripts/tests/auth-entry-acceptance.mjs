import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const base = process.env.UI_BASE_URL ?? "https://entry-fixture.example.test";
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/auth-entry");
const localAssets = process.env.UI_DIST_FIXTURE !== "0";
const fixture = await readFile(path.join(root, "src/App.test.tsx"), "utf8");
const { publicConfig } = new Function(
  ts.transpileModule(
    fixture.slice(fixture.indexOf("const session ="), fixture.indexOf("function json(")) +
      ";return { publicConfig };",
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText,
)();
const token = "r".repeat(43);
const profiles = [
  [320, 640],
  [744, 1133],
  [1133, 744],
  [820, 1180],
  [1180, 820],
  [834, 1194],
  [1194, 834],
  [834, 1210],
  [1210, 834],
  [834, 1124],
  [1124, 834],
  [1024, 1366],
  [1366, 1024],
  [1032, 1376],
  [1376, 1032],
  [1440, 1000],
].filter(
  ([width, height]) =>
    !process.env.UI_AUTH_VIEWPORT || process.env.UI_AUTH_VIEWPORT === `${width}x${height}`,
);
await mkdir(output, { recursive: true });
assert.ok(
  process.env.PLAYWRIGHT_WS,
  "Set PLAYWRIGHT_WS to the designated Playwright server endpoint",
);
const browser = await chromium.connect(process.env.PLAYWRIGHT_WS),
  results = [];
try {
  for (const [width, height] of profiles)
    for (const theme of ["light", "dark"]) {
      const name = `${width}x${height}-${theme}`,
        touch = width !== 1440;
      const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: touch,
        isMobile: touch,
        colorScheme: theme,
        reducedMotion: "reduce",
        ignoreHTTPSErrors: process.env.UI_ACCEPTANCE_IGNORE_HTTPS_ERRORS === "1",
      });
      const page = await context.newPage(),
        errors = [],
        posts = [];
      await context.addInitScript((theme) => {
        try {
          localStorage.setItem("workouts-explorer.theme", theme);
        } catch {}
      }, theme);
      page.on("pageerror", (error) => errors.push(String(error)));
      await context.route("**/*", async (route) => {
        const request = route.request(),
          p = new URL(request.url()).pathname,
          method = request.method();
        const json = (body, status = 200) =>
          route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
        if (p.startsWith("/api/")) {
          if (method === "POST") posts.push({ path: p, body: request.postDataJSON() });
          if (p === "/api/config") return json(publicConfig);
          if (p === "/api/session" || p === "/api/admin/session")
            return json({ title: "Unauthorized" }, 401);
          if (p === `/api/invitations/${token}`)
            return json({ email: "entry@example.test", expiresAt: "2099-01-01T00:00:00Z" });
          if (p === "/api/registrations" && method === "POST") return json({}, 201);
          if (p === "/api/password-resets/identity" && method === "POST")
            return json({ username: "entryrunner" });
          throw Error(`Unexpected fixture request ${method} ${p}`);
        }
        if (!localAssets) return route.continue();
        const file = p.startsWith("/assets/")
          ? p.slice(1)
          : p === "/build-info.json"
            ? "build-info.json"
            : "index.html";
        return route.fulfill({
          contentType: file.endsWith(".js")
            ? "application/javascript"
            : file.endsWith(".css")
              ? "text/css"
              : file.endsWith(".woff2")
                ? "font/woff2"
                : file.endsWith(".json")
                  ? "application/json"
                  : "text/html",
          body: await readFile(path.join(root, "dist", file)),
        });
      });
      const geometry = async () => {
        await page.evaluate(() => document.fonts.ready);
        const value = await page.evaluate(() => {
          const heading = document.querySelector("h1"),
            range = document.createRange();
          range.selectNodeContents(heading);
          return {
            theme: document.documentElement.dataset.theme,
            width: innerWidth,
            documentWidth: document.documentElement.scrollWidth,
            title: heading.textContent,
            titleLines: range.getClientRects().length,
            titleWidth: heading.clientWidth,
            titleExtent: heading.scrollWidth,
            fields: [...document.querySelectorAll("form input")].map((input) => ({
              name: input.name,
              type: input.type,
              autoComplete: input.getAttribute("autocomplete"),
              autoCapitalize: input.getAttribute("autocapitalize"),
              autoCorrect: input.getAttribute("autocorrect"),
              spellCheck: input.getAttribute("spellcheck"),
              rect: input.getBoundingClientRect().toJSON(),
            })),
            button: {
              justify: getComputedStyle(document.querySelector("button.primary")).justifyContent,
              rect: document.querySelector("button.primary").getBoundingClientRect().toJSON(),
            },
          };
        });
        assert.ok(value.documentWidth <= value.width + 1, JSON.stringify(value));
        assert.equal(value.theme, theme);
        assert.equal(value.titleLines, 1, JSON.stringify(value));
        assert.ok(value.titleExtent <= value.titleWidth + 1, JSON.stringify(value));
        assert.equal(value.button.justify, "center");
        for (const field of value.fields) {
          assert.ok(Math.abs(field.rect.width - value.fields[0].rect.width) < 1);
          if (
            field.type === "password" ||
            field.autoComplete
              ?.split(/\s+/)
              .some((token) => ["username", "current-password", "new-password"].includes(token))
          ) {
            assert.equal(field.autoCapitalize, "none", field.name);
            assert.equal(field.autoCorrect, "off", field.name);
            assert.equal(field.spellCheck, "false", field.name);
          }
        }
        return value;
      };
      try {
        await page.goto(new URL(`/register?token=${token}`, base).href);
        const create = page.getByRole("button", { name: "Create account", exact: true });
        await expect(create).toBeDisabled();
        await expect(
          page.getByText("Enter your name and signin credentials.", { exact: true }),
        ).toBeVisible();
        const registration = await geometry();
        await expect(page.getByLabel("Username", { exact: true })).toHaveAttribute(
          "placeholder",
          "3-32 letters, numbers, dots, underscores or hyphens",
        );
        await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
          "placeholder",
          "At least 12 letters, numbers, punctuations or spaces",
        );
        assert.equal(registration.title, "Begin your own atlas");
        assert.deepEqual(
          registration.fields.map((f) => f.name),
          ["email", "fullName", "username", "password", "passwordConfirmation"],
        );
        assert.ok(registration.fields[3].rect.bottom <= registration.fields[4].rect.top);
        await page.screenshot({
          path: path.join(output, `${name}-registration.png`),
          fullPage: true,
        });
        for (const label of ["Full name", "Username", "Password", "Confirm password"])
          await expect(page.getByLabel(label, { exact: true })).toHaveAttribute(
            "aria-invalid",
            "false",
          );
        for (const label of ["Full name", "Username", "Password", "Confirm password"]) {
          const input = page.getByLabel(label, { exact: true });
          await input.focus();
          await input.press("Tab");
          await expect(input).toHaveAttribute("aria-invalid", "true");
          await input.focus();
          const colors = await input.evaluate((node) => {
            const marker = document.createElement("span");
            marker.style.color = "var(--error)";
            node.parentElement.append(marker);
            const expected = getComputedStyle(marker).color;
            marker.remove();
            return { actual: getComputedStyle(node).borderTopColor, expected };
          });
          assert.equal(colors.actual, colors.expected, `${label}: ${JSON.stringify(colors)}`);
        }
        await page.getByLabel("Full name", { exact: true }).fill("Entry Reviewer");
        await page.getByLabel("Username", { exact: true }).fill("entry.runner");
        await page.getByLabel("Password", { exact: true }).fill("a secure new password");
        const confirmation = page.getByLabel("Confirm password", { exact: true });
        await expect(page.locator("#passwordConfirmation-error")).toHaveCount(0);
        await confirmation.fill("mismatch");
        await expect(page.locator("#passwordConfirmation-error")).toHaveText(
          "Passwords do not match",
        );
        await expect(create).toBeDisabled();
        await confirmation.fill("a secure new password");
        await expect(create).toBeEnabled();
        await create.click();
        await expect(page).toHaveURL(/\/login\?registered=1$/);
        const signIn = page.getByRole("button", { name: "Sign in", exact: true });
        await expect(signIn).toBeDisabled();
        const login = await geometry();
        const username = page.getByLabel("Username", { exact: true }),
          password = page.getByLabel("Password", { exact: true });
        await username.fill("?");
        await expect(signIn).toBeDisabled();
        await password.fill(" ");
        await expect(signIn).toBeEnabled();
        await signIn.click();
        await expect(page.getByRole("alert")).toBeVisible();
        for (const input of [username, password]) {
          await expect(input).toHaveAttribute("aria-invalid", "false");
          assert.equal(await input.getAttribute("minlength"), null);
          assert.equal(await input.getAttribute("pattern"), null);
        }
        assert.deepEqual(posts.find((p) => p.path === "/api/session").body, {
          username: "?",
          password: " ",
        });
        await password.fill("");
        await expect(signIn).toBeDisabled();
        await page.screenshot({ path: path.join(output, `${name}-login.png`), fullPage: true });
        await page.goto(new URL(`/reset-password?token=${token}`, base).href);
        await expect(
          page.getByRole("button", { name: "Reset password", exact: true }),
        ).toBeDisabled();
        await expect(page.getByLabel("New password", { exact: true })).toHaveAttribute(
          "placeholder",
          "At least 12 letters, numbers, punctuations or spaces",
        );
        const reset = await geometry();
        await page.screenshot({ path: path.join(output, `${name}-reset.png`), fullPage: true });
        assert.deepEqual(errors, []);
        results.push({
          name,
          registration,
          login,
          reset,
          syntheticPosts: posts.map((post) => post.path),
        });
      } catch (error) {
        await page.screenshot({ path: path.join(output, `${name}-failure.png`), fullPage: true });
        await writeFile(
          path.join(output, `${name}-failure.txt`),
          await page.locator("body").innerText(),
        );
        throw error;
      } finally {
        await context.close();
        await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
      }
    }
  console.log(JSON.stringify({ cases: results.length, output }));
} finally {
  await browser.close();
}
