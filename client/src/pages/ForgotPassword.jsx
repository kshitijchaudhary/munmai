import { useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/axios";
import AuthField from "../components/AuthField";
import LegalFooter from "../components/LegalFooter";
import { trackError, trackEvent } from "../utils/telemetry";

const ForgotPassword = () => {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setStatusMessage(null);

    try {
      setLoading(true);
      const { data } = await api.post("/auth/forgot-password", {
        email: email.trim(),
      });

      trackEvent("forgot_password_requested");
      setStatusMessage({
        type: "success",
        text:
          data.message ||
          "If an account exists, a password reset email has been sent.",
      });
    } catch (error) {
      const message =
        error.response?.data?.message || "Password reset could not be requested.";

      trackError("forgot_password_failed", message, {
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
          Forgot Password
        </h2>
        <p className="mb-5 text-slate-600">
          Enter your email and we will send a password reset link if an account
          exists.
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

        <AuthField
          id="forgot-email"
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={loading}
        />

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-lg bg-blue-700 p-3 font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-600"
        >
          {loading ? "Sending..." : "Send reset link"}
        </button>

        <p className="mt-4 text-center text-sm text-slate-600">
          Remembered your password?{" "}
          <Link to="/login" className="font-semibold text-blue-700 dark:text-blue-300 hover:underline">
            Back to login
          </Link>
        </p>

        <LegalFooter />
      </form>
    </div>
  );
};

export default ForgotPassword;
