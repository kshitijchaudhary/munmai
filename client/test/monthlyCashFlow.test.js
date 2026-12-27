import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { loadPersonalTransactions, summarizeMonth } from "../src/utils/monthlyCashFlow.js";

// Render the actual JSX through the existing Vite toolchain without a browser or network listener.
const vite = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { TransactionSummary, NetFlowCard, IncomeExpenseComparison } =
  await vite.ssrLoadModule("/src/components/CashFlowCards.jsx");
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const rows = (amounts) => amounts.map((amount) => ({ amount, date: "2026-05-15" }));
const may = (income, expenses) => summarizeMonth(rows(income), rows(expenses), 4, 2026);
const transactions = (stats, loadState = "ready") => render(TransactionSummary, { stats, loadState });
const widths = (summary) =>
  [...render(IncomeExpenseComparison, { summary }).matchAll(/width:([\d.]+)%/g)]
    .map((match) => Number(match[1]));

test("an empty period shows no dollar amounts or positive signal", () => {
  const summary = may([], []);
  const monthly = render(NetFlowCard, { summary });
  assert.match(monthly, /No income or expenses recorded/);
  assert.match(transactions(summary), /No income or expenses recorded/);
  assert.doesNotMatch(monthly + transactions(summary), /\$|emerald/);
  assert.deepEqual(widths(summary), [0, 0]);
});

for (const [name, income, expenses, net, message, bars] of [
  ["income only", [100], [], 100, /Income exceeded expenses/, [100, 0]],
  ["expenses only", [], [30], -30, /Expenses exceeded income/, [0, 100]],
  ["equal totals", [20, 30], [50], 0, /were equal/, [100, 100]],
  ["positive net", [80], [20], 60, /Income exceeded expenses/, [100, 25]],
  ["negative net", [15], [30], -15, /Expenses exceeded income/, [50, 100]],
  ["small nonzero flow", [100], [1], 99, /Income exceeded expenses/, [100, 1]],
]) {
  test(name, () => {
    const summary = may(income, expenses);
    assert.equal(summary.net, net);
    assert.match(render(NetFlowCard, { summary }), message);
    assert.deepEqual(widths(summary), bars);
    const cards = transactions(summary);
    assert.ok(cards.includes(summary.periodLabel + " Net cash flow"));
    assert.match(cards, /personal income minus personal expenses/);
    assert.match(cards, /excludes opening balances, shared expenses and settlements/);
  });
}

test("fractional cents from floating point do not create a gain, loss or negative zero", () => {
  for (const summary of [may([0.1, 0.2], [0.3]), may([0.3], [0.1, 0.2])]) {
    const card = render(NetFlowCard, { summary });
    assert.match(card, /were equal/);
    assert.match(card, /\$0\.00/);
    assert.doesNotMatch(card, /emerald|rose|-\$/);
  }
});

test("month and year select the full period independent of list matches", () => {
  const income = [...rows([20]), { date: "2025-05-15", amount: 100 }];
  const expenses = [...rows([5]), { date: "2026-06-15", amount: 50 }];
  const selected = summarizeMonth(income, expenses, 4, 2026);
  assert.equal(selected.net, 15);
  assert.match(transactions({ ...selected, filteredTransactions: [] }), /\$15\.00/);
  assert.equal(summarizeMonth(income, expenses, 5, 2026).net, -50);
  assert.equal(summarizeMonth(income, expenses, 4, 2025).net, 100);
  assert.equal(summarizeMonth(income, expenses, 6, 2026).hasData, false);
});

test("loading and failed refreshes hide both initial zeroes and previous totals", () => {
  for (const summary of [may([], []), may([75], [])]) {
    const pending = transactions(summary, "loading");
    const failed = transactions(summary, "error");
    assert.match(pending, /Loading totals/);
    assert.match(failed, /Could not load income and expenses/);
    assert.match(failed, /Try again/);
    assert.doesNotMatch(pending + failed, /\$|No income or expenses recorded/);
  }
});

test("a failed or malformed source cannot produce a partial monthly total", async () => {
  for (const broken of ["/income", "/expenses"]) {
    await assert.rejects(loadPersonalTransactions({
      async get(path) {
        if (path === broken) throw new Error("offline");
        return { data: rows([75]) };
      },
    }), /offline/);
    await assert.rejects(loadPersonalTransactions({
      async get(path) { return { data: path === broken ? null : [] }; },
    }), /Incomplete transaction data/);
  }
  assert.deepEqual(await loadPersonalTransactions({ async get() { return { data: [] }; } }),
    { income: [], expenses: [] });
});

test("invalid amounts and dates never become zero or disappear from a period", async () => {
  for (const invalid of [null, { amount: null }, { amount: "bad" }, { amount: 1.234 }, { date: "2026-02-30" }]) {
    const row = invalid && { ...rows([15])[0], ...invalid };
    await assert.rejects(loadPersonalTransactions({
      async get(path) { return { data: path === "/expenses" ? [row] : rows([25]) }; },
    }), /Invalid transaction data/);
  }
});

test("first-day entries stay in the selected month after API serialization", async () => {
  const { income, expenses } = await loadPersonalTransactions({
    async get(path) {
      const date = path === "/income" ? "2026-01-01T00:00:00.000Z" : "2026-02-01";
      return { data: [{ amount: 12.34, date }] };
    },
  });
  assert.equal(summarizeMonth(income, expenses, 11, 2025).hasData, false);
  assert.equal(summarizeMonth(income, expenses, 0, 2026).net, 12.34);
  assert.equal(summarizeMonth(income, expenses, 1, 2026).net, -12.34);
  assert.equal(new Date(income[0].date).getDate(), 1);
});

test("an obsolete refresh cannot return late totals even if the transport ignores cancellation", async () => {
  const controller = new AbortController();
  let complete;
  const response = new Promise((resolve) => { complete = resolve; });
  const old = loadPersonalTransactions({ get: () => response }, controller.signal);
  controller.abort();
  const latest = await loadPersonalTransactions({ async get() { return { data: rows([25]) }; } });
  complete({ data: rows([70]) });
  await assert.rejects(old, { name: "AbortError" });
  assert.equal(latest.income[0].amount, 25);
});
