import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  ShieldCheck,
  Inbox,
  Clock,
  AlertTriangle,
  UserCheck,
  Plus,
  X,
  Loader2,
  Check,
  AlertCircle,
  Download,
  Search,
  Copy,
  RotateCcw,
  Trash2
} from "lucide-react";
import { API_URL } from "../config";
import { saveBlob } from "../components/privacy/PrivacyNotice";
import { REQUEST_TYPES, requestLabel } from "./DriverPrivacy";
import "../styles/ViewTraveller.css";
import "../styles/InternshipPlacement.css";
import "../styles/Privacy.css";

const fmt = (v) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const toDateInput = (v) => (v ? new Date(v).toISOString().slice(0, 10) : "");
const isStaff = (t) => String(t.role || "").toLowerCase() === "staff" || String(t.stafftype || "").trim().length > 0;

const TABS = [
  { value: "requests", label: "Data Requests" },
  { value: "consent", label: "Consent Register" },
  { value: "breaches", label: "Breach Register" },
  { value: "settings", label: "Notice & Contact" }
];
const REQ_STATUSES = ["Open", "In progress", "Completed", "Rejected"];
const CHANNELS = ["Email", "Letter", "In person", "Phone"];
const CONSENT_STATUS = [
  { value: "given", label: "Given" },
  { value: "pending", label: "Pending" },
  { value: "withdrawn", label: "Withdrawn" },
  { value: "declined", label: "Declined" }
];
const BASES = [
  { value: "consent", label: "Consent" },
  { value: "exempt-education", label: "Exempt – education" },
  { value: "exempt-safety", label: "Exempt – real-time safety" }
];
const METHODS = ["Paper form", "Email", "Online form", "In person"];

const Feedback = ({ message }) =>
  message ? (
    <div className={`pv-feedback ${message.type}`} role="status">
      {message.type === "danger" ? <AlertCircle size={15} /> : <Check size={15} />} {message.text}
    </div>
  ) : null;

const Modal = ({ title, onClose, children, footer }) => (
  <div className="pv-modal-overlay" onClick={onClose}>
    <div className="pv-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
      <div className="pv-modal-header">
        <h3>{title}</h3>
        <button type="button" className="pv-icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className="pv-modal-body">{children}</div>
      {footer && <div className="pv-modal-footer">{footer}</div>}
    </div>
  </div>
);

const Chips = ({ options, value, onChange, label }) => (
  <div className="pv-chip-group" role="group" aria-label={label}>
    {options.map((o) => {
      const v = typeof o === "string" ? o : o.value;
      const l = typeof o === "string" ? o : o.label;
      return (
        <button key={v} type="button" className={`pv-chip ${value === v ? "active" : ""}`} aria-pressed={value === v} onClick={() => onChange(v)}>
          {l}
        </button>
      );
    })}
  </div>
);

