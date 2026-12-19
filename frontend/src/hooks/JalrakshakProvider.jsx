import { useEffect, useState, useCallback, useMemo } from 'react';
import { fetchMonitoringSnapshot } from '../services/monitoringService';
import { fetchAlerts } from '../services/alertService';
import {
  fetchDecisionRecommendations,
  fetchActionSummary,
  performActionWorkflow,
  createOfficialDirective,
  uploadEvidenceFile,
} from '../services/decisionService';
import { fetchOfficersList } from '../services/officerService';
import {
  fetchAuthContext,
  notifyBackendLogout,
  updateAlertStatusApi,
} from '../services/governanceService';
import { apiClient, setApiAuthToken } from '../services/apiClient';
import { supabase } from '../lib/supabaseClient';
import {
  PERMISSIONS,
  VALID_ROLES,
  getPermissionsForRole,
  hasPermission,
  isJurisdictionScopedRole,
} from '../config/rbac';
import { JalrakshakContext } from './useJalrakshakData';

function stationMatchesJurisdiction(station, jurisdictions) {
  if (!jurisdictions || jurisdictions.length === 0) return false;
  const stTehsil = String(station.tehsil || '').trim().toLowerCase();
  const stName = String(station.name || '').trim().toLowerCase();
  const stLocation = String(station.location || '').trim().toLowerCase();

  return jurisdictions.some((j) => {
    if (j.station_id && j.station_id === station.id) return true;
    const area = String(j.area_name || '').trim().toLowerCase();
    if (!area) return false;
    if (area.includes('all')) return true;
    return stTehsil === area || stName === area || stLocation.includes(area);
  });
}

