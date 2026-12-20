// Run npm run build and npm run test:browser with Chrome installed.
// Uses isolated browser contexts. Never sends journal data to Supabase.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright-core");
const { randomUUID } = require("node:crypto");
const port = 3187;
const root = "http://localhost:" + port + "/";
let server, browser;
before(async () => {
  const net = require("node:net");
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => probe.close(resolve));
  });
  server = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      env: {
        ...process.env,
        SUPABASE_URL: "",
        SUPABASE_PUBLISHABLE_KEY: "",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      windowsHide: true,
      stdio: "inherit",
    },
  );
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Local server exited. Build the app first.");
    if (
      await fetch(root)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await delay(150);
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
});
after(async () => {
  try {
    await browser?.close();
  } finally {
    server?.kill();
  }
});
async function open(t, options = {}) {
  const ctx = await browser.newContext({
    timezoneId: "UTC",
    viewport: { width: 375, height: 810 },
    serviceWorkers: "block",
  });
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
  if (options.time) await page.clock.setFixedTime(new Date(options.time));
  const config = options.auth
    ? { url: "https://mock.supabase.co", key: "local-dummy" }
    : { url: "", key: "" };
  let pulls = 0;
  const writes = [];
  const owner = options.journal?.owner ?? randomUUID();
  await ctx.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.href === root + "api/config") return route.fulfill({ json: config });
    if (u.href.startsWith(root)) return route.continue();
    if (
      (options.newAccount ||
        options.failFirstSave ||
        options.rejectFirstDrink ||
        options.journal) &&
      u.origin === config.url &&
      u.pathname === "/rest/v1/rpc/save_journal_entry"
    ) {
      const payload = route.request().postDataJSON();
      writes.push(payload);
      if (options.rejectFirstDrink && writes.length === 1)
        return route.fulfill({
          status: 400,
          json: { code: "P0001", message: "Invalid record" },
        });
      if (options.failFirstSave && writes.length === 1)
        return route.fulfill({
          status: 404,
          json: { code: "42P01", message: 'relation "public.mutation_receipts" does not exist' },
        });
      const record = {
        id: payload.record_id,
        kind: payload.record_kind,
        data: payload.record_data,
        deleted: payload.is_deleted,
        revision: options.journal ? (options.journal.profile?.revision ?? 1) + 1 : writes.length,
      };
      if (options.journal) options.journal.profile = record;
      return route.fulfill({ json: { conflict: false, record } });
    }
    if (u.origin === config.url && u.pathname === "/rest/v1/records") {
      pulls++;
      await delay(250);
      if (options.journal?.profile) {
        const cursor = Number(u.searchParams.get("revision")?.split(".")[1]);
        const profile = options.journal.profile;
        return route.fulfill({ json: profile.revision > cursor ? [profile] : [] });
      }
      if (options.newAccount) return route.fulfill({ json: [] });
      return route.fulfill({
        json: [
          {
            id: "11111111-1111-4111-8111-111111111112",
            kind: "profile",
            revision: 1,
            deleted: false,
            data: {
              units: "metric",
              age: null,
              height: null,
              weight: null,
              timezone: "UTC",
              bedtime: "22:00",
              peakTime: "10:00",
              dailyMax: 327,
              activeMin: null,
              activeMax: null,
              bedtimeMax: null,
              halfLife: 4,
              modelVersion: 1,
              onboarded: true,
              theme: "light",
            },
          },
        ],
      });
    }
    return route.abort();
  });
  if (options.session) {
    const session = {
      user: {
        id: owner,
        email: "review@example.invalid",
        app_metadata: { provider: "google" },
        user_metadata: {},
        aud: "authenticated",
        created_at: "2025-01-01T00:00:00.000Z",
      },
      access_token: "dummy",
      refresh_token: "dummy",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: "bearer",
    };
    await page.addInitScript(
      (s) => localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)),
      session,
    );
  }
  await page.goto(root + (options.query || ""));
  const button = (name) => page.getByRole("button", { name, exact: true });
  if (!options.auth) {
    await page.waitForFunction(() => document.querySelector(".status")?.textContent === "Preview");
    await button("Try sample").click();
    await page.locator(".recharts-surface").first().waitFor();
  }
  return { page, button, errors, owner, writes, pulls: () => pulls };
}
test("Returning user automatically gets the saved profile before setup", async (t) => {
  const { page, pulls } = await open(t, { auth: true, session: true });
  await page.locator(".avatar").waitFor();
  await page
    .locator(".intake-card")
    .getByText(/327 mg/)
    .first()
    .waitFor({ timeout: 3500 })
    .catch(() => {});
  assert.ok(pulls() > 0, "No profile fetch on a fresh device");
  assert.match(await page.locator(".intake-card").innerText(), /327 mg/);
  assert.equal(
    await page.getByRole("dialog").count(),
    0,
    "Setup stayed open for an onboarded account",
  );
});
test("Measurement inputs align on desktop and keep feet and inches together on phones", async (t) => {
  const { page } = await open(t);
  await page.getByRole("tab", { name: "Settings" }).click();
  const fields = page.locator(".measurements input");
  const positions = () =>
    fields.evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().top)));
  await page.setViewportSize({ width: 1360, height: 900 });
  assert.equal(await fields.count(), 3);
  assert.equal(new Set(await positions()).size, 1);
  await page.getByRole("combobox", { name: "Measurement units" }).click();
  await page.getByRole("option", { name: /Imperial/ }).click();
  assert.equal(await fields.count(), 4);
  for (const width of [1360, 961, 640]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(new Set(await positions()).size, 1);
  }
  await page.setViewportSize({ width: 320, height: 810 });
  const [age, feet, inches, weight] = await positions();
  assert.ok(age < feet && feet === inches && inches < weight);
  assert.ok(await page.locator(".measurements").evaluate((el) => el.scrollWidth <= el.clientWidth));
});
test("Opening Settings on a second device pulls saved imperial measurements", async (t) => {
  const journal = { owner: randomUUID() };
  const options = { auth: true, session: true, journal };
  const a = await open(t, options),
    b = await open(t, options);
  const synced = (page) => page.getByText("All changes saved", { exact: true }).waitFor();
  await Promise.all([synced(a.page), synced(b.page)]);
  const settings = (page) => page.getByRole("tab", { name: "Settings" }).click();
  await settings(a.page);
  await a.page.getByRole("combobox", { name: "Measurement units" }).click();
  await a.page.getByRole("option", { name: /Imperial/ }).click();
  const values = ["27", "5", "8", "164"];
  for (const [index, value] of values.entries())
    await a.page.locator(".measurements input").nth(index).fill(value);
  await a.button("Save my preferences").click();
  await a.page.waitForFunction(
    () => document.querySelector(".status")?.textContent === "All changes saved",
  );
  assert.equal(journal.profile.data.height, 68);
  await settings(b.page);
  await b.page.getByLabel("Height · inches").waitFor();
  assert.deepEqual(
    await b.page.locator(".measurements input").evaluateAll((ns) => ns.map((n) => n.value)),
    values,
  );
  // An old installation can have a second profile ID. A newer revision
  // arriving under that ID must not unmount an in-progress draft.
  const weight = b.page.getByLabel("Weight · lb");
  await weight.fill("165");
  journal.profile = {
    ...journal.profile,
    id: randomUUID(),
    revision: journal.profile.revision + 1,
    data: { ...journal.profile.data, weight: 168 },
  };
  await b.page.getByRole("button", { name: /Sync now .* pending/ }).click();
  await b.button("Load saved values").waitFor();
  assert.equal(await weight.inputValue(), "165");
  await b.button("Load saved values").click();
  assert.equal(await weight.inputValue(), "168");
  assert.equal(b.writes.length, 0);
});
test("A callback with no local verifier offers a visible sign-in retry", async (t) => {
  const { page } = await open(t, { auth: true, query: "?code=local-test-only" });
  await page.waitForFunction(
    () =>
      document.querySelector(".status")?.textContent === "Signed out" ||
      document.querySelector(".toast,[role=alert]"),
  );
  await delay(350);
  assert.match(
    await page
      .locator(".toast,[role=alert]")
      .allTextContents()
      .then((v) => v.join(" ")),
    /try again|retry|sign.in|sign in|expired/i,
  );
});
test("Undo is cleared when leaving a journal", async (t) => {
  const { page, button } = await open(t, { time: "2030-01-01T16:00:00Z" });
  await page.locator('summary[aria-label^="Actions for"]').first().click();
  await page.locator('[aria-label^="Delete "]').first().click();
  await button("Undo").waitFor();
  await button("Exit preview").click();
  await button("Leave preview").click();
  await button("Try sample").click();
  assert.equal(
    await button("Undo").count(),
    0,
    "Undo from the previous journal is still available",
  );
});
test("Tapping the curve moves the time inspector", async (t) => {
  const { page } = await open(t, { time: "2030-01-01T16:00:00Z" });
  const curve = page.locator(".recharts-surface").first();
  await delay(350);
  const box = await curve.boundingBox();
  const inspected = () => page.locator(".chart-inspector strong").first().textContent();
  const initial = await inspected();
  await curve.click({ position: { x: box.width * 0.75, y: box.height / 2 } });
  await delay(200);
  assert.notEqual(await inspected(), initial);
});
test("Planner starts the 24-hour window at the present time", async (t) => {
  const { page, button } = await open(t, { time: "2030-01-01T16:00:00Z" });
  await page.getByRole("tab", { name: "Planner" }).click();
  await button("Espresso").click();
  assert.equal(await page.locator(".chart-slider-labels span").first().textContent(), "4:00 PM");
});
test("A different calendar date from build time hydrates cleanly", async (t) => {
  const { errors } = await open(t, { time: "2030-01-01T16:00:00Z" });
  assert.deepEqual(
    errors.filter((m) => /418|hydrat/i.test(m)),
    [],
  );
});
test("Drink suggestions, size dropdown and custom edits update the logged amount", async (t) => {
  const { page, button, errors } = await open(t, { time: "2030-01-01T16:00:00Z" });
  await button("Log drink").click();
  const dialog = page.getByRole("dialog");
  const name = dialog.getByLabel("Name", { exact: true }),
    size = dialog.getByLabel("Serving size"),
    dose = dialog.getByLabel("mg per serving");
  await name.fill("Redbull");
  assert.equal(await size.inputValue(), "8.4 fl oz / 250 mL");
  assert.equal(await dose.inputValue(), "80");
  await button("Show sizes").click();
  await page.getByRole("option", { name: /16 fl oz .*151 mg/ }).click();
  assert.equal(await dose.inputValue(), "151");
  await name.fill("esp");
  await page.getByRole("option", { name: /^Espresso/ }).click();
  assert.equal(await dose.inputValue(), "63");
  await size.click();
  await page.getByRole("option", { name: /2 shots .*126 mg/ }).click();
  assert.equal(await dose.inputValue(), "126");
  await dialog.getByLabel("Servings", { exact: true }).fill("2");
  await dialog.getByText("252 mg", { exact: true }).waitFor();
  await button("Log only").click();
  await page.locator(".journal-row").getByText("252 mg", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});
test("Planner accepts keyboard selection and never guesses an unlisted drink", async (t) => {
  const { page, button } = await open(t);
  await page.getByRole("tab", { name: "Planner" }).click();
  await button("Custom drink").click();
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("Cels");
  await page.getByRole("option", { name: /Celsius/ }).waitFor();
  await name.press("ArrowDown");
  await name.press("Enter");
  assert.equal(await page.getByLabel("Serving size").inputValue(), "12 fl oz / 355 mL");
  assert.equal(await page.getByLabel("mg per serving").inputValue(), "200");
  await name.fill("My mystery drink");
  assert.equal(await page.getByLabel("mg per serving").inputValue(), "");
  assert.equal(await button("I drank this").isDisabled(), true);
});
test("Custom drinks can be logged without creating a favorite on a narrow screen", async (t) => {
  const { page, button } = await open(t, { time: "2030-01-01T16:00:00Z" });
  await button("Log drink").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Test drink");
  await dialog.getByLabel("Serving size").fill("One cup");
  await dialog.getByLabel(/mg per serving/).fill("80");
  await button("Log only").click();
  await page.locator(".journal-row").getByText("Test drink").waitFor();
  await page.getByRole("tab", { name: "Settings" }).click();
  assert.equal(await page.locator(".favorite-row").count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
});
test("The first online visit installs a complete shell for a cold offline start", async (t) => {
  const ctx = await browser.newContext();
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:" + port + "/");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  const devtools = await ctx.newCDPSession(page);
  await devtools.send("Network.enable");
  await devtools.send("Network.setCacheDisabled", { cacheDisabled: true });
  await ctx.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Try sample" }).click({ timeout: 5000 });
  await page.locator(".chart-inspector").waitFor({ timeout: 5000 });
});
test("New account first pulls, onboards, and saves a drink under the same owner", async (t) => {
  const { page, button, pulls, writes, owner } = await open(t, {
    auth: true,
    session: true,
    newAccount: true,
  });
  await page.getByRole("heading", { name: "Set preferences" }).waitFor();
  assert.ok(pulls() > 0);
  await button("Save my preferences").click();
  await page.getByText("All changes saved", { exact: true }).waitFor();
  await button("Log drink").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("New account coffee");
  await dialog.getByLabel("Serving size").fill("Cup");
  await dialog.getByLabel("mg per serving").fill("95");
  await button("Log only").click();
  await page.locator(".journal-row").getByText("New account coffee").waitFor();
  await page.getByText("All changes saved", { exact: true }).waitFor();
  assert.deepEqual(
    writes.map((w) => [w.journal_owner, w.record_kind]),
    [
      [owner, "profile"],
      [owner, "caffeine"],
    ],
  );
});
test("Rejected drinks stay visible without interrupting later saves and Retry sync resends the original", async (t) => {
  const { page, button, writes } = await open(t, {
    auth: true,
    session: true,
    rejectFirstDrink: true,
  });
  const saved = page.getByText("All changes saved", { exact: true });
  await saved.waitFor();
  const log = async (name) => {
    await button("Log drink").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByLabel("Serving size").fill("Cup");
    await dialog.getByLabel("mg per serving").fill("90");
    await button("Log only").click();
    await page.locator(".journal-row").getByText(name).waitFor();
  };
  await log("First coffee");
  const warning = page.getByRole("alert").filter({ hasText: "only on this device" });
  await warning.waitFor();
  await log("Second coffee");
  await page.getByText("1 unsynced change", { exact: true }).waitFor();
  assert.equal(await warning.count(), 0);
  assert.equal(writes.length, 2);
  assert.equal(writes[1].record_data.name, "Second coffee");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByRole("button", { name: /Retry sync .* 1 pending/ }).click();
  await saved.waitFor();
  assert.equal(writes.length, 3);
  assert.deepEqual(writes[2], writes[0]);
  assert.equal(await warning.count(), 0);
  await page.getByRole("tab", { name: "Today" }).click();
  assert.equal(await page.locator(".journal-row").getByText("First coffee").count(), 1);
});
for (const recovery of ["reload", "manual retry", "automatic retry"]) {
  test("A missing receipt table preserves the queued drink through " + recovery, async (t) => {
    const { page, button, writes, owner } = await open(t, {
      auth: true,
      session: true,
      failFirstSave: true,
    });
    const saved = page.getByText("All changes saved", { exact: true });
    await saved.waitFor();
    if (recovery === "automatic retry") await page.clock.install();
    await button("Log drink").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill("Queued coffee");
    await dialog.getByLabel("Serving size").fill("Cup");
    await dialog.getByLabel("mg per serving").fill("90");
    await button("Log only").click();
    const alert = page.getByRole("alert").filter({ hasText: "sync service is unavailable" });
    await alert.getByRole("button", { name: "Retry sync" }).waitFor();
    assert.doesNotMatch(await alert.innerText(), /sign in|mutation_receipts/i);
    assert.equal(writes.length, 1);
    if (recovery === "reload") await page.reload();
    else if (recovery === "manual retry") await button("Retry sync").click();
    else await page.clock.fastForward(16000);
    await saved.waitFor();
    assert.equal(writes.length, 2);
    assert.equal(writes[0].journal_owner, owner);
    assert.deepEqual(writes[0], writes[1]);
    assert.equal(await page.locator(".journal-row").getByText("Queued coffee").count(), 1);
    assert.equal(await alert.count(), 0);
  });
}
test("Google cancellation shows a retry and removes sensitive callback parameters", async (t) => {
  const { page } = await open(t, {
    auth: true,
    query: "?error=access_denied&error_description=cancelled#sb=auth",
  });
  await page.getByRole("alert").getByRole("button", { name: "Try again" }).waitFor();
  assert.equal(page.url(), root);
  await page.getByRole("alert").getByRole("button", { name: "Try again" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Continue with Google/ })
    .waitFor();
});
test("Signed-out estimate responds to keyboard input and keeps Google sign-in available", async (t) => {
  const { page, button } = await open(t, { auth: true });
  await button("Continue with Google").waitFor();
  const slider = page.getByRole("slider", { name: /After/ });
  const estimate = page.locator(".taster-output strong");
  const initial = await estimate.textContent();
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  assert.notEqual(await estimate.textContent(), initial);
  await page.locator(".drink-options").getByText("Espresso").click();
  assert.equal(
    await page
      .locator(".drink-options [aria-pressed=true]")
      .innerText()
      .then((s) => s.split("\n")[0]),
    "Espresso",
  );
  await button("Sign in to your account").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Continue with Google/ })
    .waitFor();
});
test("Dashboard starts below the header and logging is visible without scrolling", async (t) => {
  const { page, button } = await open(t, { time: "2030-01-01T16:00:00Z" });
  for (const width of [320, 390, 768, 960, 1360]) {
    await page.setViewportSize({ width, height: 780 });
    const header = await page.locator(".topbar").boundingBox();
    const log = await button("Log drink").boundingBox();
    assert.ok(
      log.y >= header.y + header.height && log.y + log.height < 700,
      "Log button location at " + width,
    );
    assert.ok(
      await page
        .locator("main")
        .evaluate(
          (el) =>
            el.offsetWidth >= innerWidth * 0.8 &&
            document.documentElement.scrollWidth <= innerWidth,
        ),
    );
  }
});
test("Logging a plan clears the extra forecast and adds the dose once", async (t) => {
  const { page, button } = await open(t, { time: "2030-01-01T16:00:00Z" });
  const total = page.locator(".intake-card h2");
  const initial = parseInt(await total.textContent());
  await page.getByRole("tab", { name: "Planner" }).click();
  await button("Espresso").click();
  await button("I drank this").click();
  await button("Log drink").click();
  await page.getByText("Planned drink added to your journal.").waitFor();
  assert.equal(await button("I drank this").count(), 0);
  await button("Espresso").waitFor();
  assert.equal(await page.locator(".chart-legend").count(), 0);
  await page.getByRole("tab", { name: "Today" }).click();
  assert.equal(parseInt(await total.textContent()), initial + 63);
});
test("Quick logging prefills a reviewable entry and History preserves over-limit differences", async (t) => {
  const { page, button } = await open(t, { time: "2030-01-01T16:00:00Z" });
  for (const [date, dose] of [
    ["2029-12-30", 300],
    ["2029-12-31", 600],
  ]) {
    await page.locator(".quick-list").getByText("Espresso").click();
    const dialog = page.getByRole("dialog");
    const field = dialog.getByLabel("mg per serving");
    assert.equal(await field.inputValue(), "63");
    await field.fill(String(dose));
    await dialog.getByLabel("Consumed date & time").fill(date + "T12:00");
    await button("Log only").click();
    await dialog.waitFor({ state: "hidden" });
    await button("Dismiss notification").click();
  }
  await page.getByRole("tab", { name: "History" }).click();
  const bars = page.locator(".over-limit .bar-track span");
  const heights = await bars.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  assert.equal(heights.length, 2);
  assert.ok(heights[0] > 0 && Math.abs(2 * heights[0] - heights[1]) < 1);
  await page.locator(".bar-list button").first().click();
  await button("Back to today").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.id), "history-day");
});
test("Themes save independently, round-trip via JSON and survive a reload", async (t) => {
  const { page, button } = await open(t, { time: "2030-01-01T16:00:00Z" });
  const settings = () => page.getByRole("tab", { name: "Settings" }).click();
  await settings();
  const input = page.locator('input[aria-label="Theme JSON"]');
  const color = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--primary").trim(),
    );
  await button("Dark espresso").click();
  assert.equal(await color(), "#eabe95");
  await button("New theme").click();
  await page.getByLabel("Theme name").fill("Sea salt");
  await page.getByLabel("Accent", { exact: true }).fill("#251e1a");
  assert.ok(await button("Save & apply").isDisabled());
  await button("Improve contrast").click();
  await page.getByLabel("Accent", { exact: true }).fill("#ace");
  await button("Save & apply").click();
  await button("Sea salt").waitFor();
  assert.equal(await color(), "#aaccee");
  const downloading = page.waitForEvent("download");
  await button("Export JSON").click();
  const download = await downloading;
  const json = JSON.parse(require("node:fs").readFileSync(await download.path(), "utf8"));
  assert.equal(json.colors.accent, "#aaccee");
  assert.deepEqual(Object.keys(json).sort(), ["colors", "mode", "name"]);
  assert.equal(Object.keys(json.colors).length, 12);
  await page.reload();
  await button("Try sample").click();
  await settings();
  assert.equal(await button("Sea salt").getAttribute("aria-pressed"), "true");
  await button("White coffee").click();
  await input.setInputFiles({
    name: "test.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(json)),
  });
  await page.getByText("Import theme", { exact: true }).waitFor();
  await button("Save & apply").click();
  await button("Sea salt (2)").waitFor();
  await button("Edit theme").click();
  await page.getByLabel("Theme name").fill("Sea glass");
  await button("Save & apply").click();
  await button("Sea glass").waitFor();
  await button("Delete theme").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete theme" }).click();
  assert.equal(await button("Sea glass").count(), 0);
  assert.equal(await button("Sea salt").count(), 1);
  await button("White coffee").click();
  await input.setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"name":"z","mode":"light","colors":{}}'),
  });
  await page.getByText(/colors.background/).waitFor();
  assert.equal(await color(), "#71432c");
});
test("Mobile month view opens on the latest day and the chart supports keyboard inspection", async (t) => {
  const { page, button } = await open(t, { time: "2030-01-01T16:00:00Z" });
  const slider = page.getByRole("slider", { name: "Inspect a time in the chart" });
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator(".chart-inspector strong").innerText(), "4:05 PM");
  await page.getByRole("tab", { name: "History" }).click();
  await button("30 days").click();
  await page.waitForFunction(() => {
    const el = document.querySelector(".long-period button[aria-pressed=true]");
    return !!el && el.getBoundingClientRect().right <= innerWidth;
  });
});
