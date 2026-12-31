import { useState } from "react";

const AuthField = ({ id, label, hint, errorId, onChange, ...props }) => {
  const [error, setError] = useState("");
  const description = [hint && `${id}-hint`, error && `${id}-error`, errorId].filter(Boolean).join(" ");

  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-slate-700">
        {label}
      </label>
      <input
        {...props}
        id={id}
        required
        className="w-full rounded-lg border border-slate-500 p-3 dark:border-slate-400"
        aria-invalid={error || errorId ? true : undefined}
        aria-describedby={description || undefined}
        onInvalid={event => {
          // Keep native constraints and localized messages, with one inline presentation.
          event.preventDefault();
          const input = event.currentTarget;
          setError(input.validationMessage);
          if (input === input.form?.querySelector("input:invalid")) input.focus();
        }}
        onChange={event => {
          if (error) setError(event.currentTarget.validationMessage);
          onChange(event);
        }}
      />
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-slate-600">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
};

export default AuthField;
