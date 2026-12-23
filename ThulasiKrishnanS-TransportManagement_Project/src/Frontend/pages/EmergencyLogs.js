import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import axios from "axios";
import {
  Siren,
  CheckCircle2,
  CalendarDays,
  Timer,
  Search,
  X,
  RotateCcw,
  FileSpreadsheet,
  FileText,
  CalendarRange,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Bus,
  Route as RouteIcon,
  BusFront,
  AlertCircle
} from "lucide-react";
import { API_URL } from "../config";
import { exportToExcel, exportEmergencyLogsToPDF } from "./ReportGenerator";
import {
  REASONS,
  ACTIVE_STATUSES,
  reasonIcon,
  statusClass,
  formatDateTime,
  formatDuration
} from "../components/emergency/emergencyConfig";
import "../styles/ViewTraveller.css";
import "../styles/InternshipPlacement.css";
import "../styles/EmergencyAlerts.css";

const ITEMS_PER_PAGE = 8;
// "Active" here means a new alert nobody has acknowledged yet
const STATUS_CHIPS = [
  { value: "Sent", label: "Active", title: "Sent by the driver, not yet acknowledged" },
  { value: "Acknowledged", label: "Acknowledged" },
  { value: "Approved", label: "Approved" },
  { value: "Resolved", label: "Resolved" }
];

const pad = (n) => String(n).padStart(2, "0");
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localDate = (value) => (value ? toISO(new Date(value)) : "");
const todayISO = () => toISO(new Date());
const fileSlug = (v) => String(v || "").replace(/[^A-Za-z0-9]+/g, "");

