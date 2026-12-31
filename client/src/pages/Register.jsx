import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import api from "../api/axios";
import AuthField from "../components/AuthField";
import LegalFooter from "../components/LegalFooter";
import { trackError, trackEvent } from "../utils/telemetry";

const Register = () => {
  const navigate = useNavigate();
  const [statusMessage, setStatusMessage] = useState(null);
  const [loading, setLoading] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  const handleChange = (field, value) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatusMessage(null);
    setLoading(true);

    try {
      const { data } = await api.post("/auth/register", formData);

      trackEvent("register_success");

      setStatusMessage({
        type: "success",
        text:
          data.message || "Check your email to verify your account.",
      });

      setTimeout(() => {
        navigate("/login?registered=success", {
          state: {
            flashMessage:
              data.message || "Check your email to verify your account.",
            flashType: "success",
          },
        });
      }, 2500);
    } catch (err) {
      const responseMessage =
        err.response?.data?.message || "Registration failed";
      const hint = err.response?.data?.hint;
      const details = err.response?.data?.details;
      const message = [responseMessage, hint, details]
        .filter(Boolean)
        .join(" ");

      trackError("register_failed", message, {
        status: err.response?.status || 500,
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
    <div className="min-h-screen bg-slate-100 flex items-center justify-center px-4">
      <form
        onSubmit={handleSubmit}
        className="p-6 sm:p-8 bg-white rounded-2xl shadow-xl w-full min-w-0 max-w-md wrap-anywhere **:focus-visible:outline-2 **:focus-visible:outline-offset-2 **:focus-visible:outline-blue-700 dark:**:focus-visible:outline-blue-300"
      >
        <h2 className="text-2xl font-bold mb-2 text-blue-700 dark:text-blue-300">Create Account</h2>
        <p className="text-slate-600 mb-5">Start using Munmai</p>

        {statusMessage && (
          <div
            role={statusMessage.type === "error" ? "alert" : "status"}
            className={`mb-4 p-3 rounded-lg text-sm font-medium border ${
              statusMessage.type === "success"
                ? "bg-green-50 text-green-700 border-green-200 dark:bg-green-950 dark:text-green-200 dark:border-green-800"
                : "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-200 dark:border-red-800"
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        <AuthField
          id="register-name"
          label="Full Name"
          name="name"
          type="text"
          autoComplete="name"
          value={formData.name}
          onChange={(e) => handleChange("name", e.target.value)}
          disabled={loading}
        />

        <AuthField
          id="register-username"
          label="Username"
          name="username"
          type="text"
          autoComplete="username"
          minLength="3"
          pattern="[A-Za-z0-9_]+"
          autoCapitalize="none"
          hint="Use letters, numbers, and underscores only."
          value={formData.username}
          onChange={(e) => handleChange("username", e.target.value)}
          disabled={loading}
        />

        <AuthField
          id="register-email"
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          value={formData.email}
          onChange={(e) => handleChange("email", e.target.value)}
          disabled={loading}
        />

        <AuthField
          id="register-password"
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={formData.password}
          onChange={(e) => handleChange("password", e.target.value)}
          disabled={loading}
        />

        <AuthField
          id="register-confirmPassword"
          label="Confirm Password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={formData.confirmPassword}
          onChange={(e) => handleChange("confirmPassword", e.target.value)}
          disabled={loading}
        />

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-blue-700 text-white p-3 rounded-lg hover:bg-blue-800 font-semibold disabled:bg-slate-600 disabled:cursor-not-allowed"
        >
          {loading ? "Creating account..." : "Register"}
        </button>

        <p className="mt-4 text-sm text-slate-600 text-center">
          Already have an account?{" "}
          <Link to="/login" className="text-blue-700 dark:text-blue-300 font-semibold hover:underline">
            Login
          </Link>
        </p>

        <LegalFooter />
      </form>
    </div>
  );
};

export default Register;
