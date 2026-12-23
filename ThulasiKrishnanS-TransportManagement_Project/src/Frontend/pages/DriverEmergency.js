import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  ArrowLeft,
  Siren,
  Bus,
  Route as RouteIcon,
  MapPin,
  LocateFixed,
  ExternalLink,
  Camera,
  Send,
  Loader2,
  X,
  Check,
  AlertCircle,
  MessageSquare,
  BusFront,
  RotateCcw
} from "lucide-react";
import { API_URL } from "../config";
import { connectSocket } from "../auth";
import {
  REASONS,
  ACTION_TYPES,
  DELAYS,
  STATUS_STEPS,
  ACTIVE_STATUSES,
  statusClass,
  mapsLink,
  formatDateTime,
  timeAgo
} from "../components/emergency/emergencyConfig";
import "../styles/EmergencyAlerts.css";

const MAX_PHOTO_SOURCE_BYTES = 15 * 1024 * 1024; // phone photos are resized before upload
const POLL_MS = 10000;

const emptyForm = {
  reason: "",
  action_type: "",
  skipped_stages: [],
  new_stages: [],
  route_description: "",
  delay: "",
  note: "",
  photo: null
};

/** Resize a photo to max 1280 px and re-encode as JPEG so it uploads quickly on mobile data. */
const resizePhoto = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the photo."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("This file is not a supported image."));
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.8));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

