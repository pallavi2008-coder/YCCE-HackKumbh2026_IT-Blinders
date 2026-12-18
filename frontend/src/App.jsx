import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { JalrakshakProvider } from './hooks/JalrakshakProvider';
import { useJalrakshakData } from './hooks/useJalrakshakData';
import { AppShell } from './components/layout/AppShell';
import { LoadingState } from './components/ui/States';
import { LoginPage } from './pages/LoginPage';
import {
  PERMISSIONS,
  ROLES,
  VALID_ROLES,
  getDefaultRouteForRole,
} from './config/rbac';

// Route-level lazy loading for smaller initial production chunks
const CommandOverview = lazy(() =>
  import('./pages/CommandOverview').then((m) => ({ default: m.CommandOverview }))
);
const GroundwaterMonitor = lazy(() =>
  import('./pages/GroundwaterMonitor').then((m) => ({ default: m.GroundwaterMonitor }))
);
const IntelligenceMapPage = lazy(() =>
  import('./pages/IntelligenceMapPage').then((m) => ({ default: m.IntelligenceMapPage }))
);
const GroundwaterForecasting = lazy(() =>
  import('./pages/GroundwaterForecasting').then((m) => ({ default: m.GroundwaterForecasting }))
);
const CrisisAlerts = lazy(() =>
  import('./pages/CrisisAlerts').then((m) => ({ default: m.CrisisAlerts }))
);
const DecisionSupport = lazy(() =>
  import('./pages/DecisionSupport').then((m) => ({ default: m.DecisionSupport }))
);
const OfficerDashboard = lazy(() =>
  import('./pages/OfficerDashboard').then((m) => ({ default: m.OfficerDashboard }))
);
const OfficerManagement = lazy(() =>
  import('./pages/OfficerManagement').then((m) => ({ default: m.OfficerManagement }))
);
const FieldReports = lazy(() =>
  import('./pages/FieldReports').then((m) => ({ default: m.FieldReports }))
);
const PolicyBriefs = lazy(() =>
  import('./pages/PolicyBriefs').then((m) => ({ default: m.PolicyBriefs }))
);
const ReportsData = lazy(() =>
  import('./pages/ReportsData').then((m) => ({ default: m.ReportsData }))
);
const AuditGovernance = lazy(() =>
  import('./pages/AuditGovernance').then((m) => ({ default: m.AuditGovernance }))
);
const LiveEvaluationMode = lazy(() =>
  import('./pages/LiveEvaluationMode').then((m) => ({ default: m.LiveEvaluationMode }))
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

function App() {
  return (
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
            <Route
              path="/"
              element={
                <RequirePermission permission={PERMISSIONS.STATIONS_READ}>
                  <CommandOverview />
                </RequirePermission>
              }
            />
            <Route
              path="/officer-dashboard"
              element={
                <RequirePermission roles={[ROLES.ADMIN, ROLES.FIELD_OFFICER, ROLES.SUPER_ADMIN]}>
                  <OfficerDashboard />
                </RequirePermission>
              }
            />
            <Route
              path="/monitor"
              element={
                <RequirePermission permission={PERMISSIONS.STATIONS_READ}>
                  <GroundwaterMonitor />
                </RequirePermission>
              }
            />
            <Route
              path="/map"
              element={
                <RequirePermission permission={PERMISSIONS.GIS_READ}>
                  <IntelligenceMapPage />
                </RequirePermission>
              }
            />
            <Route
              path="/forecasting"
              element={
                <RequirePermission permission={PERMISSIONS.FORECASTING_READ}>
                  <GroundwaterForecasting />
                </RequirePermission>
              }
            />
            <Route
              path="/alerts"
              element={
                <RequirePermission permission={PERMISSIONS.ALERTS_READ}>
                  <CrisisAlerts />
                </RequirePermission>
              }
            />
            <Route
              path="/actions"
              element={
                <RequirePermission permission={PERMISSIONS.INTERVENTIONS_READ}>
                  <DecisionSupport />
                </RequirePermission>
              }
            />
            <Route
              path="/field-reports"
              element={
                <RequirePermission permission={PERMISSIONS.FIELD_REPORTS_READ}>
                  <FieldReports />
                </RequirePermission>
              }
            />
            <Route
              path="/policy"
              element={
                <RequirePermission permission={PERMISSIONS.POLICY_READ}>
                  <PolicyBriefs />
                </RequirePermission>
              }
            />
            <Route
              path="/reports"
              element={
                <RequirePermission permission={PERMISSIONS.EXPORTS_READ}>
                  <ReportsData />
                </RequirePermission>
              }
            />
            <Route
              path="/audit-logs"
              element={
                <RequirePermission permission={PERMISSIONS.AUDIT_LOGS_READ}>
                  <AuditGovernance />
                </RequirePermission>
              }
            />
            <Route
              path="/evaluation"
              element={
                <RequirePermission permission={PERMISSIONS.ANALYTICS_READ}>
                  <LiveEvaluationMode />
                </RequirePermission>
              }
            />
            <Route
              path="/officers"
              element={
                <RequirePermission roles={[ROLES.SUPER_ADMIN]}>
                  <OfficerManagement />
                </RequirePermission>
              }
            />

            {/* Legacy route redirects */}
            <Route path="/decisions" element={<Navigate to="/actions" replace />} />
            <Route path="/analytics" element={<Navigate to="/forecasting" replace />} />
            <Route path="/stations" element={<Navigate to="/monitor" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </JalrakshakProvider>
    </BrowserRouter>
  );
}

export default App;
