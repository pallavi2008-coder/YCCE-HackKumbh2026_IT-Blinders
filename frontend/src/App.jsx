import { Component, Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { JalrakshakProvider } from './hooks/JalrakshakProvider';
import { useJalrakshakData } from './hooks/useJalrakshakData';
import { AppShell } from './components/layout/AppShell';
import { LoadingState } from './components/ui/States';
import { LoginPage } from './pages/LoginPage';
import {
  PERMISSIONS,
  VALID_ROLES,
  getDefaultRouteForRole,
} from './config/rbac';

// Scope-locked 7 primary sections (route-level lazy loaded)
const CommandOverview = lazy(() =>
  import('./pages/CommandOverview').then((m) => ({ default: m.CommandOverview }))
);
const MonitoringAndGis = lazy(() =>
  import('./pages/MonitoringAndGis').then((m) => ({ default: m.MonitoringAndGis }))
);
const DataQualityControl = lazy(() =>
  import('./pages/DataQualityControl').then((m) => ({ default: m.DataQualityControl }))
);
const RechargeExtractionAnalytics = lazy(() =>
  import('./pages/RechargeExtractionAnalytics').then((m) => ({
    default: m.RechargeExtractionAnalytics,
  }))
);
const ForecastingAndAnomalies = lazy(() =>
  import('./pages/ForecastingAndAnomalies').then((m) => ({
    default: m.ForecastingAndAnomalies,
  }))
);
const CrisisDecisionWorkspace = lazy(() =>
  import('./pages/CrisisDecisionWorkspace').then((m) => ({
    default: m.CrisisDecisionWorkspace,
  }))
);
const GovernanceAndReports = lazy(() =>
  import('./pages/GovernanceAndReports').then((m) => ({
    default: m.GovernanceAndReports,
  }))
);

function RequireAuth({ children }) {
  const { user, userRole, authLoading } = useJalrakshakData();
  if (authLoading) return <LoadingState message="Verifying government session..." />;
  if (!user || !VALID_ROLES.has(userRole)) return <Navigate to="/login" replace />;
  return children;
}

function RequirePermission({ permission, roles, children }) {
  const { userRole, can } = useJalrakshakData();
  const roleAllowed = !roles || roles.includes(userRole);
  const permAllowed = !permission || can(permission);

  if (!roleAllowed || !permAllowed) {
    return <Navigate to={getDefaultRouteForRole(userRole)} replace />;
  }
  return <Suspense fallback={<LoadingState message="Loading module..." />}>{children}</Suspense>;
}

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected rendering error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            background: 'var(--bg-main, #0b1120)',
            color: 'var(--text-primary, #f8fafc)',
          }}
        >
          <div className="jr-panel" style={{ maxWidth: 480, padding: 24, textAlign: 'center' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>View Reload Required</h2>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-secondary, #94a3b8)' }}>
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              className="jr-btn primary"
              onClick={() => window.location.reload()}
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  return (
    <AppErrorBoundary>
      <BrowserRouter>
      <JalrakshakProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <RequireAuth>
                <AppShell />
              </RequireAuth>
            }
          >
            {/* 1. Overview */}
            <Route
              path="/"
              element={
                <RequirePermission permission={PERMISSIONS.STATIONS_READ}>
                  <CommandOverview />
                </RequirePermission>
              }
            />
            {/* 2. Groundwater Monitoring & GIS */}
            <Route
              path="/monitoring"
              element={
                <RequirePermission permission={PERMISSIONS.STATIONS_READ}>
                  <MonitoringAndGis />
                </RequirePermission>
              }
            />
            {/* 3. Data Quality Control */}
            <Route
              path="/data-quality"
              element={
                <RequirePermission permission={PERMISSIONS.DATA_QUALITY_READ}>
                  <DataQualityControl />
                </RequirePermission>
              }
            />
            {/* 4. Recharge & Extraction Analytics */}
            <Route
              path="/analytics"
              element={
                <RequirePermission permission={PERMISSIONS.ANALYTICS_READ}>
                  <RechargeExtractionAnalytics />
                </RequirePermission>
              }
            />
            {/* 5. Forecasting & Anomalies */}
            <Route
              path="/forecasting"
              element={
                <RequirePermission permission={PERMISSIONS.FORECASTING_READ}>
                  <ForecastingAndAnomalies />
                </RequirePermission>
              }
            />
            {/* 6. Crisis Decision Support */}
            <Route
              path="/crisis-support"
              element={
                <RequirePermission permission={PERMISSIONS.ALERTS_READ}>
                  <CrisisDecisionWorkspace />
                </RequirePermission>
              }
            />
            {/* 7. Governance & Reports */}
            <Route
              path="/governance"
              element={
                <RequirePermission permission={PERMISSIONS.POLICY_READ}>
                  <GovernanceAndReports />
                </RequirePermission>
              }
            />

            {/* Legacy & role-default route redirects to the 7 scope-locked sections */}
            <Route path="/monitor" element={<Navigate to="/monitoring" replace />} />
            <Route path="/map" element={<Navigate to="/monitoring" replace />} />
            <Route path="/stations" element={<Navigate to="/monitoring" replace />} />
            <Route path="/alerts" element={<Navigate to="/crisis-support" replace />} />
            <Route path="/actions" element={<Navigate to="/crisis-support" replace />} />
            <Route path="/decisions" element={<Navigate to="/crisis-support" replace />} />
            <Route path="/field-reports" element={<Navigate to="/crisis-support" replace />} />
            <Route path="/officer-dashboard" element={<Navigate to="/crisis-support" replace />} />
            <Route path="/policy" element={<Navigate to="/governance" replace />} />
            <Route path="/reports" element={<Navigate to="/governance" replace />} />
            <Route path="/audit-logs" element={<Navigate to="/governance" replace />} />
            <Route path="/officers" element={<Navigate to="/governance" replace />} />
            <Route path="/evaluation" element={<Navigate to="/data-quality" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </JalrakshakProvider>
    </BrowserRouter>
    </AppErrorBoundary>
  );
}

export default App;
