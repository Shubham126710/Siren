import { useCallback, useEffect, useRef } from "react";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { fetchCloudPresets, syncPresetsToCloud } from "../lib/firebase";
import {
  fromOfflinePreset,
  mergePresetsLww,
  toOfflinePreset,
} from "../lib/presetSync";

const PUSH_DEBOUNCE_MS = 1200;

/**
 * Headless, offline-first two-way Cloud Firestore <-> local `profiles.json`
 * preset synchronizer. Never blocks hardware writes or UI rendering.
 */
export function PresetSyncController() {
  const { user, isAuthenticated } = useAuth();
  const {
    device,
    allCustomPresetRecords,
    replaceCustomPresetRecords,
    autoSyncPresets,
    cloudSyncState,
    setCloudSyncStatus,
    syncNowCounter,
  } = useApp();

  const recordsRef = useRef(allCustomPresetRecords);
  recordsRef.current = allCustomPresetRecords;

  const modelRef = useRef(device?.model ?? "A3004");
  modelRef.current = device?.model ?? "A3004";

  const hydratedUidRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const skipNextPushRef = useRef(false);

  const runTwoWaySync = useCallback(async () => {
    if (!user || !isAuthenticated) {
      setCloudSyncStatus("guest", null);
      return;
    }
    if (!autoSyncPresets) {
      setCloudSyncStatus("idle");
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setCloudSyncStatus("pending");
      return;
    }
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setCloudSyncStatus("syncing");

    try {
      const remoteRes = await fetchCloudPresets(user.uid);
      if (remoteRes.error) {
        setCloudSyncStatus("pending");
        return;
      }

      const localOffline = recordsRef.current.map(toOfflinePreset);
      const { merged, toPush, remoteApplied } = mergePresetsLww(
        localOffline,
        remoteRes.presets,
      );

      if (remoteApplied > 0) {
        skipNextPushRef.current = true;
        replaceCustomPresetRecords(merged.map(fromOfflinePreset));
      }

      if (toPush.length > 0) {
        const pushRes = await syncPresetsToCloud(user.uid, toPush, modelRef.current);
        if (pushRes.error) {
          setCloudSyncStatus("pending");
          return;
        }
      }

      setCloudSyncStatus("synced", Date.now());
    } catch {
      setCloudSyncStatus("pending");
    } finally {
      inFlightRef.current = false;
    }
  }, [autoSyncPresets, isAuthenticated, replaceCustomPresetRecords, setCloudSyncStatus, user]);

  // Initial pull + LWW merge on sign-in / launch.
  useEffect(() => {
    if (!isAuthenticated || !user) {
      hydratedUidRef.current = null;
      setCloudSyncStatus("guest", null);
      return;
    }
    if (!autoSyncPresets) {
      setCloudSyncStatus("idle");
      return;
    }
    if (hydratedUidRef.current === user.uid) return;
    hydratedUidRef.current = user.uid;
    void runTwoWaySync();
  }, [autoSyncPresets, isAuthenticated, runTwoWaySync, setCloudSyncStatus, user]);

  // Manual `Sync Now` trigger from 07 / Settings.
  const prevCounterRef = useRef(syncNowCounter);
  useEffect(() => {
    if (syncNowCounter === prevCounterRef.current) return;
    prevCounterRef.current = syncNowCounter;
    void runTwoWaySync();
  }, [runTwoWaySync, syncNowCounter]);

  // Debounced background push on local preset create / edit / delete tombstone.
  useEffect(() => {
    if (!isAuthenticated || !user || !autoSyncPresets) return;
    if (hydratedUidRef.current !== user.uid) return;
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false;
      return;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void runTwoWaySync();
    }, PUSH_DEBOUNCE_MS);
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [allCustomPresetRecords, autoSyncPresets, isAuthenticated, runTwoWaySync, user]);

  // Retry pending sync automatically when returning online or regaining window focus.
  useEffect(() => {
    if (!isAuthenticated || !user || !autoSyncPresets) return;
    const retryIfPending = () => {
      if (cloudSyncState === "pending") {
        void runTwoWaySync();
      }
    };
    window.addEventListener("online", retryIfPending);
    window.addEventListener("focus", retryIfPending);
    return () => {
      window.removeEventListener("online", retryIfPending);
      window.removeEventListener("focus", retryIfPending);
    };
  }, [autoSyncPresets, cloudSyncState, isAuthenticated, runTwoWaySync, user]);

  return null;
}
