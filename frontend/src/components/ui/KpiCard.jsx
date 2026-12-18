import { TrendingDown, TrendingUp, Minus } from 'lucide-react';

export function KpiCard({
  label,
  value,
  unit,
  description,
  icon: Icon,
  accent = 'cyan',
  deltaText,
  deltaDirection = 'neutral',
}) {
  const deltaColor =
    deltaDirection === 'bad'
      ? 'var(--status-critical)'
      : deltaDirection === 'good'
        ? 'var(--status-safe)'
        : 'var(--text-secondary)';

  return (
    <div className={`jr-kpi-card ${accent}`}>
      <div className="jr-kpi-top">
        <span className="jr-kpi-label">{label}</span>
        {Icon && (
          <div className="jr-kpi-icon">
            <Icon size={15} />
          </div>
        )}
      </div>

      <div className="jr-kpi-value-row">
        <div className="jr-kpi-value tabular-nums">
          {value}
          {unit && (
            <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginLeft: 4 }}>
              {unit}
            </span>
          )}
        </div>
        {deltaText && (
          <span className="jr-kpi-delta tabular-nums" style={{ color: deltaColor }}>
            {deltaDirection === 'bad' && <TrendingDown size={13} />}
            {deltaDirection === 'good' && <TrendingUp size={13} />}
            {deltaDirection === 'neutral' && <Minus size={13} />}
            {deltaText}
          </span>
        )}
      </div>

      <div className="jr-kpi-desc">{description}</div>
    </div>
  );
}
