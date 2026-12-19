import { useState } from 'react';
import { Map, Activity } from 'lucide-react';
import { IntelligenceMapPage } from './IntelligenceMapPage';
import { GroundwaterMonitor } from './GroundwaterMonitor';

export function MonitoringAndGis() {
  const [activeTab, setActiveTab] = useState('gis');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="jr-panel"
        style={{
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>Groundwater Monitoring & GIS</h2>
          <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
            Interactive Nagpur DWLR spatial map, risk overlays, station telemetry trends, and live filters
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`jr-btn ${activeTab === 'gis' ? 'primary' : ''}`}
            onClick={() => setActiveTab('gis')}
          >
            <Map size={15} /> Interactive GIS Map
          </button>
          <button
            type="button"
            className={`jr-btn ${activeTab === 'monitor' ? 'primary' : ''}`}
            onClick={() => setActiveTab('monitor')}
          >
            <Activity size={15} /> Station Telemetry & Trends
          </button>
        </div>
      </div>

      {activeTab === 'gis' ? <IntelligenceMapPage /> : <GroundwaterMonitor />}
    </div>
  );
}
