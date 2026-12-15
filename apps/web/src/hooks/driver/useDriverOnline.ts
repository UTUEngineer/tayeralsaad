import { useCallback, useEffect, useState } from "react";

import { useAuthStore } from "@/features/auth/store";
import { postDriverLocationApi, postDriverOnlineStatusApi } from "@/features/drivers/api";

const KEY = "tairalsaad_driver_online";

export function useDriverOnline() {
  const token = useAuthStore((s) => s.accessToken);
  const role = useAuthStore((s) => s.user?.role);
  const isDriver = role === "DRIVER" || role === "ADMIN";
  const [online, setOnlineState] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem(KEY);
      if (v === "0") return false;
      if (v === "1") return true;
    } catch {
      /* ignore */
    }
    return true;
  });

  // Sync online state to backend whenever driver opens dashboard or toggles online
  useEffect(() => {
    if (!token || !isDriver) return;
    void postDriverOnlineStatusApi(online).catch(() => undefined);
  }, [token, isDriver, online]);

  // Share browser GPS location while online so nearest-driver dispatch can match accurately
  useEffect(() => {
    if (!token || !isDriver || !online) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return;

    let stopped = false;
    const pushPosition = () => {
      if (stopped) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void postDriverLocationApi(pos.coords.latitude, pos.coords.longitude).catch((err: { response?: { status?: number } }) => {
            if (err?.response?.status === 401 || err?.response?.status === 403) {
              stopped = true;
            }
          });
        },
        () => undefined,
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
      );
    };

    pushPosition();
    const timer = window.setInterval(pushPosition, 45_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [token, isDriver, online]);

  const setOnline = useCallback((next: boolean) => {
    setOnlineState(next);
    try {
      localStorage.setItem(KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);

  return { online, setOnline };
}
