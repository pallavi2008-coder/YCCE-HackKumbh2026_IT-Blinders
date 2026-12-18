import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from 'recharts';

function CustomTrendTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  return (
    <div
      style={{
        background: '#122438',
        border: '1px solid rgba(148, 163, 184, 0.28)',
        borderRadius: 6,
        padding: '10px 12px',
        fontSize: 12,
        boxShadow: '0 10px 24px rgba(2, 8, 18, 0.65)',
      }}
    >
      <div className="mono" style={{ fontWeight: 600, marginBottom: 6, color: '#F1F5F9' }}>
        {label} {row?.isForecast ? '(Projected)' : '(Observed)'}
      </div>
      {row?.actual !== null && row?.actual !== undefined && (
        <div style={{ color: '#35D6E8', display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          <span>Observed Depth:</span>
          <strong className="tabular-nums">{row.actual} m bgl</strong>
        </div>
      )}
      {row?.forecast !== null && row?.forecast !== undefined && (
        <div style={{ color: '#16C79A', display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          <span>Forecast Depth:</span>
          <strong className="tabular-nums">{row.forecast} m bgl</strong>
        </div>
      )}
      {row?.forecastLow !== null && row?.forecastHigh !== null && row?.isForecast && (
        <div style={{ color: '#94A3B8', fontSize: 11, marginTop: 3 }}>
          Confidence Range: {row.forecastLow} – {row.forecastHigh} m
        </div>
      )}
      <div style={{ color: '#F05252', fontSize: 11, marginTop: 4, borderTop: '1px solid rgba(148,163,184,0.16)', paddingTop: 4 }}>
        Critical Threshold: {row?.criticalThreshold} m bgl
      </div>
    </div>
  );
}

export function GroundwaterTrendChart({ data, showConfidence = true, height = 290 }) {
  if (!data || data.length === 0) return null;

  const threshold = data[0]?.criticalThreshold ?? 17;

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.11)" />
          <XAxis
            dataKey="date"
            tick={{ fill: '#94A3B8', fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: 'rgba(148, 163, 184, 0.2)' }}
            minTickGap={24}
          />
          <YAxis
            reversed
            domain={['auto', 'auto']}
            tick={{ fill: '#94A3B8', fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: 'rgba(148, 163, 184, 0.2)' }}
            unit=" m"
            width={48}
          />
          <Tooltip content={<CustomTrendTooltip />} />
          <Legend wrapperStyle={{ fontSize: 11.5, paddingTop: 8 }} />

          {showConfidence && (
            <Area
              type="monotone"
              dataKey="forecastHigh"
              name="Forecast Upper Bound"
              stroke="none"
              fill="rgba(22, 199, 154, 0.12)"
              connectNulls={false}
            />
          )}

          <ReferenceLine
            y={threshold}
            stroke="#F05252"
            strokeDasharray="5 4"
            strokeWidth={1.5}
            label={{
              value: `Critical (${threshold} m)`,
              position: 'insideTopRight',
              fill: '#F05252',
              fontSize: 11,
            }}
          />

          <Line
            type="monotone"
            dataKey="actual"
            name="Observed DWLR (m bgl)"
            stroke="#35D6E8"
            strokeWidth={2.4}
            dot={false}
            activeDot={{ r: 5 }}
            connectNulls={false}
          />

          <Line
            type="monotone"
            dataKey="forecast"
            name="Modeled Forecast (m bgl)"
            stroke="#16C79A"
            strokeWidth={2.2}
            strokeDasharray="6 4"
            dot={false}
            activeDot={{ r: 5 }}
            connectNulls={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
