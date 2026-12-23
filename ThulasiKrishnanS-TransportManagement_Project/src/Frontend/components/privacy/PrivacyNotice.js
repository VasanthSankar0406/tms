import React, { useEffect, useState } from "react";
import axios from "axios";
import { ShieldCheck, Mail, Phone, X, Loader2 } from "lucide-react";
import { API_URL } from "../../config";
import "../../styles/Privacy.css";

/** Load the public privacy notice (purposes + contact). */
export const usePrivacyNotice = (enabled = true) => {
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    axios
      .get(`${API_URL}/api/privacy/notice`)
      .then(({ data }) => setNotice(data.data))
      .catch(() => setError("Could not load the privacy notice."));
  }, [enabled]);
  return { notice, error };
};

/** The privacy contact (designated officer / DPO). */
export const PrivacyContact = ({ contact }) => {
  const hasContact = contact && (contact.email || contact.phone);
  return (
    <div className="pv-contact">
      <p className="pv-label">Privacy contact</p>
      {hasContact ? (
        <>
          <strong>
            {contact.name || "Privacy officer"}
            {contact.designation ? ` — ${contact.designation}` : ""}
          </strong>
          <div className="pv-contact-links">
            {contact.email && (
              <a href={`mailto:${contact.email}`}>
                <Mail size={13} /> {contact.email}
              </a>
            )}
            {contact.phone && (
              <a href={`tel:${contact.phone}`}>
                <Phone size={13} /> {contact.phone}
              </a>
            )}
          </div>
        </>
      ) : (
        <span className="pv-muted">Not published yet — contact the transport office.</span>
      )}
    </div>
  );
};

/** Full notice text: why data is collected, rights, retention, contact. */
export const NoticeBody = ({ notice }) => (
  <div className="pv-notice">
    <p className="pv-notice-org">
      {notice.organisation} · Notice version {notice.notice_version}
    </p>
    <p>{notice.intro}</p>
    <h4>What we collect and why</h4>
    <ul className="pv-purpose-list">
      {notice.purposes.map((p) => (
        <li key={p.key}>
          <strong>{p.label}</strong>
          <span>{p.description}</span>
        </li>
      ))}
    </ul>
    <h4>Your rights</h4>
    <p>
      You can withdraw consent at any time, ask what data we hold and get a copy, ask us to correct, update or erase it,
      name someone to act for you, and raise a complaint. We respond within 90 days. If you are not satisfied you can
      complain to the Data Protection Board of India.
    </p>
    <h4>How long we keep it</h4>
    <p>{notice.retention}</p>
    <PrivacyContact contact={notice.contact} />
  </div>
);

/** Modal showing the notice — used on the login page. */
export const PrivacyNoticeModal = ({ onClose }) => {
  const { notice, error } = usePrivacyNotice(true);
  return (
    <div className="pv-modal-overlay" onClick={onClose}>
      <div className="pv-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Privacy notice">
        <div className="pv-modal-header">
          <h3><ShieldCheck size={18} /> Privacy Notice</h3>
          <button type="button" className="pv-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="pv-modal-body">
          {error ? <p className="pv-error">{error}</p> : notice ? <NoticeBody notice={notice} /> : (
            <p className="pv-muted"><Loader2 size={14} className="spin-icon" /> Loading...</p>
          )}
        </div>
      </div>
    </div>
  );
};

/** Save a blob response as a file. */
export const saveBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