const PrivacyCenter = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState("requests");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);

  const [requests, setRequests] = useState([]);
  const [consents, setConsents] = useState([]);
  const [breaches, setBreaches] = useState([]);
  const [travellers, setTravellers] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [settings, setSettings] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [r, c, b, t, d, n] = await Promise.all([
        axios.get(`${API_URL}/api/privacy/requests`),
        axios.get(`${API_URL}/api/privacy/consents`),
        axios.get(`${API_URL}/api/privacy/breaches`),
        axios.get(`${API_URL}/getTraveller`).catch(() => ({ data: [] })),
        axios.get(`${API_URL}/getdrivers`).catch(() => ({ data: [] })),
        axios.get(`${API_URL}/api/privacy/notice`)
      ]);
      setRequests(r.data.data || []);
      setConsents(c.data.data || []);
      setBreaches(b.data.data || []);
      setTravellers(Array.isArray(t.data) ? t.data : []);
      setDrivers(Array.isArray(d.data) ? d.data : []);
      setSettings(n.data.data);
    } catch (e) {
      setMessage({ type: "danger", text: e.response?.data?.message || "Could not load privacy data." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // ---- Stats ----
  const consentByKey = useMemo(() => new Map(consents.map((c) => [`${c.kind}:${String(c.subject_id).toLowerCase()}`, c])), [consents]);
  const stats = useMemo(() => {
    const open = requests.filter((r) => r.status === "Open" || r.status === "In progress");
    const covered = travellers.filter((t) => {
      const c = consentByKey.get(`traveller:${String(t.rollno).toLowerCase()}`);
      return c && (c.status === "given" || c.basis !== "consent");
    }).length;
    return {
      open: open.length,
      dueSoon: open.filter((r) => r.days_left !== null && r.days_left >= 0 && r.days_left <= 7).length,
      overdue: open.filter((r) => r.overdue).length,
      coverage: travellers.length ? Math.round((covered / travellers.length) * 100) : 0,
      covered
    };
  }, [requests, travellers, consentByKey]);

  const downloadData = async (kind, id) => {
    try {
      const res = await axios.get(`${API_URL}/api/privacy/export/${kind}/${encodeURIComponent(id)}`, { responseType: "blob" });
      saveBlob(res.data, `personal-data-${kind}-${id}.json`);
    } catch (e) {
      setMessage({ type: "danger", text: "Could not export this person's data." });
    }
  };

  return (
    <div className="view-traveller-master-container">
      <div className="view-traveller-box-wrapper">
        <div className="vm-breadcrumb-nav">
          <span className="link" onClick={() => navigate("/home")}>Dashboard</span>
          <span className="sep">/</span>
          <span className="current">Privacy &amp; Compliance</span>
        </div>

        <div className="vm-page-header">
          <div className="vm-header-left">
            <div className="vm-title-row">
              <h2 className="vm-page-title">Privacy Center</h2>
              <span className="vm-total-count-badge">DPDP Rules, 2025</span>
            </div>
            <p className="vm-page-subtitle">Consent, data requests (90-day deadline), breach notices and the published privacy contact</p>
          </div>
          <div className="vm-header-actions">
            <button type="button" className="vm-btn-secondary vm-btn-refresh" onClick={loadAll}>
              <RotateCcw size={15} /> <span>Refresh</span>
            </button>
          </div>
        </div>

        <Feedback message={message} />

        <div className="ip-stats-grid">
          <div className="ip-stat-card">
            <div className="ip-stat-icon icon-upcoming"><Inbox size={20} /></div>
            <div className="ip-stat-content"><span className="ip-stat-num">{stats.open}</span><span className="ip-stat-name">Open Requests</span></div>
          </div>
          <div className="ip-stat-card">
            <div className="ip-stat-icon icon-seats"><Clock size={20} /></div>
            <div className="ip-stat-content"><span className="ip-stat-num">{stats.dueSoon}</span><span className="ip-stat-name">Due Within 7 Days</span></div>
          </div>
          <div className={`ip-stat-card ${stats.overdue ? "pv-stat-alert" : ""}`}>
            <div className="ip-stat-icon pv-icon-red"><AlertTriangle size={20} /></div>
            <div className="ip-stat-content"><span className="ip-stat-num">{stats.overdue}</span><span className="ip-stat-name">Overdue (&gt; 90 Days)</span></div>
          </div>
          <div className="ip-stat-card">
            <div className="ip-stat-icon icon-ongoing"><UserCheck size={20} /></div>
            <div className="ip-stat-content">
              <span className="ip-stat-num">{stats.coverage}%</span>
              <span className="ip-stat-name">Travellers With Consent / Basis ({stats.covered})</span>
            </div>
          </div>
        </div>

        <div className="traveller-category-segmented-control" role="tablist">
          {TABS.map((t) => (
            <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} className={`category-segment-tab ${tab === t.value ? "active" : ""}`} onClick={() => setTab(t.value)}>
              {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="pv-muted"><Loader2 size={14} className="spin-icon" /> Loading...</p>
        ) : tab === "requests" ? (
          <RequestsTab
            requests={requests}
            setRequests={setRequests}
            travellers={travellers}
            drivers={drivers}
            onDownload={downloadData}
            setMessage={setMessage}
          />
        ) : tab === "consent" ? (
          <ConsentTab travellers={travellers} consentByKey={consentByKey} setConsents={setConsents} setMessage={setMessage} />
        ) : tab === "breaches" ? (
          <BreachTab breaches={breaches} setBreaches={setBreaches} settings={settings} setMessage={setMessage} />
        ) : (
          <SettingsTab settings={settings} setSettings={setSettings} setMessage={setMessage} />
        )}
      </div>
    </div>
  );
};

// ===========================================================================
// Data requests
// ===========================================================================
const RequestsTab = ({ requests, setRequests, travellers, drivers, onDownload, setMessage }) => {
  const [filter, setFilter] = useState("open");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);

  const shown = requests.filter((r) =>
    filter === "all" ? true : filter === "open" ? r.status === "Open" || r.status === "In progress" : filter === "overdue" ? r.overdue : r.status === filter
  );

  return (
    <>
      <div className="pv-toolbar">
        <Chips
          label="Filter requests"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "open", label: `Open (${requests.filter((r) => r.status === "Open" || r.status === "In progress").length})` },
            { value: "overdue", label: `Overdue (${requests.filter((r) => r.overdue).length})` },
            { value: "Completed", label: "Completed" },
            { value: "Rejected", label: "Rejected" },
            { value: "all", label: `All (${requests.length})` }
          ]}
        />
        <button type="button" className="vm-btn-primary vm-btn-add" onClick={() => setAdding(true)}>
          <Plus size={15} /> <span>Log Request</span>
        </button>
      </div>

      <div className="view-traveller-table-container">
        <table className="view-traveller-table">
          <thead>
            <tr>
              <th>RECEIVED</th>
              <th>PERSON</th>
              <th>REQUEST</th>
              <th>DETAILS</th>
              <th>REPLY DUE</th>
              <th>STATUS</th>
              <th className="col-actions">ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan="7" className="traveller-table-empty">No requests here.</td></tr>
            ) : (
              shown.map((r) => (
                <tr key={r.id}>
                  <td className="ip-nowrap">{fmt(r.received_at)}<div className="pv-muted">{r.channel}</div></td>
                  <td>
                    <strong>{r.subject_name}</strong>
                    <div className="pv-muted">{r.subject_kind === "driver" ? "Driver" : "Traveller"} · {r.subject_id}</div>
                  </td>
                  <td>{requestLabel(r.type)}</td>
                  <td className="pv-details-cell">
                    {r.details || "—"}
                    {r.nominee && <div className="pv-muted">Nominee: {r.nominee.name} ({r.nominee.relation})</div>}
                  </td>
                  <td className="ip-nowrap">
                    {fmt(r.due_at)}
                    {r.days_left !== null && (
                      <div className={r.overdue ? "pv-overdue" : r.days_left <= 7 ? "pv-due-soon" : "pv-muted"}>
                        {r.overdue ? `${-r.days_left} day(s) overdue` : `${r.days_left} day(s) left`}
                      </div>
                    )}
                  </td>
                  <td><span className={`pv-badge pv-req-${r.status.replace(/\s/g, "").toLowerCase()}`}>{r.status}</span></td>
                  <td>
                    <div className="table-actions-cell">
                      <button type="button" className="table-action-icon-btn action-edit-btn" title="Update status / reply" onClick={() => setEditing(r)}>
                        <Check size={14} />
                      </button>
                      <button type="button" className="table-action-icon-btn ip-action-view-btn" title="Download this person's data" onClick={() => onDownload(r.subject_kind, r.subject_id)}>
                        <Download size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {adding && (
        <NewRequestModal
          travellers={travellers}
          drivers={drivers}
          onClose={() => setAdding(false)}
          onSaved={(r, msg) => {
            setRequests((prev) => [r, ...prev]);
            setAdding(false);
            setMessage({ type: "success", text: msg });
          }}
        />
      )}
      {editing && (
        <UpdateRequestModal
          request={editing}
          onClose={() => setEditing(null)}
          onSaved={(r, msg) => {
            setRequests((prev) => prev.map((x) => (x.id === r.id ? r : x)));
            setEditing(null);
            setMessage({ type: "success", text: msg });
          }}
        />
      )}
    </>
  );
};

const PersonSearch = ({ kind, travellers, drivers, value, onPick }) => {
  const [query, setQuery] = useState(value ? `${value.name} (${value.id})` : "");
  const [open, setOpen] = useState(false);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const people = kind === "driver"
      ? drivers.map((d) => ({ id: d.staffcode, name: d.staffname, meta: `Bus #${d.vehicleid || "—"}` }))
      : travellers.map((t) => ({ id: t.rollno, name: t.name, meta: `${t.branch || ""} ${t.year || t.stafftype || ""}`.trim() }));
    return people.filter((p) => p.id && `${p.name} ${p.id}`.toLowerCase().includes(q)).slice(0, 8);
  }, [kind, travellers, drivers, query]);

  return (
    <div className="ip-search-wrap pv-person-search">
      <div className="ip-search-box">
        <Search size={14} />
        <input
          type="text"
          value={query}
          placeholder={kind === "driver" ? "Search driver name or staff code" : "Search student / staff name or roll no"}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            onPick(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
        />
      </div>
      {open && list.length > 0 && (
        <ul className="ip-suggestions">
          {list.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setQuery(`${p.name} (${p.id})`);
                  setOpen(false);
                  onPick(p);
                }}
              >
                <span>{p.name} · {p.id}</span>
                <small>{p.meta}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const NewRequestModal = ({ travellers, drivers, onClose, onSaved }) => {
  const [kind, setKind] = useState("traveller");
  const [person, setPerson] = useState(null);
  const [form, setForm] = useState({ type: "", details: "", channel: "Email", received_at: new Date().toISOString().slice(0, 10), nominee: { name: "", relation: "", phone: "" } });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    if (!person) return setError("Choose the person this request is about.");
    if (!form.type) return setError("Choose the request type.");
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.post(`${API_URL}/api/privacy/requests`, {
        ...form,
        subject_kind: kind,
        subject_id: person.id,
        subject_name: person.name
      });
      onSaved(data.data, data.message);
    } catch (e) {
      setError(e.response?.data?.message || "Could not save the request.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Log a data request"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pv-btn pv-btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="pv-btn pv-btn-primary" onClick={save} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin-icon" /> : <Check size={14} />} Save request
          </button>
        </>
      }
    >
      <div className="pv-form">
        <p className="pv-label">Whose data?</p>
        <Chips label="Person type" value={kind} onChange={(v) => { setKind(v); setPerson(null); }} options={[{ value: "traveller", label: "Student / Staff" }, { value: "driver", label: "Driver" }]} />
        <PersonSearch key={kind} kind={kind} travellers={travellers} drivers={drivers} value={person} onPick={setPerson} />
        <p className="pv-label">Request</p>
        <Chips label="Request type" value={form.type} onChange={(v) => setForm((f) => ({ ...f, type: v }))} options={REQUEST_TYPES} />
        {form.type === "nomination" && (
          <div className="pv-grid">
            <input className="pv-input" placeholder="Nominee name" value={form.nominee.name} onChange={(e) => setForm((f) => ({ ...f, nominee: { ...f.nominee, name: e.target.value } }))} />
            <input className="pv-input" placeholder="Relation" value={form.nominee.relation} onChange={(e) => setForm((f) => ({ ...f, nominee: { ...f.nominee, relation: e.target.value } }))} />
            <input className="pv-input" placeholder="Phone" value={form.nominee.phone} onChange={(e) => setForm((f) => ({ ...f, nominee: { ...f.nominee, phone: e.target.value } }))} />
          </div>
        )}
        <textarea className="pv-input" rows={3} placeholder="Details" value={form.details} onChange={(e) => setForm((f) => ({ ...f, details: e.target.value }))} />
        <p className="pv-label">Received by</p>
        <Chips label="Channel" value={form.channel} onChange={(v) => setForm((f) => ({ ...f, channel: v }))} options={CHANNELS} />
        <label className="pv-label" htmlFor="pv-received">Received on (the 90 days start here)</label>
        <input id="pv-received" type="date" className="pv-input" value={form.received_at} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setForm((f) => ({ ...f, received_at: e.target.value }))} />
        {error && <p className="pv-error">{error}</p>}
      </div>
    </Modal>
  );
};

const UpdateRequestModal = ({ request, onClose, onSaved }) => {
  const [status, setStatus] = useState(request.status);
  const [response, setResponse] = useState(request.response || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.put(`${API_URL}/api/privacy/requests/${request.id}`, { status, response });
      onSaved(data.data, data.message);
    } catch (e) {
      setError(e.response?.data?.message || "Could not update the request.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`${requestLabel(request.type)} — ${request.subject_name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pv-btn pv-btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="pv-btn pv-btn-primary" onClick={save} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin-icon" /> : <Check size={14} />} Save
          </button>
        </>
      }
    >
      <div className="pv-form">
        {request.details && <p className="pv-quote">“{request.details}”</p>}
        {request.type === "erasure" && (
          <p className="pv-hint">
            To erase: delete the person in Traveller Management or Driver Records (this also removes their attendance), remove
            internship entries and seat allocations, then mark this Completed. Keep anything the law requires you to keep and say so in the reply.
          </p>
        )}
        {(request.type === "correction" || request.type === "update") && (
          <p className="pv-hint">Edit the record in Traveller Management or Driver Records, then mark this Completed.</p>
        )}
        <p className="pv-label">Status</p>
        <Chips label="Status" value={status} onChange={setStatus} options={REQ_STATUSES} />
        <label className="pv-label" htmlFor="pv-response">Reply sent to the person {status === "Completed" || status === "Rejected" ? "(required)" : ""}</label>
        <textarea id="pv-response" className="pv-input" rows={4} value={response} onChange={(e) => setResponse(e.target.value)} />
        {error && <p className="pv-error">{error}</p>}
        <ul className="pv-history">
          {(request.history || []).map((h, i) => (
            <li key={i}>{fmt(h.at)} · {h.status} · {h.by}{h.note ? ` — ${h.note}` : ""}</li>
          ))}
        </ul>
      </div>
    </Modal>
  );
};

