import { formatCurrency, getFlowBarPercent } from "../utils/monthlyCashFlow";

export function TransactionSummary({ stats, loadState, onRetry }) {
  if (loadState === "loading") {
    return (
      <div role="status" className="mb-8 rounded-3xl border border-slate-100 bg-white p-6 text-center font-medium text-slate-500 shadow-sm">
        Loading totals for {stats.periodLabel}…
      </div>
    );
  }
  if (loadState === "error") {
    return (
      <div role="alert" className="mb-8 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
        Could not load income and expenses.
        <button type="button" className="ml-2 font-bold underline" onClick={onRetry}>Try again</button>
      </div>
    );
  }
  if (!stats.hasData) {
    return (
      <div className="mb-8 rounded-3xl border border-dashed border-slate-200 bg-white p-6 text-center text-slate-600">
        No income or expenses recorded for {stats.periodLabel}.
      </div>
    );
  }
  return (
    <section className="mb-8">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <SummaryCard label={`${stats.periodLabel} Income`} value={stats.incomeTotal} tone="text-emerald-600" />
        <SummaryCard label={`${stats.periodLabel} Expenses`} value={stats.expenseTotal} tone="text-rose-600" />
        <SummaryCard label={`${stats.periodLabel} Net cash flow`} value={stats.net} tone={stats.net < 0 ? "text-rose-600" : "text-slate-900"} />
      </div>
      <p className="mt-3 text-sm text-slate-600">
        Net cash flow is personal income minus personal expenses for the selected month.
        It excludes opening balances, shared expenses and settlements. Search and type filters only change the list.
      </p>
    </section>
  );
}

const SummaryCard = ({ label, value, tone }) => (
  <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-sm">
    <p className="mb-2 text-xs font-bold uppercase tracking-widest text-slate-400">
      {label}
    </p>
    <p className={`break-words text-2xl font-black sm:text-3xl ${tone}`}>{formatCurrency(value)}</p>
  </div>
);

export const IncomeExpenseComparison = ({ summary }) => (
  <div className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm md:p-6 lg:col-span-7">
    <div className="mb-6">
      <h2 className="text-xl font-black text-slate-900">
        Income vs Expenses
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Personal income and expenses for {summary.periodLabel}.
      </p>
    </div>

    <div className="space-y-5">
      <FlowBar
        label="Income"
        amount={summary.hasData ? summary.incomeTotal : null}
        tone="bg-emerald-500"
        percent={getFlowBarPercent(summary.incomeTotal, summary.maxFlowAmount)}
      />
      <FlowBar
        label="Expenses"
        amount={summary.hasData ? summary.expenseTotal : null}
        tone="bg-rose-500"
        percent={getFlowBarPercent(summary.expenseTotal, summary.maxFlowAmount)}
      />
    </div>
  </div>
);

const FlowBar = ({ label, amount, percent, tone }) => (
  <div>
    <div className="mb-2 flex items-center justify-between gap-3 text-sm">
      <span className="font-bold text-slate-700">{label}</span>
      <span className="font-black text-slate-900">{amount === null ? "—" : formatCurrency(amount)}</span>
    </div>
    <div className="h-4 overflow-hidden rounded-full bg-slate-100">
      <div
        className={`h-full rounded-full ${tone}`}
        style={{ width: `${percent}%` }}
      />
    </div>
  </div>
);

const flowMessages = {
  empty: "No income or expenses recorded for this month.",
  even: "Income and expenses were equal this month.",
  positive: "Income exceeded expenses this month.",
  negative: "Expenses exceeded income this month.",
};

export const NetFlowCard = ({ summary }) => {
  const tone = summary.flow === "positive"
    ? "border-emerald-100 bg-emerald-50 text-emerald-800"
    : summary.flow === "negative"
      ? "border-rose-100 bg-rose-50 text-rose-800"
      : "border-slate-200 bg-white text-slate-700";

  return (
    <div className={`rounded-3xl border p-5 shadow-sm md:p-6 lg:col-span-5 ${tone}`}>
      <h2 className="text-xl font-black">Net cash flow</h2>
      <p className="mt-4 break-words text-3xl font-black">
        {summary.hasData ? formatCurrency(summary.net) : "—"}
      </p>
      <p className="mt-4 text-sm font-semibold">{flowMessages[summary.flow]}</p>
    </div>
  );
};
