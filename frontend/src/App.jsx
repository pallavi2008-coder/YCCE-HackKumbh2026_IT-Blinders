import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { JalrakshakProvider } from './hooks/JalrakshakProvider';
import { AppShell } from './components/layout/AppShell';
import { CommandOverview } from './pages/CommandOverview';
import { GroundwaterMonitor } from './pages/GroundwaterMonitor';
import { WaterQuality } from './pages/WaterQuality';
import { CrisisAlerts } from './pages/CrisisAlerts';
import { DecisionSupport } from './pages/DecisionSupport';

function App() {
  return (
    <BrowserRouter>
      <JalrakshakProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<CommandOverview />} />
            <Route path="/monitor" element={<GroundwaterMonitor />} />
            <Route path="/water-quality" element={<WaterQuality />} />
            <Route path="/alerts" element={<CrisisAlerts />} />
            <Route path="/actions" element={<DecisionSupport />} />
            {/* Legacy route redirects so existing links continue to work */}
            <Route path="/decisions" element={<Navigate to="/actions" replace />} />
            <Route path="/map" element={<Navigate to="/monitor" replace />} />
            <Route path="/analytics" element={<Navigate to="/monitor" replace />} />
            <Route path="/stations" element={<Navigate to="/monitor" replace />} />
            <Route path="/reports" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </JalrakshakProvider>
    </BrowserRouter>
  );
}

export default App;