const presetRange = (preset) => {
  const now = new Date();
  if (preset === "today") return { from: toISO(now), to: toISO(now) };
  if (preset === "week") {
    const day = (now.getDay() + 6) % 7; // Monday = 0
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { from: toISO(start), to: toISO(end) };
  }
  return {
    from: toISO(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: toISO(new Date(now.getFullYear(), now.getMonth() + 1, 0))
  };
};

/** True when alert `a` passes every filter; `skip` names a filter to ignore (for chip counts). */
const matchesFilters = (a, f, skip) => {
  if (skip !== "status" && f.status !== "all" && a.status !== f.status) return false;
  if (skip !== "reason" && f.reason !== "all" && a.reason !== f.reason) return false;
  if (f.search) {
    const q = f.search.trim().toLowerCase();
    const hay = `bus #${a.bus_id} ${a.bus_id} ${a.driver_name || ""} ${a.driver_id || ""} ${a.route_id || ""} ${a.route_name || ""} ${a.request_id || ""}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (f.rangeValid) {
    const day = localDate(a.created_at);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
  }
  return true;
};

const EmergencyLogs = () => {
  const navigate = useNavigate();
  const context = useOutletContext() || {};
  const lastChangeAt = context.emergency?.lastChangeAt;
  const openAlert = context.emergency?.openAlert;

  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [statusFilter, setStatusFilter] = useState("all");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [preset, setPreset] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const fetchAlerts = useCallback(async (quiet = false) => {
    try {
      if (!quiet) setIsRefreshing(true);
      const { data } = await axios.get(`${API_URL}/api/emergency-alerts`);
      setAlerts(Array.isArray(data?.data) ? data.data : []);
      setLoadError("");
    } catch (error) {
      setLoadError(error.response?.data?.message || "Could not load emergency logs.");
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  // Refetch whenever the live alert feed (socket / polling in AppLayout) reports a change
  useEffect(() => {
    if (lastChangeAt) fetchAlerts(true);
  }, [lastChangeAt, fetchAlerts]);

  // ---- Stat cards ----
  const stats = useMemo(() => {
    const today = todayISO();
    const month = today.slice(0, 7);
    const thisMonth = alerts.filter((a) => localDate(a.created_at).startsWith(month));
    const responded = thisMonth.filter((a) => a.response_seconds !== null && a.response_seconds !== undefined);
    return {
      active: alerts.filter((a) => ACTIVE_STATUSES.includes(a.status)).length,
      resolvedToday: alerts.filter((a) => a.status === "Resolved" && localDate(a.resolved_at) === today).length,
      thisMonth: thisMonth.length,
      avgResponse: responded.length
        ? Math.round(responded.reduce((sum, a) => sum + a.response_seconds, 0) / responded.length)
        : null
    };
  }, [alerts]);

  // ---- Filters ----
  const rangeValid = !(rangeFrom && rangeTo && rangeFrom > rangeTo);
  const filters = useMemo(
    () => ({ status: statusFilter, reason: reasonFilter, search, from: rangeFrom, to: rangeTo, rangeValid }),
    [statusFilter, reasonFilter, search, rangeFrom, rangeTo, rangeValid]
  );

  const filtered = useMemo(() => alerts.filter((a) => matchesFilters(a, filters)), [alerts, filters]);

  const counts = useMemo(() => {
    const statusPool = alerts.filter((a) => matchesFilters(a, filters, "status"));
    const reasonPool = alerts.filter((a) => matchesFilters(a, filters, "reason"));
    const tally = (list, key) => list.reduce((acc, a) => ({ ...acc, [a[key]]: (acc[a[key]] || 0) + 1 }), {});
    return {
      statusAll: statusPool.length,
      status: tally(statusPool, "status"),
      reasonAll: reasonPool.length,
      reason: tally(reasonPool, "reason")
    };
  }, [alerts, filters]);

  // Reasons: the standard list plus any older free-text reasons in the data
  const reasonOptions = useMemo(() => {
    const standard = REASONS.map((r) => r.value);
    const legacy = [...new Set(alerts.map((a) => a.reason).filter((r) => r && !standard.includes(r)))].sort();
    return [...standard, ...legacy];
  }, [alerts]);

  const hasRejected = alerts.some((a) => a.status === "Rejected");

  const suggestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const seen = new Map();
    alerts.forEach((a) => {
      [
        { value: `Bus #${a.bus_id}`, kind: "Bus" },
        { value: a.driver_name, kind: "Driver" },
        { value: a.route_id ? String(a.route_id) : "", kind: "Route" }
      ].forEach(({ value, kind }) => {
        const v = String(value || "").trim();
        if (v && v.toLowerCase().includes(q) && v.toLowerCase() !== q && !seen.has(v.toLowerCase())) {
          seen.set(v.toLowerCase(), { value: v, kind });
        }
      });
    });
    return [...seen.values()].slice(0, 6);
  }, [alerts, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filters]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const page = Math.min(currentPage, totalPages);
  const pageStart = (page - 1) * ITEMS_PER_PAGE;
  const rows = filtered.slice(pageStart, pageStart + ITEMS_PER_PAGE);

  const hasActiveFilters = statusFilter !== "all" || reasonFilter !== "all" || search || rangeFrom || rangeTo;
  const resetFilters = () => {
    setStatusFilter("all");
    setReasonFilter("all");
    setSearch("");
    setRangeFrom("");
    setRangeTo("");
    setPreset("");
  };

  const applyPreset = (p) => {
    if (preset === p) {
      setPreset("");
      setRangeFrom("");
      setRangeTo("");
      return;
    }
    const r = presetRange(p);
    setPreset(p);
    setRangeFrom(r.from);
    setRangeTo(r.to);
  };

  // ---- Exports ----
  const filterLabels = useMemo(() => {
    const labels = [];
    if (statusFilter !== "all") labels.push(STATUS_CHIPS.find((c) => c.value === statusFilter)?.label || statusFilter);
    if (reasonFilter !== "all") labels.push(reasonFilter);
    if (search) labels.push(search);
    if (rangeValid && (rangeFrom || rangeTo)) labels.push(`${rangeFrom || "start"} to ${rangeTo || "end"}`);
    return labels;
  }, [statusFilter, reasonFilter, search, rangeFrom, rangeTo, rangeValid]);

  const exportName = ["Emergency_Logs", ...(filterLabels.length ? filterLabels.map(fileSlug).filter(Boolean) : ["All"])].join("_");

  const actionTaken = (a) => `${a.action_label}${a.replacement_bus_id ? ` → Bus #${a.replacement_bus_id}` : ""}`;

  const handleExcel = () => {
    if (!filtered.length) return;
    exportToExcel(
      filtered.map((a, i) => ({
        "S.No": i + 1,
        "Alert ID": a.request_id,
        Time: formatDateTime(a.created_at),
        Bus: a.bus_id,
        Route: `${a.route_id || ""}${a.route_name ? ` - ${a.route_name}` : ""}`,
        Driver: a.driver_name || a.driver_id,
        "Driver Phone": a.driver_phone || "",
        Reason: a.reason,
        "Action Taken": actionTaken(a),
        "Skipped Stages": (a.skipped_stages || []).join(", "),
        "New Stages": (a.new_stages || []).join(", "),
        Delay: a.delay_label,
        "Approved By": a.approved_by || "",
        "Response Time": formatDuration(a.response_seconds),
        Status: a.status,
        "Admin Note": a.admin_note || "",
        Latitude: a.latitude ?? "",
        Longitude: a.longitude ?? ""
      })),
      exportName
    );
  };

  const handlePdf = () => {
    if (!filtered.length) return;
    exportEmergencyLogsToPDF(
      filtered.map((a) => ({ ...a, action_taken: actionTaken(a), response_label: formatDuration(a.response_seconds) })),
      exportName,
      `Filters: ${filterLabels.length ? filterLabels.join(" | ") : "None (all alerts)"}`
    );
  };

  return (
    <div className="view-traveller-master-container">
      <div className="view-traveller-box-wrapper">
        <div className="vm-breadcrumb-nav">
          <span className="link" onClick={() => navigate("/home")}>Dashboard</span>
          <span className="sep">/</span>
          <span className="current">Route & Stage Management</span>
          <span className="sep">/</span>
          <span className="current">Emergency Logs</span>
        </div>

        <div className="vm-page-header">
          <div className="vm-header-left">
            <div className="vm-title-row">
              <h2 className="vm-page-title">Emergency Logs</h2>
              <span className="vm-total-count-badge">{alerts.length} Total Alerts</span>
            </div>
            <p className="vm-page-subtitle">Every emergency reported by drivers, with the office response and full timeline</p>
          </div>
          <div className="vm-header-actions">
            <button type="button" className="vm-btn-secondary vm-btn-refresh" onClick={() => fetchAlerts()} disabled={isRefreshing}>
              <RotateCcw size={15} className={isRefreshing ? "spin-icon" : ""} />
              <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
            <button type="button" className="vm-btn-secondary vm-btn-excel" onClick={handleExcel} disabled={!filtered.length}>
              <FileSpreadsheet size={15} />
              <span>Excel Report</span>
            </button>
            <button type="button" className="vm-btn-secondary vm-btn-pdf" onClick={handlePdf} disabled={!filtered.length}>
              <FileText size={15} />
              <span>PDF Report</span>
            </button>
          </div>
        </div>

        {/* Stat cards */}
        <div className="ea-stats-grid">
          <div className={`ea-stat-card ${stats.active ? "is-hot" : ""}`}>
            <div className="ea-stat-icon icon-active"><Siren size={20} /></div>
            <div><span className="ea-stat-num">{stats.active}</span><span className="ea-stat-name">Active Alerts</span></div>
          </div>
          <div className="ea-stat-card">
            <div className="ea-stat-icon icon-resolved"><CheckCircle2 size={20} /></div>
            <div><span className="ea-stat-num">{stats.resolvedToday}</span><span className="ea-stat-name">Resolved Today</span></div>
          </div>
          <div className="ea-stat-card">
            <div className="ea-stat-icon icon-month"><CalendarDays size={20} /></div>
            <div><span className="ea-stat-num">{stats.thisMonth}</span><span className="ea-stat-name">This Month</span></div>
          </div>
          <div className="ea-stat-card">
            <div className="ea-stat-icon icon-response"><Timer size={20} /></div>
            <div>
              <span className="ea-stat-num">{formatDuration(stats.avgResponse)}</span>
              <span className="ea-stat-name">Avg Response Time (this month)</span>
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="ip-filter-panel ea-filter-panel">
          <div className="ip-filter-row">
            <span className="ip-filter-label">Status</span>
            <div className="ip-chip-group">
              <button type="button" className={`traveller-filter-chip ${statusFilter === "all" ? "active" : ""}`} onClick={() => setStatusFilter("all")}>
                All ({counts.statusAll})
              </button>
              {[...STATUS_CHIPS, ...(hasRejected ? [{ value: "Rejected", label: "Rejected (older)" }] : [])].map((c) => (
                <button
                  key={c.value}
                  type="button"
                  title={c.title}
                  className={`traveller-filter-chip ${statusFilter === c.value ? "active" : ""}`}
                  aria-pressed={statusFilter === c.value}
                  onClick={() => setStatusFilter(c.value)}
                >
                  {c.label} ({counts.status[c.value] || 0})
                </button>
              ))}
            </div>
          </div>

          <div className="ip-filter-row">
            <span className="ip-filter-label">Reason</span>
            <div className="ip-chip-group">
              <button type="button" className={`traveller-filter-chip ${reasonFilter === "all" ? "active" : ""}`} onClick={() => setReasonFilter("all")}>
                All ({counts.reasonAll})
              </button>
              {reasonOptions.map((r) => {
                const Icon = reasonIcon(r);
                return (
                  <button
                    key={r}
                    type="button"
                    className={`traveller-filter-chip ${reasonFilter === r ? "active" : ""}`}
                    aria-pressed={reasonFilter === r}
                    onClick={() => setReasonFilter(r)}
                  >
                    <Icon size={12} /> {r} ({counts.reason[r] || 0})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ip-filter-row ip-filter-row-tools">
            <div className="ip-search-wrap">
              <div className="ip-search-box">
                <Search size={14} />
                <input
                  type="text"
                  value={search}
                  placeholder="Search bus, driver or route..."
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setShowSuggestions(true);
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setShowSuggestions(false)}
                  aria-label="Search bus, driver or route"
                />
                {search && (
                  <button type="button" className="ip-search-clear" onClick={() => setSearch("")} aria-label="Clear search">
                    <X size={13} />
                  </button>
                )}
              </div>
              {showSuggestions && suggestions.length > 0 && (
                <ul className="ip-suggestions">
                  {suggestions.map((s) => (
                    <li key={s.value}>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setSearch(s.value.replace(/^Bus #/, ""));
                          setShowSuggestions(false);
                        }}
                      >
                        <span>{s.value}</span>
                        <small>{s.kind}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="ip-date-range">
              <CalendarRange size={15} className="ip-date-range-icon" />
              <input type="date" value={rangeFrom} onChange={(e) => { setRangeFrom(e.target.value); setPreset(""); }} aria-label="From date" />
              <span className="ip-date-sep">to</span>
              <input type="date" value={rangeTo} min={rangeFrom || undefined} onChange={(e) => { setRangeTo(e.target.value); setPreset(""); }} aria-label="To date" />
              {[
                { value: "today", label: "Today" },
                { value: "week", label: "This week" },
                { value: "month", label: "This month" }
              ].map((p) => (
                <button
                  key={p.value}
                  type="button"
                  className={`traveller-filter-chip ${preset === p.value ? "active" : ""}`}
                  aria-pressed={preset === p.value}
                  onClick={() => applyPreset(p.value)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <button type="button" className={`fleet-btn-reset-filters ${hasActiveFilters ? "active" : ""}`} onClick={resetFilters} disabled={!hasActiveFilters}>
              <RotateCcw size={13} />
              <span>Reset Filters</span>
            </button>
          </div>
          {!rangeValid && <p className="error-text">The "to" date must be on or after the "from" date.</p>}
        </div>

        {loadError && (
          <div className="ea-feedback danger"><AlertCircle size={15} /> {loadError}</div>
        )}

        {/* Table */}
        <div className="view-traveller-table-container">
          <table className="view-traveller-table ea-table">
            <thead>
              <tr>
                <th>TIME</th>
                <th>BUS</th>
                <th>ROUTE</th>
                <th>DRIVER</th>
                <th>REASON</th>
                <th>ACTION TAKEN</th>
                <th>DELAY</th>
                <th>APPROVED BY</th>
                <th>RESPONSE</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="10" className="traveller-table-empty">
                    <Loader2 size={24} className="spin-icon inline-icon" /> <span>Loading emergency logs...</span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan="10" className="traveller-table-empty">
                    <Siren size={28} style={{ color: "#94a3b8", marginBottom: 6 }} />
                    <p style={{ margin: 0, fontWeight: 600, color: "#475569" }}>
                      {alerts.length ? "No alerts match the selected filters." : "No emergencies have been reported yet."}
                    </p>
                    {hasActiveFilters && (
                      <button type="button" className="empty-state-reset-btn" onClick={resetFilters}>Reset All Filters</button>
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((a) => {
                  const Icon = reasonIcon(a.reason);
                  return (
                    <tr
                      key={a.id}
                      className={`ip-clickable-row ${a.status === "Sent" ? "ea-row-new" : ""}`}
                      tabIndex={0}
                      onClick={() => openAlert && openAlert(a.id)}
                      onKeyDown={(e) => e.key === "Enter" && openAlert && openAlert(a.id)}
                      title="Click for full details and timeline"
                    >
                      <td className="ip-nowrap">{formatDateTime(a.created_at)}</td>
                      <td><span className="traveller-bus-badge"><Bus size={11} /> Bus #{a.bus_id}</span></td>
                      <td>
                        <span className="traveller-route-badge"><RouteIcon size={11} /> {a.route_id}</span>
                      </td>
                      <td>
                        <div className="ip-company-cell">
                          <strong>{a.driver_name || "—"}</strong>
                          <small>{a.driver_id}</small>
                        </div>
                      </td>
                      <td><span className="ea-reason-cell"><Icon size={13} /> {a.reason}</span></td>
                      <td>
                        {a.action_label}
                        {a.replacement_bus_id && (
                          <div className="ea-muted"><BusFront size={11} /> Bus #{a.replacement_bus_id}</div>
                        )}
                      </td>
                      <td className="ip-nowrap">{a.delay_label}</td>
                      <td>{a.approved_by || "—"}</td>
                      <td className="ip-nowrap">{formatDuration(a.response_seconds)}</td>
                      <td><span className={`ea-status-badge ${statusClass(a.status)}`}>{a.status === "Sent" ? "Active" : a.status}</span></td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="view-traveller-pagination-footer">
          <span className="pagination-info-text">
            {filtered.length === 0 ? (
              "Showing 0 alerts"
            ) : (
              <>
                Showing <strong>{pageStart + 1}–{Math.min(pageStart + ITEMS_PER_PAGE, filtered.length)}</strong> of{" "}
                <strong>{filtered.length}</strong> alerts (Page {page} of {totalPages})
              </>
            )}
          </span>
          <div className="pagination-controls-group">
            <button type="button" className="page-nav-btn" disabled={page === 1 || !filtered.length} onClick={() => setCurrentPage(page - 1)}>
              <ChevronLeft size={14} /> <span>Previous</span>
            </button>
            {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
              let n = i + 1;
              if (totalPages > 7) {
                if (page > 4 && page < totalPages - 3) n = page - 3 + i;
                else if (page >= totalPages - 3) n = totalPages - 6 + i;
              }
              return (
                <button key={n} type="button" className={`page-num-btn ${page === n ? "active" : ""}`} onClick={() => setCurrentPage(n)}>
                  {n}
                </button>
              );
            })}
            <button type="button" className="page-nav-btn" disabled={page === totalPages || !filtered.length} onClick={() => setCurrentPage(page + 1)}>
              <span>Next</span> <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EmergencyLogs;
