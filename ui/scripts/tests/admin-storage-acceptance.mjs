import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const base = process.env.UI_BASE_URL ?? "https://admin-fixture.example.test";
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/admin-storage");
const localAssets = process.env.UI_DIST_FIXTURE !== "0";
function fixture(file, start, end, names) {
  return readFile(path.join(root, file), "utf8").then((source) =>
    new Function(
      ts.transpileModule(
        source.slice(source.indexOf(start), end ? source.indexOf(end) : undefined) +
          `;return {${names}};`,
        { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
      ).outputText,
    )(),
  );
}
const { admin, config, users, applicationSettings } = await fixture(
  "src/admin/AdminApp.test.tsx",
  "const admin =",
  "function json(",
  "admin,config,users,applicationSettings",
);
const { snapshot } = await fixture(
  "src/admin/osm/AdminOSMStorage.test.tsx",
  "const GiB =",
  "function setup(",
  "snapshot",
);
await mkdir(output, { recursive: true });
const browser = process.env.PLAYWRIGHT_WS
  ? await chromium.connect(process.env.PLAYWRIGHT_WS)
  : await chromium.launch();
const results = [];
const navigate = (page, pathname) =>
  page.evaluate((pathname) => {
    history.pushState(null, "", pathname);
    dispatchEvent(new PopStateEvent("popstate"));
  }, pathname);
try {
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 834, height: 1124 },
    { width: 440, height: 796 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ["light", "dark"]) {
      const phone = viewport.width < 744;
      const context = await browser.newContext({
        viewport,
        hasTouch: true,
        ignoreHTTPSErrors: process.env.UI_ACCEPTANCE_IGNORE_HTTPS_ERRORS === "1",
      });
      const page = await context.newPage(),
        errors = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      let unavailable = false,
        configured = true;
      await context.route("**/*", async (route) => {
        const request = route.request(),
          pathname = new URL(request.url()).pathname;
        const json = (body, status = 200) =>
          route.fulfill({
            status,
            contentType: "application/json",
            body: JSON.stringify(body),
          });
        if (pathname.startsWith("/api/")) {
          assert.equal(request.method(), "GET", `Unexpected mutation ${pathname}`);
          if (pathname.endsWith("/avatar")) return route.fulfill({ status: 204 });
          if (pathname === "/api/config") return json(config);
          if (pathname === "/api/session") return json({ title: "Unauthorized" }, 401);
          if (pathname === "/api/admin/session") return json(admin);
          if (pathname === "/api/admin/me")
            return json({
              ...admin.identity,
              email: "admin@example.test",
              avatarUrl: "/api/admin/me/avatar",
            });
          if (pathname === "/api/admin/me/preferences")
            return json({
              theme,
              units: "imperial",
              timezone: "UTC",
              clockFormat: "12h",
              dateFormat: "mm/dd/yyyy",
              pageSize: 25,
              initialized: true,
            });
          if (pathname === "/api/admin/directory") return json(users);
          if (pathname === "/api/admin/application-settings") return json(applicationSettings);
          if (pathname === "/api/admin/osm/storage-usage")
            return unavailable
              ? json({ title: "Service Unavailable", status: 503 }, 503)
              : json(configured ? snapshot : { ...snapshot, configured: false, nodes: [] });
          if (pathname === "/api/admin/osm/regions")
            return json({
              refreshEnabled: false,
              updatesEnabled: true,
              providers: [],
              regions: [],
              refresh: null,
            });
          if (pathname === "/api/admin/announcements")
            return json({
              items: [],
              pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
            });
          if (pathname === "/api/admin/announcements/audience") return json({ users: [] });
          throw Error(`Unhandled fixture request ${pathname}`);
        }
        if (!localAssets) return route.continue();
        const file = pathname.startsWith("/assets/")
          ? pathname.slice(1)
          : pathname === "/build-info.json"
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
      await page.goto(new URL("/admin/osm/storage", base).href);
      await expect(page.getByRole("button", { name: /Read\/write primary:/ })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const geometry = await page.locator(".osm-storage-page").evaluate((node) => {
        const box = (element) => element.getBoundingClientRect().toJSON();
        return {
          page: box(node),
          width: innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          sections: [...node.querySelectorAll(".osm-storage-section")].map((section) => ({
            section: box(section),
            heading: box(section.querySelector(".sync-card-heading")),
            chevron: box(section.querySelector(".consistency-disclosure > svg")),
          })),
        };
      });
      assert.ok(geometry.documentWidth <= geometry.width, JSON.stringify(geometry));
      for (const section of geometry.sections) {
        assert.equal(section.chevron.width, 28, "Shared disclosure width");
        assert.equal(section.chevron.height, 28, "Shared disclosure height");
        assert.ok(section.heading.height < 80, "Chevron must not enlarge the section heading");
        assert.ok(section.section.width <= geometry.page.width, "Section fits its page");
      }
      const primary = page.getByRole("button", { name: /Read\/write primary:/ });
      await primary.click();
      await expect(primary).toHaveAttribute("aria-expanded", "false");
      await primary.click();
      await expect(primary).toHaveAttribute("aria-expanded", "true");
      await page.screenshot({ path: path.join(output, `${viewport.width}-${theme}-storage.png`) });

      unavailable = true;
      await navigate(page, "/admin/osm/regions");
      await expect(page.locator(".osm-storage-page")).toBeHidden();
      await navigate(page, "/admin/osm/storage");
      const staleNotice = page.getByRole("alert");
      await expect(staleNotice).toBeVisible();
      assert.equal(
        await staleNotice.locator(":scope > span").innerText(),
        "Prometheus metrics could not be queried.\nShowing the last available measurements.",
      );
      const staleLayout = await staleNotice.evaluate((node) => {
        const page = node.closest(".osm-storage-page"),
          heading = page.querySelector(".stats-heading").getBoundingClientRect(),
          section = page.querySelector(".osm-storage-section").getBoundingClientRect(),
          notice = node.getBoundingClientRect(),
          style = getComputedStyle(node);
        return {
          gap: parseFloat(getComputedStyle(page).getPropertyValue("--report-heading-gap")),
          position: style.position,
          marginTop: parseFloat(style.marginTop),
          marginBottom: parseFloat(style.marginBottom),
          headingToNotice: notice.top - heading.bottom,
          noticeToSection: section.top - notice.bottom,
          headingTop: heading.top,
        };
      });
      assert.equal(staleLayout.position, "static");
      for (const name of ["marginTop", "marginBottom", "headingToNotice", "noticeToSection"])
        assert.ok(Math.abs(staleLayout[name] - staleLayout.gap) < 0.5, JSON.stringify(staleLayout));
      assert.equal(staleLayout.headingTop, geometry.page.top, "The title does not move");
      await expect(page.getByRole("img", { name: /36.4 GiB used of 50 GiB/ })).toBeVisible();
      await page.screenshot({ path: path.join(output, `${viewport.width}-${theme}-stale.png`) });
      unavailable = false;
      await staleNotice.getByRole("button", { name: "Retry" }).click();
      await expect(staleNotice).toBeHidden();
      assert.equal(
        (await page.locator(".osm-storage-section").first().boundingBox()).y,
        geometry.sections[0].section.top,
        "Successful Retry restores the original section spacing",
      );

      const storageOwner = page.locator(
        '.admin-content--storage > .tab-workspace[data-app-tab="/admin/osm/storage"]',
      );
      const replica = page.getByRole("button", { name: /Read-only replica:/ });
      await replica.click();
      await expect(primary).toHaveAttribute("aria-expanded", "true");
      await expect(replica).toHaveAttribute("aria-expanded", "true");
      await storageOwner.evaluate((node) => {
        node.scrollTop = 0;
      });
      const expanded = await storageOwner.evaluate((node) => {
        const host = node.closest(".stats-report-viewport"),
          header = document.querySelector(".app-header"),
          rect = node.getBoundingClientRect(),
          css = getComputedStyle(node),
          ancestors = [];
        for (let ancestor = node.parentElement; ancestor; ancestor = ancestor.parentElement)
          ancestors.push(ancestor);
        const owners = [node, ...node.querySelectorAll("*"), ...ancestors].filter(
          (element) =>
            element.getClientRects().length &&
            /^(auto|scroll)$/.test(getComputedStyle(element).overflowY) &&
            element.scrollHeight > element.clientHeight + 1,
        );
        return {
          owner: rect.toJSON(),
          host: host.getBoundingClientRect().toJSON(),
          header: header.getBoundingClientRect().toJSON(),
          width: innerWidth,
          paddingLeft: parseFloat(css.paddingLeft),
          paddingRight: parseFloat(css.paddingRight),
          clientWidth: node.clientWidth,
          maximum: node.scrollHeight - node.clientHeight,
          owners: owners.map((element) => ({
            storage: element === node,
            className: element.className,
            tab: element.getAttribute("data-app-tab"),
          })),
          sections: [...node.querySelectorAll(".osm-storage-section")].map((section) =>
            section.getBoundingClientRect().toJSON(),
          ),
        };
      });
      assert.ok(expanded.sections.length >= 2, "Exercise multiple expanded storage cards");
      assert.ok(Math.abs(expanded.owner.right - expanded.host.right) < 1, JSON.stringify(expanded));
      assert.ok(Math.abs(expanded.owner.left - expanded.host.left) < 1, JSON.stringify(expanded));
      assert.ok(Math.abs(expanded.owner.top - expanded.host.top) < 1, JSON.stringify(expanded));
      assert.ok(
        Math.abs(expanded.owner.bottom - expanded.host.bottom) < 1,
        JSON.stringify(expanded),
      );
      assert.ok(expanded.owner.top >= expanded.header.bottom - 1, JSON.stringify(expanded));
      for (const section of expanded.sections) {
        assert.ok(
          section.left >= expanded.owner.left + expanded.paddingLeft - 1,
          JSON.stringify(expanded),
        );
        assert.ok(
          section.right <= expanded.owner.left + expanded.clientWidth - expanded.paddingRight + 1,
          JSON.stringify(expanded),
        );
      }
      assert.ok(expanded.owners.length <= 1, JSON.stringify(expanded));
      assert.ok(
        expanded.owners.every((owner) => owner.storage),
        JSON.stringify(expanded),
      );
      if (phone) {
        assert.ok(Math.abs(expanded.owner.left) < 1, JSON.stringify(expanded));
        assert.ok(Math.abs(expanded.owner.right - expanded.width) < 1, JSON.stringify(expanded));
        assert.ok(expanded.maximum > 50, "Expanded phone cards must exercise vertical overflow");
        assert.equal(expanded.owners.length, 1, JSON.stringify(expanded));
      }
      await storageOwner.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });
      await expect
        .poll(() => storageOwner.evaluate((node) => node.scrollTop))
        .toBeCloseTo(expanded.maximum, 0);
      const bottom = await storageOwner.evaluate((node) => {
        const footnote = node.querySelector(".osm-storage-footnote").getBoundingClientRect(),
          rect = node.getBoundingClientRect();
        return {
          footnote: footnote.toJSON(),
          owner: rect.toJSON(),
          header: document.querySelector(".app-header").getBoundingClientRect().toJSON(),
          windowY: scrollY,
          windowX: scrollX,
          documentWidth: document.documentElement.scrollWidth,
        };
      });
      assert.ok(bottom.footnote.top >= bottom.owner.top - 1, JSON.stringify(bottom));
      assert.ok(bottom.footnote.bottom <= bottom.owner.bottom + 1, JSON.stringify(bottom));
      assert.equal(bottom.windowY, 0, "Storage scrolling does not move the document");
      assert.equal(bottom.windowX, 0);
      assert.ok(bottom.documentWidth <= viewport.width, JSON.stringify(bottom));
      assert.deepEqual(bottom.header, expanded.header, "The application header stays fixed");
      await page.screenshot({
        path: path.join(output, `${viewport.width}-${theme}-storage-bottom.png`),
      });
      await storageOwner.evaluate((node) => {
        node.scrollTop = 0;
      });
      await expect.poll(() => storageOwner.evaluate((node) => node.scrollTop)).toBe(0);
      await expect(page.getByRole("heading", { name: "Storage Usage" })).toBeInViewport();

      const selectSection = async (label) => {
        const pane = page.getByRole("complementary", { name: "OSM Maps navigation pane" });
        if (phone) {
          await pane.locator(".section-navigation-trigger").tap();
          const menu = page.getByRole("menu", { name: "OSM Maps", exact: true });
          await expect(menu).toBeVisible();
          await menu.getByRole("menuitem", { name: label, exact: true }).tap();
          await expect(menu).toBeHidden();
        } else {
          if ((await pane.getAttribute("data-open")) !== "true")
            await page.getByRole("button", { name: "Preview OSM Maps navigation" }).tap();
          await pane.getByRole("button", { name: label, exact: true }).tap();
        }
      };
      const selectTab = async (label) => {
        if (phone) {
          await page.locator(".header-tab-trigger:visible").tap();
          await page.getByRole("option", { name: label, exact: true }).tap();
          await expect(page.locator(".header-tab-options")).toBeHidden();
        } else {
          await page
            .getByRole("navigation", { name: "Administration" })
            .getByRole("link", { name: label, exact: true })
            .tap();
        }
      };
      await storageOwner.evaluate((node) => {
        node.scrollTop = Math.min(120, (node.scrollHeight - node.clientHeight) / 2);
      });
      const retainedTop = await storageOwner.evaluate((node) => node.scrollTop),
        originalOwner = await storageOwner.elementHandle();
      if (phone) assert.ok(retainedTop > 0, "Retain a nonzero phone scroll position");
      const assertRetained = async () => {
        await expect(page).toHaveURL(new URL("/admin/osm/storage", base).href);
        await expect(storageOwner).toBeVisible();
        assert.equal(
          await storageOwner.evaluate((node, original) => node === original, originalOwner),
          true,
          "Storage keeps its mounted scroll owner",
        );
        await expect(primary).toHaveAttribute("aria-expanded", "true");
        await expect(replica).toHaveAttribute("aria-expanded", "true");
        await expect
          .poll(() => storageOwner.evaluate((node) => node.scrollTop))
          .toBeCloseTo(retainedTop, 0);
      };
      await selectSection("Regions");
      await expect(storageOwner).toBeHidden();
      await selectSection("Storage usage");
      await assertRetained();
      await selectTab("Accounts");
      await expect(storageOwner).toBeHidden();
      await selectTab("OSM Maps");
      await assertRetained();
      await originalOwner.dispose();
      await storageOwner.evaluate((node) => {
        node.scrollTop = 0;
      });

      // Real administrator shell, including focused preview controls and retained workspaces.
      const menuInsets = [];
      for (const [pathname, title, next] of [
        ["/admin/accounts/users", "Accounts", "OSM Maps"],
        ["/admin/osm/regions", "OSM Maps", "Operations"],
        ["/admin/operations/announcements", "Operations", "Settings"],
        ["/admin/settings/application", "Settings", "Accounts"],
      ]) {
        await navigate(page, pathname);
        const pane = page.getByRole("complementary", { name: `${title} navigation pane` });
        await expect(pane).toBeVisible();
        if (phone) {
          const trigger = pane.locator(".section-navigation-trigger");
          await expect(trigger).toBeVisible();
          const insets = await trigger.evaluate((node) => {
            const pane = node.closest(".navigation-pane"),
              frame = pane.getBoundingClientRect(),
              rect = node.getBoundingClientRect(),
              css = getComputedStyle(pane),
              root = getComputedStyle(document.documentElement),
              space = root.getPropertyValue("--space-4").trim();
            return {
              top: rect.top - frame.top - parseFloat(css.borderTopWidth),
              left: rect.left - frame.left - parseFloat(css.borderLeftWidth),
              right: frame.right - rect.right - parseFloat(css.borderRightWidth),
              bottom: frame.bottom - rect.bottom - parseFloat(css.borderBottomWidth),
              expected: parseFloat(space) * (space.endsWith("rem") ? parseFloat(root.fontSize) : 1),
              paneTop: frame.top,
              headerBottom: document.querySelector(".app-header").getBoundingClientRect().bottom,
            };
          });
          for (const side of ["top", "left", "right", "bottom"])
            assert.ok(
              Math.abs(insets[side] - insets.expected) < 1,
              `${title}: ${JSON.stringify(insets)}`,
            );
          assert.ok(insets.paneTop >= insets.headerBottom - 1, JSON.stringify(insets));
          await trigger.tap();
          const menu = page.getByRole("menu", { name: title, exact: true });
          await expect(menu).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(menu).toBeHidden();
          menuInsets.push({ title, ...insets });
          continue;
        }
        if ((await pane.getAttribute("data-pinned")) === "true")
          await page.getByRole("button", { name: `Collapse ${title} navigation` }).tap();
        await page.getByRole("button", { name: `Preview ${title} navigation` }).tap();
        const keep = page.getByRole("button", { name: `Keep ${title} navigation open` });
        await expect(keep).toBeFocused();
        const target = page
          .getByRole("navigation", { name: "Administration" })
          .getByRole("link", { name: next, exact: true });
        await target.tap();
        await expect(pane).toHaveAttribute("data-open", "false");
        assert.equal(
          new URL(page.url()).pathname,
          pathname,
          `${title}: first touch only dismisses`,
        );
        await target.tap();
        await expect(page).not.toHaveURL(new URL(pathname, base).href);
      }

      // A fresh document has no cached measurements; reactivation exercises immediate recovery.
      unavailable = true;
      await page.goto(new URL("/admin/osm/storage", base).href);
      const notice = page.getByRole("alert").filter({ hasText: "Storage Usage requires" });
      await expect(notice).toBeVisible();
      const failure = await notice.evaluate((node) => {
        const content = node.closest('[data-app-tab="/admin/osm/storage"]'),
          rect = node.getBoundingClientRect(),
          area = content.getBoundingClientRect(),
          style = getComputedStyle(content),
          color = document.createElement("span");
        const contentArea = {
          left: area.left + content.clientLeft + parseFloat(style.paddingLeft),
          top: area.top + content.clientTop + parseFloat(style.paddingTop),
          right:
            area.left + content.clientLeft + content.clientWidth - parseFloat(style.paddingRight),
          bottom:
            area.top + content.clientTop + content.clientHeight - parseFloat(style.paddingBottom),
        };
        color.style.color = "var(--error)";
        node.append(color);
        const expectedBorder = getComputedStyle(color).color;
        color.remove();
        return {
          text: node.innerText,
          breaks: node.querySelectorAll("br").length,
          border: getComputedStyle(node).borderTopColor,
          expectedBorder,
          contentArea,
          centerX: rect.x + rect.width / 2,
          centerY: rect.y + rect.height / 2,
          expectedX: Math.max(innerWidth / 2, contentArea.left + rect.width / 2),
          expectedY: (contentArea.top + contentArea.bottom) / 2,
          contentOverflow: content.scrollHeight - content.clientHeight,
        };
      });
      assert.equal(
        failure.text,
        "Storage Usage requires Prometheus metrics, but\nthe Prometheus service is currently unavailable.",
      );
      assert.equal(failure.breaks, 1);
      assert.equal(failure.border, failure.expectedBorder);
      assert.ok(Math.abs(failure.centerX - failure.expectedX) < 1, JSON.stringify(failure));
      assert.ok(Math.abs(failure.centerY - failure.expectedY) < 1, JSON.stringify(failure));
      assert.ok(failure.contentOverflow <= 1, JSON.stringify(failure));
      await page.screenshot({
        path: path.join(output, `${viewport.width}-${theme}-unavailable.png`),
      });
      unavailable = false;
      await navigate(page, "/admin/osm/regions");
      await expect(notice).toBeHidden();
      await navigate(page, "/admin/osm/storage");
      await expect(primary).toBeVisible({ timeout: 40000 });
      configured = false;
      await page.reload();
      const unconfigured = page.getByRole("alert");
      await expect(unconfigured).toHaveClass(/no-content-notice--error/);
      assert.equal(
        await unconfigured.innerText(),
        "Storage usage information is not available because\nPrometheus metrics querying was never configured.",
      );
      await expect(page.getByRole("heading", { name: "Storage Usage" })).toHaveCount(0);
      await page.screenshot({
        path: path.join(output, `${viewport.width}-${theme}-unconfigured.png`),
      });
      await navigate(page, "/admin/osm/history");
      const planned = page.getByRole("note");
      await expect(planned).toHaveText("This section will be implemented in a future release.");
      await expect(planned).toHaveClass(/no-content-notice/);
      await expect(planned).not.toHaveClass(/no-content-notice--error/);
      assert.deepEqual(errors, []);
      results.push({
        viewport,
        theme,
        geometry,
        staleLayout,
        expanded,
        bottom,
        retainedTop,
        menuInsets,
        failure,
        adminTouchTabs: 4,
        recovered: true,
        unconfigured: true,
        planned: true,
      });
      await context.close();
    }
  }
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify({ cases: results.length, output }));
} finally {
  await browser.close();
}
