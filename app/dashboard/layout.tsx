import { FingerprintRecorder } from '@/components/FingerprintRecorder';
import { StudioHeader } from '@/components/StudioHeader';
import { getCurrentXMonitorAccess } from '@/lib/x-monitor-access';
import { BUILD_SHA, BUILD_TIME } from '@/lib/build-info';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const access = await getCurrentXMonitorAccess();

  return (
    <div className="studio-shell">
      <FingerprintRecorder />
      <StudioHeader current="dashboard" xMonitorLocked={!access.allowed} />
      {children}
      <div
        title={`build ${BUILD_SHA} at ${BUILD_TIME}`}
        style={{
          position: 'fixed',
          right: 8,
          bottom: 8,
          padding: '4px 8px',
          fontSize: 11,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          color: 'rgba(255,255,255,.55)',
          background: 'rgba(0,0,0,.45)',
          borderRadius: 6,
          pointerEvents: 'auto',
          zIndex: 9999,
          userSelect: 'all',
        }}
      >
        v {BUILD_SHA} · {BUILD_TIME}
      </div>
    </div>
  );
}
