import React, { useEffect, useRef, useState } from "react";
import { Bell, BellRing, Siren, Volume2, VolumeX, X } from "lucide-react";
import { alertSummary, reasonIcon, statusClass, timeAgo } from "./emergencyConfig";
import "../../styles/EmergencyAlerts.css";

const SOUND_KEY = "emergencyAlertSound";

const soundEnabled = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch (_) {
    return true;
  }
};

/**
 * Short urgent two-tone beep (no audio file needed).
 * Browsers only allow sound after the user has interacted with the page once.
 */
export const playAlertSound = () => {
  if (!soundEnabled()) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tones = [880, 660, 880, 660, 880, 660];
    tones.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.18;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.15, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.17);
    });
    setTimeout(() => ctx.close(), tones.length * 180 + 300);
  } catch (error) {
    console.warn("Could not play alert sound:", error.message);
  }
};

/**
 * Red banner shown at the top of every admin page while an alert is waiting
 * for acknowledgement (status "Sent").
 */
export const EmergencyBanner = ({ alerts, onOpen }) => {
  const [dismissed, setDismissed] = useState(() => new Set());
  const waiting = alerts.filter((a) => a.status === "Sent" && !dismissed.has(a.id));
  if (!waiting.length) return null;
  const top = waiting[0];
  const Icon = reasonIcon(top.reason);

  return (
    <div className="ea-banner" role="alert" aria-live="assertive">
      <span className="ea-banner-icon"><Siren size={18} /></span>
      <button type="button" className="ea-banner-text" onClick={() => onOpen(top.id)} title="Open alert details">
        <strong>EMERGENCY</strong>
        <span className="ea-banner-summary">
          <Icon size={14} /> {alertSummary(top)}
        </span>
        <small>{timeAgo(top.created_at)}</small>
      </button>
      {waiting.length > 1 && <span className="ea-banner-more">+{waiting.length - 1} more</span>}
      <button type="button" className="ea-banner-view" onClick={() => onOpen(top.id)}>
        View
      </button>
      <button
        type="button"
        className="ea-banner-close"
        onClick={() => setDismissed((prev) => new Set(prev).add(top.id))}
        aria-label="Hide this banner (the alert stays open in the bell)"
        title="Hide banner (alert stays in the bell list)"
      >
        <X size={16} />
      </button>
    </div>
  );
};

/** Bell with the count of open alerts and a quick list. */
export const EmergencyBell = ({ alerts, onOpen, newAlert }) => {
  const [open, setOpen] = useState(false);
  const [sound, setSound] = useState(soundEnabled);
  const [ringing, setRinging] = useState(false);
  const wrapRef = useRef(null);

  // Ring + sound for every alert that arrives after page load
  useEffect(() => {
    if (!newAlert) return undefined;
    playAlertSound();
    setRinging(true);
    const t = setTimeout(() => setRinging(false), 4000);
    return () => clearTimeout(t);
  }, [newAlert]);

  useEffect(() => {
    if (!open) return undefined;
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    try {
      localStorage.setItem(SOUND_KEY, next ? "on" : "off");
    } catch (_) {
      /* ignore */
    }
    if (next) playAlertSound();
  };

  const count = alerts.length;
  const BellIcon = ringing ? BellRing : Bell;

  return (
    <div className="ea-bell-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`ea-bell-btn ${count ? "has-alerts" : ""} ${ringing ? "ringing" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-label={`${count} open emergency alert${count === 1 ? "" : "s"}`}
        title="Emergency alerts"
      >
        <BellIcon size={18} />
        {count > 0 && <span className="ea-bell-count">{count > 99 ? "99+" : count}</span>}
      </button>

      {open && (
        <div className="ea-bell-popover" role="dialog" aria-label="Open emergency alerts">
          <div className="ea-bell-popover-head">
            <strong>Emergency alerts</strong>
            <button type="button" className="ea-sound-btn" onClick={toggleSound} title={sound ? "Mute alert sound" : "Turn alert sound on"}>
              {sound ? <Volume2 size={14} /> : <VolumeX size={14} />} {sound ? "Sound on" : "Muted"}
            </button>
          </div>
          {count === 0 ? (
            <p className="ea-bell-empty">No open alerts.</p>
          ) : (
            <ul className="ea-bell-list">
              {alerts.map((a) => {
                const Icon = reasonIcon(a.reason);
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpen(a.id);
                      }}
                    >
                      <span className="ea-bell-item-icon"><Icon size={15} /></span>
                      <span className="ea-bell-item-text">
                        <strong>{alertSummary(a)}</strong>
                        <small>{a.driver_name || a.driver_id} · {timeAgo(a.created_at)}</small>
                      </span>
                      <span className={`ea-status-badge ${statusClass(a.status)}`}>{a.status}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
