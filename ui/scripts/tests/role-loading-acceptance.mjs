import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const base = process.env.UI_BASE_URL ?? "http://localhost:5173";
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/role-loading");
const fixtureAssets = process.env.UI_DIST_FIXTURE === "1";
await mkdir(output, { recursive: true });
function extract(source, start, end, names) {
  return new Function(
    ts.transpileModule(
      source.slice(source.indexOf(start), source.indexOf(end)) + `;return {${names}};`,
      {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
      },
    ).outputText,
  )();
}
const owner = extract(
  await readFile(path.join(root, "src/App.test.tsx"), "utf8"),
  "const session =",
  "function json(",
  "session,profile,preferences,publicConfig,dataSync,emptyJobs,emptySummary,emptyWorkouts",
);
const admin = extract(
  await readFile(path.join(root, "src/admin/AdminApp.test.tsx"), "utf8"),
  "const admin =",
  "const applicationSettings",
  "admin,config,users",
);
const stats = extract(
  await readFile(path.join(root, "src/user/stats/ConsistencyReport.test.tsx"), "utf8"),
  "const preferences:",
  "function setup(",
  "report",
);
const browser = process.env.PLAYWRIGHT_WS
  ? await chromium.connect(process.env.PLAYWRIGHT_WS, {
      headers: { "x-playwright-browser": "chromium" },
    })
  : await chromium.launch();
