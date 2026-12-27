import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/axios";
import { getBudgetSummary } from "../api/budget";
import { getLiabilitySummary } from "../api/liabilities";
import { IncomeExpenseComparison, NetFlowCard } from "../components/CashFlowCards";
import { formatCurrency, getFlowBarPercent, loadPersonalTransactions, summarizeMonth } from "../utils/monthlyCashFlow";
import Sidebar from "../components/Sidebar";

const CURRENT_MONTH = new Date().getMonth();
const CURRENT_YEAR = new Date().getFullYear();

const MONTH_OPTIONS = [
  { value: 0, label: "January" },
  { value: 1, label: "February" },
  { value: 2, label: "March" },
  { value: 3, label: "April" },
  { value: 4, label: "May" },
  { value: 5, label: "June" },
  { value: 6, label: "July" },
  { value: 7, label: "August" },
  { value: 8, label: "September" },
  { value: 9, label: "October" },
  { value: 10, label: "November" },
  { value: 11, label: "December" },
];

const budgetStatusLabels = {
  no_budget: "No budget",
  safe: "Safe",
  warning: "Warning",
  over: "Over budget",
};

const importSourceOptions = [
  { key: "manual", label: "Manual" },
  { key: "csv", label: "CSV" },
  { key: "pdf", label: "PDF" },
];

const normalizeTransaction = (item, type) => ({
  ...item,
  transactionType: type,
  isIncome: type === "income",
  title:
    type === "income"
      ? item.source || item.category || "Income"
      : item.recipient || item.category || "Expense",
  subLabel: item.category || (type === "income" ? "Income" : "Expense"),
});

const getItemDate = (item) => {
  const date = new Date(item.date);
  return Number.isNaN(date.getTime()) ? null : date;
};

const getStatusTone = (status) => {
  if (status === "safe") return "bg-emerald-50 text-emerald-900";
  if (status === "warning") return "bg-amber-50 text-amber-900";
  if (status === "over") return "bg-rose-50 text-rose-900";
  return "bg-slate-100 text-slate-600";
};

const createEmptyImportSourceSummary = () => ({
  income: {
    manual: 0,
    csv: 0,
    pdf: 0,
  },
  expenses: {
    manual: 0,
    csv: 0,
    pdf: 0,
  },
  totals: {
    manual: 0,
    csv: 0,
    pdf: 0,
  },
});

const getImportSourceBucket = (item) => {
  const source = String(item?.importSource || "").trim().toLowerCase();
  return source === "csv" || source === "pdf" ? source : "manual";
};

const buildImportSourceSummary = ({ incomeItems, expenseItems }) => {
  const importSourceSummary = createEmptyImportSourceSummary();

  incomeItems.forEach((item) => {
    const source = getImportSourceBucket(item);
    importSourceSummary.income[source] += 1;
    importSourceSummary.totals[source] += 1;
  });

  expenseItems.forEach((item) => {
    const source = getImportSourceBucket(item);
    importSourceSummary.expenses[source] += 1;
    importSourceSummary.totals[source] += 1;
  });

  return importSourceSummary;
};

