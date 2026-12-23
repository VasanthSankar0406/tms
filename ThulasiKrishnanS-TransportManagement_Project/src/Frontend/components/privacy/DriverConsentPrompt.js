import React, { useEffect, useState } from "react";
import axios from "axios";
import { ShieldCheck, Check, X, Loader2 } from "lucide-react";
import { API_URL } from "../../config";
import { NoticeBody } from "./PrivacyNotice";
import "../../styles/Privacy.css";

/**
 * Shown to a driver after login when they have not answered the current privacy notice
 * (DPDP: separate, clear consent notice explaining each purpose).
 */
const DriverConsentPrompt = () => {
  const [state, setState] = useState({ required: false, notice: null });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    axios
      .get(`${API_URL}/api/privacy/consent/me`)
      .then(({ data }) => setState({ required: data.required, notice: data.notice }))
      .catch(() => setState({ required: false, notice: null }));
  }, []);

  if (!state.required || !state.notice) return null;

  const answer = async (action) => {
    setBusy(action);
    setError("");
    try {
      await axios.post(`${API_URL}/api/privacy/consent/me`, { action });
      setState((s) => ({ ...s, required: false }));
    } catch (e) {
      setError(e.response?.data?.message || "Could not save your choice. Try again.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="pv-modal-overlay">
      <div className="pv-modal" role="dialog" aria-modal="true" aria-label="Privacy notice and consent">
        <div className="pv-modal-header">
          <h3><ShieldCheck size={18} /> Before you continue</h3>
        </div>
        <div className="pv-modal-body">
          <p className="pv-lead">
            Please read how the college uses your personal data, including the GPS location of your bus and photos you send
            with emergency alerts. You can change your choice later under <strong>My Data &amp; Privacy</strong>.
          </p>
          <NoticeBody notice={state.notice} />
          {error && <p className="pv-error">{error}</p>}
        </div>
        <div className="pv-modal-footer">
          <button type="button" className="pv-btn pv-btn-secondary" onClick={() => answer("decline")} disabled={!!busy}>
            {busy === "decline" ? <Loader2 size={14} className="spin-icon" /> : <X size={14} />} I do not agree
          </button>
          <button type="button" className="pv-btn pv-btn-primary" onClick={() => answer("accept")} disabled={!!busy}>
            {busy === "accept" ? <Loader2 size={14} className="spin-icon" /> : <Check size={14} />} I agree
          </button>
        </div>
      </div>
    </div>
  );
};

export default DriverConsentPrompt;
