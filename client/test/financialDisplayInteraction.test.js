import assert from "node:assert/strict";
import { createRequire } from "node:module";
import process from "node:process";
import test from "node:test";

import { measureContrast } from "../test-utils/measureContrast.js";

// Reuse the isolated Playwright runtime and local preview provisioned by web CI.
const { PLANNING_UI_URL: url, PLANNING_PLAYWRIGHT_PATH: runtime } = process.env;
const skip = url && runtime ? false : "Requires the web CI browser fixtures";

for (const theme of ["light", "dark"]) {
  test("financial display in " + theme + " mode", { skip }, async (t) => {
    const { chromium } = createRequire(import.meta.url)(runtime);
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(8000);
    await page.addInitScript((theme) => {
      localStorage.setItem("munmai-theme", theme);
      const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }));
      localStorage.setItem("user", JSON.stringify({ name: "Fixture", token: "test." + payload + ".fixture" }));
    }, theme);

    const origin = new URL(url).origin;
    let income = [], expenses = [], offline = false, delay;
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth(), 1, 12).toISOString();
    await page.route("**/*", async (route) => {
      const target = new URL(route.request().url());
      if (route.request().method() !== "GET") return route.abort();
      if (!target.pathname.startsWith("/api/")) {
        return target.origin === origin ? route.continue() : route.abort();
      }
      const path = target.pathname.slice(5);
      if (path === "budget") return route.fulfill({ json: { status: "warning" } });
      if (path === "liabilities/summary") return route.fulfill({ json: { monthlyDebtPressure: 3 } });
      if (!["income", "expenses"].includes(path)) return route.fulfill({ json: {} });
      if (offline && path === "income") return route.abort("internetdisconnected");
      const json = (path === "income" ? income : expenses).map((amount, i) => ({
        _id: path + i, amount, date, category: "Fixture",
      }));
      if (delay) await delay;
      return route.fulfill({ json });
    });
    const main = page.locator("main").last();
    const measurements = [];
    const audit = async () => {
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
      const results = await main.evaluate(measureContrast);
      assert.ok(results.length > 5);
      assert.deepEqual(results.filter(row => row.ratio < row.minimum), []);
      measurements.push(...results);
    };
    const refresh = () => main.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.goto(origin + "/monthly-summary");
    await main.getByText("No transactions for this month.").waitFor();
    await audit();
    for (const [credits, debits, message, net] of [
      [[2], [], "Income exceeded expenses", "$2.00"],
      [[], [1.01], "Expenses exceeded income", "-$1.01"],
      [[1, 1], [2], "Income and expenses were equal", "$0.00"],
      [[1], [3], "Expenses exceeded income", "-$2.00"],
      [[100000000], [0.01], "Income exceeded expenses", "$99,999,999.99"],
    ]) {
      income = credits;
      expenses = debits;
      await refresh();
      await main.getByText(message).waitFor();
      await main.getByText(net, { exact: true }).first().waitFor();
      await audit();
    }
    offline = true;
    await refresh();
    await main.getByText(/Failed to load monthly/).waitFor();
    await audit();
    await page.goto(origin + "/money/transactions");
    const retry = main.getByRole("button", { name: "Try again" });
    await retry.waitFor();
    await audit();
    offline = false;
    income = [2, 100000000];
    expenses = [1.01];
    let release;
    delay = new Promise(resolve => { release = resolve; });
    await retry.click();
    await main.getByText(/Loading totals/).waitFor();
    assert.doesNotMatch(await main.innerText(), /\$/);
    await audit();
    release();
    await main.getByText("+$2.00", { exact: true }).waitFor();
    await main.getByText("-$1.01", { exact: true }).waitFor();
    await main.getByText("+$100,000,000.00", { exact: true }).waitFor();
    await audit();
    for (const label of ["Income exceeded", "Expenses exceeded", "Income and expenses were equal",
      "Monthly Signals", "Could not load", "Try again", "Control border", "Chart bar"]) {
      const matches = measurements.filter(row => row.label.startsWith(label));
      assert.ok(matches.length, label);
      t.diagnostic(label + " " + Math.min(...matches.map(row => row.ratio)).toFixed(2));
    }
  });
}
