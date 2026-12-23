import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  X,
  Phone,
  Bus,
  Route as RouteIcon,
  MapPin,
  ExternalLink,
  Clock,
  Timer,
  Loader2,
  CheckCheck,
  ThumbsUp,
  BusFront,
  ShieldCheck,
  MessageSquare,
  Search,
  AlertCircle,
  Image as ImageIcon
} from "lucide-react";
import { API_URL } from "../../config";
import {
  ACTIVE_STATUSES,
  reasonIcon,
  statusClass,
  mapsLink,
  mapsEmbed,
  formatDateTime,
  formatDuration,
  timeAgo,
  adminName
} from "./emergencyConfig";
import "../../styles/EmergencyAlerts.css";

/**
 * Side drawer with the full details of one emergency alert and the admin actions.
 * Props: alertId, onClose(), onChanged(updatedAlert)
 */
const EmergencyAlertDrawer = ({ alertId, onClose, onChanged }) => {
  const [alert, setAlert] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [adminNote, setAdminNote] = useState("");
  const [busQuery, setBusQuery] = useState("");
  const [showBusSuggestions, setShowBusSuggestions] = useState(false);
  const [vehicles, setVehicles] = useState([]);
  const [busyAction, setBusyAction] = useState("");
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    setFeedback(null);
    axios
      .get(`${API_URL}/api/emergency-alerts/${alertId}`)
      .then(({ data }) => {
        if (cancelled) return;
        setAlert(data.data);
        setAdminNote(data.data?.admin_note || "");
        setBusQuery(data.data?.replacement_bus_id || "");
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error.response?.data?.message || "Could not load this alert.");
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [alertId]);

  useEffect(() => {
    axios
      .get(`${API_URL}/getVehicle`)
      .then(({ data }) => setVehicles(Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : []))
      .catch(() => setVehicles([]));
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Replacement bus suggestions (any bus except the one in trouble)
  const busSuggestions = useMemo(() => {
    const q = busQuery.trim().toLowerCase();
    return vehicles
      .filter((v) => String(v.vehicleid) !== String(alert?.bus_id))
      .filter((v) =>
        !q ||
        `${v.vehicleid} ${v.registrationno || ""} ${v.routeid || ""} ${v.vehicletype || ""}`.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [vehicles, busQuery, alert]);

  const runAction = async (action, extra = {}) => {
    setBusyAction(action);
    setFeedback(null);
    try {
      const { data } = await axios.put(`${API_URL}/api/emergency-alerts/${alert.id}/status`, {
        action,
        admin_note: adminNote,
        admin_name: adminName(),
        ...extra
      });
      setAlert((prev) => ({ ...data.data, photo: prev?.photo }));
      setFeedback({ type: "success", text: data.message });
      if (onChanged) onChanged(data.data);
    } catch (error) {
      setFeedback({ type: "danger", text: error.response?.data?.message || "Could not update the alert." });
    } finally {
      setBusyAction("");
    }
  };

  const isOpen = alert && ACTIVE_STATUSES.includes(alert.status);
  const ReasonIcon = alert ? reasonIcon(alert.reason) : null;
  const mapUrl = alert ? mapsLink(alert.latitude, alert.longitude) : null;

  return (
    <div className="ea-drawer-overlay" onClick={onClose}>
      <aside className="ea-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Emergency alert details">
        <div className="ea-drawer-header">
          <div>
            <p className="ea-drawer-kicker">{alert?.request_id || "Emergency alert"}</p>
            <h3>
              {alert ? (
                <>
                  {ReasonIcon && <ReasonIcon size={20} />} {alert.reason}
                </>
              ) : (
                "Loading..."
              )}
            </h3>
            {alert && (
              <div className="ea-drawer-badges">
                <span className={`ea-status-badge ${statusClass(alert.status)}`}>{alert.status}</span>
                <span className="ea-muted-light">
                  <Clock size={12} /> {formatDateTime(alert.created_at)} · {timeAgo(alert.created_at)}
                </span>
              </div>
            )}
          </div>
          <button type="button" className="traveller-modal-close-btn" onClick={onClose} aria-label="Close details">
            <X size={20} />
          </button>
        </div>

        <div className="ea-drawer-body">
          {loading ? (
            <div className="ea-drawer-loading">
              <Loader2 size={22} className="spin-icon" /> Loading alert...
            </div>
          ) : loadError ? (
            <div className="ea-feedback danger"><AlertCircle size={15} /> {loadError}</div>
          ) : (
            <>
              {/* Driver & bus */}
              <section className="ea-section">
                <div className="ea-driver-card">
                  <div>
                    <p className="ea-label">Driver</p>
                    <strong>{alert.driver_name || "Assigned Driver"}</strong>
                    <small> · {alert.driver_id}</small>
                  </div>
                  {alert.driver_phone ? (
                    <a className="ea-call-btn" href={`tel:${alert.driver_phone}`} title="Call the driver">
                      <Phone size={15} /> {alert.driver_phone}
                    </a>
                  ) : (
                    <span className="ea-muted">No phone on record</span>
                  )}
                </div>
                <div className="ea-detail-grid">
                  <div>
                    <p className="ea-label">Bus</p>
                    <span className="traveller-bus-badge"><Bus size={11} /> Bus #{alert.bus_id}</span>
                  </div>
                  <div>
                    <p className="ea-label">Route</p>
                    <span className="traveller-route-badge">
                      <RouteIcon size={11} /> {alert.route_id}
                      {alert.route_name ? ` – ${alert.route_name}` : ""}
                    </span>
                  </div>
                  <div>
                    <p className="ea-label">Action</p>
                    <strong>{alert.action_label}</strong>
                  </div>
                  <div>
                    <p className="ea-label">Expected delay</p>
                    <strong>{alert.delay_label}</strong>
                  </div>
                  <div>
                    <p className="ea-label">Response time</p>
                    <strong>{formatDuration(alert.response_seconds)}</strong>
                  </div>
                  <div>
                    <p className="ea-label">Approved by</p>
                    <strong>{alert.approved_by || "—"}</strong>
                  </div>
                  {alert.replacement_bus_id && (
                    <div className="span-2">
                      <p className="ea-label">Replacement bus</p>
                      <span className="traveller-bus-badge"><BusFront size={11} /> Bus #{alert.replacement_bus_id}</span>
                    </div>
                  )}
                </div>
              </section>

              {/* Route change */}
              {(alert.skipped_stages.length > 0 || alert.new_stages.length > 0 || alert.route_description) && (
                <section className="ea-section">
                  <h4 className="ea-section-title"><RouteIcon size={14} /> Route change</h4>
                  {alert.skipped_stages.length > 0 && (
                    <div className="ea-stage-row">
                      <span className="ea-label">Skipping</span>
                      {alert.skipped_stages.map((s) => (
                        <span key={s} className="ea-stage-chip skipped">{s}</span>
                      ))}
                    </div>
                  )}
                  {alert.new_stages.length > 0 && (
                    <div className="ea-stage-row">
                      <span className="ea-label">New stops</span>
                      {alert.new_stages.map((s) => (
                        <span key={s} className="ea-stage-chip added">{s}</span>
                      ))}
                    </div>
                  )}
                  {alert.route_description && <p className="ea-text">{alert.route_description}</p>}
                </section>
              )}

              {alert.note && (
                <section className="ea-section">
                  <h4 className="ea-section-title"><MessageSquare size={14} /> Driver note</h4>
                  <p className="ea-text">{alert.note}</p>
                </section>
              )}

              {/* Location */}
              <section className="ea-section">
                <h4 className="ea-section-title"><MapPin size={14} /> Location</h4>
                {mapUrl ? (
                  <>
                    <iframe
                      className="ea-map"
                      title="Bus location"
                      src={mapsEmbed(alert.latitude, alert.longitude)}
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                    <a href={mapUrl} target="_blank" rel="noreferrer" className="ea-link">
                      <ExternalLink size={13} /> Open in Google Maps ({alert.latitude.toFixed(5)}, {alert.longitude.toFixed(5)})
                    </a>
                  </>
                ) : (
                  <p className="ea-muted">{alert.location_text || "No GPS location was shared."}</p>
                )}
              </section>

              {/* Photo */}
              {alert.photo && (
                <section className="ea-section">
                  <h4 className="ea-section-title"><ImageIcon size={14} /> Photo</h4>
                  <a href={alert.photo} target="_blank" rel="noreferrer">
                    <img className="ea-photo" src={alert.photo} alt={`Reported ${alert.reason}`} />
                  </a>
                </section>
              )}

              {/* Admin actions */}
              <section className="ea-section ea-actions-panel">
                <h4 className="ea-section-title"><ShieldCheck size={14} /> Transport office actions</h4>
                <label className="ea-label" htmlFor="ea-admin-note">Note for the driver (visible on their screen)</label>
                <textarea
                  id="ea-admin-note"
                  className="ea-textarea"
                  rows={3}
                  maxLength={1000}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  placeholder="e.g. Take the bypass via Ettayapuram Road. Replacement bus on the way."
                />

                {isOpen ? (
                  <>
                    <div className="ea-action-buttons">
                      {alert.status === "Sent" && (
                        <button type="button" className="ea-btn ea-btn-ack" onClick={() => runAction("acknowledge")} disabled={!!busyAction}>
                          {busyAction === "acknowledge" ? <Loader2 size={14} className="spin-icon" /> : <CheckCheck size={14} />} Acknowledge
                        </button>
                      )}
                      {alert.status !== "Approved" && (
                        <button type="button" className="ea-btn ea-btn-approve" onClick={() => runAction("approve")} disabled={!!busyAction}>
                          {busyAction === "approve" ? <Loader2 size={14} className="spin-icon" /> : <ThumbsUp size={14} />}
                          {alert.action_type === "alternate_route" ? " Approve Route Change" : " Approve"}
                        </button>
                      )}
                      <button type="button" className="ea-btn ea-btn-resolve" onClick={() => runAction("resolve")} disabled={!!busyAction}>
                        {busyAction === "resolve" ? <Loader2 size={14} className="spin-icon" /> : <ShieldCheck size={14} />} Mark Resolved
                      </button>
                      <button type="button" className="ea-btn ea-btn-note" onClick={() => runAction("note")} disabled={!!busyAction || !adminNote.trim()}>
                        {busyAction === "note" ? <Loader2 size={14} className="spin-icon" /> : <MessageSquare size={14} />} Send note only
                      </button>
                    </div>

                    <div className="ea-replacement">
                      <p className="ea-label">Assign replacement bus</p>
                      <div className="ea-replacement-row">
                        <div className="ea-suggest-wrap">
                          <div className="ea-search-box">
                            <Search size={14} />
                            <input
                              type="text"
                              value={busQuery}
                              onChange={(e) => {
                                setBusQuery(e.target.value);
                                setShowBusSuggestions(true);
                              }}
                              onFocus={() => setShowBusSuggestions(true)}
                              onBlur={() => setShowBusSuggestions(false)}
                              placeholder="Search bus no, registration or route..."
                              aria-label="Search replacement bus"
                            />
                          </div>
                          {showBusSuggestions && busSuggestions.length > 0 && (
                            <ul className="ea-suggestions" role="listbox">
                              {busSuggestions.map((v) => (
                                <li key={v.vehicleid}>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setBusQuery(String(v.vehicleid));
                                      setShowBusSuggestions(false);
                                    }}
                                  >
                                    <span>Bus #{v.vehicleid} {v.registrationno ? `· ${v.registrationno}` : ""}</span>
                                    <small>{v.routeid ? `Route ${v.routeid}` : "Spare / no route"}</small>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <button
                          type="button"
                          className="ea-btn ea-btn-replace"
                          onClick={() => runAction("assign_replacement", { replacement_bus_id: busQuery.trim() })}
                          disabled={!!busyAction || !busQuery.trim()}
                        >
                          {busyAction === "assign_replacement" ? <Loader2 size={14} className="spin-icon" /> : <BusFront size={14} />} Assign
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="ea-action-buttons">
                    <p className="ea-muted">This alert is {alert.status.toLowerCase()}. You can still send a note.</p>
                    <button type="button" className="ea-btn ea-btn-note" onClick={() => runAction("note")} disabled={!!busyAction || !adminNote.trim()}>
                      <MessageSquare size={14} /> Send note
                    </button>
                  </div>
                )}

                {feedback && (
                  <div className={`ea-feedback ${feedback.type}`} role="status">
                    {feedback.type === "danger" ? <AlertCircle size={15} /> : <CheckCheck size={15} />} {feedback.text}
                  </div>
                )}
              </section>

              {/* Timeline */}
              <section className="ea-section">
                <h4 className="ea-section-title"><Timer size={14} /> Timeline</h4>
                <ol className="ea-timeline">
                  {alert.status_history.map((h, i) => (
                    <li key={`${h.at}-${i}`} className={statusClass(h.status)}>
                      <span className="ea-timeline-dot" />
                      <div>
                        <strong>{h.action}</strong>
                        <small>
                          {formatDateTime(h.at)}
                          {h.by ? ` · ${h.by}` : ""}
                        </small>
                        {h.note && <p className="ea-timeline-note">“{h.note}”</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
};

export default EmergencyAlertDrawer;