const MonthlySummary = () => {
  const [income, setIncome] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [budgetSummary, setBudgetSummary] = useState(null);
  const [debtSummary, setDebtSummary] = useState(null);
  const [selectedMonth, setSelectedMonth] = useState(CURRENT_MONTH);
  const [selectedYear, setSelectedYear] = useState(CURRENT_YEAR);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    return Array.from({ length: 8 }, (_, index) => current - index);
  }, []);

  const pending = useRef(null);
  const fetchSummaryData = useCallback(async () => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    try {
      setLoading(true);
      setError("");

      const [transactions, budgetResult, debtResult] = await Promise.allSettled([
        loadPersonalTransactions(api, request.signal),
        getBudgetSummary(),
        getLiabilitySummary(),
      ]);

      if (request.signal.aborted) return;
      if (transactions.status === "rejected") {
        setError("Failed to load monthly transaction data. Refresh to try again.");
        return;
      }
      setIncome(transactions.value.income);
      setExpenses(transactions.value.expenses);
      setBudgetSummary(
        budgetResult.status === "fulfilled" ? budgetResult.value : null
      );
      setDebtSummary(debtResult.status === "fulfilled" ? debtResult.value : null);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSummaryData();
    return () => pending.current?.abort();
  }, [fetchSummaryData]);

  const summary = useMemo(() => {
    const normalizedIncome = income.map((item) => normalizeTransaction(item, "income"));
    const normalizedExpenses = expenses.map((item) =>
      normalizeTransaction(item, "expense")
    );

    const cashFlow = summarizeMonth(normalizedIncome, normalizedExpenses, selectedMonth, selectedYear);
    const { periodIncome, periodExpenses } = cashFlow;

    const categoryTotals = periodExpenses.reduce((accumulator, expense) => {
      const category = expense.category || "Other";
      accumulator[category] =
        (accumulator[category] || 0) + Number(expense.amount || 0);
      return accumulator;
    }, {});

    const topCategories = Object.entries(categoryTotals)
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    const recentTransactions = [...periodIncome, ...periodExpenses]
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .slice(0, 8);
    const importSourceSummary = buildImportSourceSummary({
      incomeItems: periodIncome,
      expenseItems: periodExpenses,
    });
    const maxCategoryAmount = Math.max(
      ...topCategories.map((category) => Number(category.amount || 0)),
      0
    );
    const insights = [];

    if (cashFlow.net < 0) {
      insights.push("Your expenses are higher than income for this month.");
    }

    const currentMonth = selectedMonth === CURRENT_MONTH && selectedYear === CURRENT_YEAR;
    if (currentMonth && ["warning", "over"].includes(budgetSummary?.status)) {
      insights.push(
        "Monthly Control shows you are close to or over your spending limit."
      );
    }

    if (currentMonth && Number(debtSummary?.monthlyDebtPressure || 0) > 0) {
      insights.push("Debt payments are adding pressure this month.");
    }

    return {
      ...cashFlow,
      maxCategoryAmount,
      insights,
      topCategories,
      recentTransactions,
      importSourceSummary,
    };
  }, [budgetSummary?.status, debtSummary?.monthlyDebtPressure, income, expenses, selectedMonth, selectedYear]);

  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      <Sidebar />
      <main className="mx-auto w-full max-w-7xl px-4 py-8 md:px-6 md:py-10 lg:ml-72 lg:w-auto">
        <header className="mb-8">
          <p className="mb-2 text-sm font-semibold text-indigo-600">Reports</p>
          <h1 className="text-3xl font-black text-slate-900 md:text-4xl">
            Monthly Summary
          </h1>
          <p className="mt-2 max-w-3xl text-slate-600">
            Review monthly income, expenses, net cash flow, budget pace, and debt
            pressure.
          </p>
        </header>

        {error && (
          <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900">
            {error}
          </div>
        )}

        <section className="mb-8 rounded-3xl border border-slate-100 bg-white p-5 shadow-sm md:p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="mb-2 text-xs font-black uppercase tracking-widest text-slate-600">
                Active Period
              </p>
              <h2 className="text-2xl font-black text-slate-900">
                {summary.periodLabel}
              </h2>
              <p className="text-sm text-slate-600">
                Select a month to review personal money movement.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <select
                value={selectedMonth}
                onChange={(event) => setSelectedMonth(Number(event.target.value))}
                className="rounded-xl border border-slate-500 dark:border-slate-400 px-3 py-2 text-sm font-semibold text-slate-700"
              >
                {MONTH_OPTIONS.map((month) => (
                  <option key={month.value} value={month.value}>
                    {month.label}
                  </option>
                ))}
              </select>

              <select
                value={selectedYear}
                onChange={(event) => setSelectedYear(Number(event.target.value))}
                className="rounded-xl border border-slate-500 dark:border-slate-400 px-3 py-2 text-sm font-semibold text-slate-700"
              >
                {yearOptions.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={loading}
                onClick={fetchSummaryData}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 dark:bg-slate-200 dark:text-slate-950 dark:hover:bg-white"
              >
                Refresh
              </button>
            </div>
          </div>
        </section>

        {loading ? (
          <div className="rounded-3xl border border-slate-100 bg-white px-6 py-16 text-center font-semibold text-slate-600 shadow-sm">
            Loading monthly summary...
          </div>
        ) : error ? null : (
          <>
            <section className="mb-8 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-5">
              <SummaryCard label="Income" value={summary.hasData ? formatCurrency(summary.incomeTotal) : "—"} tone="text-emerald-900" />
              <SummaryCard label="Expenses" value={summary.hasData ? formatCurrency(summary.expenseTotal) : "—"} tone="text-rose-900" />
              <SummaryCard
                label="Net cash flow"
                value={summary.hasData ? formatCurrency(summary.net) : "—"}
                tone={summary.net < 0 ? "text-rose-900" : "text-slate-900"}
              />
              <SummaryCard
                label="Current monthly control"
                value={budgetStatusLabels[budgetSummary?.status] || "Unavailable"}
                badgeTone={getStatusTone(budgetSummary?.status)}
              />
              <SummaryCard
                label="Current debt pressure"
                value={debtSummary?.monthlyDebtPressure == null ? "Unavailable" : formatCurrency(debtSummary.monthlyDebtPressure)}
                tone="text-slate-900"
              />
            </section>

            <section className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <IncomeExpenseComparison summary={summary} />
              <NetFlowCard summary={summary} />
            </section>

            <ImportSourceBreakdown summary={summary.importSourceSummary} />

            {summary.insights.length > 0 && (
              <section className="mb-8 rounded-3xl border border-amber-100 bg-amber-50 p-5 shadow-sm md:p-6">
                <p className="mb-3 text-xs font-black uppercase tracking-widest text-amber-900">
                  Monthly Signals
                </p>
                <div className="space-y-2">
                  {summary.insights.map((insight) => (
                    <p key={insight} className="text-sm font-semibold text-amber-900">
                      {insight}
                    </p>
                  ))}
                </div>
              </section>
            )}

            {!summary.hasData ? (
              <section className="rounded-3xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
                <h2 className="text-xl font-black text-slate-900">
                  No transactions for this month.
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Add income or expenses to see a monthly report for this period.
                </p>
                <Link
                  to="/money/transactions#add-transaction"
                  className="mt-5 inline-flex items-center justify-center rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 dark:bg-slate-200 dark:text-slate-950 dark:hover:bg-white"
                >
                  Add Transaction
                </Link>
              </section>
            ) : (
              <section className="grid grid-cols-1 gap-8 lg:grid-cols-12">
                <CategoryBreakdown summary={summary} />

                <div className="overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm lg:col-span-7">
                  <div className="border-b border-slate-100 px-5 py-4 md:px-6">
                    <h2 className="text-xl font-black text-slate-900">
                      Recent Transactions
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Latest entries for {summary.periodLabel}.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {summary.recentTransactions.length === 0 ? (
                      <div className="px-6 py-10 text-center text-slate-600">
                        No recent transactions for this month.
                      </div>
                    ) : (
                      summary.recentTransactions.map((transaction) => (
                        <TransactionRow
                          key={`${transaction.transactionType}-${transaction._id}`}
                          transaction={transaction}
                        />
                      ))
                    )}
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};

const ImportSourceBreakdown = ({ summary }) => {
  const importSourceSummary = summary || createEmptyImportSourceSummary();
  const totalTransactions = importSourceOptions.reduce(
    (sum, source) => sum + Number(importSourceSummary.totals?.[source.key] || 0),
    0
  );

  return (
    <section className="mb-8 rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:p-6">
      <div className="mb-5">
        <p className="mb-2 text-xs font-black uppercase tracking-widest text-slate-600">
          Data Source
        </p>
        <h2 className="text-xl font-black text-slate-900 dark:text-slate-100">
          Import Source
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Transaction counts by manual entry, CSV import, and PDF import for this month.
        </p>
      </div>

      {totalTransactions === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-sm font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
          No source data for this period.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {importSourceOptions.map((source) => (
            <div
              key={source.key}
              className="rounded-2xl border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-black text-slate-900 dark:text-slate-100">
                  {source.label}
                </p>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-slate-600 shadow-sm dark:bg-slate-900 dark:text-slate-300">
                  {importSourceSummary.totals?.[source.key] || 0}
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-slate-600">
                    Income
                  </p>
                  <p className="mt-1 font-black text-emerald-900">
                    {importSourceSummary.income?.[source.key] || 0}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-slate-600">
                    Expenses
                  </p>
                  <p className="mt-1 font-black text-rose-900">
                    {importSourceSummary.expenses?.[source.key] || 0}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

const CategoryBreakdown = ({ summary }) => (
  <div className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm md:p-6 lg:col-span-5">
    <h2 className="text-xl font-black text-slate-900">Category Breakdown</h2>
    <p className="mt-1 text-sm text-slate-600">
      Top expense categories in {summary.periodLabel}.
    </p>

    <div className="mt-5 space-y-4">
      {summary.topCategories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
          No expense categories yet for this month.
        </div>
      ) : (
        summary.topCategories.map((category) => (
          <div key={category.category}>
            <div className="mb-2 flex items-center justify-between gap-3 text-sm">
              <span className="truncate font-bold text-slate-800">
                {category.category}
              </span>
              <span className="shrink-0 font-black text-rose-900">
                {formatCurrency(category.amount)}
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-rose-600"
                style={{
                  width: `${getFlowBarPercent(
                    category.amount,
                    summary.maxCategoryAmount
                  )}%`,
                }}
              />
            </div>
          </div>
        ))
      )}
    </div>
  </div>
);

const SummaryCard = ({ label, value, tone = "text-slate-900", badgeTone }) => (
  <div className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm md:p-6">
    <p className="mb-2 text-xs font-black uppercase tracking-widest text-slate-600">
      {label}
    </p>
    {badgeTone ? (
      <span
        className={`inline-flex rounded-full px-3 py-1 text-xs font-black uppercase tracking-widest ${badgeTone}`}
      >
        {value}
      </span>
    ) : (
      <p className={`break-words text-2xl font-black ${tone}`}>{value}</p>
    )}
  </div>
);

const TransactionRow = ({ transaction }) => {
  const date = getItemDate(transaction);

  return (
    <div className="px-5 py-4 md:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="truncate font-bold text-slate-900">
            {transaction.title}
          </p>
          <p className="text-xs font-black uppercase tracking-widest text-slate-600">
            {transaction.subLabel} | {date ? date.toLocaleDateString() : "No date"}
          </p>
        </div>
        <p
          className={`text-lg font-black ${
            transaction.isIncome ? "text-emerald-900" : "text-rose-900"
          }`}
        >
          {transaction.isIncome ? "+" : "-"}
          {formatCurrency(transaction.amount)}
        </p>
      </div>
    </div>
  );
};

export default MonthlySummary;
