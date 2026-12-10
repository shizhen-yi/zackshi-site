import {useCallback, useEffect, useRef} from "react";
import {
  maxVisitEvents, maxVisibleTenths, visitSnapshotPath, type VisitAction, type VisitSnapshot,
} from "@/world/state/visit-events";

const endpoint = "/api/visit/v2";
const checkpointMs = 90_000;
type VisitKind = "checkpoint" | "exit";

// Tracking is opt-in for public clones. Set NEXT_PUBLIC_ENABLE_VISIT_TRACKING=1
// in the deployment that owns the archive before any browser request is made.
const trackingEnabled = process.env.NEXT_PUBLIC_ENABLE_VISIT_TRACKING === "1";

function externalReferrerHost() {
  if (!document.referrer || !URL.canParse(document.referrer)) return null;
  const url = new URL(document.referrer);
  return url.hostname === location.hostname ? null : url.hostname;
}

export function useVisitEvents(locale: string, initialTextEdition: boolean) {
  const record = useRef<((action: VisitAction) => void) | null>(null);
  useEffect(() => {
    if (!trackingEnabled) return;
    const preferences = navigator as Navigator & {globalPrivacyControl?: boolean};
    if (preferences.globalPrivacyControl || navigator.doNotTrack === "1" || !window.crypto) return;

    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, "0")).join("");
    const actions: VisitSnapshot["actions"] = [];
    const referrerHost = externalReferrerHost();
    let elapsed = 0;
    let visibleSince = document.visibilityState === "visible" ? performance.now() : null;
    let revision = 0;
    let sentVisible = -1;
    let sentActions = -1;
    let sentKind: VisitKind | undefined;
    let pending: string | undefined;
    let disposed = false;
    let retryTimer = 0;

    const visibleTenths = () => Math.min(maxVisibleTenths, Math.floor(
      (elapsed + (visibleSince === null ? 0 : performance.now() - visibleSince)) / 100,
    ));

    record.current = action => {
      if (actions.length < maxVisitEvents) actions.push({name:action, at:visibleTenths()});
    };

    function deliver(payload: string, attempt = 0) {
      const retry = () => {
        if (pending !== payload || disposed || attempt >= 2) return;
        retryTimer = window.setTimeout(() => deliver(payload, attempt + 1), 1000 * (attempt + 1));
      };
      void fetch(endpoint, {
        method:"POST", body:payload, keepalive:true,
        headers:{"Content-Type":"application/json"},
      }).then(result => {
        if (result.ok && pending === payload) pending = undefined;
        else if (result.status >= 500 || result.status === 429) retry();
      }, retry);
    }

    function flush(kind: VisitKind) {
      const visible = visibleTenths();
      if (visible === 0 && actions.length === 0) return;
      if (visible === sentVisible && actions.length === sentActions && kind === sentKind && !pending) return;
      if (visible !== sentVisible || actions.length !== sentActions || kind !== sentKind) {
        const data = visitSnapshotPath({
          id, revision:++revision, locale:locale === "en" ? "en" : "zh",
          edition:initialTextEdition ? "text" : "3d", visibleTenths:visible, actions,
        });
        pending = JSON.stringify({data, kind, referrerHost});
        sentVisible = visible;
        sentActions = actions.length;
        sentKind = kind;
      }
      if (!pending) return;
      window.clearTimeout(retryTimer);
      if (kind === "exit" && navigator.sendBeacon?.(endpoint, new Blob([pending], {type:"application/json"}))) {
        pending = undefined;
      } else {
        deliver(pending);
      }
    }

    function pause() {
      if (visibleSince !== null) {
        elapsed += performance.now() - visibleSince;
        visibleSince = null;
      }
      flush("exit");
    }

    function resume() {
      if (document.visibilityState === "visible") visibleSince ??= performance.now();
    }

    function onVisibility() {
      if (document.visibilityState === "visible") resume();
      else pause();
    }

    const checkpoints = window.setInterval(() => {
      if (visibleSince !== null) flush("checkpoint");
    }, checkpointMs);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", resume);
    return () => {
      window.clearInterval(checkpoints);
      window.clearTimeout(retryTimer);
      disposed = true;
      if (process.env.NODE_ENV === "production") pause();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", resume);
      record.current = null;
    };
  }, [locale, initialTextEdition]);

  return useCallback((action: VisitAction | undefined) => {
    if (action) record.current?.(action);
  }, []);
}
