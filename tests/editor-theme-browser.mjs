// Verify the editor's ordinary theme controls persist and synchronize between
// tabs. Run against a normal Cutlist instance with no route mocks.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { existsSync } from "node:fs";

const base = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";
try { assert.equal((await fetch(`${base}/editor`)).ok, true); }
catch { console.error(`Cannot reach ${base}/editor. Start Cutlist first.`); process.exit(1); }

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
const browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const errors = [];
const ready = page => page.getByRole("status").filter({ hasText: "All changes saved" }).waitFor({ timeout: 20000 });
async function assertTheme(page, name, expectedPaper) {
  await page.waitForFunction(expected => {
    const selected = document.querySelector('.theme-toggle button[aria-pressed="true"]');
    return document.documentElement.dataset.theme === expected && selected?.textContent.trim() === (expected === "dark" ? "Dark" : "Light");
  }, name, { timeout: 10000 });
  const state = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    paper: getComputedStyle(document.documentElement).getPropertyValue("--paper").trim(),
    pressed: [...document.querySelectorAll(".theme-toggle button")].map(button => [button.textContent.trim(), button.getAttribute("aria-pressed")]),
  }));
  assert.equal(state.theme, name);
  assert.equal(state.paper, expectedPaper);
  assert.deepEqual(state.pressed, [["Light", String(name === "light")], ["Dark", String(name === "dark")] ]);
}

try {
  const first = await context.newPage();
  first.on("pageerror", error => errors.push(error.message));
  await first.goto(`${base}/editor`); await ready(first);
  await first.getByRole("button", { name: "Light", exact: true }).click();
  await assertTheme(first, "light", "#ffffff");

  const second = await context.newPage();
  second.on("pageerror", error => errors.push(error.message));
  await second.goto(`${base}/editor`); await ready(second);
  await assertTheme(second, "light", "#ffffff");

  await first.getByRole("button", { name: "Dark", exact: true }).click();
  await assertTheme(first, "dark", "#19222e");
  await assertTheme(second, "dark", "#19222e");
  await second.reload(); await ready(second);
  await assertTheme(second, "dark", "#19222e");

  await second.getByRole("button", { name: "Light", exact: true }).click();
  await assertTheme(first, "light", "#ffffff");
  await first.reload(); await ready(first);
  await assertTheme(first, "light", "#ffffff");
  assert.deepEqual(errors, []);
  console.log("Editor theme acceptance passed: light/dark theme tokens and pressed states synchronize between tabs and persist after reload.");
} finally {
  await context.close();
  await browser.close();
}
