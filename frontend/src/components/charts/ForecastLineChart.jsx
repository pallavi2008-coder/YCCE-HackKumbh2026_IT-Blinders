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

export function ForecastLineChart({
  historicalSeries = [],
  forecastSeries = [],
  baselineDate,
  height = 320,
}) {
  const chartData = [];

  for (const h of historicalSeries) {
    chartData.push({
      date: h.date,
      actualMeter: h.avgMeter,
      predictedMeter: null,
      uncertaintyBand: null,
      lowerBoundMeter: null,
      upperBoundMeter: null,
    });
  }

  // Anchor the dashed orange prediction line to the latest actual point for visual continuity
  if (historicalSeries.length > 0 && forecastSeries.length > 0) {
    const lastHist = historicalSeries[historicalSeries.length - 1];
    chartData[chartData.length - 1] = {
      ...chartData[chartData.length - 1],
      predictedMeter: lastHist.avgMeter,
      uncertaintyBand: [lastHist.avgMeter, lastHist.avgMeter],
      lowerBoundMeter: lastHist.avgMeter,
      upperBoundMeter: lastHist.avgMeter,
    };
  }

  for (const f of forecastSeries) {
    chartData.push({
      date: f.date,
      actualMeter: null,
      predictedMeter: f.predictedMeter,
      uncertaintyBand:
        f.lowerBoundMeter !== null && f.upperBoundMeter !== null
          ? [f.lowerBoundMeter, f.upperBoundMeter]
          : null,
      lowerBoundMeter: f.lowerBoundMeter,
      upperBoundMeter: f.upperBoundMeter,
    });
  }

  if (chartData.length === 0) {
    return (
      <div
        style={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          fontSize: 13,
        }}
      >
        No time-series readings available for charting.
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chartData} margin={{ top: 12, right: 20, left: 4, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: '#475569' }}
            minTickGap={26}
          />
          <YAxis
            tick={{ fontSize: 11, fill: '#475569' }}
            domain={['auto', 'auto']}
            unit=" m"
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#FFFFFF',
              borderColor: '#CBD5E1',
              borderRadius: 6,
              fontSize: 12,
              color: '#0F172A',
            }}
            formatter={(val, name) => {
              if (Array.isArray(val)) {
                return [`${val[0]} m to ${val[1]} m`, '90% Uncertainty Band'];
              }
              if (val === null || val === undefined) return ['—', name];
              return [`${val} m`, name];
            }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />

          {baselineDate && (
            <ReferenceLine
              x={baselineDate}
              stroke="#64748B"
              strokeDasharray="3 3"
              label={{
                value: 'Latest Reading',
                position: 'insideTopRight',
                fill: '#475569',
                fontSize: 11,
              }}
            />
          )}

          {/* 90% Prediction Uncertainty Band */}
          <Area
            type="monotone"
            dataKey="uncertaintyBand"
            name="90% Uncertainty Band"
            stroke="none"
            fill="#F97316"
            fillOpacity={0.14}
            connectNulls={false}
          />

          {/* Historical Actual Readings — Solid Blue Line */}
          <Line
            type="monotone"
            dataKey="actualMeter"
            name="Historical Readings (Actual)"
            stroke="#1D4ED8"
            strokeWidth={2.4}
            dot={false}
            activeDot={{ r: 4 }}
            connectNulls={false}
          />

          {/* Predicted Readings — Dashed Orange Line */}
          <Line
            type="monotone"
            dataKey="predictedMeter"
            name="Predicted Level (Forecast)"
            stroke="#EA580C"
            strokeWidth={2.4}
            strokeDasharray="6 4"
            dot={{ r: 2.5, fill: '#EA580C' }}
            activeDot={{ r: 5 }}
            connectNulls={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
