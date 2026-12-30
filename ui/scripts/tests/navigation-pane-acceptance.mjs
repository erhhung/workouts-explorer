import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/navigation-pane");
await mkdir(output, { recursive: true });
const assets = await readdir(path.join(root, "dist/assets"));
const styles = [
  assets.find((name) => /^index-.*\.css$/.test(name)),
  assets.find((name) => /^UserApp-.*\.css$/.test(name)),
  assets.find((name) => /^AdminApp-.*\.css$/.test(name)),
];
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';
      import{NavigationPane}from'./src/common/components/NavigationPane';import{RetainedTab,useTabActive}from'./src/common/components/RetainedTab';import{DateRangePicker}from'./src/user/components/DateRangePicker';
      import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{AdminOSMStorage}from'./src/admin/osm/AdminOSMStorage';
      import{AdminAnnouncements}from'./src/admin/announcements/AdminAnnouncements';
      import{AdminHelmConfiguration}from'./src/admin/settings/AdminHelmConfiguration';
      import{AdminOSMRegions}from'./src/admin/osm/AdminOSMRegions';
      import{installHoverInput}from'./src/common/hoverInput';installHoverInput();window.fixtureSelections=[];
      const names=['Reports','Accounts','OSM Maps','Operations','Settings'];
      function Workspace({name}){
        const active=useTabActive();
        const[range,setRange]=useState('last-30-days'),[selected,setSelected]=useState('First item');
        const coverage=name==='Reports'&&selected==='First item';
        const storage=name==='OSM Maps'&&selected==='Second item';
        const regions=name==='OSM Maps'&&!storage;
        const tableCaption=name==='Accounts'||name==='Operations'||regions;
        const announcements=name==='Operations';
        const helm=name==='Settings'&&selected==='Second item';
        const bodyClass=name==='Reports'?(coverage?'stats-table-frame':'consistency-report'):name==='Settings'?'workouts-section application-settings-page':name==='OSM Maps'?'data-table-section':name==='Accounts'?'data-table-section data-table-section--narrow users-table-section':'data-table-section data-table-section--narrow';
        return <main className={'stats-page'+(name==='Reports'?'':' admin-page')+(tableCaption?' admin-page--table-caption':'')}>
          <NavigationPane title={name} value={selected} items={['First item','Second item'].map(item=>({value:item,label:item}))}
            onSelect={item=>{window.fixtureSelections.push({name,item});setSelected(item);}}
            controls={name==='Reports'?<DateRangePicker range={range as any} recent={[]} onSelect={setRange} onCustom={()=>{}}/>:undefined}/>
          <section className="stats-report-viewport"><div className={'stats-report'+(name==='Reports'||storage||helm?' stats-report--titled':'')+(coverage?' stats-report--coverage':'')+(storage?' admin-content admin-content--storage':helm?' admin-content admin-content--helm':'')} tabIndex={-1} data-app-content>
            {(name==='Reports'||helm)&&<header className="stats-heading page-centered"><h1>{helm?'Helm configuration':name+' content'}</h1></header>}
             {storage?<RetainedTab id="/admin/osm/storage" active={active}><AdminOSMStorage polling={60}/></RetainedTab>:regions?<AdminOSMRegions session={{id:'fixture-admin',csrfToken:'fixture-csrf'} as any} polling={60} headingId="fixture-regions" baseMaps={{families:[],fallbackFamilyId:'streets',workoutTypeMappings:[]} as any}/>:announcements?<AdminAnnouncements session={{id:'fixture-admin',csrfToken:'fixture-csrf'} as any} polling={60} headingId="fixture-announcements"/>:helm?<RetainedTab id="/admin/settings/configuration" active={active}><AdminHelmConfiguration polling={60}/></RetainedTab>:<div className={bodyClass+' page-centered'} data-report-block data-selected={selected}>
              {name!=='Reports'&&<header className="stats-heading"><h1>{name} content</h1></header>}
              <div style={{overflow:'auto'}}><table style={{width:'100%',minWidth:500}}><thead><tr>{Array.from({length:6},(_,n)=><th key={n}>Column {n+1}</th>)}</tr></thead><tbody><tr>{Array.from({length:6},(_,n)=><td key={n}>Value {n+1}</td>)}</tr></tbody></table></div>
            </div>}
          </div></section>
        </main>;
      }
      function Fixture(){const[tab,setTab]=useState('Reports');return <div style={{height:'100dvh',display:'flex',flexDirection:'column'}}><header style={{height:64,flexShrink:0,display:'flex',gap:16}}>{names.map(name=><button key={name} onClick={()=>setTab(name)}>{name==='Reports'?'Stats':name}</button>)}</header>{names.map(name=><RetainedTab key={name} id={name} active={tab===name}><Workspace name={name}/></RetainedTab>)}</div>};const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});window.fixtureQueryClient=client;createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><Fixture/></QueryClientProvider>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  plugins: [
    {
      name: "osm-rebuild-contract",
      setup(plugin) {
        plugin.onResolve({ filter: /^virtual:osm-rebuild-contract$/ }, () => ({
          path: "contract",
          namespace: "osm-contract",
        }));
        plugin.onLoad({ filter: /.*/, namespace: "osm-contract" }, async () => ({
          contents: await readFile(path.join(root, "../docs/osm-resumable-rebuild.md"), "utf8"),
          loader: "text",
        }));
      },
    },
  ],
  define: {
    "process.env.NODE_ENV": '"production"',
    __APP_BUILD_INFO__: JSON.stringify({ version: "fixture", builtAt: "2026-12-09T12:00:00Z" }),
  },
});
const profiles = [
  [744, 1133],
  [768, 1024],
  [820, 1180],
  [834, 1194],
  [834, 1210],
  [1024, 1366],
  [1032, 1376],
].flatMap(([width, height]) => [
  { width, height },
  { width: height, height: width },
]);
profiles.push(
  { width: 440, height: 796 },
  { width: 1440, height: 1000 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 1376, height: 946 },
  { width: 1210, height: 748 },
  { width: 834, height: 1124 },
  { width: 1920, height: 1800 },
);
const key = "workouts:navigation-pane:collapsed";
async function phoneMenus(page, viewport) {
  const results = [];
  const tap = async (locator) => {
    const box = await locator.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  async function toggleFrame(trigger, currentName) {
    await tap(trigger);
    const menu = page.locator(".labeled-dropdown-content:visible");
    await expect(menu).toBeVisible();
    const current = menu.getByRole("menuitem", { name: currentName });
    await expect(current).toHaveAttribute("data-state", "checked");
    const paint = await current.evaluate((node) => {
      const expected = document.createElement("span");
      expected.style.cssText =
        "position:absolute;width:0;height:0;color:var(--accent-ink);background:var(--accent)";
      node.parentElement.append(expected);
      const style = getComputedStyle(node),
        token = getComputedStyle(expected);
      const result = {
        color: style.color,
        background: style.backgroundColor,
        ink: token.color,
        accent: token.backgroundColor,
        touchOnly: matchMedia("(any-hover: none) and (any-pointer: coarse)").matches,
        hover: document.documentElement.dataset.hoverInput,
      };
      expected.remove();
      return result;
    });
    if (paint.touchOnly && paint.hover === "none") {
      assert.equal(paint.color, paint.ink);
      assert.equal(paint.background, paint.accent);
    }
    await trigger.evaluate((node) => {
      const records = [];
      const observer = new MutationObserver((items) => records.push(...items));
      observer.observe(node, {
        attributes: true,
        attributeFilter: ["aria-expanded"],
        attributeOldValue: true,
      });
      window.framedToggleProbe = { node, records, observer };
    });
    try {
      // Real coordinate touch, including the browser's compatibility activation.
      await tap(trigger);
      await expect(menu).toBeHidden();
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      const trace = await page.evaluate(() => {
        const probe = window.framedToggleProbe;
        probe.records.push(...probe.observer.takeRecords());
        return {
          expanded: probe.node.getAttribute("aria-expanded"),
          changes: probe.records.map((item) => item.oldValue),
        };
      });
      assert.deepEqual(trace, { expanded: "false", changes: ["true"] });
      return { paint, trace };
    } finally {
      await page.evaluate(() => {
        window.framedToggleProbe.observer.disconnect();
        delete window.framedToggleProbe;
      });
    }
  }
  for (const name of ["Reports", "Accounts", "OSM Maps", "Operations", "Settings"]) {
    await page
      .getByRole("button", { name: name === "Reports" ? "Stats" : name, exact: true })
      .click();
    const workspace = page.locator(`[data-app-tab="${name}"]:not([hidden])`);
    const picker = workspace.locator(".section-navigation-trigger");
    await expect(picker).toBeVisible();
    await expect(workspace.locator(".navigation-pane-heading")).toHaveCount(0);
    const before = await page.evaluate(() => window.fixtureSelections.length);
    const section = await toggleFrame(picker, "First item");
    assert.equal(await page.evaluate(() => window.fixtureSelections.length), before);
    if (name === "Reports") {
      const date = workspace.locator('.labeled-dropdown-trigger[aria-label="Select date range"]');
      const dateBox = await date.boundingBox(),
        reportBox = await picker.boundingBox();
      assert.ok(Math.abs(dateBox.height - reportBox.height) < 0.2);
      results.push({ name: "Date range", ...(await toggleFrame(date, "Last 30 days selected")) });
      await tap(date);
      await tap(page.getByRole("menuitem", { name: "Last 7 days", exact: true }));
      await expect(date).toContainText("Last 7 days");
    }
    await tap(picker);
    await tap(page.getByRole("menuitem", { name: "First item", exact: true }));
    await expect.poll(() => page.evaluate(() => window.fixtureSelections.length)).toBe(before + 1);
    await tap(picker);
    await tap(page.getByRole("menuitem", { name: "Second item", exact: true }));
    await expect(picker).toContainText("Second item");
    await tap(picker);
    await page.setViewportSize({ width: 834, height: viewport.height });
    await expect(page.locator(".labeled-dropdown-content:visible")).toHaveCount(0);
    const selected = workspace.getByRole("button", { name: "Second item", exact: true });
    await expect(selected).toHaveAttribute("aria-current", "page");
    await expect(selected).toBeFocused();
    await page.setViewportSize(viewport);
    await expect(picker).toBeVisible();
    await expect(picker).toContainText("Second item");
    results.push({ name, ...section });
  }
  return results;
}
function progressFixture(state = "processing", count = 58) {
  return {
    id: "fixture-progress",
    regionId: "geofabrik:fixture-oregon",
    state,
    phase: "processing",
    operation: count === 3 ? "delete" : "reprocess",
    queued: false,
    monitorDatabaseStorage: true,
    buildId: null,
    resumable: true,
    promoted: state === "succeeded",
    currentOrder: state === "succeeded" ? count : 1,
    createdAt: "2026-12-09T12:00:00Z",
    startedAt: "2026-12-09T12:00:00Z",
    finishedAt: state === "succeeded" ? "2026-12-09T12:01:00Z" : null,
    error:
      state === "failed"
        ? "Synthetic preparation failure. Review the updater pod logs for this job."
        : null,
    elapsedTotal: null,
    elapsedSince: null,
    executionElapsed: null,
    executionSince: null,
    steps: Array.from({ length: count }, (_, index) => ({
      order: index + 1,
      name:
        count === 3
          ? ["detach-region", "reclaim-storage", "verify-cleanup"][index]
          : index === 0
            ? "prepare"
            : "fixture-task-" + (index + 1),
      repeated: false,
      state:
        state === "succeeded"
          ? "completed"
          : index === 0
            ? state === "failed"
              ? "failed"
              : "running"
            : "pending",
      batch: 1,
      batches: 1,
      startedAt: index === 0 || state === "succeeded" ? "2026-12-09T12:00:00Z" : null,
      finishedAt: state === "succeeded" ? "2026-12-09T12:01:00Z" : null,
      elapsedTotal: null,
    })),
  };
}
const browser = await chromium.launch();
const results = [];
async function measure(page) {
  return page.locator("[data-app-tab]:not([hidden]) .navigation-pane").evaluate((pane) => {
    const box = (node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    };
    const heading = pane.querySelector("h2");
    return {
      pane: box(pane),
      heading: box(heading),
      chevron: box(pane.querySelector(".navigation-pane-toggle svg")),
      toggle: box(pane.querySelector(".navigation-pane-toggle")),
      railChevron: box(pane.querySelector(".navigation-pane-rail-chevron svg")),
      railTitle: box(pane.querySelector(".navigation-pane-rail-title")),
      content: box(pane.parentElement.nextElementSibling),
      contentInsets: (() => {
        const css = getComputedStyle(pane.closest(".stats-page").querySelector(".stats-report"));
        return [parseFloat(css.paddingLeft), parseFloat(css.paddingRight)];
      })(),
      titleSpacing: (() => {
        const report = pane.closest("main").querySelector(".stats-report"),
          heading = [...report.querySelectorAll(".stats-heading")].find(
            (node) => node.getBoundingClientRect().width,
          );
        const style = getComputedStyle(report);
        return {
          titled: report.classList.contains("stats-report--titled"),
          paddingTop: parseFloat(style.paddingTop),
          top: heading
            ? heading.getBoundingClientRect().top -
              report.getBoundingClientRect().top +
              report.scrollTop
            : undefined,
          bottom: heading ? parseFloat(getComputedStyle(heading).marginBottom) : undefined,
        };
      })(),
      reportBlock: box(
        pane
          .closest("main")
          .querySelector(
            "[data-report-block], .osm-storage-page, .announcements-section, .helm-configuration, .data-table-section",
          ),
      ),
      reportHeading: box(pane.closest("main").querySelector(".stats-heading, .table-caption")),
      padding: parseFloat(
        getComputedStyle(pane.querySelector(".navigation-pane-content")).paddingLeft,
      ),
      chevronShift: parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.25,
      duration: getComputedStyle(pane).transitionDuration,
      slotDuration: getComputedStyle(pane.parentElement).transitionDuration,
      title: pane.querySelector(".navigation-pane-rail-title").textContent,
      writingMode: getComputedStyle(pane.querySelector(".navigation-pane-rail-title")).writingMode,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      coverage: pane.closest("main").querySelector(".stats-report--coverage") !== null,
    };
  });
}
async function storageMeasure(page) {
  const value = await measure(page);
  const details = await page.locator(".osm-storage-page").evaluate((element) => {
    const css = getComputedStyle(element),
      rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize),
      length = (name) => {
        const text = css.getPropertyValue(name).trim();
        return parseFloat(text) * (text.endsWith("rem") ? rootSize : 1);
      },
      measurement = element.querySelector(".osm-storage-measurement"),
      range = document.createRange(),
      footnote = element.querySelector(".osm-storage-footnote"),
      footnoteRange = document.createRange(),
      singleLine = footnote.cloneNode(true);
    const charts = element.querySelector(".osm-storage-charts"),
      bar = charts.querySelector(".osm-storage-bar-chart"),
      pie = charts.querySelector(".osm-storage-pie-chart");
    const rect = (node) => {
      const { left, right, top, bottom, width } = node.getBoundingClientRect();
      return { left, right, top, bottom, width };
    };
    range.selectNodeContents(measurement);
    footnoteRange.selectNodeContents(footnote);
    const axis = element.querySelector(".osm-storage-axis");
    const axisRange = document.createRange();
    axisRange.selectNodeContents(axis);
    singleLine.style.cssText =
      "position:fixed;left:-20000px;top:0;width:max-content;max-width:none;white-space:nowrap;visibility:hidden";
    element.append(singleLine);
    const footnoteNaturalWidth = singleLine.getBoundingClientRect().width;
    singleLine.remove();
    return {
      preferredWidth:
        innerWidth <= 86 * rootSize
          ? length("--summary-section-max-width") * 0.8
          : Math.min(
              length("--summary-section-max-width"),
              innerWidth - 2 * length("--summary-inline-inset"),
            ) * 0.8,
      measurementLines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))
        .size,
      footnoteNaturalWidth,
      charts: rect(charts),
      bar: rect(bar),
      pie: rect(pie),
      frame: rect(charts.closest(".sync-card")),
      frameBorder: parseFloat(getComputedStyle(charts.closest(".sync-card")).borderBottomWidth),
      framePadding: parseFloat(getComputedStyle(charts.closest(".sync-card")).paddingBottom),
      axis: rect(axis),
      axisText: axisRange.getBoundingClientRect().toJSON(),
      footnote: rect(footnote),
      footnoteText: footnoteRange.getBoundingClientRect().toJSON(),
      stacked: getComputedStyle(charts).gridTemplateColumns.split(" ").length === 1,
      footnoteLines: new Set(
        [...footnoteRange.getClientRects()].map((rect) => Math.round(rect.top)),
      ).size,
    };
  });
  assert.ok(
    Math.abs(value.reportBlock.width - Math.min(details.preferredWidth, value.content.width - 32)) <
      1.1,
    `Storage uses available width: ${JSON.stringify({ value, details })}`,
  );
  if (value.viewportWidth >= 1366)
    assert.equal(details.measurementLines, 1, "PVC measurement should fit on one line");
  if (details.footnoteNaturalWidth <= value.reportBlock.width + 0.1)
    assert.equal(details.footnoteLines, 1, "Storage footnote must stay on one line when it fits");
  centered(value);
  if (details.stacked) {
    assert.ok(Math.abs(details.bar.width - details.charts.width) < 1, JSON.stringify(details));
    assert.ok(
      Math.abs(
        (details.pie.left + details.pie.right) / 2 -
          (details.charts.left + details.charts.right) / 2,
      ) < 1,
      JSON.stringify(details),
    );
    assert.ok(details.pie.top >= details.bar.bottom, JSON.stringify(details));
    assert.ok(
      Math.abs(
        details.pie.top -
          details.bar.bottom -
          (details.frame.bottom - details.frameBorder - details.pie.bottom),
      ) < 0.5,
      JSON.stringify(details),
    );
    assert.ok(
      Math.abs(details.pie.top - details.bar.bottom - details.framePadding) < 0.5,
      JSON.stringify(details),
    );
    assert.ok(
      Math.abs(
        details.pie.top -
          details.axisText.bottom -
          (details.frame.bottom - details.frameBorder - details.pie.bottom),
      ) < 2,
      JSON.stringify(details),
    );
  } else {
    assert.ok(Math.abs(details.pie.right - details.charts.right) < 1, JSON.stringify(details));
    assert.ok(Math.abs(details.axis.bottom - details.axis.top - 24) < 0.5, JSON.stringify(details));
    assert.ok(
      Math.abs(
        (details.pie.top + details.pie.bottom) / 2 -
          (details.charts.top + details.charts.bottom) / 2,
      ) < 0.5,
      JSON.stringify(details),
    );
  }
  return { ...value, ...details };
}
async function announcementsMeasure(page) {
  const value = await measure(page);
  const details = await page.locator(".announcements-table").evaluate((table) => {
    const scroll = table.closest("[data-table-scroll]");
    return {
      clientWidth: scroll.clientWidth,
      scrollWidth: scroll.scrollWidth,
      minimumWidth: parseFloat(getComputedStyle(table).minWidth),
      headers: [...table.querySelectorAll(".column-label")].map((label) => ({
        text: label.textContent,
        client: label.clientWidth,
        scroll: label.scrollWidth,
      })),
      cells: [
        ...table.querySelectorAll("tbody tr[data-announcement-id] td:not(:nth-child(2))"),
      ].map((cell) => ({
        client: cell.clientWidth,
        scroll: cell.scrollWidth,
      })),
    };
  });
  assert.equal(details.headers.length, 6);
  for (const header of details.headers)
    assert.ok(
      header.scroll <= header.client + 1,
      `Announcement header clipped: ${JSON.stringify(header)}`,
    );
  for (const cell of details.cells)
    assert.ok(
      cell.scroll <= cell.client + 1,
      `Announcement cell overflow: ${JSON.stringify(cell)}`,
    );
  if (details.clientWidth >= details.minimumWidth)
    assert.ok(
      details.scrollWidth <= details.clientWidth + 1,
      `Announcements must fit without horizontal scrolling: ${JSON.stringify({ value, details })}`,
    );
  if (value.viewportWidth <= 1376)
    assert.ok(Math.abs(value.reportBlock.width - Math.min(1152, value.content.width - 32)) < 1.1);
  centered(value);
  return { ...value, ...details };
}
async function announcementFooter(page) {
  const value = await page.locator(".announcement-dialog").evaluate((dialog) => {
    const footer = dialog.querySelector(".dialog-actions"),
      group = dialog.querySelector(".announcement-actions"),
      discard = group.querySelector(".secondary"),
      submit = group.querySelector(".combo-button"),
      box = (node) => {
        const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      },
      css = getComputedStyle(footer);
    return {
      dialog: box(dialog),
      footer: box(footer),
      group: box(group),
      groupLayoutWidth: group.clientWidth,
      discard: box(discard),
      submit: box(submit),
      padding: {
        right: parseFloat(css.paddingRight),
        top: parseFloat(css.paddingTop),
        bottom: parseFloat(css.paddingBottom),
        borderTop: parseFloat(css.borderTopWidth),
      },
      gap: parseFloat(getComputedStyle(group).columnGap),
    };
  });
  assert.ok(
    Math.abs(value.group.width - value.groupLayoutWidth) < 0.1,
    `Wait for the announcement dialog's scale animation: ${JSON.stringify(value)}`,
  );
  assert.ok(
    value.submit.right <= value.dialog.right - 1,
    `Announcement controls must stay inside the dialog: ${JSON.stringify(value)}`,
  );
  assert.ok(
    Math.abs(value.footer.right - value.submit.right - value.padding.right) < 1.1,
    JSON.stringify(value),
  );
  assert.ok(
    Math.abs(value.submit.top - value.footer.top - value.padding.top - value.padding.borderTop) <
      1.1,
    JSON.stringify(value),
  );
  assert.ok(
    Math.abs(value.footer.bottom - value.submit.bottom - value.padding.bottom) < 1.1,
    JSON.stringify(value),
  );
  assert.ok(Math.abs(value.discard.width - value.submit.width) < 1.1, JSON.stringify(value));
  assert.ok(
    Math.abs(value.group.width - value.discard.width - value.submit.width - value.gap) < 1.1,
    JSON.stringify(value),
  );
  return value;
}
async function progressMeasure(page) {
  const value = await page.locator(".osm-update-progress-dialog").evaluate((dialog) => {
    const frame = dialog.querySelector(".table-viewport"),
      scroll = frame.querySelector("[data-table-scroll]"),
      table = scroll.querySelector("table"),
      header = table.querySelector("thead").getBoundingClientRect(),
      box = dialog.getBoundingClientRect(),
      frameBox = frame.getBoundingClientRect(),
      scrollBox = scroll.getBoundingClientRect(),
      css = getComputedStyle(dialog),
      scrollCSS = getComputedStyle(scroll),
      fitted = parseInt(frame.style.getPropertyValue("--table-viewport-fitted-rows")),
      rowHeight = parseFloat(frame.style.getPropertyValue("--table-viewport-row-height")),
      previewHeight =
        parseFloat(frame.style.getPropertyValue("--table-viewport-preview-height")) || 0,
      bottom = scrollBox.top + scroll.clientTop + scroll.clientHeight,
      scrollbar = Math.max(
        0,
        scroll.offsetHeight -
          scroll.clientHeight -
          parseFloat(scrollCSS.borderTopWidth) -
          parseFloat(scrollCSS.borderBottomWidth),
      ),
      paintBottom = scrollBox.bottom - parseFloat(scrollCSS.borderBottomWidth) - scrollbar,
      rows = [...table.querySelectorAll("tbody tr")].map((row) => {
        const r = row.getBoundingClientRect();
        return {
          order: Number(row.dataset.taskOrder),
          top: r.top,
          bottom: r.bottom,
          height: r.height,
        };
      }),
      full = rows.filter((row) => row.top >= header.bottom - 0.6 && row.bottom <= bottom + 0.6),
      partial = rows.filter(
        (row) =>
          row.top >= header.bottom - 0.6 && row.top < bottom - 0.6 && row.bottom > bottom + 0.6,
      ),
      partialTop = rows.filter(
        (row) => row.top < header.bottom - 0.6 && row.bottom > header.bottom + 0.6,
      ),
      partialPixels = [...partial, ...partialTop].reduce(
        (total, row) =>
          total + Math.max(0, Math.min(row.bottom, bottom) - Math.max(row.top, header.bottom)),
        0,
      );
    return {
      animating: dialog.getAnimations().some((animation) => animation.playState === "running"),
      height: box.height,
      maxHeight: parseFloat(css.maxHeight),
      top: box.top,
      bottom: box.bottom,
      viewportHeight: innerHeight,
      frameHeight: frameBox.height,
      requested: parseInt(frame.style.getPropertyValue("--table-viewport-rows")),
      fitted,
      rowHeight,
      previewHeight,
      scale: devicePixelRatio,
      headerHeight: header.height,
      bodyRoom: scroll.clientHeight - header.height,
      paintBodyRoom: paintBottom - header.bottom,
      full: full.map((row) => row.order),
      partial: partial.map((row) => row.order),
      partialTop: partialTop.map((row) => row.order),
      partialPixels,
      rowHeights: rows.slice(0, 3).map((row) => row.height),
      firstTop: rows[0]?.top,
      lastFullBottom: full.at(-1)?.bottom,
      bodyBottom: bottom,
      bottomGap: box.bottom - parseFloat(css.borderBottomWidth) - frameBox.bottom,
      expectedGap: parseFloat(getComputedStyle(frame).marginBottom),
      scrollTop: scroll.scrollTop,
      total: rows.length,
    };
  });
  assert.ok(!value.animating, "Wait for the progress dialog entry animation");
  assert.ok(
    Number.isFinite(value.fitted) && value.fitted >= 1 && value.fitted <= Math.min(value.total, 20),
    JSON.stringify(value),
  );
  assert.ok(
    Math.abs(value.bodyRoom - value.fitted * value.rowHeight - value.previewHeight) < 1.1,
    `Progress viewport must reserve full rows plus a partial-row preview: ${JSON.stringify(value)}`,
  );
  if (value.total > value.fitted) {
    assert.ok(
      value.previewHeight > 0,
      `Long progress histories must retain the desktop preview: ${JSON.stringify(value)}`,
    );
    assert.ok(Math.abs(value.previewHeight - 8.875) < 0.000001, JSON.stringify(value));
    assert.equal(value.partial.length + value.partialTop.length, 1, JSON.stringify(value));
    assert.ok(Math.abs(value.partialPixels - value.previewHeight) < 1.1, JSON.stringify(value));
    if (value.scrollTop === 0)
      assert.ok(
        Math.abs(value.paintBodyRoom - value.fitted * value.rowHeight - 8.875) < 0.02,
        `The painted preview must match the exact legacy height: ${JSON.stringify(value)}`,
      );
  } else {
    assert.equal(value.previewHeight, 0, JSON.stringify(value));
    assert.equal(value.partial.length + value.partialTop.length, 0, JSON.stringify(value));
  }
  assert.equal(value.full.length, value.fitted, JSON.stringify(value));
  assert.ok(
    value.height <= value.maxHeight + 0.6 &&
      value.top >= 15 &&
      value.bottom <= value.viewportHeight - 15,
    JSON.stringify(value),
  );
  assert.ok(
    Math.abs(value.bottomGap - value.expectedGap) < 0.7,
    `Progress must preserve the desktop bottom gap: ${JSON.stringify(value)}`,
  );
  if (value.fitted < value.requested)
    assert.ok(
      value.height + value.rowHeight > value.maxHeight - 0.6,
      `Progress should fit one more row if space permits: ${JSON.stringify(value)}`,
    );
  return value;
}
async function emptyProgressPreview(page, receipt) {
  const probes = await page.locator(".osm-update-progress-dialog").evaluate((dialog) => {
    const frame = dialog.querySelector(".table-viewport"),
      scroll = frame.querySelector("[data-table-scroll]"),
      row =
        scroll.querySelectorAll("tbody tr")[
          parseInt(frame.style.getPropertyValue("--table-viewport-fitted-rows"))
        ],
      bounds = scroll.getBoundingClientRect(),
      css = getComputedStyle(scroll),
      scrollbar = Math.max(
        0,
        scroll.offsetWidth -
          scroll.clientWidth -
          parseFloat(css.borderLeftWidth) -
          parseFloat(css.borderRightWidth),
      ),
      right = bounds.right - parseFloat(css.borderRightWidth) - scrollbar,
      top = row.getBoundingClientRect().top,
      result = [],
      add = (rect, kind, cell) => {
        const clip = {
          x: Math.floor(rect.left) - 2,
          y: Math.floor(top),
          width: Math.ceil(rect.width) + 4,
          height: 12,
        };
        if (
          clip.x >= bounds.left + 1 &&
          clip.x + clip.width <= right &&
          clip.x + clip.width <= innerWidth
        )
          result.push({ clip, kind, cell });
      };
    for (const [index, cell] of [...row.cells].entries()) {
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      let text = walker.nextNode();
      while (text && !text.textContent.trim()) text = walker.nextNode();
      if (text) {
        const range = document.createRange();
        range.selectNodeContents(text);
        if (range.getClientRects().length) add(range.getClientRects()[0], "text", index);
      }
      for (const icon of cell.querySelectorAll("svg"))
        add(icon.getBoundingClientRect(), "icon", index);
    }
    return result;
  });
  assert.ok(
    probes.some((probe) => probe.kind === "icon"),
    "A completed preview row must exercise its status icon",
  );
  assert.ok(
    probes.some((probe) => probe.kind === "text" && probe.cell === 1),
    "The preview must exercise the task label",
  );
  const measurements = [];
  for (const [index, probe] of probes.entries()) {
    const png = await page.screenshot({ clip: probe.clip, scale: "device" });
    const foreground = await page.evaluate(async (base64) => {
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, image.width, image.height).data;
      let count = 0;
      for (let y = 0; y < image.height; y++) {
        const base = y * image.width * 4;
        for (let x = 1; x < image.width; x++) {
          const p = (y * image.width + x) * 4;
          if (
            Math.max(
              Math.abs(data[p] - data[base]),
              Math.abs(data[p + 1] - data[base + 1]),
              Math.abs(data[p + 2] - data[base + 2]),
            ) > 3
          )
            count++;
        }
      }
      return count;
    }, png.toString("base64"));
    assert.equal(
      foreground,
      0,
      `The legacy partial row must be empty padding: ${JSON.stringify(probe)}`,
    );
    await writeFile(path.join(output, `${receipt}-empty-preview-${index}.png`), png);
    measurements.push({ ...probe, foreground });
  }
  return measurements;
}
async function regionsMeasure(page) {
  const details = await page.locator(".osm-regions-table").evaluate((table) => {
    const scroll = table.closest("[data-table-scroll]"),
      box = scroll.getBoundingClientRect(),
      actions = table
        .querySelector("tbody tr:not([hidden]) .data-table-action-trigger")
        .getBoundingClientRect(),
      columns = [...table.querySelectorAll("thead th")].map((cell) => ({
        label: cell.textContent,
        width: cell.getBoundingClientRect().width,
      }));
    return {
      viewportWidth: innerWidth,
      pinned:
        table.closest("main").querySelector(".navigation-pane-slot").dataset.pinned === "true",
      width: table.getBoundingClientRect().width,
      clientWidth: scroll.clientWidth,
      scrollWidth: scroll.scrollWidth,
      columns,
      frameWidth: table.closest(".data-table-section").getBoundingClientRect().width,
      actionsVisible:
        actions.left >= box.left && actions.right <= box.left + scroll.clientWidth + 1,
    };
  });
  if (
    (details.viewportWidth >= 1366 && details.viewportWidth <= 1376 && !details.pinned) ||
    details.viewportWidth >= 1920
  ) {
    assert.equal(details.actionsVisible, true);
  }
  assert.equal(details.columns.length, 9);
  const basis = 1280 - (details.frameWidth - details.clientWidth),
    unit = (basis * 0.94) / 107;
  const expectedName =
    details.frameWidth >= 1391.5 ? 26.6 * unit + 0.1 * (basis - 95 * unit - 52) : 208;
  assert.ok(Math.abs(details.columns[0].width - expectedName) < 1, JSON.stringify(details));
  assert.ok(Math.abs(details.columns[8].width - 52) < 1);
  return details;
}
async function helmMeasure(page) {
  return page.locator(".helm-tree-viewport").evaluate((viewport) => {
    const report = viewport.closest(".stats-report"),
      inspector = viewport.closest(".helm-inspector"),
      box = viewport.getBoundingClientRect(),
      ownerBox = report.getBoundingClientRect(),
      available =
        Math.min(
          report.clientHeight,
          (visualViewport?.offsetTop || 0) +
            (visualViewport?.height || innerHeight) -
            ownerBox.top -
            report.clientTop,
        ) -
        (box.top - ownerBox.top + report.scrollTop - report.clientTop) -
        parseFloat(getComputedStyle(report).paddingBottom) -
        parseFloat(getComputedStyle(viewport).marginBottom) -
        parseFloat(getComputedStyle(inspector).borderBottomWidth),
      minimum = 0,
      maximum = 35 * 34;
    return {
      height: box.height,
      available,
      expected: Math.max(minimum, Math.min(maximum, available)),
      minimum,
      maximum,
      reportClientHeight: report.clientHeight,
      reportScrollHeight: report.scrollHeight,
      scrollTop: viewport.scrollTop,
      viewportBottom: box.bottom,
      ownerBottom: ownerBox.bottom,
      bottomGap:
        (visualViewport?.offsetTop || 0) +
        (visualViewport?.height || innerHeight) -
        inspector.getBoundingClientRect().bottom,
    };
  });
}
async function helmFitted(page) {
  const value = await helmMeasure(page);
  assert.ok(
    Math.abs(value.height - value.expected) < 1.1,
    `Helm viewport must fit available height below the 35-row cap: ${JSON.stringify(value)}`,
  );
  if (value.available >= value.minimum - 1)
    assert.ok(
      value.reportScrollHeight <= value.reportClientHeight + 1,
      `Helm must not require page scrolling when its chrome fits: ${JSON.stringify(value)}`,
    );
  if (value.available >= 0 && value.available <= value.maximum)
    assert.ok(Math.abs(value.bottomGap - 16) < 1, JSON.stringify(value));
  return value;
}
async function helmHorizontal(page, context, touch) {
  const panel = page.locator(".helm-tree-viewport"),
    header = page.locator(".helm-tree-header-viewport");
  const saved = await panel.evaluate((node) => ({ top: node.scrollTop, left: node.scrollLeft }));
  await panel.evaluate((node) => {
    node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    node.scrollLeft = 0;
    node.scrollTop = 0;
  });
  const geometry = () =>
    panel.evaluate((node) => {
      const tree = node.closest(".helm-tree"),
        head = tree.querySelector(".helm-tree-heading"),
        row = tree.querySelector('[data-helm-path="fixture.setting0"]'),
        box = node.getBoundingClientRect();
      const value = row.querySelector(".helm-value-cell"),
        code = value.querySelector("code"),
        range = document.createRange();
      range.selectNodeContents(code);
      const valueCSS = getComputedStyle(value),
        chipCSS = getComputedStyle(value.querySelector(".helm-value"));
      const widestSource = [...tree.querySelectorAll(".helm-source")].find(
          (n) => n.textContent === "Override=default",
        ),
        sourceRange = document.createRange();
      sourceRange.selectNodeContents(widestSource);
      const rect = (element) => {
        const r = element.getBoundingClientRect();
        return { x: r.x, width: r.width, right: r.right, top: r.top, bottom: r.bottom };
      };
      return {
        panel: rect(node),
        clientWidth: node.clientWidth,
        clientHeight: node.clientHeight,
        left: node.scrollLeft,
        maximum: node.scrollWidth - node.clientWidth,
        headerLeft: tree.querySelector(".helm-tree-header-viewport").scrollLeft,
        headerRange:
          tree.querySelector(".helm-tree-header-viewport").scrollWidth -
          tree.querySelector(".helm-tree-header-viewport").clientWidth,
        sheet: tree.style.getPropertyValue("--helm-sheet-width"),
        headerWidth: head.getBoundingClientRect().width,
        gutter: parseFloat(tree.style.getPropertyValue("--helm-scrollbar-width")) || 0,
        head: [...head.children].map(rect),
        cells: [...row.children].map(rect),
        sourceDisplay: getComputedStyle(row.lastElementChild).display,
        sourcePosition: getComputedStyle(row.lastElementChild).position,
        sourceLeftInset: parseFloat(getComputedStyle(row.lastElementChild).paddingLeft),
        sourceRightGap: box.left + node.clientWidth - sourceRange.getBoundingClientRect().right,
        keyRightInset: parseFloat(getComputedStyle(row.firstElementChild).paddingRight),
        valueHeader: rect(head.querySelector(".helm-value-heading-label")),
        valueRestingLeft: range.getBoundingClientRect().left + node.scrollLeft,
        valueTextWidth: range.getBoundingClientRect().width,
        valueRoom:
          value.clientWidth -
          parseFloat(valueCSS.paddingLeft) -
          parseFloat(valueCSS.paddingRight) -
          parseFloat(chipCSS.paddingLeft) -
          parseFloat(chipCSS.paddingRight),
        valueWhiteSpace: getComputedStyle(code).whiteSpace,
        keyPosition: getComputedStyle(row.firstElementChild).position,
        pageOverflow:
          node.closest(".stats-report").scrollWidth - node.closest(".stats-report").clientWidth,
      };
    });
  const initial = await geometry();
  assert.equal(initial.cells.length, 3);
  assert.notEqual(initial.sourceDisplay, "none");
  assert.equal(initial.keyPosition, "sticky");
  assert.equal(initial.sourcePosition, "sticky");
  assert.equal(initial.valueWhiteSpace, "pre");
  assert.ok(initial.valueTextWidth <= initial.valueRoom + 1, JSON.stringify(initial));
  assert.ok(
    Math.abs(initial.valueHeader.x - initial.valueRestingLeft) < 1,
    JSON.stringify(initial),
  );
  assert.equal(initial.sourceLeftInset, 20);
  assert.equal(initial.keyRightInset, 20);
  assert.ok(Math.abs(initial.sourceRightGap - 20) < 1.1, JSON.stringify(initial));
  assert.ok(initial.pageOverflow <= 1, JSON.stringify(initial));
  if (initial.maximum > 1) {
    if (touch) {
      const input = await context.newCDPSession(page);
      let touching = false;
      try {
        const limit =
          Math.ceil(
            initial.maximum /
              Math.max(
                1,
                initial.clientWidth - initial.cells[0].width - initial.cells[2].width - 48,
              ),
          ) + 2;
        for (let attempt = 0; attempt < limit; attempt++) {
          const before = await geometry();
          if (before.left >= before.maximum - 1) break;
          const x = before.cells[2].x - 12,
            y = (before.cells[1].top + before.cells[1].bottom) / 2,
            distance = before.clientWidth - before.cells[0].width - before.cells[2].width - 24;
          await input.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x, y }],
          });
          touching = true;
          for (let step = 1; step <= 6; step++) {
            await input.send("Input.dispatchTouchEvent", {
              type: "touchMove",
              touchPoints: [{ x: x - (distance * step) / 6, y }],
            });
            await page.waitForTimeout(16);
          }
          await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          touching = false;
          await page.waitForTimeout(120);
          await expect(page.locator('[data-helm-path="fixture.setting0"]')).toHaveAttribute(
            "data-highlighted",
            "true",
          );
        }
      } finally {
        if (touching)
          await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await input.detach();
      }
    } else
      await panel.evaluate((node) => {
        node.scrollLeft = node.scrollWidth;
      });
    await expect
      .poll(() => panel.evaluate((node) => node.scrollWidth - node.clientWidth - node.scrollLeft))
      .toBeLessThan(1)
      .catch(async (error) => {
        const measured = await geometry();
        const actual = await panel.evaluate((node) => {
          node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          node.scrollLeft = 1e6;
          return node.scrollLeft;
        });
        throw new Error(JSON.stringify({ measured, actual }) + " " + String(error));
      });
  }
  await expect
    .poll(async () => {
      const value = await geometry();
      return Math.abs(value.left - value.headerLeft);
    })
    .toBeLessThan(1);
  const scrolled = await geometry();
  assert.ok(Math.abs(initial.cells[0].x - scrolled.cells[0].x) < 0.7, JSON.stringify(scrolled));
  assert.ok(
    Math.abs(initial.cells[0].width - scrolled.cells[0].width) < 0.7,
    JSON.stringify(scrolled),
  );
  assert.ok(Math.abs(initial.cells[2].x - scrolled.cells[2].x) < 0.7, JSON.stringify(scrolled));
  assert.ok(
    Math.abs(initial.valueHeader.x - scrolled.valueHeader.x) < 0.7,
    JSON.stringify(scrolled),
  );
  assert.ok(
    Math.abs(scrolled.valueHeader.x - scrolled.valueRestingLeft) < 1,
    JSON.stringify(scrolled),
  );
  assert.ok(
    scrolled.cells[2].x >= scrolled.cells[0].right - 0.7 &&
      scrolled.cells[2].right <= scrolled.panel.x + scrolled.clientWidth + 0.7,
    JSON.stringify(scrolled),
  );
  for (let i = 0; i < 3; i++)
    assert.ok(Math.abs(scrolled.head[i].x - scrolled.cells[i].x) < 0.7, JSON.stringify(scrolled));
  let pressedIdentity;
  if (touch && initial.maximum > 1) {
    await panel.evaluate((node) => {
      node.scrollLeft = 0;
      node.scrollTop = 0;
    });
    const pressed = page.locator('[data-helm-path="fixture.setting4"]'),
      value = pressed.locator(".helm-value-cell"),
      vb = await value.boundingBox(),
      rb = await pressed.boundingBox(),
      x = vb.x + 12,
      y = rb.y + rb.height / 2,
      input = await context.newCDPSession(page);
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    try {
      for (let step = 1; step <= 6; step++) {
        await input.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y - (step * 100) / 6 }],
        });
        await page.waitForTimeout(30);
      }
      await expect(pressed).toHaveAttribute("data-highlighted", "true");
      pressedIdentity = await panel.evaluate(
        (node, { x, y }) => ({
          selected: [...node.querySelectorAll('[data-highlighted="true"]')].map(
            (row) => row.dataset.helmPath,
          ),
          underStart: document
            .elementFromPoint(x, y)
            ?.closest("[data-helm-path]")
            ?.getAttribute("data-helm-path"),
        }),
        { x, y },
      );
      assert.deepEqual(pressedIdentity.selected, ["fixture.setting4"]);
      assert.notEqual(pressedIdentity.underStart, "fixture.setting4");
      await page.waitForTimeout(150);
    } finally {
      await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await input.detach();
    }
    await panel.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
      const other = node.querySelector('[data-helm-path="fixture.setting79"]');
      other.dispatchEvent(new PointerEvent("pointerover", { pointerType: "mouse", bubbles: true }));
      other.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", bubbles: true }));
    });
    await expect(page.locator('[data-highlighted="true"]')).toHaveCount(0);
    await panel.evaluate((node) => {
      node.scrollTop = 0;
    });
    await expect(pressed).toHaveAttribute("data-highlighted", "true");
    if (await panel.evaluate((node) => node.style.touchAction === "pinch-zoom")) {
      await panel.evaluate((node) => {
        node.scrollTop = 200;
        node.scrollLeft = 0;
      });
      const g = await geometry(),
        x = g.panel.x + g.cells[0].width + 12,
        y = g.panel.top + Math.min(120, g.clientHeight * 0.35),
        input = await context.newCDPSession(page);
      await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      let oldPath;
      try {
        for (let step = 1; step <= 6; step++) {
          await input.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x, y: y - step * 10 }],
          });
          await page.waitForTimeout(10);
        }
        oldPath = await panel.evaluate((node) =>
          node.querySelector('[data-highlighted="true"]')?.getAttribute("data-helm-path"),
        );
      } finally {
        await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      }
      await page.waitForTimeout(32);
      const nextY = g.panel.top + g.clientHeight - 35;
      await input.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y: nextY }],
      });
      try {
        await expect
          .poll(() =>
            panel.evaluate(
              (node, { x, y }) => {
                const hit = document
                    .elementFromPoint(x, y)
                    ?.closest("[data-helm-path]")
                    ?.getAttribute("data-helm-path"),
                  selected = node
                    .querySelector('[data-highlighted="true"]')
                    ?.getAttribute("data-helm-path");
                return !!hit && selected === hit;
              },
              { x, y: nextY },
            ),
          )
          .toBe(true);
        const handoff = await panel.evaluate((node) => ({
          path: node.querySelector('[data-highlighted="true"]')?.getAttribute("data-helm-path"),
          top: node.scrollTop,
        }));
        assert.notEqual(handoff.path, oldPath);
        await page.waitForTimeout(40);
        assert.ok(Math.abs((await panel.evaluate((node) => node.scrollTop)) - handoff.top) < 1);
        pressedIdentity.handoff = { oldPath, ...handoff };
        await input.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: nextY - 20 }],
        });
        await expect(page.locator('[data-highlighted="true"]')).toHaveAttribute(
          "data-helm-path",
          handoff.path,
        );
        await page.waitForTimeout(150);
      } finally {
        await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await input.detach();
      }
      await panel.evaluate((node) => {
        node.scrollTop = 0;
      });
    }
    await panel.evaluate((node) => {
      node.scrollLeft = node.scrollWidth;
    });
  }
  const key = page.locator('[data-helm-path="fixture.setting0"] .helm-key-cell'),
    kb = await key.boundingBox();
  await page.mouse.move(kb.x + kb.width - 2, kb.y + kb.height / 2);
  const mask = await key.evaluate((node) => {
    const row = node.parentElement,
      r = node.getBoundingClientRect();
    return {
      opaque:
        getComputedStyle(node).backgroundColor ===
        getComputedStyle(node.closest(".helm-tree-viewport")).backgroundColor,
      gradient: getComputedStyle(node).backgroundImage,
      highlighted: row.dataset.highlighted,
      padding: [r.top + 1, r.bottom - 1].map(
        (y) => document.elementFromPoint(r.right - 2, y)?.closest("[data-table-pin]") === node,
      ),
      shadow: getComputedStyle(node).boxShadow,
    };
  });
  assert.equal(mask.opaque, true);
  assert.equal(mask.shadow, "none");
  assert.ok(mask.padding.every(Boolean), JSON.stringify(mask));
  if (mask.highlighted === "true")
    assert.ok(mask.gradient.includes("linear-gradient"), JSON.stringify(mask));
  if (initial.maximum > 1) {
    await header.evaluate((node) => {
      node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      node.scrollLeft /= 2;
    });
    await expect
      .poll(async () => {
        const value = await geometry();
        return Math.abs(value.left - value.headerLeft);
      })
      .toBeLessThan(1);
    if (touch) {
      const input = await context.newCDPSession(page),
        hb = await header.boundingBox();
      let touching = false;
      try {
        const limit =
          Math.ceil(
            initial.maximum /
              Math.max(
                1,
                initial.clientWidth - initial.cells[0].width - initial.cells[2].width - 48,
              ),
          ) + 2;
        for (let attempt = 0; attempt < limit; attempt++) {
          const value = await geometry();
          if (value.left < 1) break;
          const x = value.panel.x + value.cells[0].width + 12,
            y = hb.y + hb.height / 2,
            distance = value.clientWidth - value.cells[0].width - value.cells[2].width - 24;
          await input.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x, y }],
          });
          touching = true;
          for (let step = 1; step <= 6; step++) {
            await input.send("Input.dispatchTouchEvent", {
              type: "touchMove",
              touchPoints: [{ x: x + (distance * step) / 6, y }],
            });
            await page.waitForTimeout(16);
          }
          await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          touching = false;
          await page.waitForTimeout(100);
        }
      } finally {
        if (touching)
          await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await input.detach();
      }
      await expect.poll(() => panel.evaluate((node) => node.scrollLeft)).toBeLessThan(1);
    }
    await panel.evaluate((node) => {
      node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      node.scrollLeft = node.scrollWidth;
    });
    await expect
      .poll(() => panel.evaluate((node) => node.scrollWidth - node.clientWidth - node.scrollLeft))
      .toBeLessThan(1);
    await page.locator('[data-helm-path="fixture.setting0"] [data-helm-key]').focus();
    await page.keyboard.press("End");
    await expect
      .poll(() => panel.evaluate((node) => node.scrollWidth - node.clientWidth - node.scrollLeft))
      .toBeLessThan(1);
    await page.getByRole("button", { name: "Overridden", exact: true }).focus();
    const selected = await panel.evaluate((node) => node.scrollLeft);
    await page.getByRole("button", { name: "Merged", exact: true }).click();
    await expect.poll(() => panel.evaluate((node) => node.scrollLeft)).toBe(0);
    await page.getByRole("button", { name: "Overridden", exact: true }).click();
    await expect.poll(() => panel.evaluate((node) => node.scrollLeft)).toBe(selected);
    const search = page.getByRole("searchbox", { name: "Search key or value" });
    await search.fill("no-such-fixture-value");
    const empty = page.getByText("No chart keys or values match this search.", { exact: true });
    await expect(empty).toBeVisible();
    const eb = await empty.boundingBox(),
      pb = await panel.boundingBox();
    assert.ok(
      Math.abs(eb.x + eb.width / 2 - (pb.x + initial.clientWidth / 2)) < 1,
      JSON.stringify({ eb, pb }),
    );
    await search.fill("");
    await expect(page.locator("[data-helm-path]")).toHaveCount(81);
  }
  await page.getByRole("button", { name: "Close all keys", exact: true }).click();
  await expect(page.locator("[data-helm-path]")).toHaveCount(1);
  await expect.poll(() => panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  assert.equal(await panel.evaluate((node) => node.scrollLeft), 0);
  const collapsedWidth = await panel.evaluate((node) => node.scrollWidth);
  await page.getByRole("button", { name: "Open all keys", exact: true }).click();
  await expect(page.locator("[data-helm-path]")).toHaveCount(81);
  await panel.evaluate((node, saved) => {
    node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    node.scrollLeft = saved.left;
    node.scrollTop = saved.top;
  }, saved);
  if (touch) {
    await page.mouse.move(1, 1);
    await panel.evaluate((node) => {
      const box = node.getBoundingClientRect(),
        row = [...node.querySelectorAll("[data-helm-path]")].find((row) => {
          const r = row.getBoundingClientRect();
          return r.top >= box.top && r.bottom <= box.top + node.clientHeight;
        });
      row?.dispatchEvent(
        new PointerEvent("pointerdown", { pointerType: "touch", isPrimary: true, bubbles: true }),
      );
    });
  }
  return { initial, scrolled, mask, pressedIdentity, collapsedWidth };
}
function centered(value) {
  assert.deepEqual(value.contentInsets, [16, 16]);
  if (value.titleSpacing.titled) {
    assert.ok(Math.abs(value.titleSpacing.top - 19) < 0.5, JSON.stringify(value));
    assert.equal(value.titleSpacing.bottom, 19);
  } else assert.equal(value.titleSpacing.paddingTop, 20);
  if (value.coverage)
    assert.ok(
      Math.abs(value.reportBlock.width - (Math.min(720, value.content.width - 32) - 16)) < 3,
      JSON.stringify(value),
    );
  const block = value.reportBlock,
    left = value.content.x + 16,
    right = value.content.x + value.content.width - 16,
    expectedLeft = Math.max(
      left,
      Math.min(value.viewportWidth / 2 - block.width / 2, right - block.width),
    );
  assert.ok(Math.abs(block.x - expectedLeft) < 1.1, `Page centering: ${JSON.stringify(value)}`);
  assert.ok(
    Math.abs(value.reportHeading.x + value.reportHeading.width / 2 - block.x - block.width / 2) <
      1.1,
    `Heading/body centers: ${JSON.stringify(value)}`,
  );
  assert.ok(
    block.x >= left - 1 && block.x + block.width <= right + 1,
    `Content containment: ${JSON.stringify(value)}`,
  );
}
function aligned(value) {
  assert.ok(
    Math.abs(
      value.heading.y + value.heading.height / 2 - value.chevron.y - value.chevron.height / 2,
    ) < 1,
    `Heading/chevron alignment: ${JSON.stringify(value)}`,
  );
  assert.ok(value.toggle.width >= 44 && value.toggle.height >= 44);
  assert.ok(
    Math.abs(
      value.pane.x +
        value.pane.width -
        value.chevron.x -
        value.chevron.width -
        (value.heading.x - value.pane.x) +
        value.chevronShift,
    ) <= 1.1,
    `Heading/chevron edge insets: ${JSON.stringify(value)}`,
  );
}
try {
  for (const theme of ["light", "dark"]) {
    for (const viewport of profiles) {
      if (
        process.env.UI_NAV_VIEWPORT &&
        process.env.UI_NAV_VIEWPORT !== `${viewport.width}x${viewport.height}`
      )
        continue;
      const touch = viewport.width < 1440;
      const context = await browser.newContext({
        viewport,
        deviceScaleFactor: touch ? 2 : 1,
        hasTouch: touch,
      });
      if (touch && process.env.UI_HELM_SAFARI_TOUCH === "1")
        await context.addInitScript(() => {
          const supports = CSS.supports.bind(CSS);
          CSS.supports = (...args) =>
            args[0] === "-webkit-touch-callout" ? true : supports(...args);
        });
      const page = await context.newPage(),
        errors = [];
      let progressMode = "processing",
        progressCount = 58;
      page.on("pageerror", (error) => {
        errors.push(String(error));
        console.error(error.stack);
      });
      page.setDefaultTimeout(10000);
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        assert.equal(url.origin, "https://navigation-fixture.example.test");
        assert.equal(route.request().method(), "GET");
        if (url.pathname === "/fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (url.pathname === "/api/admin/osm/storage-usage")
          return route.fulfill({
            json: {
              configured: true,
              checkedAt: "2026-12-09T18:05:33Z",
              databases: ["osm"],
              nodes: [
                {
                  pod: "postgresql-postgresql-0",
                  namespace: "postgresql",
                  role: "primary",
                  pvcs: ["data-postgresql-postgresql-0"],
                  capacityBytes: 64 * 2 ** 30,
                  usedBytes: 40 * 2 ** 30,
                  availableBytes: 24 * 2 ** 30,
                  applicationBytes: 25 * 2 ** 30,
                  sampledAt: "2026-12-09T18:05:33Z",
                },
              ],
            },
          });
        if (url.pathname === "/api/admin/osm/regions")
          return route.fulfill({
            json: {
              refreshEnabled: false,
              updatesEnabled: false,
              providers: [
                {
                  provider: "geofabrik",
                  state: "succeeded",
                  refreshedAt: "2026-12-09T12:00:00Z",
                  attemptedAt: "2026-12-09T12:00:00Z",
                  regions: 1,
                  metadataFailed: 0,
                  failureCode: null,
                },
              ],
              refresh: null,
              regions: [
                {
                  id: "geofabrik:fixture-oregon",
                  provider: "geofabrik",
                  providerId: "fixture/oregon",
                  parentId: "fixture",
                  name: "Oregon",
                  workoutCount: 10,
                  coverageRouteCount: 10,
                  available: true,
                  areaM2: 100,
                  pbfBytes: 2 ** 30,
                  pbfModifiedAt: "2026-12-09T12:00:00Z",
                  metadataCheckedAt: "2026-12-09T12:00:00Z",
                  metadataAttemptedAt: "2026-12-09T12:00:00Z",
                  metadataErrorCode: null,
                  generation: 62,
                  downloadedAt: "2026-12-09T12:00:00Z",
                  downloadedBytes: 900 * 2 ** 20,
                  sourceTimestamp: "2026-12-09T12:00:00Z",
                  promotedAt: "2026-12-09T12:00:00Z",
                  databaseBytes: 2 ** 31,
                  databaseMeasuredAt: "2026-12-09T12:00:00Z",
                  processedDatabaseBytes: 2 ** 31,
                  update: { ...progressFixture(), steps: undefined },
                },
              ],
            },
          });
        if (url.pathname === "/api/admin/osm/region-updates/fixture-progress")
          return route.fulfill({ json: progressFixture(progressMode, progressCount) });
        if (url.pathname === "/api/admin/announcements")
          return route.fulfill({
            json: {
              items: ["every-signin", "next-signin", "now-every-signin"].map(
                (frequency, index) => ({
                  id: "fixture-" + index,
                  revision: 1,
                  delivery: "banner",
                  audience: "all",
                  audienceIds: [],
                  audienceUsernames: [],
                  importance: "informational",
                  frequency,
                  expiresAt: "2026-12-31T23:59:00Z",
                  subject: "Synthetic notice",
                  message: "Synthetic browser fixture.",
                  status: "posted",
                  createdAt: "2026-12-09T23:59:00Z",
                  storedAt: "2026-12-09T23:59:00Z",
                  mailState: "idle",
                  mailError: false,
                  recipientCount: 0,
                  sentCount: 0,
                }),
              ),
              pagination: { page: 1, pageSize: 25, totalItems: 3, totalPages: 1 },
            },
          });
        if (url.pathname === "/api/admin/announcements/audience")
          return route.fulfill({ json: { items: [] } });
        if (url.pathname === "/api/admin/helm-config") {
          const nodes = [
            {
              key: "fixture",
              path: "fixture",
              kind: "object",
              value: "80 keys",
              state: "changed",
              redacted: false,
              children: Array.from({ length: 80 }, (_, index) => ({
                key: "setting" + index,
                path: "fixture.setting" + index,
                kind: "scalar",
                value:
                  index === 0
                    ? JSON.stringify(
                        "https://telemetry.example.test/collector/" +
                          "sample-segment/".repeat(4) +
                          "v1/traces",
                      )
                    : String(index),
                state: index === 79 ? "explicit" : "changed",
                redacted: false,
                children: [],
              })),
            },
          ];
          return route.fulfill({
            json: {
              formatVersion: 1,
              releaseName: "example-release",
              namespace: "example-namespace",
              revision: 1,
              chartVersion: "0.1.0",
              collectedAt: "2026-12-09T12:00:00Z",
              merged: nodes,
              overridden: nodes,
            },
          });
        }
        if (url.pathname.startsWith("/assets/"))
          return route.fulfill({
            body: await readFile(path.join(root, "dist", url.pathname.slice(1))),
            contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
          });
        assert.equal(url.pathname, "/");
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}</head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
        });
      });
      const activate = (locator) => (touch ? locator.tap() : locator.click());
      const pane = page.getByRole("complementary", { name: "Reports navigation pane" });
      try {
        await page.goto("https://navigation-fixture.example.test/");
        if (viewport.width < 744) {
          await page.evaluate(() => document.fonts.ready);
          const menus = await phoneMenus(page, viewport);
          assert.deepEqual(errors, []);
          results.push({ theme, viewport, phoneMenus: menus });
          await page.screenshot({
            path: path.join(
              output,
              `${viewport.width}x${viewport.height}-${theme}-framed-menus.png`,
            ),
          });
          continue;
        }
        if (touch) {
          await page.getByRole("button", { name: "Collapse Reports navigation" }).click();
          await page.getByRole("button", { name: "Preview Reports navigation" }).tap();
          const reports = page.getByRole("complementary", { name: "Reports navigation pane" });
          await expect(reports).toHaveAttribute("data-open", "true");
          const accounts = page.getByRole("button", { name: "Accounts", exact: true });
          await accounts.tap();
          await expect(reports).toBeVisible();
          await expect(reports).toHaveAttribute("data-open", "false");
          await accounts.tap();
          await expect(
            page.getByRole("complementary", { name: "Accounts navigation pane" }),
          ).toBeVisible();
          await page.getByRole("button", { name: "Stats", exact: true }).click();
          await page.getByRole("button", { name: "Preview Reports navigation" }).click();
          await page.getByRole("button", { name: "Keep Reports navigation open" }).click();
          await expect(reports).toHaveAttribute("data-open", "true");
          await expect
            .poll(() => reports.evaluate((node) => node.getBoundingClientRect().width))
            .toBe(336);
        }
        await expect(pane).toHaveAttribute("data-open", "true");
        await page.evaluate(() => document.fonts.ready);
        const initial = await measure(page);
        aligned(initial);
        centered(initial);
        await page.screenshot({
          path: path.join(output, `${viewport.width}x${viewport.height}-${theme}-pinned.png`),
        });
        const toggle = page.getByRole("button", { name: "Collapse Reports navigation" });
        const hit = await toggle.boundingBox();
        assert.ok(hit.width >= 44 && hit.height >= 44);
        assert.equal(initial.duration, "0.3s");
        assert.equal(initial.slotDuration, "0s");
        await activate(toggle);
        await page.waitForTimeout(75);
        const during = await measure(page);
        assert.ok(
          during.pane.width < initial.pane.width && during.pane.width > 70,
          JSON.stringify(during),
        );
        assert.ok(
          Math.abs(during.content.x - (initial.heading.height + 2 * initial.padding + 2)) < 1,
          "Collapsing must fit content immediately",
        );
        let rail = page.getByRole("button", { name: "Preview Reports navigation" });
        await expect(rail).toBeVisible();
        await expect(async () => {
          const value = await measure(page);
          assert.ok(
            Math.abs(value.pane.width - (initial.heading.height + 2 * initial.padding + 2)) < 1,
            JSON.stringify(value),
          );
        }).toPass({ timeout: 3000 });
        const collapsed = await measure(page);
        centered(collapsed);
        await page.keyboard.press("Shift+ArrowDown");
        await expect(
          page.locator("[data-app-tab]:not([hidden]) [data-report-block]"),
        ).toHaveAttribute("data-selected", "Second item");
        await expect(pane).toHaveAttribute("data-open", "false");
        centered(await measure(page));
        await page.keyboard.press("Shift+ArrowUp");
        await expect(
          page.locator("[data-app-tab]:not([hidden]) [data-report-block]"),
        ).toHaveAttribute("data-selected", "First item");
        const railChevronCenter = collapsed.railChevron.x + collapsed.railChevron.width / 2,
          railTitleCenter = collapsed.railTitle.x + collapsed.railTitle.width / 2;
        assert.ok(Math.abs(railChevronCenter - collapsed.pane.x - collapsed.pane.width / 2) < 0.1);
        assert.ok(Math.abs(railTitleCenter - railChevronCenter) < 0.1);
        assert.ok(collapsed.content.width > initial.content.width + 250);
        assert.equal(collapsed.writingMode, "vertical-rl");
        assert.ok(collapsed.documentWidth <= collapsed.viewportWidth);
        await expect(page.getByRole("button", { name: "Select date range" })).toBeHidden();
        await page.screenshot({
          path: path.join(output, `${viewport.width}x${viewport.height}-${theme}-collapsed.png`),
        });
        if (touch) await activate(rail);
        else {
          await page.mouse.move(initial.pane.width + 100, 200);
          await rail.hover();
        }
        await page.waitForTimeout(75);
        assert.deepEqual(
          (await measure(page)).content,
          collapsed.content,
          "Preview animation must not resize content",
        );
        await expect(
          page.getByRole("button", { name: "Keep Reports navigation open" }),
        ).toBeVisible();
        await expect(async () =>
          assert.ok(Math.abs((await measure(page)).pane.width - initial.pane.width) < 1),
        ).toPass({ timeout: 3000 });
        assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), "true");
        const preview = await measure(page);
        assert.deepEqual(
          preview.content,
          collapsed.content,
          "Preview must not resize the content area",
        );
        assert.deepEqual(
          preview.reportBlock,
          collapsed.reportBlock,
          "Preview must not move the report",
        );
        centered(preview);
        await page.screenshot({
          path: path.join(output, `${viewport.width}x${viewport.height}-${theme}-preview.png`),
        });
        assert.ok(Math.abs((await measure(page)).heading.y - initial.heading.y) < 1);
        aligned(await measure(page));
        await activate(page.getByRole("button", { name: "Second item", exact: true }));
        await expect(
          page.getByRole("button", { name: "Second item", exact: true }),
        ).toHaveAttribute("aria-current", "page");
        await activate(page.getByRole("button", { name: "Select date range" }));
        await expect(page.getByRole("menu")).toBeVisible();
        await activate(page.getByRole("menuitem", { name: "This month", exact: true }));
        if (touch) await page.getByRole("heading", { name: "Reports content" }).tap();
        else await page.mouse.move(initial.pane.width + 100, 200);
        await expect(rail).toBeVisible();
        await rail.focus();
        await rail.press("Enter");
        await expect(
          page.getByRole("button", { name: "Keep Reports navigation open" }),
        ).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(rail).toBeVisible();
        await expect(rail).toBeFocused();
        if (touch) await activate(rail);
        else await rail.hover();
        await activate(page.getByRole("button", { name: "Keep Reports navigation open" }));
        assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), "false");
        assert.deepEqual(
          (await measure(page)).content,
          initial.content,
          "Pinning must fit content immediately",
        );
        await expect(async () => {
          assert.ok(Math.abs((await measure(page)).content.width - initial.content.width) < 1);
          centered(await measure(page));
        }).toPass({ timeout: 3000 });
        let adminHeadingY;
        for (const title of ["Accounts", "OSM Maps", "Operations", "Settings"]) {
          await activate(page.getByRole("button", { name: title, exact: true }));
          await expect(page.getByRole("complementary")).toHaveAttribute("data-open", "true");
          await expect(async () => aligned(await measure(page))).toPass({ timeout: 3000 });
          await expect(async () => centered(await measure(page))).toPass({ timeout: 3000 });
          if (title === "Accounts") {
            const value = await measure(page);
            assert.ok(
              Math.abs(value.reportBlock.width - Math.min(1024, value.content.width - 32)) < 3,
              JSON.stringify(value),
            );
          }
          const headingY = (await measure(page)).heading.y;
          adminHeadingY ??= headingY;
          assert.ok(
            Math.abs(headingY - adminHeadingY) < 0.1,
            "Admin navigation headings must share one top inset",
          );
        }
        await activate(page.getByRole("button", { name: "Operations", exact: true }));
        await expect(page.locator("[data-announcement-id]")).toHaveCount(3);
        const announcementsPinned = await announcementsMeasure(page);
        await activate(page.getByRole("button", { name: "Collapse Operations navigation" }));
        await expect(
          page.getByRole("button", { name: "Preview Operations navigation" }),
        ).toBeVisible();
        const announcementsCollapsed = await announcementsMeasure(page);
        await activate(
          page.locator(".announcements-table").getByRole("button", { name: /^Created/ }),
        );
        await expect(page.locator(".announcements-table th").first()).toHaveAttribute(
          "aria-sort",
          "ascending",
        );
        await activate(page.getByRole("button", { name: /Actions for announcement/ }).first());
        await expect(page.getByRole("menu")).toBeVisible();
        await page.keyboard.press("Escape");
        await page.screenshot({
          path: path.join(
            output,
            `${viewport.width}x${viewport.height}-${theme}-announcements-collapsed.png`,
          ),
        });
        const announcementEditors = [];
        for (const mode of ["create-banner", "create-email", "edit-banner"]) {
          if (mode === "edit-banner") {
            await activate(page.getByRole("button", { name: /Actions for announcement/ }).first());
            await activate(page.getByRole("menuitem", { name: "Edit announcement", exact: true }));
          } else
            await activate(
              page.getByRole("button", { name: "Create an announcement", exact: true }),
            );
          const dialog = page.getByRole("dialog", {
            name: mode === "edit-banner" ? "Edit announcement" : "Create announcement",
            exact: true,
          });
          await expect(dialog).toBeVisible();
          if (mode === "create-email") {
            await activate(dialog.getByRole("combobox", { name: "Delivery", exact: true }));
            await activate(page.getByRole("option", { name: "E-mail", exact: true }));
          }
          await dialog
            .getByRole("textbox", { name: "Message", exact: true })
            .fill("Synthetic layout verification.");
          await expect(
            dialog.getByRole("button", {
              name: mode === "create-email" ? "Send" : "Post",
              exact: true,
            }),
          ).toBeEnabled();
          await expect(async () => {
            await announcementFooter(page);
          }).toPass({ timeout: 3000 });
          const geometry = await announcementFooter(page);
          await activate(
            dialog.getByRole("button", { name: "Announcement save options", exact: true }),
          );
          await expect(
            page.getByRole("menuitem", { name: "Save as draft", exact: true }),
          ).toBeVisible();
          await expect(async () => {
            const menu = await page.locator(".combo-button-menu").boundingBox();
            assert.ok(
              Math.abs(menu.width - geometry.group.width) < 1.1,
              JSON.stringify({ menu, group: geometry.group }),
            );
          }).toPass({ timeout: 3000 });
          await page.keyboard.press("Escape");
          await expect(dialog).toBeVisible();
          announcementEditors.push({ mode, geometry });
          await page.screenshot({
            path: path.join(output, `${viewport.width}x${viewport.height}-${theme}-${mode}.png`),
          });
          await activate(dialog.getByRole("button", { name: "Discard", exact: true }));
          await expect(dialog).toBeHidden();
        }
        const operationsRail = page.getByRole("button", { name: "Preview Operations navigation" });
        if (touch) await activate(operationsRail);
        else {
          await page.mouse.move(500, 400);
          await operationsRail.hover();
        }
        await activate(page.getByRole("button", { name: "Keep Operations navigation open" }));
        await expect(
          page.getByRole("complementary", { name: "Operations navigation pane" }),
        ).toHaveAttribute("data-pinned", "true");
        await announcementsMeasure(page);
        await page.screenshot({
          path: path.join(
            output,
            `${viewport.width}x${viewport.height}-${theme}-announcements-pinned.png`,
          ),
        });
        await activate(page.getByRole("button", { name: "OSM Maps", exact: true }));
        await expect(page.getByRole("button", { name: "Oregon", exact: true })).toBeVisible();
        await expect(async () => {
          await regionsMeasure(page);
        }).toPass({ timeout: 3000 });
        const regionsPinned = await regionsMeasure(page);
        await expect(
          page.getByRole("complementary", { name: "OSM Maps navigation pane" }),
        ).toHaveAttribute("data-pinned", "true");
        await activate(page.getByRole("button", { name: "Collapse OSM Maps navigation" }));
        const regionsRail = page.getByRole("button", { name: "Preview OSM Maps navigation" });
        await expect(regionsRail).toBeVisible();
        await expect(async () => {
          await regionsMeasure(page);
        }).toPass({ timeout: 3000 });
        const regionsCollapsed = await regionsMeasure(page);
        if (touch) {
          const name = page.locator(".osm-regions-name-value").first(),
            workouts = page
              .locator(".osm-regions-table tbody tr:not([hidden])")
              .first()
              .locator("td")
              .nth(6)
              .locator(".tooltip-trigger");
          const tapText = async (locator) => {
            await locator.scrollIntoViewIfNeeded();
            const point = await locator.evaluate((element) => {
              const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode(),
                range = document.createRange();
              range.selectNodeContents(text);
              const rect = range.getClientRects()[0];
              return {
                x: rect.left + Math.min(rect.width, element.getBoundingClientRect().width) / 2,
                y: rect.top + rect.height / 2,
              };
            });
            await page.touchscreen.tap(point.x, point.y);
            return point;
          };
          await tapText(name);
          await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveCount(1);
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await tapText(workouts);
          await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveText(
            "10 coverage routes",
          );
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await workouts.evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
          });
          await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveCount(0);
          assert.equal(await page.evaluate(() => window.getSelection().toString()), "10");
          await page.evaluate(() => window.getSelection().removeAllRanges());
          await tapText(workouts);
          const pressPoint = await tapText(workouts);
          await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveCount(0);
          assert.notEqual(
            await workouts.evaluate((element) => getComputedStyle(element).userSelect),
            "none",
          );
          if (viewport.width === 1376 && viewport.height === 946) {
            const session = await context.newCDPSession(page);
            await session.send("Input.dispatchTouchEvent", {
              type: "touchStart",
              touchPoints: [{ x: pressPoint.x, y: pressPoint.y }],
            });
            await page.waitForTimeout(600);
            await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await session.detach();
            await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveCount(0);
            await expect(page.getByRole("dialog")).toHaveCount(0);
            await page.keyboard.press("Escape");
            await page.evaluate(() => window.getSelection().removeAllRanges());
          }
          await workouts.scrollIntoViewIfNeeded();
          const haloPoints = await workouts.evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const text = range.getClientRects().item(range.getClientRects().length - 1),
              cell = element.closest("td").getBoundingClientRect(),
              center = text.left + text.width / 2;
            return [
              { x: center, y: Math.max(cell.top + 1, text.top - 6) },
              { x: center, y: Math.min(cell.bottom - 1, text.bottom + 6) },
              { x: Math.min(cell.right - 1, text.right + 8), y: text.top + text.height / 2 },
            ];
          });
          for (const point of haloPoints) {
            await page.touchscreen.tap(point.x, point.y);
            await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveText(
              "10 coverage routes",
            );
            await expect(page.getByRole("dialog")).toHaveCount(0);
            await page.touchscreen.tap(point.x, point.y);
            await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveCount(0);
          }
        }
        await activate(page.getByRole("button", { name: "Actions for Oregon", exact: true }));
        await expect(
          page.getByRole("menuitem", { name: "View boundaries", exact: true }),
        ).toBeVisible();
        await activate(page.getByRole("menuitem", { name: "View job progress", exact: true }));
        const progressCases = [];
        for (const [mode, count] of [
          ["processing", 58],
          ["failed", 58],
          ["succeeded", 58],
          ["deleting", 3],
        ]) {
          progressMode = mode;
          progressCount = count;
          if (mode !== "processing")
            await page.evaluate(() =>
              window.fixtureQueryClient.invalidateQueries({
                queryKey: ["admin-osm-region-update", "fixture-progress"],
              }),
            );
          await expect(page.locator(".osm-update-progress-table tbody tr")).toHaveCount(count);
          if (mode === "failed")
            await expect(page.getByRole("alert")).toContainText("Synthetic preparation failure");
          if (mode === "succeeded")
            await expect(page.locator(".osm-update-progress-dialog h2")).toHaveText(/^Processed /);
          const progressScroll = page.getByRole("region", {
            name: "Region update steps",
            exact: true,
          });
          await page.evaluate(
            () =>
              new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          );
          await progressScroll.evaluate((element) => {
            element.scrollLeft = 0;
          });
          await progressScroll.focus();
          await progressScroll.press("Home");
          await expect
            .poll(() => progressScroll.evaluate((element) => element.scrollTop), { timeout: 3000 })
            .toBe(0);
          await expect(async () => {
            await progressMeasure(page);
          }).toPass({ timeout: 4000 });
          const geometry = await progressMeasure(page);
          assert.equal(geometry.scrollTop, 0);
          const emptyPreview =
            mode === "succeeded"
              ? await emptyProgressPreview(page, `${viewport.width}x${viewport.height}-${theme}`)
              : undefined;
          await progressScroll.press("End");
          await expect(async () => {
            const bottom = await progressMeasure(page);
            assert.equal(bottom.full.at(-1), count);
          }).toPass({ timeout: 4000 });
          await page.screenshot({
            path: path.join(
              output,
              `${viewport.width}x${viewport.height}-${theme}-progress-${mode}.png`,
            ),
          });
          progressCases.push({ mode, count, geometry, emptyPreview });
        }
        await activate(page.getByRole("button", { name: "Close region progress", exact: true }));
        await expect(page.locator(".osm-update-progress-dialog")).toBeHidden();
        progressMode = "processing";
        progressCount = 58;
        await page.screenshot({
          path: path.join(
            output,
            `${viewport.width}x${viewport.height}-${theme}-regions-collapsed.png`,
          ),
        });
        if (touch) await activate(regionsRail);
        else {
          await page.mouse.move(500, 400);
          await regionsRail.hover();
        }
        await activate(page.getByRole("button", { name: "Keep OSM Maps navigation open" }));
        await activate(page.getByRole("button", { name: "Second item", exact: true }));
        await expect(page.getByRole("heading", { name: "Storage Usage" })).toBeVisible();
        await expect(page.getByRole("button", { name: /Read\/write primary:/ })).toBeVisible();
        const storagePinned = await storageMeasure(page);
        await activate(page.getByRole("button", { name: "Collapse OSM Maps navigation" }));
        const storageImmediateCollapsed = await storageMeasure(page);
        const storageRail = page.getByRole("button", { name: "Preview OSM Maps navigation" });
        await expect(storageRail).toBeVisible();
        const storageCollapsed = await storageMeasure(page);
        assert.deepEqual(
          storageImmediateCollapsed.reportBlock,
          storageCollapsed.reportBlock,
          "Storage must not animate while collapsing",
        );
        if (touch) await activate(storageRail);
        else {
          await page.mouse.move(500, 400);
          await storageRail.hover();
        }
        await expect(
          page.getByRole("button", { name: "Keep OSM Maps navigation open" }),
        ).toBeVisible();
        assert.deepEqual(
          (await storageMeasure(page)).reportBlock,
          storageCollapsed.reportBlock,
          "Storage preview must leave content stationary",
        );
        await activate(page.getByRole("button", { name: "Keep OSM Maps navigation open" }));
        assert.deepEqual(
          (await storageMeasure(page)).reportBlock,
          storagePinned.reportBlock,
          "Storage must snap to its final pinned geometry",
        );
        await page.screenshot({
          path: path.join(
            output,
            `${viewport.width}x${viewport.height}-${theme}-storage-pinned.png`,
          ),
        });
        await activate(page.getByRole("button", { name: "Settings", exact: true }));
        await activate(page.getByRole("button", { name: "Second item", exact: true }));
        await expect(page.getByRole("treegrid")).toBeVisible();
        await expect(page.locator("[data-helm-path]")).toHaveCount(81);
        const hoveredPath = page.getByLabel("Hovered key path"),
          firstLeaf = page.locator('[data-helm-path="fixture.setting0"]'),
          branchRow = page.locator('[data-helm-path="fixture"]');
        if (touch) {
          await firstLeaf.locator(".helm-key").tap();
          await expect(hoveredPath).toHaveText("fixture.setting0");
          await expect(firstLeaf).toHaveAttribute("data-highlighted", "true");
          await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveCount(1);
          const nextLeaf = page.locator('[data-helm-path="fixture.setting1"]');
          await nextLeaf.locator(".helm-value").tap();
          await expect(hoveredPath).toHaveText("fixture.setting1");
          await expect(nextLeaf).toHaveAttribute("data-highlighted", "true");
          await expect(firstLeaf).not.toHaveAttribute("data-highlighted", "true");
          await branchRow.locator(".helm-key code").tap();
          await expect(page.locator("[data-helm-path]")).toHaveCount(81);
          await expect(hoveredPath).toHaveText("fixture");
          await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveCount(1);
          await branchRow.locator(".helm-key code").tap();
          await expect(page.locator(".tooltip-content.is-open.is-pinned")).toHaveCount(0);
          for (const selector of [".helm-key-cell", ".helm-value--summary"]) {
            const target = branchRow.locator(selector);
            if (selector === ".helm-key-cell") {
              const box = await target.boundingBox();
              await target.tap({ position: { x: box.width - 8, y: box.height / 2 } });
            } else await target.tap();
            await expect(page.locator("[data-helm-path]")).toHaveCount(1);
            await expect(hoveredPath).toHaveText("fixture");
            await expect(branchRow).toHaveAttribute("data-highlighted", "true");
            if (selector === ".helm-key-cell") {
              const box = await target.boundingBox();
              await target.tap({ position: { x: box.width - 8, y: box.height / 2 } });
            } else await target.tap();
            await expect(page.locator("[data-helm-path]")).toHaveCount(81);
            await expect(hoveredPath).toHaveText("fixture");
            await expect(branchRow).toHaveAttribute("data-highlighted", "true");
          }
          await page.getByRole("button", { name: "Overridden", exact: true }).tap();
          await expect(hoveredPath).toBeEmpty();
          await expect(page.locator('[data-highlighted="true"]')).toHaveCount(0);
          await firstLeaf.locator(".helm-key").tap();
          await page.getByRole("searchbox", { name: "Search key or value" }).fill("setting79");
          await expect(page.locator("[data-helm-path]")).toHaveCount(2);
          await expect(hoveredPath).toBeEmpty();
          await page.getByRole("searchbox", { name: "Search key or value" }).fill("");
          await expect(page.locator("[data-helm-path]")).toHaveCount(81);
          await firstLeaf.locator(".helm-key").tap();
          await expect(hoveredPath).toHaveText("fixture.setting0");
        } else {
          await firstLeaf.hover();
          await expect(hoveredPath).toHaveText("fixture.setting0");
          await expect(firstLeaf).toHaveAttribute("data-highlighted", "true");
        }
        await expect(async () => {
          await helmFitted(page);
        }).toPass({ timeout: 3000 });
        const helmPinned = await helmFitted(page);
        const helmResizes = [];
        for (const size of touch
          ? [
              { width: 834, height: 1124 },
              { width: 1210, height: 748 },
            ]
          : [
              { width: 1440, height: 650 },
              { width: 1920, height: 1800 },
            ]) {
          await page.setViewportSize(size);
          await expect(async () => {
            await helmFitted(page);
          }).toPass({ timeout: 3000 });
          helmResizes.push({
            size,
            ...(await helmFitted(page)),
            horizontal: await helmHorizontal(page, context, touch),
          });
        }
        await page.setViewportSize(viewport);
        await expect(async () => {
          await helmFitted(page);
        }).toPass({ timeout: 3000 });
        const helmColumnsPinned = await helmHorizontal(page, context, touch);
        await page.locator(".helm-tree-viewport").evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        if (touch) await expect(hoveredPath).toBeEmpty();
        await expect(async () => {
          const visible = await page.locator(".helm-tree-viewport").evaluate((element) => {
            const last = element
                .querySelector("[data-helm-path]:last-child")
                .getBoundingClientRect(),
              viewport = element.getBoundingClientRect();
            return last.bottom <= viewport.bottom + 1 && last.top >= viewport.top;
          });
          assert.equal(visible, true);
        }).toPass({ timeout: 3000 });
        await page.screenshot({
          path: path.join(output, `${viewport.width}x${viewport.height}-${theme}-helm-bottom.png`),
        });
        await activate(page.getByRole("button", { name: "Collapse Settings navigation" }));
        await expect(
          page.getByRole("button", { name: "Preview Settings navigation" }),
        ).toBeVisible();
        await expect(async () => {
          await helmFitted(page);
        }).toPass({ timeout: 3000 });
        const helmCollapsed = await helmFitted(page);
        const helmColumnsCollapsed = await helmHorizontal(page, context, touch);
        const adminRailY = (await measure(page)).railChevron.y;
        const retainedHelm = await page.locator(".helm-tree-viewport").evaluate((element) => {
          window.retainedHelmViewport = element;
          return element.scrollTop;
        });
        for (const title of ["OSM Maps", "Accounts", "Operations"]) {
          await activate(page.getByRole("button", { name: title, exact: true }));
          await expect(
            page.getByRole("button", { name: `Preview ${title} navigation` }),
          ).toBeVisible();
          assert.equal((await measure(page)).title, title);
          assert.ok(
            Math.abs((await measure(page)).railChevron.y - adminRailY) < 0.1,
            "Collapsed admin chevrons must not shift between tabs",
          );
        }
        await activate(page.getByRole("button", { name: "Settings", exact: true }));
        await expect(async () => {
          await helmFitted(page);
        }).toPass({ timeout: 3000 });
        assert.equal(
          await page
            .locator(".helm-tree-viewport")
            .evaluate((element) => element === window.retainedHelmViewport),
          true,
        );
        assert.equal(
          await page.locator(".helm-tree-viewport").evaluate((element) => element.scrollTop),
          retainedHelm,
        );
        await page.reload();
        rail = page.getByRole("button", { name: "Preview Reports navigation" });
        await expect(rail).toBeVisible();
        await expect(pane).toHaveAttribute("data-open", "false");
        assert.deepEqual(errors, []);
        results.push({
          viewport,
          theme,
          touch,
          initial,
          during,
          collapsed,
          storagePinned,
          storageCollapsed,
          announcementsPinned,
          announcementsCollapsed,
          announcementEditors,
          helmPinned,
          helmResizes,
          helmColumnsPinned,
          helmColumnsCollapsed,
          helmCollapsed,
          regionsPinned,
          regionsCollapsed,
          progressCases,
          status: "passed",
        });
        console.log(`${viewport.width}x${viewport.height}-${theme}: passed`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
}