const DriverEmergency = () => {
  const navigate = useNavigate();
  const vehicleId = localStorage.getItem("vehicleId") || "";
  const staffcode = localStorage.getItem("staffcode") || "";
  const identifier = staffcode || vehicleId;

  const [trip, setTrip] = useState(null);
  const [tripError, setTripError] = useState("");
  const [loading, setLoading] = useState(true);
  const [alerts, setAlerts] = useState([]);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);

  const [gps, setGps] = useState({ status: "idle", lat: null, lng: null, error: "" });
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoInputRef = useRef(null);

  const latest = alerts[0] || null;
  const openAlert = latest && ACTIVE_STATUSES.includes(latest.status) ? latest : null;

  // ---- Data ----
  const fetchAlerts = useCallback(async () => {
    if (!identifier) return;
    try {
      const { data } = await axios.get(`${API_URL}/api/emergency-alerts/driver/${encodeURIComponent(identifier)}`);
      setAlerts(Array.isArray(data?.data) ? data.data : []);
    } catch (error) {
      console.warn("Could not load your alerts:", error.message);
    }
  }, [identifier]);

  useEffect(() => {
    if (!identifier) {
      setTripError("Please log in again — your driver details were not found.");
      setLoading(false);
      return;
    }
    Promise.all([
      axios
        .get(`${API_URL}/api/driver-assigned-trip/${encodeURIComponent(identifier)}`)
        .then(({ data }) => setTrip(data.data))
        .catch((error) => setTripError(error.response?.data?.message || "Could not load your bus and route.")),
      fetchAlerts()
    ]).finally(() => setLoading(false));
  }, [identifier, fetchAlerts]);

  // Live status: socket for instant updates, polling while an alert is open
  useEffect(() => {
    let socket;
    try {
      socket = connectSocket(API_URL, { timeout: 5000 });
      socket.on("emergencyAlertUpdated", (alert) => {
        if (String(alert.bus_id) === String(trip?.vehicleid || vehicleId) || String(alert.driver_id) === String(staffcode)) {
          setAlerts((prev) => [alert, ...prev.filter((a) => a.id !== alert.id)]);
        }
      });
    } catch (error) {
      console.warn("Socket unavailable, using polling:", error.message);
    }
    return () => socket && socket.disconnect();
  }, [trip, vehicleId, staffcode]);

  useEffect(() => {
    if (!openAlert) return undefined;
    const timer = setInterval(fetchAlerts, POLL_MS);
    return () => clearInterval(timer);
  }, [openAlert, fetchAlerts]);

  // ---- GPS ----
  const captureLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGps({ status: "error", lat: null, lng: null, error: "This browser cannot share location." });
      return;
    }
    setGps((g) => ({ ...g, status: "loading", error: "" }));
    navigator.geolocation.getCurrentPosition(
      (pos) => setGps({ status: "ok", lat: pos.coords.latitude, lng: pos.coords.longitude, error: "" }),
      (err) =>
        setGps({
          status: "error",
          lat: null,
          lng: null,
          error: err.code === 1 ? "Location permission was denied. Allow location and try again." : "Could not get your location. Try again."
        }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, []);

  const openForm = () => {
    setForm(emptyForm);
    setErrors({});
    setMessage(null);
    setShowForm(true);
    captureLocation();
  };

  // ---- Form helpers ----
  const update = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      Object.keys(patch).forEach((k) => delete next[k]);
      if ("skipped_stages" in patch || "new_stages" in patch || "route_description" in patch) delete next.route;
      return next;
    });
  };

  const toggleStage = (key, stage) => {
    const list = form[key];
    update({ [key]: list.includes(stage) ? list.filter((s) => s !== stage) : [...list, stage] });
  };

  const stageNames = useMemo(() => (trip?.stages || []).map((s) => s.stagename).filter(Boolean), [trip]);

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrors((x) => ({ ...x, photo: "Choose a photo (image file)." }));
      return;
    }
    if (file.size > MAX_PHOTO_SOURCE_BYTES) {
      setErrors((x) => ({ ...x, photo: "Photo is too large." }));
      return;
    }
    try {
      setPhotoBusy(true);
      update({ photo: await resizePhoto(file) });
    } catch (error) {
      setErrors((x) => ({ ...x, photo: error.message }));
    } finally {
      setPhotoBusy(false);
    }
  };

  const validate = () => {
    const e = {};
    if (!form.reason) e.reason = "Choose a reason.";
    if (!form.action_type) e.action_type = "Choose what you are doing.";
    if (!form.delay) e.delay = "Choose the expected delay.";
    if (
      form.action_type === "alternate_route" &&
      !form.skipped_stages.length &&
      !form.new_stages.length &&
      !form.route_description.trim()
    ) {
      e.route = "Pick the stages to skip / add, or describe the route.";
    }
    return e;
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    const e = validate();
    if (Object.keys(e).length) {
      setErrors(e);
      setMessage({ type: "danger", text: Object.values(e)[0] });
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      const { data } = await axios.post(`${API_URL}/api/emergency-alerts`, {
        driver_id: staffcode || undefined,
        bus_id: trip?.vehicleid || vehicleId,
        reason: form.reason,
        action_type: form.action_type,
        skipped_stages: form.action_type === "alternate_route" ? form.skipped_stages : [],
        new_stages: form.action_type === "alternate_route" ? form.new_stages : [],
        route_description: form.action_type === "alternate_route" ? form.route_description.trim() : "",
        delay: form.delay,
        note: form.note.trim(),
        photo: form.photo,
        latitude: gps.status === "ok" ? gps.lat : null,
        longitude: gps.status === "ok" ? gps.lng : null
      });
      setAlerts((prev) => [data.data, ...prev.filter((a) => a.id !== data.data.id)]);
      setShowForm(false);
      setMessage({ type: "success", text: data.message || "Alert sent to the transport office." });
      window.scrollTo?.(0, 0);
    } catch (error) {
      setMessage({ type: "danger", text: error.response?.data?.message || "Could not send the alert. Check your connection and try again." });
      if (error.response?.status === 409) fetchAlerts();
    } finally {
      setSubmitting(false);
    }
  };

  // ---- Render ----
  const stepIndex = latest ? STATUS_STEPS.indexOf(latest.status) : -1;

  return (
    <div className="ea-driver-page">
      <div className="driver-dashboard-content-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <button
            type="button"
            className="back-btn"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/driver-dashboard"))}
            aria-label="Back"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <p className="driver-dashboard-content-eyebrow">Driver Workspace</p>
            <h2>Emergency Route Change</h2>
          </div>
        </div>
      </div>

      {message && (
        <div className={`ea-feedback ${message.type}`} role="status">
          {message.type === "danger" ? <AlertCircle size={16} /> : <Check size={16} />} {message.text}
        </div>
      )}

      {loading ? (
        <div className="driver-dashboard-panel ea-driver-loading">
          <Loader2 size={20} className="spin-icon" /> Loading your bus details...
        </div>
      ) : (
        <>
          {/* Assigned bus, route & stages */}
          <section className="driver-dashboard-panel ea-trip-card">
            {tripError ? (
              <p className="ea-muted"><AlertCircle size={14} /> {tripError}</p>
            ) : (
              <>
                <div className="ea-trip-head">
                  <span className="ea-trip-pill"><Bus size={15} /> Bus #{trip.vehicleid}{trip.registrationno ? ` · ${trip.registrationno}` : ""}</span>
                  <span className="ea-trip-pill"><RouteIcon size={15} /> {trip.routeid ? `Route ${trip.routeid}` : "No route"}{trip.routename ? ` – ${trip.routename}` : ""}</span>
                </div>
                {stageNames.length > 0 ? (
                  <ol className="ea-stage-line" aria-label="Route stages">
                    {stageNames.map((s, i) => (
                      <li key={`${s}-${i}`}>{s}</li>
                    ))}
                  </ol>
                ) : (
                  <p className="ea-muted">No stages are listed for this route.</p>
                )}
              </>
            )}
          </section>

          {/* Live status of the latest alert */}
          {latest && !showForm && (
            <section className={`driver-dashboard-panel ea-live-card ${openAlert ? "is-open" : ""}`}>
              <div className="ea-live-head">
                <div>
                  <p className="ea-label">{openAlert ? "Your alert — live status" : "Last alert"}</p>
                  <strong>{latest.reason} · {latest.action_label}</strong>
                  <small> · sent {timeAgo(latest.created_at)}</small>
                </div>
                <span className={`ea-status-badge ${statusClass(latest.status)}`}>{latest.status}</span>
              </div>

              <ol className="ea-stepper" aria-label="Alert progress">
                {STATUS_STEPS.map((step, i) => (
                  <li key={step} className={i <= stepIndex ? "done" : ""} aria-current={i === stepIndex ? "step" : undefined}>
                    <span className="ea-step-dot">{i <= stepIndex ? <Check size={13} /> : i + 1}</span>
                    <span className="ea-step-label">{step}</span>
                  </li>
                ))}
              </ol>

              {latest.admin_note && (
                <div className="ea-admin-note">
                  <MessageSquare size={16} />
                  <div>
                    <p className="ea-label">Message from transport office</p>
                    <p>{latest.admin_note}</p>
                  </div>
                </div>
              )}
              {latest.replacement_bus_id && (
                <div className="ea-admin-note replacement">
                  <BusFront size={16} />
                  <div>
                    <p className="ea-label">Replacement bus assigned</p>
                    <p>Bus #{latest.replacement_bus_id} is coming.</p>
                  </div>
                </div>
              )}

              <ul className="ea-mini-timeline">
                {latest.status_history.map((h, i) => (
                  <li key={`${h.at}-${i}`}>
                    <span>{h.action}</span>
                    <small>{formatDateTime(h.at)}</small>
                  </li>
                ))}
              </ul>

              {openAlert && (
                <button type="button" className="ea-btn ea-btn-note" onClick={fetchAlerts}>
                  <RotateCcw size={14} /> Refresh status
                </button>
              )}
            </section>
          )}

          {/* Big red button */}
          {!showForm && !tripError && (
            <div className="ea-report-wrap">
              <button
                type="button"
                className="ea-report-btn"
                onClick={openForm}
                disabled={Boolean(openAlert)}
              >
                <Siren size={26} />
                <span>Report Emergency</span>
              </button>
              {openAlert && (
                <p className="ea-muted ea-center">You already have an open alert. The transport office must resolve it before you send a new one.</p>
              )}
            </div>
          )}

          {/* Report form */}
          {showForm && (
            <form className="driver-dashboard-panel ea-form" onSubmit={handleSubmit} noValidate>
              <div className="ea-form-head">
                <h3><Siren size={18} /> Report Emergency</h3>
                <button type="button" className="ea-icon-btn" onClick={() => setShowForm(false)} aria-label="Cancel">
                  <X size={18} />
                </button>
              </div>

              <fieldset className="ea-fieldset">
                <legend>What happened? <span className="req">*</span></legend>
                <div className="ea-reason-tiles">
                  {REASONS.map(({ value, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      className={`ea-reason-tile ${form.reason === value ? "active" : ""}`}
                      aria-pressed={form.reason === value}
                      onClick={() => update({ reason: value })}
                    >
                      <Icon size={24} />
                      <span>{value}</span>
                    </button>
                  ))}
                </div>
                {errors.reason && <span className="error-text">{errors.reason}</span>}
              </fieldset>

              <fieldset className="ea-fieldset">
                <legend>What are you doing? <span className="req">*</span></legend>
                <div className="ea-segmented" role="group">
                  {ACTION_TYPES.map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      className={form.action_type === value ? "active" : ""}
                      aria-pressed={form.action_type === value}
                      onClick={() => update({ action_type: value })}
                    >
                      <Icon size={16} /> {label}
                    </button>
                  ))}
                </div>
                {errors.action_type && <span className="error-text">{errors.action_type}</span>}
              </fieldset>

              {form.action_type === "alternate_route" && (
                <fieldset className="ea-fieldset ea-route-box">
                  <legend>Alternate route</legend>
                  {stageNames.length > 0 && (
                    <>
                      <p className="ea-label">Stages you will skip</p>
                      <div className="ea-chip-group">
                        {stageNames.map((s) => (
                          <button
                            key={`skip-${s}`}
                            type="button"
                            className={`ea-chip skip ${form.skipped_stages.includes(s) ? "active" : ""}`}
                            aria-pressed={form.skipped_stages.includes(s)}
                            onClick={() => toggleStage("skipped_stages", s)}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                      <p className="ea-label">New stages / stops you will cover</p>
                      <div className="ea-chip-group">
                        {stageNames
                          .filter((s) => !form.skipped_stages.includes(s))
                          .map((s) => (
                            <button
                              key={`new-${s}`}
                              type="button"
                              className={`ea-chip add ${form.new_stages.includes(s) ? "active" : ""}`}
                              aria-pressed={form.new_stages.includes(s)}
                              onClick={() => toggleStage("new_stages", s)}
                            >
                              {s}
                            </button>
                          ))}
                      </div>
                    </>
                  )}
                  <p className="ea-label">Or describe the route</p>
                  <input
                    type="text"
                    className="ea-input"
                    maxLength={500}
                    value={form.route_description}
                    onChange={(e) => update({ route_description: e.target.value })}
                    placeholder="e.g. Via bypass road, rejoining at Main Gate"
                  />
                  {errors.route && <span className="error-text">{errors.route}</span>}
                </fieldset>
              )}

              <fieldset className="ea-fieldset">
                <legend>Expected delay <span className="req">*</span></legend>
                <div className="ea-chip-group">
                  {DELAYS.map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      className={`ea-chip ${form.delay === d.value ? "active" : ""}`}
                      aria-pressed={form.delay === d.value}
                      onClick={() => update({ delay: d.value })}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                {errors.delay && <span className="error-text">{errors.delay}</span>}
              </fieldset>

              <fieldset className="ea-fieldset">
                <legend>Your location</legend>
                {gps.status === "loading" && (
                  <p className="ea-muted"><Loader2 size={14} className="spin-icon" /> Getting GPS location...</p>
                )}
                {gps.status === "ok" && (
                  <div className="ea-gps-ok">
                    <MapPin size={16} />
                    <span>{gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}</span>
                    <a href={mapsLink(gps.lat, gps.lng)} target="_blank" rel="noreferrer">
                      <ExternalLink size={13} /> Google Maps
                    </a>
                  </div>
                )}
                {gps.status === "error" && <p className="error-text">{gps.error}</p>}
                {gps.status !== "loading" && (
                  <button type="button" className="ea-btn ea-btn-note" onClick={captureLocation}>
                    <LocateFixed size={14} /> {gps.status === "ok" ? "Update location" : "Get my location"}
                  </button>
                )}
              </fieldset>

              <fieldset className="ea-fieldset">
                <legend>Note (optional)</legend>
                <textarea
                  className="ea-textarea"
                  rows={3}
                  maxLength={1000}
                  value={form.note}
                  onChange={(e) => update({ note: e.target.value })}
                  placeholder="Anything the transport office should know"
                />
              </fieldset>

              <fieldset className="ea-fieldset">
                <legend>Photo (optional)</legend>
                {form.photo ? (
                  <div className="ea-photo-preview">
                    <img src={form.photo} alt="Attached" />
                    <button type="button" className="ea-icon-btn" onClick={() => update({ photo: null })} aria-label="Remove photo">
                      <X size={16} />
                    </button>
                  </div>
                ) : (
                  <button type="button" className="ea-upload-btn" onClick={() => photoInputRef.current?.click()} disabled={photoBusy}>
                    {photoBusy ? <Loader2 size={18} className="spin-icon" /> : <Camera size={18} />}
                    {photoBusy ? "Preparing photo..." : "Take or choose a photo"}
                  </button>
                )}
                <input ref={photoInputRef} type="file" accept="image/*" capture="environment" hidden onChange={handlePhoto} />
                {errors.photo && <span className="error-text">{errors.photo}</span>}
              </fieldset>

              <button type="submit" className="ea-send-btn" disabled={submitting}>
                {submitting ? <Loader2 size={18} className="spin-icon" /> : <Send size={18} />}
                {submitting ? "Sending..." : "Send Emergency Alert"}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
};

export default DriverEmergency;
