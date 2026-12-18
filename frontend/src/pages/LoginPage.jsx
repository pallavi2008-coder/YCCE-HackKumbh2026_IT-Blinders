import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Droplets, ShieldCheck, Lock, LogIn } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { getDefaultRouteForRole } from '../config/rbac';

export function LoginPage() {
  const navigate = useNavigate();
  const { user, userRole, authLoading, signIn } = useJalrakshakData();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!authLoading && user && userRole) {
      navigate(getDefaultRouteForRole(userRole), { replace: true });
    }
  }, [authLoading, user, userRole, navigate]);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      const { role } = await signIn(email, password);
      navigate(getDefaultRouteForRole(role), { replace: true });
    } catch (err) {
      setErrorMsg(err.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--bg-main)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        className="jr-panel"
        style={{
          width: '100%',
          maxWidth: 440,
          padding: 28,
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
          boxShadow: 'var(--shadow-elevated)',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="jr-brand-icon" style={{ width: 42, height: 42 }}>
            <Droplets size={22} />
          </div>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--accent-primary)', letterSpacing: '0.04em' }}>
              JALRAKSHAK
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
              Nagpur District Groundwater Crisis Decision OS
            </div>
          </div>
        </div>

        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-primary-dim)',
            border: '1px solid var(--accent-primary-border)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            fontSize: 12,
            color: 'var(--text-primary)',
          }}
        >
          <ShieldCheck size={16} color="var(--accent-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Government Governance Portal:</strong> Sign in with your official Super Admin,
            Admin Officer, Policymaker, Researcher, Water Manager, or Field Officer credentials.
            Permissions and jurisdiction are enforced automatically.
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
            <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Official Email Address</span>
            <input
              type="email"
              required
              autoComplete="email"
              className="jr-input"
              placeholder="officer@jalrakshak.gov.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
            <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Password</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              className="jr-input"
              placeholder="Enter official password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {errorMsg && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--status-critical-dim)',
                border: '1px solid var(--status-critical-border)',
                color: 'var(--status-critical)',
                fontSize: 12,
              }}
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            className="jr-btn primary"
            disabled={busy}
            style={{ justifyContent: 'center', padding: '10px 14px', marginTop: 4 }}
          >
            <LogIn size={15} />
            {busy ? 'Authenticating...' : 'Sign In to Authority Portal'}
          </button>
        </form>

        <div
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 12,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 11.5,
            color: 'var(--text-muted)',
          }}
        >
          <Lock size={12} />
          Public self-registration is disabled. New officer accounts are provisioned by the District Super Admin.
        </div>
      </div>
    </div>
  );
}
