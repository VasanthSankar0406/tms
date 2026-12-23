import {
  Construction,
  CarFront,
  Wrench,
  CloudRain,
  TrafficCone,
  Siren,
  HeartPulse,
  MoreHorizontal,
  Shuffle,
  OctagonX,
  BusFront
} from "lucide-react";

// Must match REASONS / ACTION_TYPES / DELAYS in Backend/models/emergencyAlertSchema.js
export const REASONS = [
  { value: "Road Block", icon: Construction },
  { value: "Accident", icon: CarFront },
  { value: "Breakdown", icon: Wrench },
  { value: "Flood/Heavy Rain", icon: CloudRain },
  { value: "Traffic Jam", icon: TrafficCone },
  { value: "Police Diversion", icon: Siren },
  { value: "Medical Emergency", icon: HeartPulse },
  { value: "Other", icon: MoreHorizontal }
];

export const reasonIcon = (reason) => REASONS.find((r) => r.value === reason)?.icon || MoreHorizontal;

export const ACTION_TYPES = [
  { value: "alternate_route", label: "Taking alternate route", short: "Alternate route", icon: Shuffle },
  { value: "bus_stopped", label: "Bus stopped", short: "Bus stopped", icon: OctagonX },
  { value: "need_replacement", label: "Need replacement bus", short: "Need replacement bus", icon: BusFront }
];

export const DELAYS = [
  { value: "10", label: "10 min" },
  { value: "20", label: "20 min" },
  { value: "30", label: "30 min" },
  { value: "60", label: "1 hr" },
  { value: "unknown", label: "Unknown" }
];

// Lifecycle shown to the driver and in the logs
export const STATUS_STEPS = ["Sent", "Acknowledged", "Approved", "Resolved"];
export const ACTIVE_STATUSES = ["Sent", "Acknowledged", "Approved"];

export const statusClass = (status) => `ea-status-${String(status || "").toLowerCase()}`;

export const mapsLink = (lat, lng) =>
  lat !== null && lat !== undefined && lng !== null && lng !== undefined
    ? `https://www.google.com/maps?q=${lat},${lng}`
    : null;

export const mapsEmbed = (lat, lng) => `https://maps.google.com/maps?q=${lat},${lng}&z=15&output=embed`;

/** e.g. "Bus #3 (R004) – Road Block near Round daana – Alternate route – Delay 20 min" */
export const alertSummary = (a) => {
  const parts = [`Bus #${a.bus_id}${a.route_id ? ` (${a.route_id})` : ""}`];
  const place = a.skipped_stages?.[0] ? ` near ${a.skipped_stages[0]}` : "";
  parts.push(`${a.reason}${place}`);
  if (a.action_label && a.action_label !== "—") parts.push(a.action_label);
  if (a.delay_label && a.delay_label !== "—") parts.push(`Delay ${a.delay_label}`);
  return parts.join(" – ");
};

export const formatDuration = (seconds) => {
  if (seconds === null || seconds === undefined) return "—";
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
};

export const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—";

export const timeAgo = (value) => {
  if (!value) return "";
  const secs = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  return hrs < 24 ? `${hrs} h ago` : formatDateTime(value);
};

// Who is acting on the admin side (stored at admin login)
export const adminName = () => {
  try {
    return localStorage.getItem("adminEmail") || "Transport Office";
  } catch (_) {
    return "Transport Office";
  }
};
