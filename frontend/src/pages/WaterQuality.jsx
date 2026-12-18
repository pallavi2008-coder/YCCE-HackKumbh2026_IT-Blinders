import { useState, useMemo } from 'react';
import { FlaskConical, AlertTriangle, Info, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { KpiCard } from '../components/ui/KpiCard';
import { StatusBadge } from '../components/ui/StatusBadge';

/**
 * Illustrative demonstration dataset for Nagpur industrial & peri-urban water quality.
 * Kept strictly separate from live DWLR groundwater-level telemetry.
 * Replace with verified MPCB / GSDA lab API data when available.
 */
const BIS_STANDARDS = {
  ph: { label: 'pH', range: '6.5 – 8.5', unit: '' },
  tds: { label: 'TDS', limit: 500, maxPermissible: 2000, unit: 'mg/L' },
  ec: { label: 'EC', limit: 750, maxPermissible: 3000, unit: 'µS/cm' },
  nitrate: { label: 'Nitrate (NO₃)', limit: 45, unit: 'mg/L' },
  fluoride: { label: 'Fluoride (F⁻)', limit: 1.0, maxPermissible: 1.5, unit: 'mg/L' },
  heavyMetals: { label: 'Chromium / Iron (Heavy Metals)', limit: 'Cr ≤ 0.05 / Fe ≤ 0.3', unit: 'mg/L' },
};

const ILLUSTRATIVE_SAMPLES = [
  {
    id: 'WQ-IND-01',
    zone: 'Hingna MIDC Industrial Belt',
    samplePoint: 'Sector C Borewell Sampling Point',
    sampleDate: '2026-12-10',
    status: 'watch',
    ph: 7.9,
    tds: 920,
    ec: 1410,
    nitrate: 52,
    fluoride: 1.1,
    heavyMetals: 'Fe: 0.42 mg/L (Cr: BDL)',
    note: 'Illustrative sample: Elevated TDS and nitrate above BIS acceptable limit; requires lab verification.',
    mitigation: 'Schedule joint MPCB–GSDA composite lab sampling and inspect nearby effluent drainage.',
  },
  {
    id: 'WQ-IND-02',
    zone: 'Butibori MIDC Phase II',
    samplePoint: 'Textile Cluster Monitoring Piezometer',
    sampleDate: '2026-12-10',
    status: 'watch',
    ph: 8.2,
    tds: 1140,
    ec: 1780,
    nitrate: 48,
    fluoride: 0.9,
    heavyMetals: 'Cr: 0.04 mg/L · Fe: 0.35 mg/L',
    note: 'Illustrative sample: High EC/TDS within permissible ceiling; monitor for seasonal concentration.',
    mitigation: 'Verify zero-liquid-discharge (ZLD) compliance and quarterly piezometer testing.',
  },
  {
    id: 'WQ-AGR-03',
    zone: 'Kalmeshwar Agrarian Corridor',
    samplePoint: 'Observation Well WQ-03',
    sampleDate: '2026-12-08',
    status: 'normal',
    ph: 7.4,
    tds: 410,
    ec: 640,
    nitrate: 28,
    fluoride: 0.7,
    heavyMetals: 'BDL (Below Detection Limit)',
    note: 'Illustrative sample: Within BIS IS 10500:2012 acceptable limits.',
    mitigation: 'Continue routine post-monsoon sampling.',
  },
  {
    id: 'WQ-ALL-04',
    zone: 'Kamptee Kanhan Alluvial Belt',
    samplePoint: 'Municipal Supply Buffer Well',
    sampleDate: '2026-12-09',
    status: 'normal',
    ph: 7.2,
    tds: 365,
    ec: 580,
    nitrate: 22,
    fluoride: 0.6,
    heavyMetals: 'BDL (Below Detection Limit)',
    note: 'Illustrative sample: Meets drinking-water quality standards.',
    mitigation: 'Maintain routine chlorination and monthly nitrate screening.',
  },
];

export function WaterQuality() {
  const [zoneFilter, setZoneFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(ILLUSTRATIVE_SAMPLES[0].id);

  const filtered = useMemo(() => {
    if (zoneFilter === 'all') return ILLUSTRATIVE_SAMPLES;
    return ILLUSTRATIVE_SAMPLES.filter((s) => s.status === zoneFilter);
  }, [zoneFilter]);

  const selected = useMemo(
    () => ILLUSTRATIVE_SAMPLES.find((s) => s.id === selectedId) || filtered[0],
    [selectedId, filtered]
  );

  const watchCount = ILLUSTRATIVE_SAMPLES.filter((s) => s.status === 'watch').length;
  const normalCount = ILLUSTRATIVE_SAMPLES.filter((s) => s.status === 'normal').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Honest Data Disclaimer Banner */}
      <div
        className="jr-panel"
        style={{
          padding: '12px 16px',
          borderLeft: '4px solid var(--accent-secondary)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: 10,
        }}
      >
        <Info size={18} color="var(--accent-secondary)" style={{ flexShrink: 0, marginTop: 2 }} />
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
          <strong style={{ color: 'var(--text-primary)' }}>
            Illustrative Water-Quality Demonstration Dataset (BIS IS 10500:2012 Reference):
          </strong>{' '}
          Live laboratory/MPCB chemical telemetry is not yet connected to this portal. These values are
          illustrative placeholders kept separate from DWLR water-level sensors—do not treat them as
          verified contamination evidence.
        </div>
      </div>

      {/* Summary KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 14 }}>
        <KpiCard
          label="Sampling Locations"
          value={ILLUSTRATIVE_SAMPLES.length}
          icon={FlaskConical}
          accent="cyan"
          description="Industrial & peri-urban monitoring points (illustrative)"
        />
        <KpiCard
          label="Locations Requiring Review"
          value={watchCount}
          icon={AlertTriangle}
          accent="moderate"
          description="Parameters above BIS acceptable limit (illustrative)"
        />
        <KpiCard
          label="Within BIS Acceptable Limits"
          value={normalCount}
          icon={CheckCircle2}
          accent="safe"
          description="pH, TDS, EC, Nitrate & Fluoride within baseline"
        />
      </div>

      {/* Sampling Table + Standard Comparison */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 16 }}>
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <div className="jr-panel-title">Industrial & Basin Water-Quality Sampling</div>
              <div className="jr-panel-subtitle">
                pH, TDS, EC, Nitrate, Fluoride & Heavy Metals vs. BIS IS 10500:2012
              </div>
            </div>
            <div className="jr-filter-group">
              {[
                { key: 'all', label: 'All' },
                { key: 'watch', label: 'Needs Review' },
                { key: 'normal', label: 'Within Limits' },
              ].map((f) => (
                <button
                  key={f.key}
                  className={`jr-filter-pill ${zoneFilter === f.key ? 'active' : ''}`}
                  onClick={() => setZoneFilter(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="jr-table-wrap">
            <table className="jr-table">
              <thead>
                <tr>
                  <th>Point</th>
                  <th>pH</th>
                  <th>TDS</th>
                  <th>EC</th>
                  <th>NO₃</th>
                  <th>F⁻</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedId(row.id)}
                    style={{
                      cursor: 'pointer',
                      background: selected?.id === row.id ? 'var(--bg-hover)' : undefined,
                    }}
                  >
                    <td>
                      <div style={{ fontWeight: 600 }}>{row.zone}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        <span className="mono">{row.id}</span> · {row.samplePoint}
                      </div>
                    </td>
                    <td className="mono">{row.ph}</td>
                    <td className="mono" style={{ color: row.tds > 500 ? 'var(--status-moderate)' : undefined }}>
                      {row.tds}
                    </td>
                    <td className="mono">{row.ec}</td>
                    <td className="mono" style={{ color: row.nitrate > 45 ? 'var(--status-moderate)' : undefined }}>
                      {row.nitrate}
                    </td>
                    <td className="mono">{row.fluoride}</td>
                    <td>
                      <StatusBadge
                        status={row.status === 'watch' ? 'moderate' : 'safe'}
                        label={row.status === 'watch' ? 'Review' : 'Normal'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Point Inspection & Mitigation */}
        {selected && (
          <div className="jr-panel">
            <div className="jr-panel-header">
              <div className="jr-panel-title-group">
                <div className="jr-panel-title">{selected.zone}</div>
                <div className="jr-panel-subtitle">
                  {selected.samplePoint} · Sampled {selected.sampleDate}
                </div>
              </div>
              <StatusBadge
                status={selected.status === 'watch' ? 'moderate' : 'safe'}
                label={selected.status === 'watch' ? 'Lab Review' : 'Compliant'}
              />
            </div>

            <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                <strong>Heavy Metals:</strong>{' '}
                <span className="mono">{selected.heavyMetals}</span>
              </div>

              <div
                style={{
                  padding: 10,
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
                  BIS IS 10500:2012 Reference Limits
                </div>
                <div>pH: {BIS_STANDARDS.ph.range} · TDS: ≤ {BIS_STANDARDS.tds.limit} mg/L</div>
                <div>Nitrate: ≤ {BIS_STANDARDS.nitrate.limit} mg/L · Fluoride: ≤ {BIS_STANDARDS.fluoride.limit} mg/L</div>
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, marginBottom: 4 }}>
                  <ShieldAlert size={14} color="var(--accent-primary)" />
                  Assessment Note
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>{selected.note}</div>
              </div>

              <div
                style={{
                  padding: 10,
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--accent-primary-dim)',
                  border: '1px solid var(--accent-primary-border)',
                  fontSize: 12.5,
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--accent-primary)', marginBottom: 3 }}>
                  Suggested Investigation & Mitigation
                </div>
                <div style={{ color: 'var(--text-primary)' }}>{selected.mitigation}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
