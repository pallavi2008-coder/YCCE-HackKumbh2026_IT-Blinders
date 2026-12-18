import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';

export function RiskDistributionChart({ safeCount, moderateCount, criticalCount }) {
  const total = safeCount + moderateCount + criticalCount;
  const data = [
    { name: 'Safe', value: safeCount, color: '#22C55E' },
    { name: 'Moderate Risk', value: moderateCount, color: '#F59E0B' },
    { name: 'Critical', value: criticalCount, color: '#F05252' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ position: 'relative', width: '100%', height: 205 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={56}
              outerRadius={82}
              paddingAngle={3}
              stroke="#0D1B2A"
              strokeWidth={2}
            >
              {data.map((entry) => (
                <Cell key={entry.name} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                background: '#122438',
                border: '1px solid rgba(148,163,184,0.28)',
                borderRadius: 6,
                fontSize: 12,
                color: '#F1F5F9',
              }}
              formatter={(value, name) => [
                `${value} stations (${total ? Math.round((value / total) * 100) : 0}%)`,
                name,
              ]}
            />
          </PieChart>
        </ResponsiveContainer>

        {/* Center Metric */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <span className="tabular-nums" style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)' }}>
            {total}
          </span>
          <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Stations
          </span>
        </div>
      </div>

      {/* Breakdown Rows */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {data.map((item) => {
          const pct = total ? Math.round((item.value / total) * 100) : 0;
          return (
            <div
              key={item.name}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '7px 10px',
                background: 'rgba(7, 17, 31, 0.45)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                fontSize: 12,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: item.color }} />
                <span>{item.name}</span>
              </span>
              <span className="mono tabular-nums" style={{ fontWeight: 600 }}>
                {item.value} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({pct}%)</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