// ===========================================================================
// Consent register (students & staff)
// ===========================================================================
const ConsentTab = ({ travellers, consentByKey, setConsents, setMessage }) => {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null);

  const rows = useMemo(() => travellers.map((t) => ({ t, c: consentByKey.get(`traveller:${String(t.rollno).toLowerCase()}`) || null })), [travellers, consentByKey]);
  const statusOf = ({ c }) => (!c ? "pending" : c.basis !== "consent" ? "exempt" : c.status);
  const counts = rows.reduce((acc, r) => ({ ...acc, [statusOf(r)]: (acc[statusOf(r)] || 0) + 1 }), {});
  const q = search.trim().toLowerCase();
  const shown = rows.filter((r) => (filter === "all" || statusOf(r) === filter || (filter === "guardian" && r.c && (r.c.is_minor || r.c.needs_guardian))) &&
    (!q || `${r.t.name} ${r.t.rollno}`.toLowerCase().includes(q)));

  return (
    <>
      <div className="pv-toolbar">
        <Chips
          label="Filter consent"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `All (${rows.length})` },
            { value: "given", label: `Given (${counts.given || 0})` },
            { value: "exempt", label: `Exempt (${counts.exempt || 0})` },
            { value: "pending", label: `Pending (${counts.pending || 0})` },
            { value: "withdrawn", label: `Withdrawn (${counts.withdrawn || 0})` },
            { value: "guardian", label: "Guardian consent" }
          ]}
        />
        <div className="ip-search-box pv-inline-search">
          <Search size={14} />
          <input type="text" value={search} placeholder="Search name or roll no" onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <p className="pv-hint">
        Record consent collected on paper or by email. For students under 18, verifiable consent from a parent or guardian is
        needed unless the use is for education or real-time safety. For a person with a disability who cannot decide even with
        support, the lawful guardian consents.
      </p>

      <div className="view-traveller-table-container">
        <table className="view-traveller-table">
          <thead>
            <tr>
              <th>NAME</th>
              <th>ROLL NO / ID</th>
              <th>DEPT / YEAR</th>
              <th>CONSENT</th>
              <th>BASIS</th>
              <th>GUARDIAN</th>
              <th>RECORDED</th>
              <th className="col-actions">ACTION</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan="8" className="traveller-table-empty">No travellers match.</td></tr>
            ) : (
              shown.slice(0, 200).map(({ t, c }) => (
                <tr key={t.rollno}>
                  <td><strong>{t.name}</strong></td>
                  <td><span className="traveller-rollno-badge">{t.rollno}</span></td>
                  <td>{t.branch || "—"} · {isStaff(t) ? t.stafftype || "Staff" : t.year || "—"}</td>
                  <td><span className={`pv-badge pv-consent-${c ? c.status : "pending"}`}>{c ? CONSENT_STATUS.find((s) => s.value === c.status)?.label : "Pending"}</span></td>
                  <td>{c ? BASES.find((b) => b.value === c.basis)?.label : "—"}</td>
                  <td>
                    {c && (c.is_minor || c.needs_guardian) ? (
                      <span className={c.guardian?.verified ? "pv-ok" : "pv-overdue"}>
                        {c.guardian?.name || "Missing"} {c.guardian?.verified ? "· verified" : "· not verified"}
                      </span>
                    ) : "—"}
                  </td>
                  <td>{c ? fmt(c.given_at || c.withdrawn_at) : "—"}</td>
                  <td>
                    <button type="button" className="table-action-icon-btn action-edit-btn" title="Record consent" onClick={() => setEditing({ t, c })}>
                      <UserCheck size={14} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {shown.length > 200 && <p className="pv-muted">Showing the first 200 — use search to find others.</p>}

      {editing && (
        <ConsentModal
          traveller={editing.t}
          consent={editing.c}
          onClose={() => setEditing(null)}
          onSaved={(saved, msg) => {
            setConsents((prev) => [saved, ...prev.filter((x) => !(x.kind === saved.kind && String(x.subject_id).toLowerCase() === String(saved.subject_id).toLowerCase()))]);
            setEditing(null);
            setMessage({ type: "success", text: msg });
          }}
        />
      )}
    </>
  );
};

const ConsentModal = ({ traveller, consent, onClose, onSaved }) => {
  const [form, setForm] = useState({
    status: consent?.status || "given",
    basis: consent?.basis || "consent",
    method: consent?.method || "Paper form",
    date: toDateInput(consent?.given_at) || new Date().toISOString().slice(0, 10),
    is_minor: Boolean(consent?.is_minor),
    needs_guardian: Boolean(consent?.needs_guardian),
    guardian: { name: "", relation: "", phone: "", verified: false, verification_note: "", ...(consent?.guardian || {}) },
    notes: consent?.notes || ""
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setG = (patch) => setForm((f) => ({ ...f, guardian: { ...f.guardian, ...patch } }));

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.put(`${API_URL}/api/privacy/consents/traveller/${encodeURIComponent(traveller.rollno)}`, {
        ...form,
        subject_name: traveller.name
      });
      onSaved(data.data, data.message);
    } catch (e) {
      setError(e.response?.data?.message || "Could not save consent.");
    } finally {
      setBusy(false);
    }
  };

  const guardianNeeded = form.is_minor || form.needs_guardian;

  return (
    <Modal
      title={`Consent — ${traveller.name} (${traveller.rollno})`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pv-btn pv-btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="pv-btn pv-btn-primary" onClick={save} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin-icon" /> : <Check size={14} />} Save
          </button>
        </>
      }
    >
      <div className="pv-form">
        <p className="pv-label">Basis</p>
        <Chips label="Basis" value={form.basis} onChange={(v) => set({ basis: v })} options={BASES} />
        <p className="pv-label">Consent status</p>
        <Chips label="Status" value={form.status} onChange={(v) => set({ status: v })} options={CONSENT_STATUS} />
        <p className="pv-label">How it was collected</p>
        <Chips label="Method" value={form.method} onChange={(v) => set({ method: v })} options={METHODS} />
        <label className="pv-label" htmlFor="pv-consent-date">Date</label>
        <input id="pv-consent-date" type="date" className="pv-input" value={form.date} onChange={(e) => set({ date: e.target.value })} />

        <div className="pv-toggles">
          <label><input type="checkbox" checked={form.is_minor} onChange={(e) => set({ is_minor: e.target.checked })} /> Under 18 (parent / guardian consents)</label>
          <label><input type="checkbox" checked={form.needs_guardian} onChange={(e) => set({ needs_guardian: e.target.checked })} /> Person with disability — lawful guardian consents</label>
        </div>

        {guardianNeeded && (
          <div className="pv-guardian-box">
            <div className="pv-grid">
              <input className="pv-input" placeholder="Guardian name" value={form.guardian.name} onChange={(e) => setG({ name: e.target.value })} />
              <input className="pv-input" placeholder="Relation" value={form.guardian.relation} onChange={(e) => setG({ relation: e.target.value })} />
              <input className="pv-input" placeholder="Phone" value={form.guardian.phone} onChange={(e) => setG({ phone: e.target.value })} />
            </div>
            <label className="pv-check"><input type="checkbox" checked={form.guardian.verified} onChange={(e) => setG({ verified: e.target.checked })} /> Guardian identity and relationship verified</label>
            <input className="pv-input" placeholder="How it was verified (e.g. ID seen, college records, certificate)" value={form.guardian.verification_note} onChange={(e) => setG({ verification_note: e.target.value })} />
          </div>
        )}
        <textarea className="pv-input" rows={2} placeholder="Notes (optional)" value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        {error && <p className="pv-error">{error}</p>}
      </div>
    </Modal>
  );
};

// ===========================================================================
// Breach register
// ===========================================================================
const emptyBreach = {
  title: "",
  detected_at: new Date().toISOString().slice(0, 10),
  description: "",
  data_categories: "",
  affected_scope: "",
  affected_count: "",
  likely_impact: "",
  steps_taken: "",
  user_steps: "",
  board_notified_at: "",
  individuals_notified_at: "",
  status: "Open"
};

/** Plain-language notice to affected people: what happened, impact, steps, contact. */
const breachNoticeText = (b, settings) => {
  const contact = settings?.contact || {};
  const contactLine = [contact.name, contact.designation, contact.email, contact.phone].filter(Boolean).join(", ") || "the college transport office";
  return [
    `Important: a problem with your personal data (${settings?.organisation || "College Transport Office"})`,
    "",
    `What happened: On ${fmt(b.detected_at)} we found that ${b.description}`,
    b.data_categories ? `Data involved: ${b.data_categories}` : null,
    b.likely_impact ? `What this may mean for you: ${b.likely_impact}` : null,
    b.steps_taken ? `What we have done: ${b.steps_taken}` : null,
    b.user_steps ? `What you can do: ${b.user_steps}` : null,
    "",
    `Questions or help: ${contactLine}.`,
    "We are sorry this happened."
  ].filter((l) => l !== null).join("\n");
};

const BreachTab = ({ breaches, setBreaches, settings, setMessage }) => {
  const [editing, setEditing] = useState(null);

  const copy = async (b) => {
    try {
      await navigator.clipboard.writeText(breachNoticeText(b, settings));
      setMessage({ type: "success", text: "Notice text copied — send it to every affected person." });
    } catch (_) {
      setMessage({ type: "danger", text: "Could not copy. Open the record and select the text instead." });
    }
  };

  return (
    <>
      <div className="pv-toolbar">
        <p className="pv-hint" style={{ margin: 0 }}>
          When a breach happens, inform every affected person without delay in plain language, and inform the Data Protection Board.
        </p>
        <button type="button" className="vm-btn-primary vm-btn-add" onClick={() => setEditing({ ...emptyBreach })}>
          <Plus size={15} /> <span>Record Breach</span>
        </button>
      </div>

      {breaches.length === 0 ? (
        <p className="pv-muted">No breaches recorded.</p>
      ) : (
        <div className="pv-breach-list">
          {breaches.map((b) => (
            <article key={b.id} className="pv-breach-card">
              <div className="pv-card-head">
                <h4>{b.title}</h4>
                <span className={`pv-badge pv-breach-${b.status.toLowerCase()}`}>{b.status}</span>
              </div>
              <p className="pv-muted">
                Found {fmt(b.detected_at)} · {b.affected_count ?? "?"} people · Board informed: {b.board_notified_at ? fmt(b.board_notified_at) : <span className="pv-overdue">not yet</span>} ·
                People informed: {b.individuals_notified_at ? fmt(b.individuals_notified_at) : <span className="pv-overdue">not yet</span>}
              </p>
              <pre className="pv-notice-preview">{breachNoticeText(b, settings)}</pre>
              <div className="pv-actions">
                <button type="button" className="pv-btn pv-btn-secondary" onClick={() => copy(b)}><Copy size={14} /> Copy notice</button>
                <button type="button" className="pv-btn pv-btn-secondary" onClick={() => setEditing({ ...b, detected_at: toDateInput(b.detected_at), board_notified_at: toDateInput(b.board_notified_at), individuals_notified_at: toDateInput(b.individuals_notified_at), affected_count: b.affected_count ?? "" })}>
                  Edit / mark notified
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {editing && (
        <BreachModal
          breach={editing}
          settings={settings}
          onClose={() => setEditing(null)}
          onSaved={(saved, msg) => {
            setBreaches((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
            setEditing(null);
            setMessage({ type: "success", text: msg });
          }}
        />
      )}
    </>
  );
};

const BreachModal = ({ breach, settings, onClose, onSaved }) => {
  const [form, setForm] = useState(breach);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const payload = { ...form, affected_count: form.affected_count === "" ? null : Number(form.affected_count) };
      const { data } = form.id
        ? await axios.put(`${API_URL}/api/privacy/breaches/${form.id}`, payload)
        : await axios.post(`${API_URL}/api/privacy/breaches`, payload);
      onSaved(data.data, data.message);
    } catch (e) {
      setError(e.response?.data?.message || "Could not save the breach record.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={form.id ? "Update breach record" : "Record a personal data breach"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pv-btn pv-btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="pv-btn pv-btn-primary" onClick={save} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin-icon" /> : <Check size={14} />} Save
          </button>
        </>
      }
    >
      <div className="pv-form">
        <input className="pv-input" placeholder="Short title, e.g. Traveller list sent to wrong email group" value={form.title} onChange={set("title")} />
        <label className="pv-label">Found on</label>
        <input type="date" className="pv-input" value={form.detected_at} onChange={set("detected_at")} />
        <textarea className="pv-input" rows={3} placeholder="What happened (plain language)" value={form.description} onChange={set("description")} />
        <input className="pv-input" placeholder="Data involved, e.g. names, phone numbers, boarding stages" value={form.data_categories} onChange={set("data_categories")} />
        <div className="pv-grid">
          <input className="pv-input" placeholder="Who is affected (e.g. Route 4 students)" value={form.affected_scope} onChange={set("affected_scope")} />
          <input className="pv-input" type="number" min="0" placeholder="How many people" value={form.affected_count} onChange={set("affected_count")} />
        </div>
        <textarea className="pv-input" rows={2} placeholder="Possible impact on them" value={form.likely_impact} onChange={set("likely_impact")} />
        <textarea className="pv-input" rows={2} placeholder="Steps we have taken" value={form.steps_taken} onChange={set("steps_taken")} />
        <textarea className="pv-input" rows={2} placeholder="What they can do to protect themselves" value={form.user_steps} onChange={set("user_steps")} />
        <div className="pv-grid">
          <label className="pv-label">Board informed on<input type="date" className="pv-input" value={form.board_notified_at} onChange={set("board_notified_at")} /></label>
          <label className="pv-label">People informed on<input type="date" className="pv-input" value={form.individuals_notified_at} onChange={set("individuals_notified_at")} /></label>
        </div>
        <p className="pv-label">Status</p>
        <Chips label="Breach status" value={form.status} onChange={(v) => setForm((f) => ({ ...f, status: v }))} options={["Open", "Notified", "Closed"]} />
        <p className="pv-label">Notice preview</p>
        <pre className="pv-notice-preview">{breachNoticeText(form, settings)}</pre>
        {error && <p className="pv-error">{error}</p>}
      </div>
    </Modal>
  );
};

// ===========================================================================
// Notice & contact settings
// ===========================================================================
const SettingsTab = ({ settings, setSettings, setMessage }) => {
  const [form, setForm] = useState(settings);
  const [busy, setBusy] = useState(false);
  const setC = (k) => (e) => setForm((f) => ({ ...f, contact: { ...f.contact, [k]: e.target.value } }));
  const setPurpose = (i, k) => (e) => setForm((f) => ({ ...f, purposes: f.purposes.map((p, j) => (j === i ? { ...p, [k]: e.target.value } : p)) }));

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await axios.put(`${API_URL}/api/privacy/settings`, form);
      setSettings(data.data);
      setForm(data.data);
      setMessage({ type: "success", text: data.message });
    } catch (e) {
      setMessage({ type: "danger", text: e.response?.data?.message || "Could not save." });
    } finally {
      setBusy(false);
    }
  };

  if (!form) return null;
  return (
    <div className="pv-form pv-settings">
      <p className="pv-hint">
        This contact and notice are shown on the login page, in the driver portal and in breach notices. Changing the purposes,
        intro or retention text creates a new notice version and drivers are asked to consent again.
      </p>
      <h4><ShieldCheck size={15} /> Privacy contact (designated officer / DPO)</h4>
      <div className="pv-grid">
        <input className="pv-input" placeholder="Name" value={form.contact.name} onChange={setC("name")} />
        <input className="pv-input" placeholder="Designation" value={form.contact.designation} onChange={setC("designation")} />
        <input className="pv-input" placeholder="Email" value={form.contact.email} onChange={setC("email")} />
        <input className="pv-input" placeholder="Phone" value={form.contact.phone} onChange={setC("phone")} />
      </div>
      <h4>Notice (version {form.notice_version})</h4>
      <input className="pv-input" placeholder="Organisation" value={form.organisation} onChange={(e) => setForm((f) => ({ ...f, organisation: e.target.value }))} />
      <textarea className="pv-input" rows={3} value={form.intro} onChange={(e) => setForm((f) => ({ ...f, intro: e.target.value }))} />
      <p className="pv-label">Purposes — each must say what data and why</p>
      {form.purposes.map((p, i) => (
        <div key={i} className="pv-purpose-row">
          <input className="pv-input" placeholder="Purpose" value={p.label} onChange={setPurpose(i, "label")} />
          <input className="pv-input" placeholder="What data and why" value={p.description} onChange={setPurpose(i, "description")} />
          <button type="button" className="pv-icon-btn" aria-label="Remove purpose" onClick={() => setForm((f) => ({ ...f, purposes: f.purposes.filter((_, j) => j !== i) }))}>
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <button type="button" className="pv-btn pv-btn-secondary" onClick={() => setForm((f) => ({ ...f, purposes: [...f.purposes, { key: "", label: "", description: "" }] }))}>
        <Plus size={14} /> Add purpose
      </button>
      <p className="pv-label">Retention</p>
      <textarea className="pv-input" rows={2} value={form.retention} onChange={(e) => setForm((f) => ({ ...f, retention: e.target.value }))} />
      <div className="pv-actions">
        <button type="button" className="pv-btn pv-btn-primary" onClick={save} disabled={busy}>
          {busy ? <Loader2 size={14} className="spin-icon" /> : <Check size={14} />} Save notice &amp; contact
        </button>
      </div>
    </div>
  );
};

export default PrivacyCenter;
