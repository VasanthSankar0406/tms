import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { ArrowLeft, ShieldCheck, Download, Send, Loader2, Check, AlertCircle } from "lucide-react";
import { API_URL } from "../config";
import { NoticeBody, saveBlob } from "../components/privacy/PrivacyNotice";
import "../styles/Privacy.css";

export const REQUEST_TYPES = [
  { value: "access", label: "Get a copy of my data" },
  { value: "correction", label: "Correct my data" },
  { value: "update", label: "Update my details" },
  { value: "erasure", label: "Erase my data" },
  { value: "nomination", label: "Nominate someone" },
  { value: "withdraw_consent", label: "Withdraw consent" },
  { value: "grievance", label: "Complaint" }
];
export const requestLabel = (type) => REQUEST_TYPES.find((t) => t.value === type)?.label || type;
const fmt = (v) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");

const DriverPrivacy = () => {
  const navigate = useNavigate();
  const staffcode = localStorage.getItem("staffcode") || "";

  const [notice, setNotice] = useState(null);
  const [consent, setConsent] = useState(null);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ type: "", details: "", nominee: { name: "", relation: "", phone: "" } });

  const load = useCallback(async () => {
    try {
      const [consentRes, requestRes] = await Promise.all([
        axios.get(`${API_URL}/api/privacy/consent/me`),
        axios.get(`${API_URL}/api/privacy/requests`)
      ]);
      setNotice(consentRes.data.notice);
      setConsent(consentRes.data.consent);
      setRequests(requestRes.data.data || []);
    } catch (e) {
      setMessage({ type: "danger", text: e.response?.data?.message || "Could not load your privacy details." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const changeConsent = async (action) => {
    setBusy(action);
    try {
      const { data } = await axios.post(`${API_URL}/api/privacy/consent/me`, { action });
      setConsent(data.data);
      setMessage({ type: "success", text: data.message });
    } catch (e) {
      setMessage({ type: "danger", text: e.response?.data?.message || "Could not save your choice." });
    } finally {
      setBusy("");
    }
  };

  const download = async () => {
    setBusy("download");
    try {
      const res = await axios.get(`${API_URL}/api/privacy/export/driver/${encodeURIComponent(staffcode)}`, { responseType: "blob" });
      saveBlob(res.data, `my-data-${staffcode}.json`);
    } catch (e) {
      setMessage({ type: "danger", text: "Could not download your data." });
    } finally {
      setBusy("");
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy("submit");
    setMessage(null);
    try {
      const { data } = await axios.post(`${API_URL}/api/privacy/requests`, form);
      setRequests((prev) => [data.data, ...prev]);
      setForm({ type: "", details: "", nominee: { name: "", relation: "", phone: "" } });
      setMessage({ type: "success", text: data.message });
    } catch (err) {
      setMessage({ type: "danger", text: err.response?.data?.message || "Could not send the request." });
    } finally {
      setBusy("");
    }
  };

  const status = consent?.status;

  return (
    <div className="pv-driver-page">
      <div className="driver-dashboard-content-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <button type="button" className="back-btn" onClick={() => navigate("/driver-dashboard")} aria-label="Back">
            <ArrowLeft size={16} />
          </button>
          <div>
            <p className="driver-dashboard-content-eyebrow">Driver Workspace</p>
            <h2>My Data &amp; Privacy</h2>
          </div>
        </div>
      </div>

      {message && (
        <div className={`pv-feedback ${message.type}`} role="status">
          {message.type === "danger" ? <AlertCircle size={15} /> : <Check size={15} />} {message.text}
        </div>
      )}

      {loading ? (
        <div className="driver-dashboard-panel"><Loader2 size={16} className="spin-icon" /> Loading...</div>
      ) : (
        <>
          <section className="driver-dashboard-panel pv-card">
            <div className="pv-card-head">
              <h3><ShieldCheck size={17} /> Your consent</h3>
              <span className={`pv-badge pv-consent-${status || "pending"}`}>
                {status === "given" ? "Given" : status === "withdrawn" ? "Withdrawn" : status === "declined" ? "Declined" : "Not answered"}
              </span>
            </div>
            {consent?.given_at && status === "given" && <p className="pv-muted">Given on {fmt(consent.given_at)} for notice version {consent.notice_version}.</p>}
            <div className="pv-actions">
              {status === "given" ? (
                <button type="button" className="pv-btn pv-btn-secondary" onClick={() => changeConsent("withdraw")} disabled={!!busy}>
                  Withdraw consent
                </button>
              ) : (
                <button type="button" className="pv-btn pv-btn-primary" onClick={() => changeConsent("accept")} disabled={!!busy}>
                  Give consent
                </button>
              )}
              <button type="button" className="pv-btn pv-btn-secondary" onClick={download} disabled={!!busy}>
                {busy === "download" ? <Loader2 size={14} className="spin-icon" /> : <Download size={14} />} Download my data
              </button>
            </div>
          </section>

          <section className="driver-dashboard-panel pv-card">
            <h3>Make a request</h3>
            <form onSubmit={submit} className="pv-form">
              <div className="pv-chip-group" role="group" aria-label="Request type">
                {REQUEST_TYPES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    className={`pv-chip ${form.type === t.value ? "active" : ""}`}
                    aria-pressed={form.type === t.value}
                    onClick={() => setForm((f) => ({ ...f, type: t.value }))}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {form.type === "nomination" && (
                <div className="pv-grid">
                  <input className="pv-input" placeholder="Nominee name" value={form.nominee.name} onChange={(e) => setForm((f) => ({ ...f, nominee: { ...f.nominee, name: e.target.value } }))} />
                  <input className="pv-input" placeholder="Relation" value={form.nominee.relation} onChange={(e) => setForm((f) => ({ ...f, nominee: { ...f.nominee, relation: e.target.value } }))} />
                  <input className="pv-input" placeholder="Phone (optional)" value={form.nominee.phone} onChange={(e) => setForm((f) => ({ ...f, nominee: { ...f.nominee, phone: e.target.value } }))} />
                </div>
              )}
              <textarea
                className="pv-input"
                rows={3}
                maxLength={2000}
                placeholder="Details — what should be corrected, erased, or what the complaint is"
                value={form.details}
                onChange={(e) => setForm((f) => ({ ...f, details: e.target.value }))}
              />
              <button type="submit" className="pv-btn pv-btn-primary" disabled={!form.type || busy === "submit"}>
                {busy === "submit" ? <Loader2 size={14} className="spin-icon" /> : <Send size={14} />} Send request
              </button>
              <p className="pv-muted">The transport office must respond within 90 days.</p>
            </form>
          </section>

          {requests.length > 0 && (
            <section className="driver-dashboard-panel pv-card">
              <h3>My requests</h3>
              <ul className="pv-request-list">
                {requests.map((r) => (
                  <li key={r.id}>
                    <div>
                      <strong>{requestLabel(r.type)}</strong>
                      <small> · sent {fmt(r.received_at)} · reply due by {fmt(r.due_at)}</small>
                      {r.response && <p className="pv-response">“{r.response}”</p>}
                    </div>
                    <span className={`pv-badge pv-req-${r.status.replace(/\s/g, "").toLowerCase()}`}>{r.status}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {notice && (
            <section className="driver-dashboard-panel pv-card">
              <h3>Privacy notice</h3>
              <NoticeBody notice={notice} />
            </section>
          )}
        </>
      )}
    </div>
  );
};

export default DriverPrivacy;
