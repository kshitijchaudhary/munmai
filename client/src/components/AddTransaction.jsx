import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useBeforeUnload, useBlocker, useSearchParams } from "react-router-dom";
import api from "../api/axios";
import DocumentUploadField from "./DocumentUploadField";
import {
  getLocalDateValue,
  getTransactionDateValidationError,
} from "../utils/transactionDateValidation";
import { submitTransactionRequest } from "../utils/transactionSubmission";

// Match the server's transaction money limit.
const MAX_TRANSACTION_AMOUNT = 100_000_000;

const expenseCategories = [
  "Rent",
  "Food",
  "Groceries",
  "Utilities",
  "Entertainment",
  "Transport",
  "Fuel",
  "Healthcare",
  "Shopping",
  "Phone & Internet",
  "Software & SaaS",
  "Office Supplies",
  "Equipment",
  "Education",
  "Marketing",
  "Travel",
  "Meals",
  "Insurance",
  "Bank Fees",
  "Taxes & Licenses",
  "Professional Services",
  "Contractors",
  "Home Office",
  "Client Gifts",
  "Other",
];

const incomeCategories = [
  "Salary",
  "Freelance",
  "Contract",
  "Marketplace",
  "Business",
  "Gift",
  "Investment",
  "Refund",
  "Other",
];

const expenseTypeOptions = [
  { value: "personal", label: "Personal" },
  { value: "business", label: "Business" },
  { value: "mixed", label: "Mixed use" },
];

const taxCategories = [
  "Advertising & Marketing",
  "Bank Fees & Interest",
  "Cell Phone & Internet",
  "Continuing Education",
  "Contractors",
  "Equipment & Assets",
  "Home Office",
  "Insurance",
  "Meals",
  "Office Supplies",
  "Professional Fees",
  "Rent & Workspace",
  "Software & SaaS",
  "Taxes & Licenses",
  "Travel",
  "Utilities",
  "Vehicle",
  "Other Deductible Expense",
];

const padNumber = (value) => String(value).padStart(2, "0");

const formatDateInput = (dateValue) => {
  const date = new Date(dateValue);

  return `${date.getFullYear()}-${padNumber(date.getMonth() + 1)}-${padNumber(
    date.getDate()
  )}`;
};

const getTodayString = () => getLocalDateValue();

const getYesterdayString = () => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return formatDateInput(yesterday);
};

const getMinAllowedDate = () => {
  const minDate = new Date();
  minDate.setFullYear(minDate.getFullYear() - 6);
  return formatDateInput(minDate);
};

const createDraft = (type, item) => ({
  amount: item?.amount || "",
  source: item?.source || "",
  recipient: item?.recipient || "",
  category: item?.category || (type === "income" ? "Salary" : "Other"),
  date: item?.date ? formatDateInput(item.date) : getTodayString(),
  notes: item?.notes || "",
  expenseType: item?.expenseType || "personal",
  deductible: Boolean(item?.deductible),
  deductiblePercent: !item ? "100" : item.deductible
    ? String(item.deductiblePercent || (item.expenseType === "mixed" ? 50 : 100))
    : "0",
  taxCategory: item?.taxCategory || "",
});

const Field = ({ label, name, error, as = "input", ...props }) => {
  const Control = as;
  const id = `transaction-${name}`;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label>
      <Control
        {...props}
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="block min-h-11 w-full min-w-0 rounded-xl border border-slate-500 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-400 dark:bg-slate-950 dark:text-slate-100"
      />
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-rose-800 dark:text-rose-300">{error}</p>}
    </div>
  );
};