const results = [];
const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function setup(authentication, failure) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  const requests = [],
    resources = [],
    errors = [];
  const state = { failure };
  context.on("page", (page) => {
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("request", (request) => {
      if (["script", "stylesheet"].includes(request.resourceType()))
        resources.push(new URL(request.url()).pathname);
    });
  });
  await context.route(new URL("/**", base).href, async (route) => {
    const request = route.request(),
      p = new URL(request.url()).pathname;
    if (p.startsWith("/swagger") || p === "/api/openapi.yaml") return route.continue();
    if (p.startsWith("/api/")) {
      requests.push({ path: p, method: request.method() });
      if (p.endsWith("/avatar")) return route.fulfill({ status: 204 });
      if (p === "/api/session")
        return authentication === "user" || authentication === "both"
          ? json(route, owner.session)
          : json(route, { title: "Unauthorized" }, 401);
      if (p === "/api/admin/session")
        return authentication === "admin" || authentication === "both"
          ? json(route, admin.admin)
          : json(route, { title: "Unauthorized" }, 401);
      assert.equal(request.method(), "GET", `Unexpected domain mutation ${request.method()} ${p}`);
      const body =
        p === "/api/config"
          ? admin.config
          : p === "/api/admin/me"
            ? {
                id: admin.admin.identity.id,
                username: "admin",
                fullName: "Administrator",
                email: "admin@example.test",
                avatarUrl: "/api/admin/me/avatar",
              }
            : p === "/api/admin/me/preferences"
              ? { ...owner.preferences, initialized: true }
              : p === "/api/admin/config"
                ? {
                    passwordMinimumLength: 12,
                    pageSizeMaximum: 100,
                    sessionLifetimeSeconds: 21600,
                    pollingIntervalSeconds: 30,
                    mapFamilies: [],
                  }
                : p === "/api/admin/directory"
                  ? admin.users
                  : p === "/api/admin/announcements"
                    ? {
                        items: [],
                        pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
                      }
                    : p === "/api/me"
                      ? owner.profile
                      : p === "/api/me/preferences"
                        ? owner.preferences
                        : p === "/api/summary"
                          ? owner.emptySummary
                          : p === "/api/workouts"
                            ? owner.emptyWorkouts
                            : p === "/api/data-sync"
                              ? owner.dataSync
                              : p === "/api/jobs"
                                ? owner.emptyJobs
                                : p === "/api/stats/consistency"
                                  ? stats.report()
                                  : { items: [] };
      return json(route, body);
    }
    const script = request.resourceType() === "script";
    if (script && state.hold && p.includes(state.hold)) {
      state.moduleRequested = true;
      await new Promise((resolve) => (state.release = resolve));
    }
    if (script && state.failure && p.includes(state.failure)) return route.abort("failed");
    if (!fixtureAssets) return route.continue();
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
  return { context, page: await context.newPage(), requests, resources, errors, state };
}
const navigate = (page, target) =>
  page.evaluate((target) => {
    history.pushState(null, "", target);
    dispatchEvent(new PopStateEvent("popstate"));
  }, target);
const contains = (resources, name) => resources.some((file) => file.includes(name));

async function sharedStyles(page) {
  const metrics = await page.evaluate(() => {
    const colors = [];
    for (const disabled of ["native", "aria", "data"]) {
      const button = document.createElement("button"),
        icon = document.createElement("span"),
        expected = document.createElement("span");
      button.className = "preference-select-trigger";
      if (disabled === "native") button.disabled = true;
      else button.setAttribute(disabled === "aria" ? "aria-disabled" : "data-disabled", "true");
      icon.className = "preference-select-icon";
      icon.textContent = "v";
      expected.style.color = "var(--disabled)";
      button.append(icon, expected);
      document.body.append(button);
      colors.push({
        disabled,
        actual: getComputedStyle(icon).color,
        expected: getComputedStyle(expected).color,
      });
      button.remove();
    }
    return colors;
  });
  for (const item of metrics)
    assert.equal(item.actual, item.expected, `Shared disabled ${item.disabled} select chevron`);
  await page.keyboard.press("Tab");
  const focus = page.locator(".app-header .wordmark");
  if (await focus.count()) {
    await focus.focus();
    assert.equal(
      await focus.evaluate((node) => getComputedStyle(node).outlineWidth),
      "3px",
      "Shared keyboard outline must work without the other role's CSS",
    );
  }
}

try {
  for (const target of ["/login", "/admin/accounts/users"]) {
    const { context, page, resources, errors } = await setup("none");
    await page.goto(new URL(target, base).href);
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    await sharedStyles(page);
    assert.equal(contains(resources, "AdminApp"), false);
    assert.equal(contains(resources, "UserApp"), false);
    assert.equal(contains(resources, "maplibre"), false);
    assert.deepEqual(errors, []);
    results.push({ flow: "unauthenticated", target, roleResourcesAbsent: true, resources });
    await context.close();
  }
  {
    const { context, page, resources, requests, errors } = await setup("user");
    const transitions = [];
    await page.goto(new URL("/", base).href);
    await page.getByRole("heading", { name: "Workout log", exact: true }).waitFor();
    await sharedStyles(page);
    await page.locator(".summary-page").evaluate((node) => {
      window.retainedSummary = node;
    });
    assert.equal(contains(resources, "Admin"), false);
    for (const name of ["StatsPage", "DataSync", "MapPage", "maplibre"])
      assert.equal(contains(resources, name), false);
    const initial = [...resources];
    let started = await page.evaluate(() => performance.now());
    await navigate(page, "/data-sync");
    await page.getByRole("heading", { name: "Start a sync", exact: true }).waitFor();
    transitions.push({
      target: "/data-sync",
      visit: "first",
      readyMs: await page.evaluate((start) => performance.now() - start, started),
    });
    assert.equal(contains(resources, "DataSync"), true);
    assert.equal(contains(resources, "StatsPage"), false);
    started = await page.evaluate(() => performance.now());
    await navigate(page, "/stats");
    await page.getByRole("heading", { name: "Consistency", exact: true }).waitFor();
    const stateFont = await page.evaluate(() => {
      const node = document.createElement("div");
      node.className = "consistency-chart consistency-placeholder content-state-message";
      node.textContent = "Report unavailable.";
      document.body.append(node);
      const font = getComputedStyle(node).fontSize;
      node.remove();
      return font;
    });
    assert.equal(
      stateFont,
      "17.6px",
      "Shared state typography must override a feature surface's default font",
    );
    transitions.push({
      target: "/stats",
      visit: "first",
      readyMs: await page.evaluate((start) => performance.now() - start, started),
    });
    assert.equal(contains(resources, "StatsPage"), true);
    assert.equal(contains(resources, "maplibre"), false);
    await navigate(page, "/");
    await page.getByRole("heading", { name: "Workout log", exact: true }).waitFor();
    assert.equal(
      await page.locator(".summary-page").evaluate((node) => node === window.retainedSummary),
      true,
    );
    const count = resources.length;
    started = await page.evaluate(() => performance.now());
    await navigate(page, "/data-sync");
    await page.getByRole("heading", { name: "Start a sync", exact: true }).waitFor();
    transitions.push({
      target: "/data-sync",
      visit: "retained",
      readyMs: await page.evaluate((start) => performance.now() - start, started),
    });
    assert.equal(resources.length, count);
    assert.equal(
      requests.some((request) => request.path.startsWith("/api/admin/")),
      false,
    );
    assert.deepEqual(errors, []);
    results.push({
      flow: "user",
      initial,
      resources,
      transitions,
      firstUseTabs: true,
      retainedDOM: true,
      noRevisitDownloads: true,
      roleIsolation: true,
    });
    await context.close();
  }
  {
    const { context, page, resources, requests, errors } = await setup("admin");
    const transitions = [];
    await page.goto(new URL("/admin/accounts/users", base).href);
    await page.getByText("Avery Stone", { exact: true }).waitFor();
    await sharedStyles(page);
    await page.locator(".admin-users").evaluate((node) => {
      window.retainedUsers = node;
    });
    for (const name of [
      "UserApp",
      "Summary",
      "StatsPage",
      "DataSync",
      "AdminAnnouncements",
      "AdminOSMRegions",
      "maplibre",
    ])
      assert.equal(contains(resources, name), false);
    const initial = [...resources];
    let started = await page.evaluate(() => performance.now());
    await navigate(page, "/admin/operations/announcements");
    await page.getByText("No announcements to display.", { exact: true }).waitFor();
    transitions.push({
      target: "/admin/operations/announcements",
      visit: "first",
      readyMs: await page.evaluate((start) => performance.now() - start, started),
    });
    assert.equal(contains(resources, "AdminAnnouncements"), true);
    assert.equal(contains(resources, "AdminOSMRegions"), false);
    started = await page.evaluate(() => performance.now());
    await navigate(page, "/admin/accounts/users");
    await page.getByText("Avery Stone", { exact: true }).waitFor();
    transitions.push({
      target: "/admin/accounts/users",
      visit: "retained",
      readyMs: await page.evaluate((start) => performance.now() - start, started),
    });
    assert.equal(
      await page.locator(".admin-users").evaluate((node) => node === window.retainedUsers),
      true,
    );
    assert.equal(
      requests.some(
        (request) => request.path === "/api/session" || request.path.startsWith("/api/me"),
      ),
      false,
    );
    assert.deepEqual(errors, []);
    results.push({
      flow: "admin",
      initial,
      resources,
      transitions,
      firstUseSections: true,
      retainedDOM: true,
      roleIsolation: true,
    });
    await context.close();
  }
  for (const order of [
    ["/", "/admin/accounts/users", "/"],
    ["/admin/accounts/users", "/", "/admin/accounts/users"],
  ]) {
    const { context, page, resources, errors } = await setup("both");
    const views = [];
    for (let index = 0; index < order.length; index++) {
      const target = order[index];
      if (index === 0) await page.goto(new URL(target, base).href);
      else await navigate(page, target);
      if (target === "/")
        await page.getByRole("heading", { name: "Workout log", exact: true }).waitFor();
      else await page.getByText("Avery Stone", { exact: true }).waitFor();
      views.push(
        await page.locator(".app-header").evaluate((node) => ({
          height: node.getBoundingClientRect().height,
          color: getComputedStyle(node).backgroundColor,
          font: getComputedStyle(node).fontFamily,
        })),
      );
      assert.equal(await page.locator(".owner-shell").count(), target === "/" ? 1 : 0);
      assert.equal(await page.locator(".admin-shell").count(), target === "/" ? 0 : 1);
    }
    assert.deepEqual(views[0], views[2]);
    assert.deepEqual(errors, []);
    results.push({
      flow: "role-switch",
      order,
      sameHeaderOnReturn: true,
      privateShellUnmounted: true,
      resources,
    });
    await context.close();
  }
  for (const role of ["user", "admin"]) {
    const { context, page, requests, state } = await setup(role);
    state.hold = role === "user" ? "UserApp" : "AdminApp";
    await page.goto(new URL(role === "user" ? "/" : "/admin/accounts/users", base).href, {
      waitUntil: "domcontentloaded",
    });
    const profile = role === "user" ? "/api/me" : "/api/admin/me";
    for (
      let attempt = 0;
      attempt < 120 &&
      !(
        state.moduleRequested &&
        requests.some((request) => request.path === profile) &&
        requests.some((request) => request.path === profile + "/preferences")
      );
      attempt++
    )
      await page.waitForTimeout(25);
    assert.equal(state.moduleRequested, true);
    assert.equal(
      requests.some((request) => request.path === profile),
      true,
    );
    assert.equal(
      requests.some((request) => request.path === profile + "/preferences"),
      true,
    );
    assert.equal(
      requests.some((request) =>
        ["/api/workouts", "/api/summary", "/api/admin/directory"].includes(request.path),
      ),
      false,
    );
    assert.equal(await page.locator(".app-header").count(), 0);
    assert.equal(await page.getByRole("status").textContent(), "Loading application components...");
    state.hold = undefined;
    state.release();
    if (role === "user")
      await page.getByRole("heading", { name: "Workout log", exact: true }).waitFor();
    else await page.getByText("Avery Stone", { exact: true }).waitFor();
    results.push({
      flow: "parallel-initialization",
      role,
      metadataBeforeShell: true,
      noWorkspaceQueriesBeforeMount: true,
    });
    await context.close();
  }
  for (const failure of ["UserApp", "MapPage"]) {
    const current = await setup("user", failure);
    const { context, page, resources, state } = current;
    await page.goto(new URL(failure === "MapPage" ? "/map" : "/", base).href);
    await page
      .getByRole("heading", { name: "Application components could not be loaded.", exact: true })
      .waitFor();
    if (failure === "MapPage") assert.equal(await page.locator(".app-header").count(), 1);
    state.failure = undefined;
    if (failure === "MapPage") {
      // Other retained workspaces remain usable after a feature-specific failure.
      await navigate(page, "/");
    } else await page.getByRole("button", { name: "Reload application", exact: true }).click();
    await page.getByRole("heading", { name: "Workout log", exact: true }).waitFor();
    results.push({
      flow: "module-failure",
      failure,
      explicitRecovery: true,
      featureKeepsHeader: failure === "MapPage",
      resources,
    });
    await context.close();
  }
  await writeFile(path.join(output, "browser.json"), JSON.stringify(results, null, 2));
  console.log(
    JSON.stringify(
      results.map(({ flow, target, order, failure }) => ({
        flow,
        target,
        order,
        failure,
        passed: true,
      })),
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
