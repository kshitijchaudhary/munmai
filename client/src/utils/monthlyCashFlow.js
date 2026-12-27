import { normalizeTransactionDateValue } from "./transactionDateValidation.js";

function readTransaction(item) {
  const amount = item?.amount;
  const calendarDate = normalizeTransactionDateValue(item?.date);
  if (!calendarDate || typeof item.date !== "string" ||
      !Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) / 100 !== amount) {
    throw new Error("Invalid transaction data");
  }
  // Date-only entries are serialized by MongoDB as UTC midnight. Keep their
  // calendar day for the period filter, list, search and edit form.
  if (item.date === calendarDate || /T00:00:00(?:\.0+)?Z$/.test(item.date)) {
    return { ...item, date: calendarDate + "T00:00:00" };
  }
  return item;
}

export async function loadPersonalTransactions(api, signal) {
  const [income, expenses] = await Promise.all([
    api.get("/income", { signal }),
    api.get("/expenses", { signal }),
  ]);
  signal?.throwIfAborted();
  if (!Array.isArray(income.data) || !Array.isArray(expenses.data)) {
    throw new Error("Incomplete transaction data");
  }
  return { income: income.data.map(readTransaction), expenses: expenses.data.map(readTransaction) };
}

export function summarizeMonth(income, expenses, month, year) {
  const inPeriod = (item) => {
    const date = new Date(item.date);
    return date.getMonth() === month && date.getFullYear() === year;
  };
  const periodIncome = income.filter(inPeriod);
  const periodExpenses = expenses.filter(inPeriod);
  const totalCents = (items) => items.reduce((sum, item) => sum + Math.round(item.amount * 100), 0);
  const incomeCents = totalCents(periodIncome);
  const expenseCents = totalCents(periodExpenses);
  const incomeTotal = incomeCents / 100;
  const expenseTotal = expenseCents / 100;
  const net = (incomeCents - expenseCents) / 100;
  const hasData = periodIncome.length + periodExpenses.length > 0;
  const flow = !hasData ? "empty" : net > 0 ? "positive" : net < 0 ? "negative" : "even";

  return {
    periodIncome,
    periodExpenses,
    incomeTotal,
    expenseTotal,
    net,
    hasData,
    flow,
    maxFlowAmount: Math.max(incomeTotal, expenseTotal),
    periodLabel: new Date(year, month, 1).toLocaleString("default", {
      month: "long", year: "numeric",
    }),
  };
}

export function getFlowBarPercent(value, maxValue) {
  return value > 0 && maxValue > 0 ? Math.min(100, (value / maxValue) * 100) : 0;
}

export const formatCurrency = (value) =>
  new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
  }).format(Number(value || 0));