const AddTransaction = ({ onTransactionAdded, editingTransaction, onClose, onStatusMessage }) => {
  const [searchParams] = useSearchParams();
  const isEditing = Boolean(editingTransaction);
  const [type, setType] = useState(() => editingTransaction?.transactionType ||
    (searchParams.get("type") === "income" ? "income" : "expense"));
  const [baseline, setBaseline] = useState(() => createDraft(type, editingTransaction));
  const [formData, setFormData] = useState(baseline);
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [openingCurrentReceipt, setOpeningCurrentReceipt] = useState(false);
  const [formStatus, setFormStatus] = useState(null);
  const [showDetails, setShowDetails] = useState(Boolean(
    baseline.notes || editingTransaction?.receiptUrl || baseline.deductible ||
    baseline.taxCategory || baseline.expenseType !== "personal"
  ));
  const dialogRef = useRef(null);
  const saving = useRef(false);
  const minAllowedDate = getMinAllowedDate();
  const hasExistingReceipt = type === "expense" && Boolean(editingTransaction?.receiptUrl);
  const dirty = Boolean(file) || Object.keys(baseline).some(
    key => String(formData[key]) !== String(baseline[key])
  );

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    dialog.showModal();
    dialog.querySelector("[name=amount]").focus();
    return () => {
      dialog.close();
      document.documentElement.style.overflow = previousOverflow;
      // Wait for React to insert refreshed rows before looking for the opener.
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        const target = document.getElementById(opener.id) || document.getElementById("add-transaction-button");
        target?.focus();
      });
    };
  }, []);

  const blocker = useBlocker(dirty || submitting);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (!saving.current && window.confirm("Discard unsaved transaction changes and leave?")) {
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker]);

  useBeforeUnload(event => {
    if (dirty || saving.current) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  const requestClose = () => {
    if (saving.current) return;
    if (!dirty || window.confirm("Discard unsaved transaction changes?")) onClose();
  };

  const switchType = (nextType) => {
    if (saving.current || isEditing || nextType === type) return;
    if (dirty && !window.confirm(`Discard this draft${file ? " and its attachment" : ""} and switch to ${nextType}?`)) return;
    const next = createDraft(nextType);
    setType(nextType);
    setBaseline(next);
    setFormData(next);
    setShowDetails(false);
    setFormStatus(null);
    setFile(null);
  };

  const showError = (field, message) => {
    if (["taxCategory", "deductiblePercent"].includes(field)) setShowDetails(true);
    setFormStatus({ field, message });
  };

  useLayoutEffect(() => {
    if (submitting) {
      dialogRef.current.focus({ preventScroll: true });
      return;
    }
    if (!formStatus) return;
    const target = formStatus.field
      ? dialogRef.current.querySelector(`[name="${formStatus.field}"]`)
      : dialogRef.current.querySelector("[role=alert]");
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
  }, [formStatus, submitting]);

  const validateDate = (selectedDate) => {
    const dateError = getTransactionDateValidationError(selectedDate);
    if (dateError) return dateError;
    if (selectedDate < minAllowedDate) {
      return "You can keep records up to 6 years in the past.";
    }
    return "";
  };

  const handleChange = (e) => {
    const { name, value, type: inputType, checked } = e.target;

    if (formStatus && (!formStatus.field || formStatus.field === name)) {
      setFormStatus(null);
    }

    setFormData((prev) => ({
      ...prev,
      [name]: inputType === "checkbox" ? checked : value,
    }));
  };

  const handleExpenseTypeChange = (nextExpenseType) => {
    setFormStatus(null);
    setFormData((prev) => {
      if (nextExpenseType === "personal") {
        return {
          ...prev,
          expenseType: nextExpenseType,
          deductible: false,
          deductiblePercent: "100",
          taxCategory: "",
        };
      }

      return {
        ...prev,
        expenseType: nextExpenseType,
        deductiblePercent:
          prev.deductiblePercent ||
          (nextExpenseType === "mixed" ? "50" : "100"),
      };
    });
  };

  const handleDeductibleToggle = (checked) => {
    setFormStatus(null);
    setFormData((prev) => ({
      ...prev,
      deductible: checked,
      deductiblePercent: checked
        ? prev.deductiblePercent || (prev.expenseType === "mixed" ? "50" : "100")
        : "0",
      taxCategory: checked ? prev.taxCategory : "",
    }));
  };

  const setQuickDate = (value) => {
    setFormStatus(null);
    setFormData((prev) => ({
      ...prev,
      date: value,
    }));
  };

  const handleViewCurrentReceipt = async () => {
    if (!editingTransaction?._id || openingCurrentReceipt) {
      return;
    }

    try {
      setOpeningCurrentReceipt(true);
      const response = await api.get(`/receipts/${editingTransaction._id}`, {
        responseType: "blob",
      });
      if (!dialogRef.current?.open || saving.current) return;
      const blobUrl = window.URL.createObjectURL(response.data);
      const receiptWindow = window.open(blobUrl, "_blank", "noopener,noreferrer");
      if (receiptWindow && typeof receiptWindow.addEventListener === "function") {
        try {
          receiptWindow.addEventListener(
            "load",
            () => window.URL.revokeObjectURL(blobUrl),
            { once: true }
          );
        } catch {
          window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 60_000);
        }
      } else {
        window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 60_000);
      }
    } catch (error) {
      if (!dialogRef.current?.open || saving.current) return;
      const message =
        error?.response?.data?.message || "Failed to open receipt.";
      showError(null, message);
    } finally {
      setOpeningCurrentReceipt(false);
    }
  };

  const buildExpenseFormData = () => {
    const data = new FormData();
    const trimmedRecipient = formData.recipient.trim();

    data.append("amount", formData.amount);
    data.append("recipient", trimmedRecipient);
    data.append("category", formData.category);
    data.append("notes", formData.notes);
    data.append("date", formData.date);
    data.append("expenseType", formData.expenseType);
    data.append("deductible", String(formData.deductible));
    data.append(
      "deductiblePercent",
      formData.deductible
        ? formData.deductiblePercent ||
            (formData.expenseType === "mixed" ? "50" : "100")
        : "0"
    );
    data.append(
      "taxCategory",
      formData.expenseType === "personal" ? "" : formData.taxCategory
    );

    if (file) {
      data.append("receipt", file);
    }

    return data;
  };

  const nameField = type === "income" ? "source" : "recipient";
  const nameLabel = type === "income" ? "Source" : "Vendor / Payee";
  const detectedReceiptType =
    file?.type === "application/pdf" || file?.name?.toLowerCase().endsWith(".pdf")
      ? "PDF"
      : file?.type?.startsWith("image/") || /\.(jpe?g|png)$/i.test(file?.name || "")
      ? "Image"
      : "";
  const saveLabel = submitting
    ? isEditing
      ? "Updating..."
      : "Saving..."
    : isEditing
    ? `Update ${type}`
    : `Save ${type}`;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving.current) return;
    const dateError = validateDate(formData.date);
    if (dateError) return showError("date", dateError);
    const amount = Number(formData.amount);
    if (!Number.isFinite(amount) || amount < 0.01 || amount > MAX_TRANSACTION_AMOUNT) {
      return showError("amount", "Enter an amount from $0.01 to $100,000,000.00.");
    }
    if (!/^(?:\d+|\d*\.\d{1,2})$/.test(formData.amount)) {
      return showError("amount", "Use a dollar amount with at most two decimal places.");
    }
    if (!formData[nameField].trim()) {
      return showError(nameField, type === "expense" ? "Enter a vendor or payee." : "Enter a source.");
    }
    if (!formData.category) return showError("category", "Choose a category.");
    if (type === "expense" && formData.deductible) {
      if (!formData.taxCategory) return showError("taxCategory", "Choose a tax category.");
      const percent = Number(formData.deductiblePercent);
      if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
        return showError("deductiblePercent", "Enter a whole percentage from 1 to 100.");
      }
    }

    saving.current = true;
    setSubmitting(true);
    setFormStatus(null);
    try {
      const payload = type === "expense" ? buildExpenseFormData() : {
        amount,
        source: formData.source,
        category: formData.category,
        notes: formData.notes,
        date: formData.date,
      };
      const submission = await submitTransactionRequest({
        apiClient: api,
        date: formData.date,
        payload,
        transactionId: isEditing ? editingTransaction._id : "",
        type,
      });
      if (!dialogRef.current?.open) return;
      if (!submission.submitted) {
        saving.current = false;
        setSubmitting(false);
        return showError("date", submission.message);
      }
    } catch (error) {
      if (!dialogRef.current?.open) return;
      saving.current = false;
      setSubmitting(false);
      return showError(null, error?.response?.data?.message || "Error saving transaction.");
    }

    // The write is acknowledged. Recovery from here must only repeat the reads.
    const refreshed = await onTransactionAdded().catch(() => false);
    if (!dialogRef.current?.open) return;
    if (refreshed) {
      const kind = type === "income" ? "Income" : "Expense";
      onStatusMessage?.("success", `${kind} ${isEditing ? "updated" : "saved"} successfully.`);
    } else {
      onStatusMessage?.("refreshError", "Transaction saved, but refresh failed. Try refreshing again.");
    }
    onClose();
  };

  const field = name => ({
    name,
    value: formData[name],
    onChange: handleChange,
    error: formStatus?.field === name ? formStatus.message : undefined,
  });
  const categories = type === "income" ? incomeCategories : expenseCategories;
  const quickDateClass = "min-h-11 rounded-xl border border-slate-500 px-3 text-sm font-semibold dark:border-slate-400";
  const title = isEditing ? `Edit ${type}` : "Add transaction";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="transaction-title"
      onCancel={event => { event.preventDefault(); requestClose(); }}
      onKeyDown={event => {
        // A repeated native dialog cancel can be non-cancelable during a save.
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (!event.repeat) requestClose();
          return;
        }
        if (event.key !== "Tab") return;
        const dialog = event.currentTarget;
        const first = dialog.querySelector("button");
        const last = dialog.querySelector("button[type=submit]");
        if (submitting || (event.shiftKey && event.target === first) ||
            (!event.shiftKey && event.target === last)) {
          event.preventDefault();
          (submitting || !event.shiftKey ? first : last).focus();
        }
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto overscroll-contain rounded-3xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-slate-100 sm:p-6 **:focus-visible:outline-2 **:focus-visible:outline-offset-2 **:focus-visible:outline-indigo-700 dark:**:focus-visible:outline-indigo-300"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="transaction-title" className="text-xl font-black">{title}</h2>
        <button type="button" aria-disabled={submitting} onClick={requestClose}
          className="min-h-11 rounded-xl px-2 text-sm font-bold aria-disabled:cursor-wait">
          Close
        </button>
      </div>
      <form
        onSubmit={handleSubmit}
        onInvalid={event => {
          event.preventDefault();
          const input = event.target;
          if (input === input.form.querySelector("input:invalid, select:invalid, textarea:invalid")) {
            showError(input.name, input.validationMessage);
          }
        }}
      >
        <fieldset disabled={submitting} className="min-w-0 space-y-4">
          {!isEditing && (
            <div role="group" aria-label="Transaction type" className="grid grid-cols-2 gap-2">
              {["expense", "income"].map(option => (
                <button key={option} type="button" aria-pressed={type === option}
                  onClick={() => switchType(option)}
                  className="min-h-11 rounded-xl border border-slate-500 text-sm font-bold capitalize aria-pressed:bg-slate-900 aria-pressed:text-white dark:border-slate-400 dark:aria-pressed:bg-slate-100 dark:aria-pressed:text-slate-950">
                  {option === "expense" ? "Expense" : "Income"}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field {...field("amount")} label="Amount" type="number" required min="0.01" max={MAX_TRANSACTION_AMOUNT} step="0.01" />
            <Field {...field(nameField)} label={nameLabel} type="text" required />
          </div>
          <Field {...field("category")} label="Category" as="select">
            {!categories.includes(baseline.category) && <option value={baseline.category}>{baseline.category}</option>}
            {categories.map(category => <option key={category}>{category}</option>)}
          </Field>
          <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Field {...field("date")} label="Date" type="date" required min={minAllowedDate} max={getTodayString()} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={quickDateClass} onClick={() => setQuickDate(getTodayString())}>Today</button>
              <button type="button" className={quickDateClass} onClick={() => setQuickDate(getYesterdayString())}>Yesterday</button>
            </div>
          </div>

          <button type="button" aria-expanded={showDetails} aria-controls="transaction-details"
            onClick={() => setShowDetails(current => !current)}
            className="min-h-11 rounded-lg text-sm font-bold text-indigo-700 dark:text-indigo-300">
            {showDetails ? "Hide details" : "More details"}
          </button>
          <fieldset id="transaction-details" hidden={!showDetails}
            className="min-w-0 space-y-4 border-t border-slate-200 pt-4 dark:border-slate-700">
            <Field {...field("notes")} label="Notes (optional)" as="textarea" rows={3} />
            {type === "expense" && (
              <>
                <Field {...field("expenseType")} label="Expense type" as="select"
                  onChange={event => handleExpenseTypeChange(event.target.value)}>
                  {expenseTypeOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </Field>
                <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
                  <input type="checkbox" className="size-5 shrink-0 border-slate-500 accent-indigo-700 dark:border-slate-400 dark:accent-indigo-300"
                    checked={formData.deductible} disabled={formData.expenseType === "personal"}
                    onChange={event => handleDeductibleToggle(event.target.checked)} />
                  Include in Tax Pack
                </label>
                {formData.deductible && (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field {...field("taxCategory")} label="Tax category" as="select">
                      <option value="">Select tax category</option>
                      {baseline.taxCategory && !taxCategories.includes(baseline.taxCategory) &&
                        <option value={baseline.taxCategory}>{baseline.taxCategory}</option>}
                      {taxCategories.map(category => <option key={category}>{category}</option>)}
                    </Field>
                    <Field {...field("deductiblePercent")} label="Deductible %" type="number" required min="1" max="100" step="1" />
                  </div>
                )}
                <div className="space-y-2 text-sm">
                  <DocumentUploadField
                    label="Receipt file"
                    helperText="Attach a receipt image or PDF if you have one."
                    supportedTypes={["JPG", "PNG", "PDF"]}
                    accept="image/*,.pdf"
                    selectedFile={file}
                    onFileChange={setFile}
                    detectedType={detectedReceiptType}
                    trustText="Receipt files are stored with this expense record."
                    compact
                  />
                  {hasExistingReceipt && !file && (
                    <>
                      <button type="button" onClick={handleViewCurrentReceipt} disabled={openingCurrentReceipt}
                        className="min-h-11 rounded-lg font-semibold underline">
                        {openingCurrentReceipt ? "Opening..." : "Open current receipt"}
                      </button>
                      <p>Choose a new file only to replace the current receipt.</p>
                    </>
                  )}
                  {!isEditing && formData.deductible && !file && (
                    <p>Add a receipt to make this expense export-ready for Tax Pack.</p>
                  )}
                </div>
              </>
            )}
          </fieldset>
          {formStatus && !formStatus.field && (
            <p role="alert" tabIndex={-1} className="wrap-anywhere text-sm font-semibold text-rose-800 dark:text-rose-300">
              {formStatus.message}
            </p>
          )}
          <button type="submit" disabled={submitting}
            className="min-h-11 w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-bold text-white hover:bg-blue-800 disabled:cursor-wait">
            <span aria-live="polite">{saveLabel}</span>
          </button>
        </fieldset>
      </form>
    </dialog>
  );
};

export default AddTransaction;
