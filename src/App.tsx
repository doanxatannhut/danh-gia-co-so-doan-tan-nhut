import React, { useCallback, useEffect, useState } from 'react';
import type { AuthUser, DashboardData, ScorecardVersion } from './types';
import { apiFetch } from './utils/api';
import { LoginPage } from './components/LoginPage';
import { Layout, type NavTab } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { ScoringPage } from './pages/ScoringPage';
import { CriteriaManagerPage } from './pages/CriteriaManagerPage';
import { AttendanceAdminPage } from './pages/AttendanceAdminPage';
import { PublicCheckinPage } from './pages/PublicCheckinPage';
import { AdminUsersUnitsPage } from './pages/AdminUsersUnitsPage';
import { ReportsPage } from './pages/ReportsPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { FeeManagementPage } from './pages/FeeManagementPage';

export function App() {
  const isPublicCheckin =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/diem-danh' || window.location.pathname.startsWith('/diem-danh/'));
  if (isPublicCheckin) {
    return <PublicCheckinPage />;
  }
  return <AuthenticatedApp />;
}

function AuthenticatedApp() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [versions, setVersions] = useState<ScorecardVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<number | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [loadingDash, setLoadingDash] = useState(false);
  const [selectedEvalId, setSelectedEvalId] = useState<number | null>(null);

  useEffect(() => {
    apiFetch<{ user: AuthUser }>('/api/auth/me')
      .then((res) => {
        setUser(res.user);
        if (res.user.role === 'unit') setActiveTab('scoring');
      })
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  const loadVersions = useCallback(async () => {
    try {
      const res = await apiFetch<{ versions: ScorecardVersion[] }>('/api/scorecards');
      setVersions(res.versions);
      setSelectedVersionId((prev) => {
        if (prev && res.versions.some((v) => v.id === prev)) return prev;
        const pub = res.versions.find((v) => v.status === 'published');
        return pub?.id ?? res.versions[0]?.id ?? null;
      });
    } catch {
      // ignore
    }
  }, []);

  const loadDashboard = useCallback(async (versionId: number | null) => {
    if (!versionId) return;
    setLoadingDash(true);
    try {
      const res = await apiFetch<DashboardData>(`/api/dashboard?versionId=${versionId}`);
      setDashboard(res);
      setSelectedEvalId((prev) => {
        if (prev && res.units.some((u) => u.id === prev)) return prev;
        return res.units[0]?.id ?? null;
      });
    } catch {
      // ignore
    } finally {
      setLoadingDash(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadVersions();
    }
  }, [user, loadVersions]);

  useEffect(() => {
    if (user && selectedVersionId) {
      loadDashboard(selectedVersionId);
    }
  }, [user, selectedVersionId, loadDashboard]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setUser(null);
    setDashboard(null);
    setSelectedEvalId(null);
    setActiveTab('dashboard');
  }

  if (!authChecked) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-screen flex items-center justify-center p-6 youth-gradient text-white"
      >
        <div className="w-full max-w-sm rounded-3xl bg-white/10 backdrop-blur-md border border-white/20 p-8 text-center shadow-2xl space-y-5">
          <div className="relative w-22 h-22 mx-auto flex items-center justify-center">
            <div className="absolute inset-0 rounded-full border-[3px] border-white/20 border-t-amber-300 animate-spin" />
            <img
              src="/logo-doan.png"
              alt="Huy hiệu Đoàn TNCS Hồ Chí Minh"
              className="w-16 h-16 object-contain drop-shadow"
            />
          </div>
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
              Đoàn TNCS Hồ Chí Minh xã Tân Nhựt
            </div>
            <div className="text-xl font-extrabold tracking-tight">
              Dashboard Tuổi trẻ Tân Nhựt
            </div>
            <p className="text-xs text-sky-100/90">
              Đang kết nối máy chủ và khởi tạo phiên làm việc...
            </p>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
            <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-amber-300 to-sky-300 animate-pulse mx-auto" />
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onLogin={(u) => {
          setUser(u);
          setActiveTab(u.role === 'unit' ? 'scoring' : 'dashboard');
        }}
      />
    );
  }

  return (
    <Layout
      user={user}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      versions={versions}
      selectedVersionId={selectedVersionId}
      onSelectVersion={(id) => {
        setSelectedVersionId(id);
        setSelectedEvalId(null);
      }}
      onLogout={handleLogout}
    >
      {activeTab === 'dashboard' && (
        <DashboardPage
          user={user}
          data={dashboard}
          loading={loadingDash}
          onOpenEvaluation={(evalId) => {
            setSelectedEvalId(evalId);
            setActiveTab('scoring');
          }}
          onGoToCriteria={user.role === 'admin' || user.role === 'reviewer' ? () => setActiveTab('criteria') : undefined}
        />
      )}

      {activeTab === 'scoring' && (
        <ScoringPage
          user={user}
          evaluationId={selectedEvalId}
          allUnits={dashboard?.units ?? []}
          onSelectEvaluation={(id) => setSelectedEvalId(id)}
          onDataChanged={() => loadDashboard(selectedVersionId)}
        />
      )}

      {activeTab === 'fees' && <FeeManagementPage user={user} />}

      {activeTab === 'criteria' && (user.role === 'admin' || user.role === 'reviewer') && (
        <CriteriaManagerPage
          versions={versions}
          selectedVersionId={selectedVersionId}
          onSelectVersion={(id) => setSelectedVersionId(id)}
          onVersionsChanged={() => {
            loadVersions();
            loadDashboard(selectedVersionId);
          }}
        />
      )}

      {activeTab === 'attendance' && (user.role === 'admin' || user.role === 'reviewer') && (
        <AttendanceAdminPage />
      )}

      {activeTab === 'users' && user.role === 'admin' && (
        <AdminUsersUnitsPage
          currentUser={user}
          onDataChanged={() => loadDashboard(selectedVersionId)}
        />
      )}

      {activeTab === 'reports' && (
        <ReportsPage user={user} selectedVersionId={selectedVersionId} />
      )}

      {activeTab === 'audit' && (user.role === 'admin' || user.role === 'reviewer') && (
        <AuditLogPage />
      )}
    </Layout>
  );
}

export default App;
