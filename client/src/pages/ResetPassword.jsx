import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import api from "../api/axios";
import AuthField from "../components/AuthField";
import LegalFooter from "../components/LegalFooter";
import { trackError, trackEvent } from "../utils/telemetry";

const ResetPassword = () => {
  const { token } = useParams();
  const [formData, setFormData] = useState({
    password: "",
    confirmPassword: "",
  });
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [resetComplete, setResetComplete] = useState(false);

  const handleChange = (field, value) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setStatusMessage(null);

    try {
      setLoading(true);
      const { data } = await api.post(`/auth/reset-password/${token}`, formData);

      trackEvent("password_reset_success");
      setResetComplete(true);
      setFormData({ password: "", confirmPassword: "" });
      setStatusMessage({
        type: "success",
        text: data.message || "Password reset successful. You can now log in.",
      });
    } catch (error) {
      const message = error.response?.data?.message || "Password reset failed.";

      trackError("password_reset_failed", message, {
        status: error.response?.status || 500,
      });
      setStatusMessage({
        type: "error",
        text: message,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
      <form
        onSubmit={handleSubmit}
        className="w-full min-w-0 max-w-md rounded-2xl bg-white p-6 sm:p-8 shadow-xl wrap-anywhere **:focus-visible:outline-2 **:focus-visible:outline-offset-2 **:focus-visible:outline-blue-700 dark:**:focus-visible:outline-blue-300"
      >
        <h2 className="mb-2 text-2xl font-bold text-blue-700 dark:text-blue-300">
          Reset Password
        </h2>
        <p className="mb-5 text-slate-600">
          Choose a new password for your Munmai account.
        </p>

        {statusMessage && (
          <div
            role={statusMessage.type === "error" ? "alert" : "status"}
            className={`mb-4 rounded-lg border p-3 text-sm font-medium ${
              statusMessage.type === "success"
                ? "border-green-200 bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-200 dark:border-green-800"
                : "border-red-200 bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200 dark:border-red-800"
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        {!resetComplete && (
          <>
            <AuthField
              id="reset-password"
              label="New password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength="6"
              value={formData.password}
              onChange={(event) => handleChange("password", event.target.value)}
              disabled={loading}
            />

            <AuthField
              id="reset-confirmPassword"
              label="Confirm new password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength="6"
              value={formData.confirmPassword}
              onChange={(event) =>
                handleChange("confirmPassword", event.target.value)
              }
              disabled={loading}
            />

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-blue-700 p-3 font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-600"
            >
              {loading ? "Resetting..." : "Reset password"}
            </button>
          </>
        )}

        <p className="mt-4 text-center text-sm text-slate-600">
          <Link to="/login" className="font-semibold text-blue-700 dark:text-blue-300 hover:underline">
            Back to login
          </Link>
        </p>

        <LegalFooter />
      </form>
    </div>
  );
};

export default ResetPassword;
