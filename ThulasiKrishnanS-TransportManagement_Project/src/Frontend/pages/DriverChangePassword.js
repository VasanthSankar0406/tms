import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { API_URL } from "../config";
import { saveSession } from "../auth";
import "../styles/Login.css";

// Each driver has their own password (security finding F3). After signing in with the temporary
// password from the transport office, the driver must choose their own before using the app.
const MIN_LENGTH = 10;

const DriverChangePassword = () => {
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (newPassword.length < MIN_LENGTH) {
      setError(`The new password must have at least ${MIN_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The two new passwords are not the same.");
      return;
    }
    setSaving(true);
    try {
      const { data } = await axios.post(`${API_URL}/api/auth/change-password`, {
        current_password: currentPassword,
        new_password: newPassword
      });
      saveSession({ token: data.token, expiresAt: data.expiresAt, role: "driver" });
      navigate("/driver-dashboard", { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || "Could not change the password. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-shell">
        <main className="login-main">
          <section className="login-card">
            <div className="login-card-header">
              <h2>Choose your own password</h2>
              <p>
                Enter the temporary password from the transport office, then your new password
                (at least {MIN_LENGTH} characters, not containing your staff code).
              </p>
            </div>
            <form onSubmit={handleSubmit} className="login-form">
              <label htmlFor="current-password">Temporary (current) password</label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
              <label htmlFor="new-password">New password</label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <label htmlFor="confirm-password">New password again</label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
              {error && <p className="error-message" role="alert">{error}</p>}
              <button type="submit" className="login-button" disabled={saving}>
                {saving ? "Saving..." : "Save new password"}
              </button>
            </form>
          </section>
        </main>
      </div>
    </div>
  );
};

export default DriverChangePassword;
