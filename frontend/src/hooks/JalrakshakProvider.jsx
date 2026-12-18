import { useEffect, useState, useCallback } from 'react';
import { fetchMonitoringSnapshot } from '../services/monitoringService';
import { fetchAlerts } from '../services/alertService';
import { fetchDecisionRecommendations } from '../services/decisionService';
import { apiClient } from '../services/apiClient';
import { supabase } from '../lib/supabaseClient';
import { JalrakshakContext } from './useJalrakshakData';

export function JalrakshakProvider({ children }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [decisions, setDecisions] = useState([]);
  const [inspectedStationId, setInspectedStationId] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferences, setPreferences] = useState({
    autoRefreshSec: 60,
    showClusteringByDefault: true,
    showForecastConfidence: true,
  });

  const refreshData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Trigger backend live India-WRIS sync if backend server is running
      await apiClient.post('/analytics/sync-live').catch(() => null);
      const [monData, alertData, decisionData] = await Promise.all([
        fetchMonitoringSnapshot(),
        fetchAlerts(),
        fetchDecisionRecommendations(),
      ]);
      setSnapshot(monData);
      setAlerts(alertData);
      setDecisions(decisionData);
    } catch (err) {
      setError(err?.message || 'Failed to load groundwater telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetchMonitoringSnapshot(),
      fetchAlerts(),
      fetchDecisionRecommendations(),
    ])
      .then(([monData, alertData, decisionData]) => {
        if (!mounted) return;
        setSnapshot(monData);
        setAlerts(alertData);
        setDecisions(decisionData);
        setError(null);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.message || 'Failed to load groundwater telemetry.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const channel = supabase
      .channel('stations-live-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stations' },
        () => {
          fetchMonitoringSnapshot().then((monData) => {
            if (mounted) setSnapshot(monData);
          });
        }
      )
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, []);

  const updateAlertStatus = useCallback((alertId, nextStatus) => {
    setAlerts((prev) =>
      prev.map((a) =>
        a.id === alertId
          ? {
              ...a,
              status: nextStatus,
              resolvedAt: nextStatus === 'Resolved' ? new Date().toISOString() : a.resolvedAt,
            }
          : a
      )
    );
  }, []);

  const updateDecisionStatus = useCallback((decisionId, nextStatus) => {
    setDecisions((prev) =>
      prev.map((d) => (d.id === decisionId ? { ...d, status: nextStatus } : d))
    );
  }, []);

  const inspectedStation =
    snapshot?.stations?.find((s) => s.id === inspectedStationId) || null;

  const activeAlertsCount = alerts.filter((a) => a.status !== 'Resolved').length;

  const value = {
    loading,
    error,
    refreshData,
    stations: snapshot?.stations || [],
    summary: snapshot
      ? { ...snapshot.summary, activeAlertsCount }
      : null,
    backendHealth: snapshot?.backendHealth || null,
    supabaseHealth: snapshot?.supabaseHealth || null,
    provenance: snapshot?.provenance || null,
    alerts,
    updateAlertStatus,
    decisions,
    updateDecisionStatus,
    inspectedStation,
    openStationDrawer: (stationId) => setInspectedStationId(stationId),
    closeStationDrawer: () => setInspectedStationId(null),
    settingsOpen,
    setSettingsOpen,
    preferences,
    setPreferences,
  };

  return (
    <JalrakshakContext.Provider value={value}>
      {children}
    </JalrakshakContext.Provider>
  );
}
