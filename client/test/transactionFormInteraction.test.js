import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createRequire } from "node:module";
import process from "node:process";
import test from "node:test";
import { validateMoneyAmount } from "../../server/utils/moneyAmount.js";
import { measureContrast } from "../test-utils/measureContrast.js";

const { PLANNING_UI_URL: url, PLANNING_PLAYWRIGHT_PATH: runtime } = process.env;
const skip = url && runtime ? false : "Requires the web CI browser fixtures";
const receipt = { name: "fixture.pdf", mimeType: "application/pdf", buffer: Buffer.from("fixture") };

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

for (const theme of ["light", "dark"]) {
  test("transaction dialog in " + theme + " mode", { skip }, async t => {
    const { chromium } = createRequire(import.meta.url)(runtime);
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ serviceWorkers: "block", timezoneId: "America/Toronto" });
    page.setDefaultTimeout(6000);
    // UTC is already July 2. Local calendar controls must still use July 1.
    await page.clock.setFixedTime(new Date("2026-07-02T02:00:00Z"));
    await page.addInitScript(theme => {
      localStorage.setItem("munmai-theme", theme);
      const payload = btoa(JSON.stringify({ exp: 4102444800 }));
      localStorage.setItem("user", JSON.stringify({ name: "Fixture", token: "test." + payload + ".fixture" }));
    }, theme);
    const origin = new URL(url).origin;
    const writes = [];
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let delay, reject = false, delayedReceipt, refresh;
    let failRefresh = false;
    let expenseReads = 0;
    const saved = { amount: 23.45, date: "2026-07-01T00:00:00.000Z", category: "Legacy fixture" };
    await page.route("**/*", async route => {
      const request = route.request();
      const target = new URL(request.url());
      if (!target.pathname.startsWith("/api/")) {
        return target.origin === origin && request.method() === "GET" ? route.continue() : route.abort();
      }
      const path = target.pathname.slice(5);
      if (request.method() === "GET") {
        if (path === "expenses") {
          expenseReads++;
          if (failRefresh) return route.fulfill({ status: 503, json: { message: "Fixture unavailable" } });
        }
        if (path === "expenses" && refresh) await refresh.promise;
        if (path === "income") return route.fulfill({ json: [{ ...saved, _id: "i", source: "Fixture job" }] });
        if (path === "expenses") return route.fulfill({ json: [{
          ...saved, _id: "e", recipient: "Fixture shop", receiptUrl: "fixture.pdf", expenseType: "mixed",
          deductible: true, deductiblePercent: 35, taxCategory: "Legacy tax",
        }] });
        if (path === "receipts/e") {
          await delayedReceipt.promise;
          return route.fulfill({ status: 404, json: { message: "Old receipt failed" } });
        }
        return route.fulfill({ json: {} });
      }
      if (!/^(income|expenses)(\/.*)?$/.test(path)) return route.fulfill({ json: {} });
      let data;
      if (path.startsWith("expenses")) {
        const body = new Response(request.postDataBuffer(), { headers: { "Content-Type": request.headers()["content-type"] } });
        data = Object.fromEntries(await body.formData());
        if (data.receipt) data.receipt = data.receipt.name;
      } else {
        if (!request.headers()["content-type"]?.startsWith("application/json")) {
          errors.push("Expected an income JSON request");
        }
        data = request.postDataJSON();
      }
      writes.push({ method: request.method(), path, data });
      if (delay) await delay.promise;
      return reject ? route.fulfill({ status: 422, json: { message: "Fixture save failed" } }) : route.fulfill({ json: {} });
    });

    const dialog = page.getByRole("dialog");
    const button = name => dialog.getByRole("button", { name, exact: true });
    const field = name => dialog.getByLabel(name, { exact: true });
    const add = page.getByRole("button", { name: "+ Add Transaction", exact: true });
    const focused = async locator => assert.ok(await locator.evaluate(el => document.activeElement === el));
    const closed = () => dialog.waitFor({ state: "hidden" });
    const confirm = async (action, discard) => {
      const prompt = page.waitForEvent("dialog");
      const pending = action();
      const message = await prompt;
      assert.equal(message.type(), "confirm");
      if (discard) await message.accept(); else await message.dismiss();
      await pending;
    };
    const audit = async () => {
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
      assert.equal(await dialog.getByRole("heading").count(), 1);
      assert.equal(await button("Close").count(), 1);
      assert.ok(await dialog.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight &&
          node.scrollWidth <= node.clientWidth && ![...node.querySelectorAll("div,fieldset,form")].some(el =>
            el.scrollWidth > el.clientWidth + 1 || (el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === "auto"));
      }));
      const colors = await dialog.evaluate(measureContrast);
      assert.deepEqual(colors.filter(row => row.ratio < row.minimum), []);
    };

    await page.goto(origin + "/money/transactions");
    const amount = field("Amount");
    const date = field("Date");
    const category = field("Category");
    const payee = field("Vendor / Payee");
    const upload = dialog.locator("input[type=file]");
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 740 });
      await add.click();
      await focused(amount);
      assert.equal(await dialog.getAttribute("aria-labelledby"), "transaction-title");
      assert.ok(await dialog.evaluate(node => node.matches(":modal")));
      await dialog.getByText("Vendor / Payee", { exact: true }).click();
      await focused(payee);
      await audit();
      await button("Close").focus();
      await page.keyboard.press("Shift+Tab");
      await focused(button("Save expense"));
      await page.keyboard.press("Tab");
      await focused(button("Close"));
      await page.keyboard.press("Escape");
      await closed();
      await focused(add);
      await add.click();
      await button("Save expense").click();
      await focused(amount);
      assert.equal(await amount.getAttribute("aria-invalid"), "true");
      await amount.fill("12.34");
      await payee.fill("Fixture store");
      await button("Expense").click();
      assert.equal(await amount.inputValue(), "12.34");
      assert.equal(await category.inputValue(), "Other");
      await category.selectOption("Groceries");
      assert.equal(await date.inputValue(), "2026-07-01");
      await button("Yesterday").click();
      assert.equal(await date.inputValue(), "2026-06-30");
      await button("Today").click();
      assert.equal(await date.inputValue(), "2026-07-01");
      for (const invalid of ["2026-07-02", "2020-06-30", ""]) {
        await date.fill(invalid);
        await button("Save expense").click();
        await focused(date);
        assert.equal(await date.getAttribute("aria-invalid"), "true");
      }
      await date.fill("2020-07-01");
      assert.ok(await date.evaluate(el => el.validity.valid));
      await button("More details").click();
      await field("Notes (optional)").fill("Keep this note");
      await field("Expense type").selectOption("mixed");
      await field("Include in Tax Pack").check();
      await audit();
      await upload.setInputFiles(receipt);
      await button("Expense").click();
      assert.equal(await upload.evaluate(el => el.files[0].name), receipt.name);
      await button("Hide details").click();
      await button("Save expense").click();
      await focused(field("Tax category"));
      await field("Tax category").selectOption("Meals");
      await field("Deductible %").fill("0");
      await button("Hide details").click();
      await button("Save expense").click();
      await focused(field("Deductible %"));
      await field("Deductible %").fill("25");
      await audit();
      await confirm(() => button("Income").click(), false);
      await confirm(() => page.keyboard.press("Escape"), false);
      await confirm(() => button("Close").click(), false);
      assert.equal(await field("Notes (optional)").inputValue(), "Keep this note");
      assert.equal(await upload.evaluate(el => el.files[0].name), receipt.name);
      assert.equal(writes.length, 0);
      if (width !== 1440) {
        await confirm(() => button("Income").click(), true);
        assert.equal(await amount.inputValue(), "");
        assert.equal(await category.inputValue(), "Salary");
        await audit();
        await button("Close").click();
      }
    }

    reject = true;
    await button("Hide details").click();
    await button("Save expense").click();
    await dialog.getByRole("alert").waitFor();
    await focused(dialog.getByRole("alert"));
    assert.equal(await amount.inputValue(), "12.34");
    assert.equal(await upload.evaluate(el => el.files[0].name), receipt.name);
    assert.deepEqual(writes[0], { method: "POST", path: "expenses", data: {
      amount: "12.34", recipient: "Fixture store", category: "Groceries", date: "2020-07-01",
      notes: "Keep this note", expenseType: "mixed", deductible: "true", deductiblePercent: "25",
      taxCategory: "Meals", receipt: receipt.name,
    } });

    reject = false;
    delay = deferred();
    refresh = deferred();
    const refreshing = page.waitForRequest(r => r.method() === "GET" && r.url().endsWith("/expenses"));
    await dialog.locator("form").evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
    await button("Saving...").waitFor();
    await page.keyboard.press("Escape");
    await button("Close").evaluate(el => el.click());
    assert.ok(await amount.isDisabled());
    assert.ok(await dialog.isVisible());
    delay.resolve();
    await refreshing;
    await page.keyboard.press("Escape");
    assert.ok(await dialog.isVisible());
    assert.ok(await amount.isDisabled());
    refresh.resolve();
    await closed();
    refresh = null;
    delay = null;
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[1], writes[0]);
    await focused(add);

    const editExpense = page.locator("#edit-expense-e");
    await editExpense.click();
    assert.equal(await category.inputValue(), "Legacy fixture");
    assert.equal(await field("Tax category").inputValue(), "Legacy tax");
    assert.equal(await date.inputValue(), "2026-07-01");
    await category.selectOption("Rent");
    await category.selectOption("Legacy fixture");
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 740 });
      await audit();
    }
    delayedReceipt = deferred();
    const fetching = page.waitForRequest(r => r.url().endsWith("/receipts/e"));
    const oldResponse = page.waitForResponse(r => r.url().endsWith("/receipts/e"));
    await button("Open current receipt").click();
    await fetching;
    await button("Close").click();
    await focused(editExpense);
    await add.click();
    await amount.fill("99.99");
    delayedReceipt.resolve();
    await oldResponse;
    assert.equal(await amount.inputValue(), "99.99");
    assert.equal(await dialog.getByRole("alert").count(), 0);
    await confirm(() => button("Close").click(), true);

    await editExpense.click();
    await upload.setInputFiles(receipt);
    await confirm(() => button("Close").click(), false);
    await button("Update expense").click();
    await closed();
    await focused(editExpense);
    assert.deepEqual(writes[2], { method: "PUT", path: "expenses/e", data: {
      amount: "23.45", recipient: "Fixture shop", category: "Legacy fixture", date: "2026-07-01",
      notes: "", expenseType: "mixed", deductible: "true", deductiblePercent: "35",
      taxCategory: "Legacy tax", receipt: receipt.name,
    } });
    await page.locator("#edit-income-i").click();
    assert.equal(await category.inputValue(), "Legacy fixture");
    await field("Source").fill("New fixture");
    await button("Update income").click();
    await closed();
    assert.deepEqual(writes[3], { method: "PUT", path: "income/i", data: {
      amount: 23.45, source: "New fixture", category: "Legacy fixture", date: "2026-07-01", notes: "",
    } });

    await page.goto(origin + "/dashboard");
    const dashboardAdd = page.getByRole("button", { name: /Add transaction/i });
    await dashboardAdd.click();
    await button("Income").click();
    await amount.fill("20.05");
    await field("Source").fill("Fixture job");
    await button("Yesterday").click();
    await button("More details").click();
    await field("Notes (optional)").fill("Fixture note");
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 740 });
      await audit();
    }
    await button("Save income").click();
    await closed();
    await focused(dashboardAdd);
    assert.deepEqual(writes[4], { method: "POST", path: "income", data: {
      amount: 20.05, source: "Fixture job", category: "Salary", date: "2026-06-30", notes: "Fixture note",
    } });
    await page.goto(origin + "/money/transactions?type=income#add-transaction");
    await focused(amount);
    assert.equal(await category.inputValue(), "Salary");
    await button("Close").click();
    await closed();
    await focused(add);
    assert.equal(writes.length, 5);

    await t.test("fractional deductible percentage is blocked with details open or closed", async () => {
      await page.goto(origin + "/money/transactions");
      await editExpense.click();
      const percent = field("Deductible %");
      const before = writes.length;
      await percent.fill("25.5");
      for (const collapsed of [false, true]) {
        if (collapsed) await button("Hide details").click();
        await button("Update expense").click();
        await focused(percent);
        assert.equal(await percent.getAttribute("aria-invalid"), "true");
        assert.equal(await percent.inputValue(), "25.5");
        assert.equal(writes.length, before);
      }
      await confirm(() => button("Close").click(), true);
    });

    for (const [path, opener, retry] of [
      ["/money/transactions", add, "Try again"],
      ["/dashboard", dashboardAdd, "Refresh dashboard"],
    ]) {
      await t.test(path + " retries only the read after an acknowledged write", async t => {
        t.after(() => { failRefresh = false; });
        await page.goto(origin + path);
        if (path === "/money/transactions") await editExpense.waitFor();
        await opener.click();
        await amount.fill("12.50");
        await payee.fill("Refresh fixture");
        const before = writes.length;
        failRefresh = true;
        await button("Save expense").click();
        await closed();
        const retryButton = page.getByRole("button", { name: retry, exact: true });
        await retryButton.waitFor();
        assert.equal(writes.length, before + 1);
        assert.equal(writes.at(-1).method, "POST");
        assert.equal(writes.at(-1).path, "expenses");
        const warning = page.getByRole("alert").filter({ hasText: /transaction saved.*refresh failed/i });
        assert.ok(await warning.isVisible());
        assert.equal(await page.getByText("Expense saved successfully.").count(), 0);
        const reads = expenseReads;
        failRefresh = false;
        await retryButton.click();
        await warning.waitFor({ state: "hidden" });
        assert.equal(expenseReads, reads + 1);
        assert.equal(writes.length, before + 1);
        assert.equal(await dialog.count(), 0);
      });
    }
    const expectInvalid = async (input, submit, before) => {
      await button(submit).click();
      await focused(input);
      assert.equal(await input.getAttribute("aria-invalid"), "true");
      const description = await input.getAttribute("aria-describedby");
      assert.ok(await dialog.locator(`#${description}[role=alert]`).isVisible());
      assert.equal(writes.length, before);
    };

    for (const edit of [false, true]) {
      const action = edit ? "Update" : "Save";
      await t.test(action + " expense enforces amount limits and preserves the receipt", async () => {
        await page.goto(origin + "/money/transactions");
        await (edit ? editExpense : add).click();
        const before = writes.length;
        if (!edit) {
          await payee.fill("Boundary fixture");
          await button("More details").click();
        }
        await upload.setInputFiles(receipt);
        await field("Notes (optional)").fill("Keep my draft");
        for (const value of ["0", "-0.01", "0.001", "12.345", "100000000.01"]) {
          await amount.fill(value);
          await expectInvalid(amount, action + " expense", before);
          assert.equal(await amount.inputValue(), value);
        }
        assert.equal(await upload.evaluate(el => el.files[0].name), receipt.name);
        assert.equal(await field("Notes (optional)").inputValue(), "Keep my draft");
        const valid = edit ? "100000000.00" : "0.01";
        await amount.fill(valid);
        await button(action + " expense").click();
        await closed();
        assert.equal(writes.length, before + 1);
        assert.equal(writes.at(-1).data.amount, valid);
        assert.equal(writes.at(-1).data.receipt, receipt.name);
        if (!edit) {
          assert.equal(writes.at(-1).data.deductible, "false");
          assert.equal(writes.at(-1).data.deductiblePercent, "0");
        }
      });

      await t.test(action + " income rejects blank sources and invalid amounts without writing", async () => {
        await page.goto(origin + "/money/transactions?type=income");
        await (edit ? page.locator("#edit-income-i") : add).click();
        const before = writes.length;
        const source = field("Source");
        await amount.fill("1.20");
        await source.fill("  \u00a0 ");
        await expectInvalid(source, action + " income", before);
        assert.equal(await amount.inputValue(), "1.20");
        await source.fill("  Fixture job  ");
        for (const value of ["", "-1", "0.00", "0.001", "12.345", "1.230", "100000000.01"]) {
          await amount.fill(value);
          await expectInvalid(amount, action + " income", before);
          assert.equal(await amount.inputValue(), value);
        }
        await amount.fill("1.20");
        await button(action + " income").click();
        await closed();
        assert.equal(writes.length, before + 1);
        assert.equal(writes.at(-1).data.source, "  Fixture job  ");
        assert.equal(writes.at(-1).data.amount, 1.2);
      });

      await t.test(action + " income sends JSON numbers accepted by the backend", async () => {
        await page.goto(origin + "/money/transactions?type=income");
        for (const [raw, expected] of [["0.01", 0.01], ["20.05", 20.05], ["125.50", 125.5], ["100000000", 100000000]]) {
          const before = writes.length;
          await (edit ? page.locator("#edit-income-i") : add).click();
          await amount.fill(raw);
          await field("Source").fill("Fixture income");
          assert.equal(await amount.inputValue(), raw);
          await button(action + " income").click();
          await closed();
          assert.equal(writes.length, before + 1);
          const { method, path, data } = writes.at(-1);
          assert.equal(method, edit ? "PUT" : "POST");
          assert.equal(path, edit ? "income/i" : "income");
          assert.equal(typeof data.amount, "number");
          assert.equal(data.amount, expected);
          assert.deepEqual(validateMoneyAmount(data.amount), { valid: true, amount: expected, error: "" });
        }
      });

      await t.test(action + " requires whole deductible percentages even when collapsed", async () => {
        await page.goto(origin + "/money/transactions");
        await (edit ? editExpense : add).click();
        const before = writes.length;
        if (!edit) {
          await amount.fill("10.99");
          await payee.fill("Fixture shop");
          await button("More details").click();
          await field("Expense type").selectOption("business");
          await field("Include in Tax Pack").check();
          await field("Tax category").selectOption("Meals");
        }
        const percent = field("Deductible %");
        assert.equal(await percent.getAttribute("min"), "1");
        assert.equal(await percent.getAttribute("max"), "100");
        assert.equal(await percent.getAttribute("step"), "1");
        assert.ok(await percent.evaluate(input => input.required));
        await upload.setInputFiles(receipt);
        for (const value of ["", "-1", "0", "0.5", "25.5", "101"]) {
          await percent.fill(value);
          await button("Hide details").click();
          await expectInvalid(percent, action + " expense", before);
          assert.equal(await percent.inputValue(), value);
          assert.equal(await upload.evaluate(el => el.files[0].name), receipt.name);
        }
        const valid = edit ? "100" : "1";
        await percent.fill(valid);
        await button("Hide details").click();
        await button(action + " expense").click();
        await closed();
        assert.equal(writes.length, before + 1);
        assert.equal(writes.at(-1).data.deductiblePercent, valid);
        assert.equal(writes.at(-1).data.receipt, receipt.name);
      });
    }
    assert.deepEqual(errors, []);
  });
}
