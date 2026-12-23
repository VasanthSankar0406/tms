import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { API_URL } from "../../config";
import { connectSocket } from "../../auth";
import { ACTIVE_STATUSES } from "./emergencyConfig";

const POLL_MS = 10000;
const byNewest = (a, b) => new Date(b.created_at) - new Date(a.created_at);
const signatureOf = (list) => list.map((a) => `${a.id}:${a.status}:${a.updated_at}`).join("|");

/**
 * Live list of open emergency alerts for the admin side.
 * Socket.IO gives instant updates; polling every 10 s is the fallback if the socket is down.
 *
 * Returns:
 *  alerts       – open alerts (Sent / Acknowledged / Approved), newest first
 *  newAlert     – { alert, at } for the most recent alert that arrived after page load (drives the sound)
 *  lastChangeAt – timestamp that changes whenever any alert is created or updated (pages can refetch on it)
 *  upsert       – merge an alert returned by an admin action
 *  refresh      – reload now
 */
export default function useEmergencyAlerts() {
  const [alerts, setAlerts] = useState([]);
  const [newAlert, setNewAlert] = useState(null);
  const [lastChangeAt, setLastChangeAt] = useState(0);
  const knownIds = useRef(null); // null until the first load, so existing alerts don't ring
  const signature = useRef("");

  const remember = useCallback((alert) => {
    if (!knownIds.current) return false;
    if (knownIds.current.has(alert.id)) return false;
    knownIds.current.add(alert.id);
    return true;
  }, []);

  const upsert = useCallback((alert) => {
    if (!alert) return;
    setAlerts((prev) => {
      const rest = prev.filter((a) => a.id !== alert.id);
      return ACTIVE_STATUSES.includes(alert.status) ? [alert, ...rest].sort(byNewest) : rest;
    });
    setLastChangeAt(Date.now());
  }, []);

  const refresh = useCallback(async () => {
    try {
      const { data } = await axios.get(`${API_URL}/api/emergency-alerts`, { params: { active: 1 } });
      const list = (Array.isArray(data?.data) ? data.data : []).sort(byNewest);

      if (!knownIds.current) {
        knownIds.current = new Set(list.map((a) => a.id));
      } else {
        list.forEach((a) => {
          if (remember(a)) setNewAlert({ alert: a, at: Date.now() });
        });
      }

      const sig = signatureOf(list);
      if (sig !== signature.current) {
        signature.current = sig;
        setAlerts(list);
        setLastChangeAt(Date.now());
      }
    } catch (error) {
      console.warn("Could not load emergency alerts:", error.message);
    }
  }, [remember]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, POLL_MS);

    let socket;
    try {
      socket = connectSocket(API_URL, { timeout: 5000 });
      socket.on("emergencyAlertCreated", (alert) => {
        if (remember(alert)) setNewAlert({ alert, at: Date.now() });
        upsert(alert);
      });
      socket.on("emergencyAlertUpdated", (alert) => upsert(alert));
    } catch (error) {
      console.warn("Emergency socket unavailable, using polling only:", error.message);
    }

    return () => {
      clearInterval(timer);
      if (socket) socket.disconnect();
    };
  }, [refresh, remember, upsert]);

  return { alerts, newAlert, lastChangeAt, upsert, refresh };
}
