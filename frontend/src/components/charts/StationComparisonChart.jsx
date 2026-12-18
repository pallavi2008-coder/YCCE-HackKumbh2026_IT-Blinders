import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Cell,
} from 'recharts';
import { getRiskColor } from '../../utils/groundwaterUtils';

export function StationComparisonChart({ stations, height = 270 }) {
  const topStations = [...stations]
    .sort((a, b) => b.currentLevelM - a.currentLevelM)
    .slice(0, 10)
    .map((s) => ({
      id: s.id.replace('DWLR-NGP-', 'NGP-'),
      name: s.name,
      currentLevelM: s.currentLevelM,
      criticalThresholdM: s.criticalThresholdM,
      risk: s.risk,
    }));

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={topStations} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.1)" />
          <XAxis dataKey="id" tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={{ stroke: 'rgba(148,163,184,0.2)' }} tickLine={false} />
          <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={{ stroke: 'rgba(148,163,184,0.2)' }} tickLine={false} unit=" m" width={45} />
          <Tooltip
            contentStyle={{
              background: '#122438',
              border: '1px solid rgba(148,163,184,0.28)',
              borderRadius: 6,
              fontSize: 12,
              color: '#F1F5F9',
            }}
          />
          <Legend wrapperStyle={{ fontSize: 11.5 }} />
          <Bar dataKey="currentLevelM" name="Current Depth (m bgl)" radius={[4, 4, 0, 0]}>
            {topStations.map((entry) => (
              <Cell key={entry.id} fill={getRiskColor(entry.risk)} />
            ))}
          </Bar>
          <Bar dataKey="criticalThresholdM" name="Critical Limit (m bgl)" fill="rgba(148, 163, 184, 0.35)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
