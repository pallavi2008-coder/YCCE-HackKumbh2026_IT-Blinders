import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { JalrakshakProvider } from './hooks/JalrakshakProvider';
import { AppShell } from './components/layout/AppShell';
import { CommandOverview } from './pages/CommandOverview';
import { GroundwaterMonitor } from './pages/GroundwaterMonitor';
import { IntelligenceMapPage } from './pages/IntelligenceMapPage';
import { PredictiveAnalytics } from './pages/PredictiveAnalytics';
import { CrisisAlerts } from './pages/CrisisAlerts';
import { DecisionSupport } from './pages/DecisionSupport';
import { StationDirectory } from './pages/StationDirectory';
import { ReportsData } from './pages/ReportsData';

function App() {
  return (
    <BrowserRouter>
      <JalrakshakProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<CommandOverview />} />
            <Route path="/monitor" element={<GroundwaterMonitor />} />
            <Route path="/map" element={<IntelligenceMapPage />} />
            <Route path="/analytics" element={<PredictiveAnalytics />} />
            <Route path="/alerts" element={<CrisisAlerts />} />
            <Route path="/decisions" element={<DecisionSupport />} />
            <Route path="/stations" element={<StationDirectory />} />
            <Route path="/reports" element={<ReportsData />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </JalrakshakProvider>
    </BrowserRouter>
  );
}

export default App;
