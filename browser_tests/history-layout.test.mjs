import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import test, {before, after} from "node:test";

// CI uses installed Playwright/Chromium; local runs can use the bundled runtime
// and an existing Edge executable without changing a Home Assistant instance.
const {chromium} = await import(process.env.SI_PLAYWRIGHT_MODULE || "playwright");
let browser;
let server;
let origin;
before(async () => {
  server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname === "/") {
        response.setHeader("Content-Type", "text/html");
        response.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style>');
        return;
      }
      if (!url.pathname.startsWith("/custom_components/si_grid_monitor/frontend/")) {
        response.writeHead(404).end();
        return;
      }
      response.setHeader("Content-Type", "text/javascript");
      response.end(await readFile(fileURLToPath(new URL(`..${url.pathname}`, import.meta.url))));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({headless: true,
    ...(process.env.SI_CHROMIUM_PATH ? {executablePath: process.env.SI_CHROMIUM_PATH} : {}),
  });
});
after(async () => {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

async function fixture(page, {width, dark = false, enlarged = false, all = false, multiple = false}) {
  await page.setViewportSize({width, height: 900});
  await page.goto(origin);
  await page.evaluate(async ({dark, enlarged, all, multiple}) => {
    await import("/custom_components/si_grid_monitor/frontend/dashboard.js");
    document.documentElement.style.cssText = `font-size:${enlarged ? 24 : 16}px;--primary-text-color:${dark ? "#eee" : "#222"};--secondary-text-color:${dark ? "#ccc" : "#555"};--card-background-color:${dark ? "#222" : "#fff"};--primary-background-color:${dark ? "#111" : "#fafafa"}`;
    const panel = document.createElement("si-grid-monitor-panel");
    panel._loaded = true;
    panel._hass = {language: "en"};
    panel._entries = multiple ? [
      {entry_id: "meter", title: "House main meter with a very long friendly name"},
      {entry_id: "garage", title: "Garage photovoltaic meter"},
    ] : [{entry_id: "meter", title: "sensor.solaredge_m1_ac_power_with_a_very_long_meter_name"}];
    panel._entryId = "meter";
    if (multiple) panel._loadTab = async () => {};
    panel._tab = "history";
    panel._historyBlock = all ? "all" : "2";
    const items = Array.from({length: 80}, (_, index) => ({
      start_utc: new Date(Date.UTC(2026, 9, 25, 20, -15 * index)).toISOString(),
      end_utc: new Date(Date.UTC(2026, 9, 25, 20, 15 - 15 * index)).toISOString(),
      tariff_block: 2, measured_valid: index !== 1, import_demand_kw: index === 1 ? 19 : 2,
      contractual_target_kw: 4, measured_peak_kw: null, confirmed_exceeded: null,
      quality: index === 1 ? "incomplete" : "measured_aligned", coverage_seconds: index === 1 ? 300 : 900,
      coverage_pct: index === 1 ? 33.33 : 100, import_kwh: index === 1 ? .1 : .5, export_kwh: 0,
    }));
    panel._historyPage = {items, pagination: {page: 1, pages: 2, total: 100}, summary: {}, storage: {schema_version: 6}};
    document.body.append(panel);
    window.testPanel = panel;
  }, {dark, enlarged, all, multiple});
}

async function contractsFixture(page, {width, dark = false}) {
  await page.setViewportSize({width, height: 900});
  await page.goto(origin);
  await page.evaluate(async darkMode => {
    await import("/custom_components/si_grid_monitor/frontend/dashboard.js");
    document.documentElement.style.cssText = `font-size:18px;--primary-text-color:${darkMode ? "#eee" : "#222"};--secondary-text-color:${darkMode ? "#ccc" : "#555"};--card-background-color:${darkMode ? "#222" : "#fff"};--primary-background-color:${darkMode ? "#111" : "#fafafa"}`;
    const panel = document.createElement("si-grid-monitor-panel");
    panel._loaded = true;
    panel._hass = {language: "en"};
    panel._entries = [{entry_id: "meter", title: "House main contractual meter"}];
    panel._entryId = "meter";
    panel._tab = "contracts";
    panel._contracts = {
      today: "2026-10-25", is_admin: true, contract_status: "ACTIVE",
      current_tariff_block: 2, applicable_target_kw: 2.1,
      health: {level: "warning", reason: "uncovered_expiry", days_remaining: 67,
        active: {effective_from: "2026-10-25", effective_to: "2026-12-31", provenance: "fixture"}},
      current_schedule: [
        {effective_from: "2026-01-01", effective_to: "2026-10-24", block_targets_kw: [1, 1.1, 1.2, 1.3, 1.4], provenance: "fixture"},
        {effective_from: "2026-10-25", effective_to: "2026-12-31", block_targets_kw: [2, 2.1, 2.2, 2.3, 2.4], provenance: "fixture"},
      ],
      timeline: [
        {kind: "assignment", assignment_index: 0}, {kind: "assignment", assignment_index: 1},
        {kind: "gap", effective_from: "2027-01-01", effective_to: "2027-12-31"},
      ],
      audit_events: [{event_utc: "2026-10-24T18:00:00Z", event_type: "SCHEDULED_CHANGE",
        effective_from: "2026-10-25", effective_to: "2026-12-31", provenance: "fixture",
        origin: "user_action", old_schedule_json: "[]", new_schedule_json: "[]",
        configuration_revision: "revision"}],
      audit_pagination: {page: 1, pages: 2, total: 51},
      historical_configuration: [{epoch: 1, effective_utc: "2026-01-01T00:00:00+00:00",
        source_id: "sensor.grid", block_targets_kw: [1, 1.1, 1.2, 1.3, 1.4],
        contracted_power_periods: [
          {effective_from: "2026-01-01", effective_to: "2026-12-31",
            block_targets_kw: [1, 1.1, 1.2, 1.3, 1.4], provenance: "2026 fixture"},
          {effective_from: "2027-01-01", effective_to: "2027-12-31",
            block_targets_kw: [2, 2.1, 2.2, 2.3, 2.4], provenance: "2027 fixture"},
        ]}],
      archived_target_evidence: [{first_start_utc: "2026-01-01T00:00:00+00:00",
        last_start_utc: "2026-06-30T23:45:00+00:00", tariff_block: 2,
        contractual_target_kw: 1.1, target_provenance: "fixture",
        contractual_status: "confirmed", quarter_count: 50}],
      management: {route: "/config/integrations/integration/si_grid_monitor",
        instruction: "Configure House main contractual meter in Devices & services."},
    };
    document.body.append(panel);
    window.testPanel = panel;
  }, dark);
}

async function calendarFixture(page, {width, dark = false}) {
  await page.setViewportSize({width, height: 900});
  await page.goto(origin);
  await page.evaluate(async darkMode => {
    await import("/custom_components/si_grid_monitor/frontend/dashboard.js");
    document.documentElement.style.cssText = `font-size:18px;--primary-text-color:${darkMode ? "#eee" : "#222"};--secondary-text-color:${darkMode ? "#ccc" : "#555"};--card-background-color:${darkMode ? "#222" : "#fff"};--primary-background-color:${darkMode ? "#111" : "#fafafa"}`;
    const labels = ["00:00+02:00", "01:00+02:00", "02:00+02:00", "02:00+01:00",
      ...Array.from({length: 21}, (_, index) => `${String(index + 3).padStart(2, "0")}:00+01:00`)];
    const hours = labels.map((label, index) => ({
      start_utc: new Date(Date.UTC(2026, 9, 24, 22 + index)).toISOString(),
      local_datetime: `2026-10-25T${label}`,
      block: index < 8 ? 3 : 4,
      as_recorded_target_kw: null,
      current_configuration_target_kw: 4.2,
      historical_configuration_target_kw: null,
      as_recorded_source: "unavailable",
      as_recorded_reason: "missing_archive_record",
      rule_status: "official",
      rule_version: "si-2026",
      season: "lower",
      day_type: "nonworking",
      holiday_name: null,
      utc_offset_seconds: index <= 2 ? 7200 : 3600,
      fold: index === 3 ? 1 : 0,
    }));
    const panel = document.createElement("si-grid-monitor-panel");
    panel._loaded = true;
    panel._hass = {language: "en"};
    panel._entries = [{entry_id: "meter", title: "Main Grid"}];
    panel._entryId = "meter";
    panel._tab = "calendar";
    panel._selectedDate = "2026-10-25";
    panel._calendar = {date: "2026-10-25", day_classification: "nonworking",
      season: "lower", holiday_name: null, hours};
    panel._selectedHourUtc = hours[3].start_utc;
    panel._calendarAlignSelection = true;
    document.body.append(panel);
    window.testPanel = panel;
  }, dark);
}

async function sourceHealthFixture(page, {width, dark = false, language = "en"}) {
  await page.setViewportSize({width, height: 900});
  await page.goto(origin);
  await page.evaluate(async ({darkMode, dashboardLanguage}) => {
    await import("/custom_components/si_grid_monitor/frontend/dashboard.js");
    document.documentElement.style.cssText = `font-size:18px;--primary-text-color:${darkMode ? "#eee" : "#222"};--secondary-text-color:${darkMode ? "#ccc" : "#555"};--card-background-color:${darkMode ? "#222" : "#fff"};--primary-background-color:${darkMode ? "#111" : "#fafafa"}`;
    const panel = document.createElement("si-grid-monitor-panel");
    panel._loaded = true;
    panel._hass = {language: dashboardLanguage};
    panel._language = dashboardLanguage;
    panel._entries = [{entry_id: "meter", title: "Main Grid source health meter"}];
    panel._entryId = "meter";
    panel._tab = "source_health";
    panel._sourceHealth = {
      range: {start_utc: "2026-10-25T00:00:00Z", end_utc: "2026-10-26T00:00:00Z"},
      meter: {title: "Main Grid", source_entities: ["sensor.solaredge_m1_ac_power_with_long_identifier"]},
      current: {state: "unavailable", reason_code: "source_state_unavailable",
        observed_utc: "2026-10-25T03:49:01Z", last_valid_sample_utc: "2026-10-25T03:48:00Z"},
      summary: {incident_count: 2, source_interruption_count: 2, lifecycle_event_count: 1,
        affected_quarter_count: 3, unknown_duration_count: 1,
        source_interruption_unknown_duration_count: 1, lifecycle_unknown_duration_count: 0,
        diagnostic_logging_started_utc: "2026-10-01T00:00:00Z"},
      today_summary: {source_interruption_count: 1, lifecycle_event_count: 0,
        affected_quarter_count: 3, incomplete_archived_quarter_count: 2},
      pagination: {page: 1, pages: 1},
      items: [{health_state: "unavailable", reason_code: "source_state_unavailable",
        started_utc: "2026-10-25T03:49:01Z", ended_utc: null, duration_seconds: null,
        observed_open_seconds: 65.125, event_category: "source_interruption",
        display_status: "active_source_interruption", evidence_type: "observed_live",
        last_valid_sample_utc: "2026-10-25T03:48:00Z"}],
    };
    panel._qualityReport = {summary: {quarter_completeness_pct: 95,
      measurement_time_coverage_pct: 98.5, missing_measurement_seconds: 38.1},
    daily: [{date: "2026-10-25", expected_calendar_quarters: 100,
      valid_quarters: 95, incomplete_quarters: 2, unavailable_quarters: 1,
      measurement_coverage_seconds: 85000}]};
    document.body.append(panel);
    window.testPanel = panel;
  }, {darkMode: dark, dashboardLanguage: language});
}

async function overviewFixture(page, {width, dark = false, language = "en"}) {
  await page.setViewportSize({width, height: 900});
  await page.goto(origin);
  await page.evaluate(async ({darkMode, dashboardLanguage}) => {
    await import("/custom_components/si_grid_monitor/frontend/dashboard.js");
    document.documentElement.style.cssText = `font-size:18px;--primary-text-color:${darkMode ? "#eee" : "#222"};--secondary-text-color:${darkMode ? "#ccc" : "#555"};--card-background-color:${darkMode ? "#222" : "#fff"};--primary-background-color:${darkMode ? "#111" : "#fafafa"}`;
    const panel = document.createElement("si-grid-monitor-panel");
    panel._loaded = true;
    panel._hass = {language: dashboardLanguage};
    panel._language = dashboardLanguage;
    panel._entries = [{entry_id: "meter", title: "Main Grid"}];
    panel._entryId = "meter";
    panel._tab = "overview";
    panel._transitions = {};
    panel._live = {
      available: true,
      now_utc: "2026-10-25T01:00:30Z",
      quarter: {start_utc: "2026-10-25T01:00:00Z", end_utc: "2026-10-25T01:15:00Z",
        start_local: "2026-10-25T02:00:00+01:00", end_local: "2026-10-25T02:15:00+01:00",
        import_kwh: 0, export_kwh: 0, import_average_kw: 0, quality: "measured_aligned"},
      power: {signed_kw: 4, import_kw: 4, export_kw: 0, export_known: true,
        source_age_seconds: 0},
      tariff: {block: 4, target_kw: 3.9, contractual_target_kw: 3.9,
        contractual_operational_target_kw: 3.9, safety_margin_kw: 0,
        simulation_enabled: false, simulation_target_kw: null},
      projection: {operational_target_kw: 3.9, forecast_instant_kw: 4,
        forecast_smoothed_kw: 3.5, smoothed_future_import_kw: 3.5,
        smoothed_future_anchor_utc: "2026-10-25T01:00:30Z",
        smoothed_future_quality: "estimated", smoothed_future_reason: null,
        budget_remaining_kwh: 0.975, allowed_remaining_import_kw: 3.9,
        current_utilization_pct: 0, can_add_kw: 0, must_reduce_kw: 0},
      sustained: {quality: "available", coverage_seconds: 120, horizon_minutes: 60,
        can_add_kw: 0, must_reduce_kw: 0},
      trace: [
        {timestamp: "2026-10-25T01:00:00Z", signed_kw: 4},
        {timestamp: "2026-10-25T01:00:30Z", signed_kw: 4},
      ],
      smoothing_context: [
        {timestamp: "2026-10-25T00:58:00Z", signed_kw: 2},
        {timestamp: "2026-10-25T00:59:00Z", signed_kw: 4},
        {timestamp: "2026-10-25T01:00:00Z", signed_kw: 4},
        {timestamp: "2026-10-25T01:00:30Z", signed_kw: 4},
      ],
      smoothing_window_seconds: 120,
      trace_stale_after_seconds: 60,
    };
    document.body.append(panel);
    window.testPanel = panel;
  }, {darkMode: dark, dashboardLanguage: language});
}

for (const width of [320, 360, 390, 430, 768, 1280]) {
  for (const dark of [false, true]) {
    test(`rendered live rollover chart at ${width}px, ${dark ? "dark" : "light"}`, async () => {
      const page = await browser.newPage();
      try {
        await overviewFixture(page, {width, dark, language: width === 390 ? "sl" : "en"});
        const result = await page.evaluate(() => {
          const root = window.testPanel.shadowRoot;
          const charts = [...root.querySelectorAll(".chart-scroll")];
          return {
            pageWidth: document.documentElement.scrollWidth,
            viewportWidth: document.documentElement.clientWidth,
            charts: charts.map(chart => ({client: chart.clientWidth, scroll: chart.scrollWidth})),
            smoothingPaths: root.querySelectorAll(".smoothed-trace").length,
            text: root.textContent,
          };
        });
        assert.ok(result.pageWidth <= result.viewportWidth);
        assert.ok(result.charts.length >= 2);
        assert.ok(result.charts.every(chart => chart.scroll >= chart.client));
        assert.ok(result.smoothingPaths >= 1);
        assert.match(result.text, width === 390
          ? /Brez dodatne varnostne rezerve/ : /No additional safety margin/);
      } finally {
        await page.close();
      }
    });
  }
}

for (const width of [320, 360, 390, 430, 768, 1280]) {
  for (const dark of [false, true]) {
    test(`rendered HISTORY geometry at ${width}px, ${dark ? "dark" : "light"}`, async () => {
      const page = await browser.newPage();
      try {
        await fixture(page, {width, dark});
        const geometry = await page.evaluate(() => {
          const root = window.testPanel.shadowRoot;
          const axis = root.querySelector(".history-axis-track").getBoundingClientRect();
          const rows = [...root.querySelectorAll(".history-chart-row")];
          const first = rows[0];
          const bar = first.querySelector(".history-bar").getBoundingClientRect();
          const ticks = [...root.querySelectorAll(".history-axis-tick")].map(node => node.getBoundingClientRect().x);
          const grids = [...first.querySelectorAll(".history-grid")].map(node => node.getBoundingClientRect().x);
          const partial = rows[1];
          const text = partial.querySelector(".history-row-value b");
          const header = root.querySelector(".brand").getBoundingClientRect();
          const language = root.querySelector(".language-switcher").getBoundingClientRect();
          const meter = root.querySelector(".meter").getBoundingClientRect();
          return {axis: {x: axis.x, width: axis.width}, bar: {x: bar.x, width: bar.width},
            demandWidth: first.querySelector(".history-demand").getBoundingClientRect().width,
            tickCount: ticks.length, gridCount: grids.length,
            tickPositions: [...root.querySelectorAll(".history-axis-tick")].map(node => node.offsetLeft),
            gridPositions: [...first.querySelectorAll(".history-grid")].map(node => node.offsetLeft),
            partialText: text.textContent, partialHeight: text.getBoundingClientRect().height,
            partialScrollHeight: text.scrollHeight, partialDemand: partial.querySelector(".history-demand") !== null,
            textInsideBar: partial.querySelector(".history-bar").textContent,
            pageWidth: document.documentElement.scrollWidth, viewport: innerWidth,
            headerOverlap: header.right > meter.left && header.bottom > meter.top && header.top < meter.bottom,
            languageVisible: language.width > 0 && language.height >= 40,
            languageWithinViewport: language.right <= innerWidth && language.left >= 0,
          };
        });
        assert.ok(Math.abs(geometry.axis.x - geometry.bar.x) < 1, JSON.stringify(geometry));
        assert.ok(Math.abs(geometry.axis.width - geometry.bar.width) < 1, JSON.stringify(geometry));
        assert.equal(geometry.tickCount, geometry.gridCount);
        for (let index = 0; index < geometry.tickCount; index++) {
          assert.ok(Math.abs(geometry.tickPositions[index] - geometry.gridPositions[index]) <= 1);
        }
        assert.ok(Math.abs(geometry.demandWidth - geometry.bar.width / 2) < 1);
        assert.match(geometry.partialText, /Partial observation: 0.100 kWh import; contractual demand unavailable/);
        assert.ok(geometry.partialScrollHeight <= Math.ceil(geometry.partialHeight));
        assert.equal(geometry.partialDemand, false);
        assert.equal(geometry.textInsideBar, "");
        assert.ok(geometry.pageWidth <= geometry.viewport);
        assert.equal(geometry.headerOverlap, false);
        assert.equal(geometry.languageVisible, true);
        assert.equal(geometry.languageWithinViewport, true);
        if (width > 700) {
          const scrolled = await page.evaluate(() => {
            const root = window.testPanel.shadowRoot;
            const scrollport = root.querySelector(".history-quarter-chart");
            scrollport.scrollTop = 700;
            const axis = root.querySelector(".history-axis-track").getBoundingClientRect();
            const bar = root.querySelectorAll(".history-bar")[10].getBoundingClientRect();
            return {scroll: scrollport.scrollTop, difference: Math.abs(axis.x - bar.x) + Math.abs(axis.width - bar.width)};
          });
          assert.ok(scrolled.scroll > 0);
          assert.ok(scrolled.difference < 1);
        }
        // Native keyboard activation expands the actual responsive record card.
        if (width <= 700) {
          const summary = page.locator("si-grid-monitor-panel .history-mobile-card summary").first();
          await summary.focus();
          await summary.press("Enter");
          assert.equal(await page.locator("si-grid-monitor-panel .history-mobile-card").first().getAttribute("open"), "");
        }
      } finally { await page.close(); }
    });
  }
}

test("enlarged mobile text remains readable and All-block sort controls are labelled", async () => {
  const page = await browser.newPage();
  try {
    await fixture(page, {width: 320, enlarged: true, all: true});
    await page.getByLabel("Sort by", {exact: true}).selectOption("quality");
    await page.getByLabel("Order", {exact: true}).selectOption("asc");
    const bounds = await page.evaluate(() => ({page: document.documentElement.scrollWidth, viewport: innerWidth,
      labels: [...window.testPanel.shadowRoot.querySelectorAll(".history-controls label")].map(node => {
        const rect = node.getBoundingClientRect(); return {top: rect.top, bottom: rect.bottom};
      })}));
    assert.ok(bounds.page <= bounds.viewport);
    for (let index = 1; index < bounds.labels.length; index++) assert.ok(bounds.labels[index].top >= bounds.labels[index - 1].bottom);
  } finally { await page.close(); }
});

test("partial status wraps fully with enlarged phone text", async () => {
  const page = await browser.newPage();
  try {
    await fixture(page, {width: 320, enlarged: true});
    const status = await page.evaluate(() => {
      const row = window.testPanel.shadowRoot.querySelector(".state-partial.history-chart-row");
      const text = row.querySelector(".history-row-value b");
      const bar = row.querySelector(".history-bar").getBoundingClientRect();
      return {textBottom: text.getBoundingClientRect().bottom, barTop: bar.top,
        visibleHeight: text.clientHeight, fullHeight: text.scrollHeight,
        page: document.documentElement.scrollWidth, viewport: innerWidth};
    });
    assert.ok(status.textBottom <= status.barTop);
    assert.equal(status.visibleHeight, status.fullHeight);
    assert.ok(status.page <= status.viewport);
  } finally { await page.close(); }
});

for (const {width, dark} of [{width: 360, dark: true}, {width: 1280, dark: false}]) {
  test(`multi-meter toolbar remains accessible at ${width}px`, async () => {
    const page = await browser.newPage();
    try {
      await fixture(page, {width, dark, multiple: true});
      const selector = page.locator("si-grid-monitor-panel select[data-entry]");
      assert.equal(await selector.isVisible(), true);
      await selector.selectOption("garage");
      const state = await page.evaluate(() => {
        window.scrollTo(0, 700);
        const root = window.testPanel.shadowRoot;
        const toolbar = root.querySelector(".meter-toolbar").getBoundingClientRect();
        return {
          active: root.querySelector("[data-active-meter-name]").textContent,
          selected: root.querySelector("select[data-entry]").value,
          stickyTop: toolbar.top,
          toolbarWidth: toolbar.width,
          pageWidth: document.documentElement.scrollWidth,
          viewport: innerWidth,
        };
      });
      assert.equal(state.active, "Garage photovoltaic meter");
      assert.equal(state.selected, "garage");
      assert.ok(state.stickyTop >= -1);
      assert.ok(state.toolbarWidth <= state.viewport);
      assert.ok(state.pageWidth <= state.viewport);
    } finally { await page.close(); }
  });
}

for (const width of [320, 360, 390, 430, 768, 1280]) {
  for (const dark of [false, true]) {
  test(`CONTRACTS remains readable without page overflow at ${width}px, ${dark ? "dark" : "light"}`, async () => {
    const page = await browser.newPage();
    try {
      await contractsFixture(page, {width, dark});
      const layout = await page.evaluate(() => {
        const root = window.testPanel.shadowRoot;
        const periods = [...root.querySelectorAll(".contract-period")];
        const desktop = root.querySelector(".contract-desktop");
        const mobile = root.querySelector(".contract-mobile-list");
        const metrics = root.querySelector(".contracts-status .metrics");
        return {
          pageWidth: document.documentElement.scrollWidth,
          viewport: innerWidth,
          periods: periods.length,
          managementButtons: root.querySelectorAll("[data-manage-contracts]").length,
          historicalEvidence: root.querySelector(".contract-evidence")?.textContent,
          historicalEvidenceOverflow: root.querySelector(".contract-evidence")?.scrollWidth
            - root.querySelector(".contract-evidence")?.clientWidth,
          historicalAssignments: root.querySelectorAll(".contract-evidence-assignment").length,
          historicalBlocks: root.querySelectorAll(".contract-evidence-blocks span").length,
          clipped: periods.some(node => node.scrollWidth > node.clientWidth + 1),
          gap: root.querySelector(".contract-gap")?.textContent,
          tabsScrollable: root.querySelector("nav").scrollWidth >= root.querySelector("nav").clientWidth,
          desktopVisible: desktop?.getBoundingClientRect().height > 0,
          mobileVisible: mobile?.getBoundingClientRect().height > 0,
          metricColumns: getComputedStyle(metrics).gridTemplateColumns.split(" ").length,
        };
      });
      assert.ok(layout.pageWidth <= layout.viewport, JSON.stringify(layout));
      assert.equal(layout.periods, 3);
      assert.equal(layout.managementButtons, 1);
      assert.match(layout.historicalEvidence, /sensor\.grid/);
      assert.ok(layout.historicalEvidenceOverflow <= 1, JSON.stringify(layout));
      assert.equal(layout.historicalAssignments, 2);
      assert.equal(layout.historicalBlocks, 10);
      assert.equal(layout.clipped, false);
      assert.match(layout.gap, /Not configured/);
      assert.equal(layout.tabsScrollable, true);
      if (width <= 700) {
        assert.equal(layout.desktopVisible, false);
        assert.equal(layout.mobileVisible, true);
        assert.ok(layout.metricColumns <= (width <= 340 ? 1 : 2));
      } else {
        assert.equal(layout.desktopVisible, true);
        assert.equal(layout.mobileVisible, false);
        assert.ok(layout.metricColumns >= 2);
      }
    } finally { await page.close(); }
  });
  }
}

for (const width of [320, 768, 1280]) {
  test(`EN/SL switch remains accessible and meter-stable at ${width}px`, async () => {
    const page = await browser.newPage();
    try {
      await fixture(page, {width, multiple: true});
      const sl = page.locator('si-grid-monitor-panel [data-dashboard-language="sl"]');
      await sl.focus();
      await sl.press("Enter");
      assert.equal(await sl.getAttribute("aria-pressed"), "true");
      assert.ok(await sl.evaluate(element => element.getRootNode().activeElement === element));
      assert.equal(await page.locator("si-grid-monitor-panel nav button").first().textContent(), "PREGLED");
      await page.locator("si-grid-monitor-panel select[data-entry]").selectOption("garage");
      assert.equal(await page.locator("si-grid-monitor-panel nav button").first().textContent(), "PREGLED");
      assert.equal(await page.evaluate(() => localStorage.getItem("si_grid_monitor.dashboard_language.v1")), "sl");
    } finally { await page.close(); }
  });
}

for (const width of [320, 1280]) {
  test(`Tariff Calendar preserves the repeated DST hour and scroll at ${width}px`, async () => {
    const page = await browser.newPage();
    try {
      await calendarFixture(page, {width, dark: width === 320});
      const initial = await page.evaluate(() => {
        const root = window.testPanel.shadowRoot;
        const timeline = root.querySelector(".timeline");
        const hours = [...timeline.querySelectorAll("[data-hour]")];
        const repeated = hours.filter(node => node.querySelector("b")?.textContent === "02:00");
        const selected = timeline.querySelector(".selected");
        return {count: hours.length, repeated: repeated.map(node => node.textContent),
          selected: selected?.dataset.hour, scroll: timeline.scrollLeft,
          pageWidth: document.documentElement.scrollWidth, viewport: innerWidth};
      });
      assert.equal(initial.count, 25);
      assert.equal(initial.repeated.length, 2);
      assert.match(initial.repeated[0], /UTC\+2/);
      assert.match(initial.repeated[1], /UTC\+1/);
      assert.ok(initial.selected);
      assert.ok(initial.pageWidth <= initial.viewport);
      const preserved = await page.evaluate(() => {
        const panel = window.testPanel;
        const timeline = panel.shadowRoot.querySelector(".timeline");
        timeline.scrollLeft = 240;
        timeline.dispatchEvent(new Event("scroll"));
        panel._render();
        const rerendered = panel.shadowRoot.querySelector(".timeline");
        return {scroll: rerendered.scrollLeft,
          selected: rerendered.querySelector(".selected")?.dataset.hour,
          detail: panel.shadowRoot.querySelector("[data-calendar-details]")?.textContent};
      });
      assert.ok(preserved.scroll >= 200);
      assert.equal(preserved.selected, initial.selected);
      assert.match(preserved.detail, /02:00/);
    } finally { await page.close(); }
  });
}

for (const width of [320, 360, 390, 430, 768, 1280]) {
  for (const dark of [false, true]) {
  test(`Source Health remains readable without page overflow at ${width}px, ${dark ? "dark" : "light"}`, async () => {
    const page = await browser.newPage();
    try {
      await sourceHealthFixture(page, {width, dark, language: width === 390 ? "sl" : "en"});
      const layout = await page.evaluate(() => {
        const root = window.testPanel.shadowRoot;
        const main = root.querySelector("main").getBoundingClientRect();
        const incident = root.querySelector(".health-incident").getBoundingClientRect();
        const source = root.querySelector(".source-health-metrics .source-identity strong");
        return {
          pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
          mainWidth: main.width,
          incidentWidth: incident.width,
          sourceOverflow: source.scrollWidth - source.clientWidth,
          controls: root.querySelectorAll(".source-health-controls label").length,
          timelineBars: root.querySelectorAll(".health-timeline-bar").length,
          timelineTicks: root.querySelectorAll(".health-axis-tick").length,
          legendItems: root.querySelectorAll(".health-timeline-legend span").length,
          metricCards: root.querySelectorAll(".source-health-metrics article").length,
          navVisible: root.querySelector('[data-tab="source_health"]') !== null,
        };
      });
      assert.ok(layout.pageOverflow <= 1, JSON.stringify(layout));
      assert.ok(layout.incidentWidth <= layout.mainWidth + 1, JSON.stringify(layout));
      assert.ok(layout.sourceOverflow <= 1, JSON.stringify(layout));
      assert.equal(layout.controls, 4);
      assert.equal(layout.timelineBars, 1);
      assert.equal(layout.timelineTicks, 3);
      assert.equal(layout.legendItems, 5);
      assert.ok(layout.metricCards >= 12);
      assert.equal(layout.navVisible, true);
    } finally {
      await page.close();
    }
  });
  }
}

test("restart-unknown downtime remains hatched evidence across DST", async () => {
  const page = await browser.newPage();
  try {
    await sourceHealthFixture(page, {width: 768, dark: false});
    await page.evaluate(() => {
      const panel = window.testPanel;
      panel._sourceHealth.range = {
        start_utc: "2026-10-24T20:00:00Z", end_utc: "2026-10-25T12:00:00Z",
      };
      panel._sourceHealth.items = [
        {health_state: "healthy", reason_code: "valid_measurement",
          started_utc: "2026-10-24T20:00:00Z", ended_utc: "2026-10-24T21:00:00Z",
          duration_seconds: 3600, duration_status: "closed_observed",
          display_status: "completed_healthy_interval", event_category: "healthy"},
        {health_state: "unavailable", reason_code: "source_state_unavailable",
          started_utc: "2026-10-24T21:00:00Z", ended_utc: "2026-10-24T21:15:00Z",
          duration_seconds: 900, duration_status: "closed_observed",
          display_status: "completed_incident", event_category: "source_interruption"},
        {health_state: "healthy", reason_code: "valid_measurement",
          started_utc: "2026-10-24T22:30:00Z", ended_utc: "2026-10-25T08:30:00Z",
          duration_seconds: null, duration_status: "restart_end_unknown",
          display_status: "unknown_termination_after_restart", event_category: "healthy"},
        {health_state: "unavailable", reason_code: "source_state_unavailable",
          started_utc: "2026-10-25T08:30:00Z", ended_utc: "2026-10-25T09:30:00Z",
          duration_seconds: null, duration_status: "restart_end_unknown",
          display_status: "unknown_termination_after_restart", event_category: "source_interruption"},
        {health_state: "unavailable", reason_code: "source_state_unavailable",
          started_utc: "2026-10-25T10:00:00Z", ended_utc: null,
          duration_seconds: null, duration_status: "open_end_unknown",
          display_status: "active_source_interruption", event_category: "source_interruption"},
      ];
      panel._render();
    });
    const evidence = await page.evaluate(() => {
      const root = window.testPanel.shadowRoot;
      const ranges = [...root.querySelectorAll(".health-timeline-restart-unknown")];
      const markers = [...root.querySelectorAll(".health-timeline-observed-marker")];
      const healthyMarker = markers.find(node => node.classList.contains("healthy"));
      const unavailableMarker = markers.find(node => node.classList.contains("unavailable"));
      const healthyRange = ranges[0];
      const healthyCompleted = root.querySelector(
        ".health-timeline-bar.healthy:not(.health-timeline-observed-marker)",
      );
      const unavailableCompleted = root.querySelector(
        ".health-timeline-bar.unavailable:not(.health-timeline-observed-marker)",
      );
      const unknownIncident = healthyMarker.closest(".health-timeline")
        .parentElement.querySelector(
          '.health-incident button[data-health-quarter="2026-10-24T22:30:00Z"]',
        )?.parentElement;
      return {
        barCount: root.querySelectorAll(".health-timeline-bar").length,
        rangeCount: ranges.length,
        markerCount: markers.length,
        healthyMarkerWidth: healthyMarker.getBoundingClientRect().width,
        unavailableMarkerWidth: unavailableMarker.getBoundingClientRect().width,
        healthyRangeWidth: healthyRange.getBoundingClientRect().width,
        completedHealthyWidth: healthyCompleted.getBoundingClientRect().width,
        completedUnavailableWidth: unavailableCompleted.getBoundingClientRect().width,
        unknownBackgroundImage: getComputedStyle(healthyRange).backgroundImage,
        unknownBackgroundColor: getComputedStyle(healthyRange).backgroundColor,
        unknownText: healthyRange.textContent,
        healthyAria: healthyMarker.getAttribute("aria-label"),
        healthyUtc: healthyMarker.dataset.healthQuarter,
        incidentText: unknownIncident?.textContent,
        pageOverflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    assert.equal(evidence.barCount, 5);
    assert.equal(evidence.rangeCount, 2);
    assert.equal(evidence.markerCount, 2);
    assert.ok(evidence.healthyMarkerWidth <= 12, JSON.stringify(evidence));
    assert.ok(evidence.unavailableMarkerWidth <= 12, JSON.stringify(evidence));
    assert.ok(evidence.healthyRangeWidth > evidence.healthyMarkerWidth * 20, JSON.stringify(evidence));
    assert.ok(evidence.completedHealthyWidth > evidence.healthyMarkerWidth, JSON.stringify(evidence));
    assert.ok(evidence.completedUnavailableWidth > evidence.unavailableMarkerWidth, JSON.stringify(evidence));
    assert.match(evidence.unknownBackgroundImage, /repeating-linear-gradient/);
    assert.equal(evidence.unknownBackgroundColor, "rgba(0, 0, 0, 0)");
    assert.match(evidence.unknownText, /Restart uncertainty/);
    assert.match(evidence.healthyAria, /(?:CEST|GMT\+2)/);
    assert.match(evidence.healthyAria, /(?:CET|GMT\+1)/);
    assert.equal(evidence.healthyUtc, "2026-10-24T22:30:00Z");
    assert.match(evidence.incidentText, /Unknown termination after restart/);
    assert.match(evidence.incidentText, /25\/10\/2026, 00:30:00/);
    assert.match(evidence.incidentText, /25\/10\/2026, 09:30:00/);
    assert.ok(evidence.pageOverflow <= 1, JSON.stringify(evidence));
  } finally { await page.close(); }
});

test("BLOCKS Top 3 modes, bilingual labels and exact-quarter links fit required widths", async () => {
  const page = await browser.newPage();
  try {
    for (const width of [320, 360, 390, 430, 768, 1280]) {
      for (const language of ["en", "sl"]) {
        await fixture(page, {width, dark: language === "sl"});
        await page.evaluate(language => {
          const panel = window.testPanel;
          panel._tab = "blocks";
          panel._language = language;
          panel._periodBlock = "all";
          const first = {start_utc: "2026-10-25T00:15:00.000Z",
            end_utc: "2026-10-25T00:30:00+00:00", import_demand_kw: 5.00002,
            contractual_target_kw: 3.5, excess_kw: 1.50002, quality: "reconstructed",
            configuration_status: "known", contractual_status: "confirmed"};
          const second = {...first, start_utc: "2026-10-25T01:15:00+00:00",
            end_utc: "2026-10-25T01:30:00+00:00"};
          panel._blocks = {period: {label: "October 2026"}, blocks: [1, 2, 3, 4, 5].map(block => ({
            block, active: true, valid_count: 3, contractual_eligible_count: 2,
            valid_measured_hours: .75, import_kwh: 3.75, export_kwh: 0,
            maximum_import_demand_kw: 5.00002, average_import_demand_kw: 5,
            targets_kw: [3.5], exceeded_count: 2, confirmed_exceedance_pct: 100,
            maximum_excess_kw: 1.50002, incomplete_count: 1, missing_count: 2,
            high_demand_quarters: [first, second, {...first, contractual_status: "unconfirmed"}],
            largest_exceedances: [first, second],
          }))};
          const report = panel._blocks;
          panel._loadTab = async () => {panel._blocks = report; panel._render();};
          panel._render();
        }, language);
        const peaks = page.locator("si-grid-monitor-panel .top-peaks");
        assert.match(await peaks.innerText(), language === "sl" ? /3 NAJVIŠJE KONICE/ : /TOP 3 PEAKS/);
        assert.equal(await peaks.locator("[data-block-quarter]").count(), 15);
        assert.match(await peaks.innerText(), /GMT\+2/);
        assert.match(await peaks.innerText(), /GMT\+1/);
        const sizes = await page.evaluate(() => {
          const section = window.testPanel.shadowRoot.querySelector(".top-peaks");
          return {page: document.documentElement.scrollWidth, viewport: innerWidth,
            section: section.scrollWidth, client: section.clientWidth};
        });
        assert.ok(sizes.page <= sizes.viewport + 1, JSON.stringify({width, language, sizes}));
        assert.ok(sizes.section <= sizes.client + 1, JSON.stringify({width, language, sizes}));
        await peaks.locator("[data-top-peaks-mode]").selectOption("excess");
        assert.equal(await peaks.locator("[data-block-quarter]").count(), 10);
        await page.locator("si-grid-monitor-panel [data-period-block]").selectOption("2");
        assert.equal(await peaks.locator("[data-block-quarter]").count(), 2);
        await peaks.locator("[data-block-quarter]").nth(1).click();
        assert.deepEqual(await page.evaluate(() => ({tab: window.testPanel._tab,
          selected: window.testPanel._selectedTodayQuarterUtc})),
        {tab: "today", selected: "2026-10-25T01:15:00+00:00"});
      }
    }
  } finally { await page.close(); }
});

test("Source Health timeline opens the exact affected quarter", async () => {
  const page = await browser.newPage();
  try {
    await sourceHealthFixture(page, {width: 360, dark: false});
    await page.evaluate(() => {
      window.testPanel._loadTab = async () => {};
      window.testPanel._render = () => {};
    });
    await page.locator("si-grid-monitor-panel .health-timeline-bar").click();
    const selection = await page.evaluate(() => (
      {
        tab: window.testPanel._tab,
        selected: window.testPanel._selectedTodayQuarterUtc,
      }
    ));
    assert.equal(selection.tab, "today");
    assert.equal(selection.selected, "2026-10-25T03:45:00.000Z");
  } finally { await page.close(); }
});
