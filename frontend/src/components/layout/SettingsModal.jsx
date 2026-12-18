import { X, Server, Sliders } from 'lucide-react';
import { useJalrakshakData } from '../../hooks/useJalrakshakData';
import { API_BASE_URL } from '../../services/apiClient';
import { StatusBadge } from '../ui/StatusBadge';

export function SettingsModal() {
  const {
    settingsOpen,
    setSettingsOpen,
    backendHealth,
    preferences,
    setPreferences,
    refreshData,
  } = useJalrakshakData();

  if (!settingsOpen) return null;

  return (
    <div className="jr-modal-backdrop" onClick={() => setSettingsOpen(false)}>
      <div className="jr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jr-panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sliders size={16} color="var(--accent-primary)" />
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>JALRAKSHAK System Settings</h3>
          </div>
          <button className="jr-icon-btn" onClick={() => setSettingsOpen(false)}>
            <X size={15} />
          </button>
        </div>

        <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Backend Connection */}
          <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600 }}>
                <Server size={14} color="var(--accent-primary)" /> Backend Telemetry Bridge
              </span>
              <StatusBadge
                status={backendHealth?.online ? 'online' : 'moderate'}
                label={backendHealth?.online ? 'API Connected' : 'Demo Fallback Active'}
              />
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Endpoint: <code className="mono">{API_BASE_URL}/health</code>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {backendHealth?.message}
            </div>
            <div>
              <button className="jr-btn sm primary" onClick={refreshData}>
                Test Backend Connection
              </button>
            </div>
          </div>

          {/* Display Preferences */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13 }}>
              <span>Enable GIS Station Clustering by Default</span>
              <input
                type="checkbox"
                checked={preferences.showClusteringByDefault}
                onChange={(e) =>
                  setPreferences((p) => ({ ...p, showClusteringByDefault: e.target.checked }))
                }
              />
            </label>

            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13 }}>
              <span>Show Forecast Confidence Interval Bands</span>
              <input
                type="checkbox"
                checked={preferences.showForecastConfidence}
                onChange={(e) =>
                  setPreferences((p) => ({ ...p, showForecastConfidence: e.target.checked }))
                }
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
