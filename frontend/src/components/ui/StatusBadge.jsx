export function StatusBadge({ status, label, dot = true }) {
  const normalized = String(status || 'neutral').toLowerCase();
  let variant = 'neutral';
  if (normalized === 'safe' || normalized === 'online' || normalized === 'resolved' || normalized === 'completed') {
    variant = 'safe';
  } else if (normalized === 'moderate' || normalized === 'delayed' || normalized === 'acknowledged' || normalized === 'in execution' || normalized === 'p2 — high') {
    variant = 'moderate';
  } else if (normalized === 'critical' || normalized === 'active' || normalized === 'p1 — immediate') {
    variant = 'critical';
  } else if (normalized === 'info' || normalized === 'approved' || normalized === 'demo') {
    variant = 'info';
  }

  return (
    <span className={`jr-badge ${variant}`}>
      {dot && <span className={`jr-status-dot ${variant === 'info' ? 'cyan' : variant === 'neutral' ? 'cyan' : variant}`} style={variant === 'neutral' ? { background: '#64748B', boxShadow: 'none' } : undefined} />}
      <span>{label || status}</span>
    </span>
  );
}
