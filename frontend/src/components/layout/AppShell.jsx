import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';
import { StationDetailDrawer } from '../ui/StationDetailDrawer';
import { SettingsModal } from './SettingsModal';

export function AppShell() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="jr-shell">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(3, 9, 18, 0.6)',
            zIndex: 38,
          }}
        />
      )}

      <div className="jr-main-wrapper">
        <TopHeader onOpenMobileSidebar={() => setMobileOpen(true)} />
        <main className="jr-content">
          <Outlet />
        </main>
      </div>

      <StationDetailDrawer />
      <SettingsModal />
    </div>
  );
}