export function JalrakshakProvider({ children }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [decisions, setDecisions] = useState([]);
  const [officers, setOfficers] = useState([]);
  const [actionSummary, setActionSummary] = useState(null);
  const [inspectedStationId, setInspectedStationId] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferences, setPreferences] = useState({
    autoRefreshSec: 60,
    showClusteringByDefault: true,
    showForecastConfidence: true,
  });

  // Mandatory Supabase Auth state
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [officerProfile, setOfficerProfile] = useState(null);
  const [officerJurisdictions, setOfficerJurisdictions] = useState([]);
  const [backendPermissions, setBackendPermissions] = useState(null);

  const loadRoleData = useCallback(async (activeSession) => {
    const token = activeSession?.access_token;
    setApiAuthToken(token);

    if (!token) {
      setOfficerProfile(null);
      setOfficerJurisdictions([]);
      setBackendPermissions(null);
      setOfficers([]);
      setActionSummary(null);
      setDecisions([]);
      return;
    }

    const role = activeSession.user?.app_metadata?.role;
    try {
      const me = await fetchAuthContext(token);
      setOfficerProfile(me.profile || null);
      setOfficerJurisdictions(me.jurisdictions || []);
      setBackendPermissions(Array.isArray(me.permissions) ? me.permissions : null);
    } catch {
      setOfficerProfile(null);
      setOfficerJurisdictions([]);
      setBackendPermissions(null);
    }

    const [monData, alertData] = await Promise.all([
      fetchMonitoringSnapshot(token),
      fetchAlerts(token),
    ]);
    setSnapshot(monData);
    setAlerts(alertData);

    if (hasPermission(role, PERMISSIONS.INTERVENTIONS_READ)) {
      const [decisionList, summaryRes] = await Promise.all([
        fetchDecisionRecommendations(token),
        fetchActionSummary(token).catch(() => null),
      ]);
      setDecisions(decisionList);
      if (summaryRes?.summary) setActionSummary(summaryRes.summary);
    } else {
      setDecisions([]);
      setActionSummary(null);
    }

    if (hasPermission(role, PERMISSIONS.USERS_READ)) {
      const officerList = await fetchOfficersList(token).catch(() => []);
      setOfficers(officerList);
    } else {
      setOfficers([]);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const active = data?.session || null;
      setSession(active);
      setApiAuthToken(active?.access_token || null);
      setAuthLoading(false);
      if (active) {
        loadRoleData(active);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession || null);
      setApiAuthToken(nextSession?.access_token || null);
      setAuthLoading(false);
      loadRoleData(nextSession || null);
    });

    return () => {
      mounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [loadRoleData]);

  const signIn = useCallback(async (email, password) => {
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: String(email || '').trim(),
      password: String(password || ''),
    });

    if (signInError) {
      throw new Error(signInError.message);
    }

    const role = data.user?.app_metadata?.role;
    if (!VALID_ROLES.has(role)) {
      await supabase.auth.signOut();
      throw new Error('This account does not have authorized JALRAKSHAK governance access.');
    }

    // Verify active profile via backend if available
    try {
      const me = await fetchAuthContext(data.session.access_token);
      if (me?.profile?.status === 'Inactive') {
        await supabase.auth.signOut();
        throw new Error('Your account is Inactive. Contact the District Super Admin.');
      }
    } catch (err) {
      if (err?.response?.status === 403) {
        await supabase.auth.signOut();
        throw new Error(err.response.data?.message || 'Account access denied.', { cause: err });
      }
    }

    return { user: data.user, role };
  }, []);

  const signOut = useCallback(async () => {
    const token = session?.access_token;
    if (token) {
      await notifyBackendLogout(token);
    }
    await supabase.auth.signOut();
    setApiAuthToken(null);
    setSession(null);
    setOfficerProfile(null);
    setOfficerJurisdictions([]);
    setBackendPermissions(null);
    setOfficers([]);
    setActionSummary(null);
    setDecisions([]);
  }, [session]);

  const refreshData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const role = session?.user?.app_metadata?.role;
      if (session?.access_token && hasPermission(role, PERMISSIONS.TELEMETRY_SYNC)) {
        await apiClient.post('/analytics/sync-live').catch(() => null);
      }
      const [monData, alertData] = await Promise.all([
        fetchMonitoringSnapshot(session?.access_token || null),
        fetchAlerts(session?.access_token || null),
      ]);
      setSnapshot(monData);
      setAlerts(alertData);
      if (session) {
        await loadRoleData(session);
      }
    } catch (err) {
      setError(err?.message || 'Failed to load groundwater telemetry.');
    } finally {
      setLoading(false);
    }
  }, [session, loadRoleData]);

  useEffect(() => {
    let mounted = true;
    Promise.all([fetchMonitoringSnapshot(), fetchAlerts()])
      .then(([monData, alertData]) => {
        if (!mounted) return;
        setSnapshot(monData);
        setAlerts(alertData);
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
          fetchMonitoringSnapshot(session?.access_token || null).then((monData) => {
            if (mounted) setSnapshot(monData);
          });
        }
      )
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, [session?.access_token]);

  const updateAlertStatus = useCallback(
    async (alertId, nextStatus) => {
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
      if (session?.access_token) {
        await updateAlertStatusApi(alertId, nextStatus, session.access_token).catch(() => null);
      }
    },
    [session]
  );

  const performAction = useCallback(
    async (decisionId, payload) => {
      if (!session?.access_token) {
        throw new Error('Authentication required.');
      }
      const updated = await performActionWorkflow(decisionId, payload, session.access_token);
      await loadRoleData(session);
      return updated;
    },
    [session, loadRoleData]
  );

  const uploadEvidence = useCallback(
    async (decisionId, file) => {
      if (!session?.access_token) {
        throw new Error('Authentication required.');
      }
      const result = await uploadEvidenceFile(decisionId, file, session.access_token);
      await loadRoleData(session);
      return result;
    },
    [session, loadRoleData]
  );

  const addDecisionDirective = useCallback(
    async (directivePayload) => {
      if (!session?.access_token) {
        throw new Error('Authorized login required.');
      }
      const created = await createOfficialDirective(directivePayload, session.access_token);
      await loadRoleData(session);
      return created;
    },
    [session, loadRoleData]
  );

  const reloadOfficers = useCallback(async () => {
    if (!session?.access_token) return;
    await loadRoleData(session);
  }, [session, loadRoleData]);

  const user = session?.user || null;
  const userRole = user?.app_metadata?.role || null;

  const permissions = useMemo(() => {
    if (Array.isArray(backendPermissions)) return backendPermissions;
    return getPermissionsForRole(userRole);
  }, [backendPermissions, userRole]);

  const can = useCallback(
    (permission) => {
      if (!permission) return true;
      return permissions.includes(permission);
    },
    [permissions]
  );

  const isScopedRole = isJurisdictionScopedRole(userRole);

  const allStations = useMemo(() => snapshot?.stations || [], [snapshot]);
  const permittedStations = useMemo(() => {
    if (!isScopedRole) return allStations;
    return allStations.filter((s) => stationMatchesJurisdiction(s, officerJurisdictions));
  }, [allStations, isScopedRole, officerJurisdictions]);

  const permittedAlerts = useMemo(() => {
    if (!isScopedRole) return alerts;
    const allowedIds = new Set(permittedStations.map((s) => s.id));
    const assignedStationIds = new Set(decisions.map((d) => d.stationId));
    return alerts.filter(
      (a) => allowedIds.has(a.stationId) || assignedStationIds.has(a.stationId)
    );
  }, [alerts, isScopedRole, permittedStations, decisions]);

  const scopedSummary = useMemo(() => {
    if (!snapshot) return null;
    const activeAlertsCount = permittedAlerts.filter((a) => a.status !== 'Resolved').length;
    if (!isScopedRole) {
      return { ...snapshot.summary, activeAlertsCount };
    }
    const list = permittedStations;
    const totalStations = list.length;
    const safeCount = list.filter((s) => s.risk === 'safe').length;
    const moderateCount = list.filter((s) => s.risk === 'moderate').length;
    const criticalCount = list.filter((s) => s.risk === 'critical').length;
    const onlineCount = list.filter((s) => s.sensorStatus === 'online').length;
    const avgLevelM = totalStations
      ? Number((list.reduce((acc, s) => acc + s.currentLevelM, 0) / totalStations).toFixed(2))
      : 0;
    const avgChange30dM = totalStations
      ? Number((list.reduce((acc, s) => acc + s.change30dM, 0) / totalStations).toFixed(2))
      : 0;

    return {
      ...snapshot.summary,
      totalStations,
      onlineCount,
      safeCount,
      moderateCount,
      criticalCount,
      avgLevelM,
      avgChange30dM,
      activeAlertsCount,
    };
  }, [snapshot, isScopedRole, permittedStations, permittedAlerts]);

  const inspectedStation =
    allStations.find((s) => s.id === inspectedStationId) || null;

  const value = {
    loading,
    error,
    refreshData,
    stations: permittedStations,
    allStations,
    summary: scopedSummary,
    backendHealth: snapshot?.backendHealth || null,
    supabaseHealth: snapshot?.supabaseHealth || null,
    provenance: snapshot?.provenance || null,
    alerts: permittedAlerts,
    updateAlertStatus,
    decisions,
    officers,
    actionSummary,
    performAction,
    uploadEvidence,
    addDecisionDirective,
    reloadOfficers,
    session,
    accessToken: session?.access_token || null,
    user,
    userRole,
    permissions,
    can,
    officerProfile,
    officerJurisdictions,
    authLoading,
    signIn,
    signOut,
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
