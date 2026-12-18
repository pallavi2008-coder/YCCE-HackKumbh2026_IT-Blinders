import { useState } from 'react';
import { X, Server, Sliders, KeyRound } from 'lucide-react';
import { useJalrakshakData } from '../../hooks/useJalrakshakData';
import { API_BASE_URL } from '../../services/apiClient';
import { changeMyPassword } from '../../services/officerService';
import { StatusBadge } from '../ui/StatusBadge';

export function SettingsModal() {
  const {
    settingsOpen,
    setSettingsOpen,
    backendHealth,
    preferences,
    setPreferences,
    refreshData,
    session,
  } = useJalrakshakData();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState(null);
  const [pwBusy, setPwBusy] = useState(false);

  if (!settingsOpen) return null;

  async function handlePasswordChange(e) {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ type: 'error', text: 'Password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: 'error', text: 'Passwords do not match.' });
      return;
    }
    setPwBusy(true);
    try {
      await changeMyPassword(newPassword, session.access_token);
      setPwMsg({ type: 'success', text: 'Password updated successfully.' });
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwMsg({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Password update failed.',
      });
    } finally {
      setPwBusy(false);
    }
  }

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

          {/* Secure Password Management */}
          {session && (
            <form
              onSubmit={handlePasswordChange}
              className="jr-panel-elevated"
              style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600 }}>
                <KeyRound size={14} color="var(--accent-primary)" />
                Change Account Password
              </div>
              <input
                type="password"
                className="jr-input"
                placeholder="New password (min 8 characters)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <input
                type="password"
                className="jr-input"
                placeholder="Confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
              {pwMsg && (
                <div
                  style={{
                    fontSize: 12,
                    color: pwMsg.type === 'error' ? 'var(--status-critical)' : 'var(--status-safe)',
                  }}
                >
                  {pwMsg.text}
                </div>
              )}
              <div>
                <button type="submit" className="jr-btn sm primary" disabled={pwBusy}>
                  {pwBusy ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
