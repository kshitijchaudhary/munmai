import assert from "node:assert/strict";
import { createRequire } from "node:module";
import process from "node:process";
import test from "node:test";
import { measureContrast } from "../test-utils/measureContrast.js";

const { PLANNING_UI_URL: url, PLANNING_PLAYWRIGHT_PATH: runtime } = process.env;
const skip = url && runtime ? false : "Requires the web CI browser fixtures";
const email = "fixture@example.test";
const password = "Synthetic-only-123!";
const forgot = [["Email", "email", "email", email]];
const reset = [
  ["New password", "password", "new-password", password],
  ["Confirm new password", "password", "new-password", password],
];
const login = [
  ["Email", "email", "username", email],
  ["Password", "password", "current-password", password],
];
const register = [
  ["Full Name", "text", "name", "Test Person"],
  ["Username", "text", "username", "test_person"],
  ["Email", "email", "email", email],
  ["Password", "password", "new-password", password],
  ["Confirm Password", "password", "new-password", password],
];

// Hold mocked responses until the loading state has been checked (Node 20 CI).
function createPendingResponse() {
  let resolve;
  const promise = new Promise(complete => {
    resolve = complete;
  });
  return { promise, resolve };
}

for (const theme of ["light", "dark"]) {
  test("accessible authentication forms in " + theme + " mode", { skip }, async (t) => {
    const { chromium } = createRequire(import.meta.url)(runtime);
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(5000);
    await page.addInitScript(value => localStorage.setItem("munmai-theme", value), theme);
    const origin = new URL(url).origin;
    const calls = [];
    let pending;
    await page.route("**/*", async (route) => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.pathname.startsWith("/api/auth/") && request.method() === "POST") {
        calls.push({ path: target.pathname, data: request.postDataJSON() });
        return route.fulfill(await pending.promise);
      }
      if (request.method() !== "GET") return route.abort();
      if (target.pathname.startsWith("/api/")) return route.fulfill({ json: [] });
      return target.origin === origin ? route.continue() : route.abort();
    });
    const form = page.locator("form");
    const audit = async () => {
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
      assert.ok(await form.evaluate(node => {
        const fields = [...node.querySelectorAll("label,input,button[type=submit]")];
        return document.documentElement.scrollWidth <= innerWidth && fields.every((field, i) => {
          const rect = field.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth &&
            (!i || rect.top >= fields[i - 1].getBoundingClientRect().bottom);
        });
      }));
      const colors = await form.evaluate(measureContrast);
      assert.deepEqual(colors.filter(row => row.ratio < row.minimum), []);
    };
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      for (const [path, fields] of [
        ["register", register], ["forgot-password", forgot],
        ["reset-password/fixture", reset], ["login", login],
      ]) {
        await page.goto(origin + "/" + path);
        await form.waitFor();
        assert.equal(await form.locator("input").count(), fields.length);
        for (const [label, type, autocomplete, value] of fields) {
          const input = form.getByLabel(label, { exact: true });
          const caption = form.getByText(label, { exact: true });
          await page.keyboard.press("Tab");
          assert.ok(await input.evaluate(el => el === document.activeElement &&
            getComputedStyle(el).outlineStyle !== "none" && el.labels[0].htmlFor === el.id));
          assert.equal(await input.getAttribute("type"), type);
          assert.equal(await input.getAttribute("autocomplete"), autocomplete);
          await input.evaluate(el => el.blur());
          await caption.click();
          assert.ok(await input.evaluate(el => el === document.activeElement));
          await input.fill(value);
          assert.ok(await caption.isVisible());
        }
        await page.keyboard.press("Tab");
        assert.ok(await form.locator("button[type=submit]:focus").count());
        await audit();
        const [label, , , valid] = path === "register" ? fields[1] : fields[0];
        const field = form.getByLabel(label, { exact: true });
        await field.fill("bad!");
        await form.locator("button[type=submit]").press("Enter");
        assert.ok(await field.evaluate(el => el === document.activeElement));
        assert.equal(await field.getAttribute("aria-invalid"), "true");
        assert.ok(await field.evaluate(el => el.getAttribute("aria-describedby").split(" ")
          .some(id => document.getElementById(id)?.textContent === el.validationMessage)));
        await audit();
        await field.fill(valid);
        assert.notEqual(await field.getAttribute("aria-invalid"), "true");
        if (path === "register") assert.ok(await field.evaluate(el =>
          document.getElementById(el.getAttribute("aria-describedby"))?.textContent.includes("underscores")));
      }
    }
    assert.equal(calls.length, 0);

    const submit = async (status, json, loading) => {
      pending = createPendingResponse();
      const before = calls.length;
      try {
        await form.locator("button[type=submit]").click();
        if (loading) {
          await form.getByRole("button", { name: loading, disabled: true }).waitFor();
          assert.equal(await form.locator("input:disabled").count(), await form.locator("input").count());
        }
      } catch (error) {
        const invalid = await form.locator("input:invalid").count();
        throw new Error("Submit failed: invalid fields=" + invalid +
          ", intercepted POSTs=" + (calls.length - before), { cause: error });
      } finally {
        pending.resolve({ status, json });
      }
    };
    await t.test("recovery rejects invalid submissions and preserves the mocked request contracts", async () => {
      await page.getByRole("link", { name: "Forgot password?" }).click();
      // Both pages have an Email field. Wait for the recovery form to replace Login.
      await page.waitForURL("**/forgot-password");
      await form.getByRole("heading", { name: "Forgot Password", exact: true }).waitFor();
      const address = form.locator("#forgot-email");
      await address.fill(email);
      assert.equal(await address.inputValue(), email);
      await submit(503, { message: "Try again later." }, "Sending...");
      await form.getByRole("alert").waitFor();
      assert.equal(await address.inputValue(), email);
      await submit(200, {}, "Sending...");
      assert.match(await form.getByRole("status").innerText(), /If an account exists/);
      await audit();
      await page.goto(origin + "/reset-password/fixture");
      const first = form.getByLabel("New password", { exact: true });
      const confirm = form.getByLabel("Confirm new password", { exact: true });
      await first.waitFor();
      // Inspect the native events after dispatch to ensure the browser popup
      // is suppressed while constraint validation still blocks submission.
      assert.deepEqual(await form.evaluate(node => {
        const invalid = [];
        node.addEventListener("invalid", event => invalid.push(event), true);
        node.requestSubmit();
        return invalid.map(event => event.defaultPrevented);
      }), [true, true]);
      assert.ok(await first.evaluate(el => document.activeElement === el));
      await first.fill(password);
      await confirm.fill("short");
      await form.locator("button[type=submit]").click();
      assert.ok(await confirm.evaluate(el => el.validity.tooShort && document.activeElement === el));
      assert.equal(calls.length, 2);
      await confirm.fill(password);
      await submit(400, { message: "Link expired." }, "Resetting...");
      await form.getByRole("alert").waitFor();
      assert.equal(await first.inputValue(), password);
      assert.equal(await confirm.inputValue(), password);
      await submit(200, {}, "Resetting...");
      await form.getByRole("status").waitFor();
      assert.equal(await form.locator("input").count(), 0);
      await audit();
      await form.getByRole("link", { name: "Back to login" }).click();
      await page.waitForURL("**/login");
      await form.locator("#login-password").waitFor();
      const request = { path: "/api/auth/forgot-password", data: { email } };
      const change = { path: "/api/auth/reset-password/fixture", data: { password, confirmPassword: password } };
      assert.deepEqual(calls.splice(0), [request, request, change, change]);
    });
    // A failed recovery subtest must not leave the login checks on the wrong page.
    await page.goto(origin + "/login");
    await form.locator("#login-password").waitFor();
    const loginStart = calls.length;
    await form.getByLabel("Email").fill(email);
    await form.getByLabel("Password").fill(password);
    await submit(403, { message: "Verify your email." });
    await page.getByText("Verify your email.").waitFor();
    await audit();
    assert.equal(await form.getByLabel("Password").inputValue(), password);
    const identifier = form.getByLabel("Email", { exact: true });
    await identifier.fill("");
    await page.getByRole("button", { name: "Resend verification email" }).click();
    assert.equal(await identifier.getAttribute("aria-invalid"), "true");
    assert.equal(await identifier.getAttribute("aria-describedby"), "login-message");
    await identifier.fill(email);
    assert.equal(await page.getByRole("alert").count(), 0);
    await submit(403, { message: "Verify your email." });
    // Keep the login mock active until the second 403 has rendered.
    const resend = page.getByRole("button", { name: "Resend verification email" });
    await resend.waitFor({ state: "visible" });
    pending = createPendingResponse();
    await resend.click();
    await page.getByRole("button", { name: "Sending...", disabled: true }).waitFor();
    pending.resolve({ json: { message: "Verification requested." } });
    await page.getByRole("status").waitFor();
    await audit();
    await page.getByRole("link", { name: "Register" }).click();
    for (const [label, , , value] of register) await form.getByLabel(label, { exact: true }).fill(value);
    await submit(400, { message: "Registration failed", hint: "Try again." }, "Creating account...");
    await page.getByRole("alert").waitFor();
    assert.match(await page.getByRole("alert").innerText(), /Registration failed Try again/);
    for (const [label, , , value] of register) assert.equal(await form.getByLabel(label, { exact: true }).inputValue(), value);
    await audit();
    await submit(201, { message: "Check your inbox." }, "Creating account...");
    await page.getByRole("status").waitFor();
    await audit();
    await page.waitForURL("**/login?registered=success");
    await page.getByText("Check your inbox.").waitFor();
    for (const [label, , , value] of login) await form.getByLabel(label, { exact: true }).fill(value);
    const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }));
    await submit(200, { name: "Test Person", token: "test." + payload + ".fixture" });
    await page.waitForURL("**/dashboard");
    const registration = { name: "Test Person", username: "test_person", email, password, confirmPassword: password };
    assert.deepEqual(calls.slice(loginStart), [
      { path: "/api/auth/login", data: { email, password } },
      { path: "/api/auth/login", data: { email, password } },
      { path: "/api/auth/resend-verification", data: { email } },
      { path: "/api/auth/register", data: registration },
      { path: "/api/auth/register", data: registration },
      { path: "/api/auth/login", data: { email, password } },
    ]);
  });
}
