import React, { useEffect, useState } from 'react';
import {
  Plus,
  Copy,
  CheckCircle2,
  Archive,
  Trash2,
  Edit3,
  Lock,
  Sparkles,
  Layers,
  AlertCircle,
  X,
  ArrowLeft,
  Clock,
  History,
  ShieldCheck,
} from 'lucide-react';
import type {
  AuditLogItem,
  CriteriaGroup,
  CriteriaItem,
  PointSummary,
  ScorecardUnitType,
  ScorecardVersion,
} from '../types';
import { apiFetch, formatDateTime, ROLE_LABELS, SCORECARD_BLOCK_LABELS } from '../utils/api';

interface CriteriaManagerPageProps {
  versions: ScorecardVersion[];
  selectedVersionId: number | null;
  onSelectVersion: (id: number) => void;
  onVersionsChanged: () => void;
}

interface VersionDetailResponse {
  version: ScorecardVersion;
  points: PointSummary;
  activeEvaluations: number;
  groups: CriteriaGroup[];
  items: CriteriaItem[];
  supplementaryHistory?: AuditLogItem[];
}

interface PendingProtectedAction {
  title: string;
  description: string;
  execute: (confirmPassword: string, editReason: string) => Promise<void>;
}

function toLocalInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const CriteriaManagerPage: React.FC<CriteriaManagerPageProps> = ({
  versions,
  selectedVersionId,
  onSelectVersion,
  onVersionsChanged,
}) => {
  const [openedVersionId, setOpenedVersionId] = useState<number | null>(null);
  const [detail, setDetail] = useState<VersionDetailResponse | null>(null);
  const [sectionTab, setSectionTab] = useState<'fixed' | 'supplementary'>('fixed');
  const [loading, setLoading] = useState(false);
  const [creatingVersion, setCreatingVersion] = useState(false);
  const [windowStart, setWindowStart] = useState('');
  const [windowEnd, setWindowEnd] = useState('');
  const [savingWindow, setSavingWindow] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Modals & block filter
  const [blockFilter, setBlockFilter] = useState<'all' | 'dia_ban_dan_cu' | 'co_quan' | 'truong_hoc'>('all');
  const [showNewVersion, setShowNewVersion] = useState(false);
  const [newVerForm, setNewVerForm] = useState({
    title: '',
    year: new Date().getFullYear(),
    period: `Đợt tổng kết năm ${new Date().getFullYear()}`,
    unit_type: 'dia_ban_dan_cu' as ScorecardUnitType,
  });

  const [showCloneModal, setShowCloneModal] = useState(false);
  const [cloneForm, setCloneForm] = useState({
    year: 2027,
    period: 'Đợt tổng kết năm 2027',
    title: '',
    unit_type: 'all' as ScorecardUnitType,
    includeSupplementary: false,
  });

  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupForm, setGroupForm] = useState({ code: '', title: '', description: '' });

  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<CriteriaItem | null>(null);
  const [forceDeleteTarget, setForceDeleteTarget] = useState<ScorecardVersion | null>(null);
  const [forceDeletePassword, setForceDeletePassword] = useState('');
  const [forceDeleteError, setForceDeleteError] = useState('');
  const [forceDeleting, setForceDeleting] = useState(false);

  const [pendingProtected, setPendingProtected] = useState<PendingProtectedAction | null>(null);
  const [protectedPassword, setProtectedPassword] = useState('');
  const [protectedReason, setProtectedReason] = useState('');
  const [protectedError, setProtectedError] = useState('');
  const [protectedBusy, setProtectedBusy] = useState(false);
  const [itemForm, setItemForm] = useState({
    group_id: 0,
    code: '',
    title: '',
    scoring_guide: '',
    evidence_requirement: '',
    target_output: '',
    tracking_product: '',
    item_type: 'normal' as 'normal' | 'deduction' | 'disqualifying',
    max_score: '5',
  });

  async function loadDetail(id: number) {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<VersionDetailResponse>(`/api/scorecards/${id}`);
      setDetail(res);
      setWindowStart(toLocalInputValue(res.version.self_assess_start));
      setWindowEnd(toLocalInputValue(res.version.self_assess_end));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải bộ tiêu chí.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveSelfAssessWindow(clear = false) {
    if (!detail) return;
    setError('');
    const startVal = clear ? null : windowStart ? new Date(windowStart).toISOString() : null;
    const endVal = clear ? null : windowEnd ? new Date(windowEnd).toISOString() : null;
    if (startVal && endVal && new Date(startVal).getTime() >= new Date(endVal).getTime()) {
      setError('Thời gian bắt đầu phải trước thời gian kết thúc.');
      return;
    }
    setSavingWindow(true);
    try {
      await apiFetch(`/api/scorecards/${detail.version.id}/self-assess-window`, {
        method: 'PATCH',
        body: JSON.stringify({
          self_assess_start: startVal,
          self_assess_end: endVal,
        }),
      });
      await loadDetail(detail.version.id);
      onVersionsChanged();
      showToastMsg(
        clear
          ? 'Đã gỡ giới hạn thời gian tự đánh giá (Chi đoàn có thể tự đánh giá bất cứ lúc nào).'
          : 'Đã lưu thời gian tự đánh giá của Chi đoàn.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu thời gian tự đánh giá.');
    } finally {
      setSavingWindow(false);
    }
  }

  useEffect(() => {
    if (openedVersionId) {
      loadDetail(openedVersionId);
    } else {
      setDetail(null);
    }
  }, [openedVersionId]);

  async function handleDeleteVersion(v: ScorecardVersion) {
    const hasActive = (v.activeEvaluations ?? 0) > 0;
    if (hasActive) {
      setForceDeleteTarget(v);
      setForceDeletePassword('');
      setForceDeleteError('');
      return;
    }
    if (!window.confirm(`Xóa vĩnh viễn phiên bản bảng điểm "${v.title}" (${v.code})?`)) return;
    setError('');
    try {
      await apiFetch(`/api/scorecards/${v.id}`, { method: 'DELETE' });
      onVersionsChanged();
      if (openedVersionId === v.id) {
        setOpenedVersionId(null);
        setDetail(null);
      }
      if (selectedVersionId === v.id) {
        const remaining = versions.filter((item) => item.id !== v.id);
        if (remaining[0]) onSelectVersion(remaining[0].id);
      }
      showToastMsg(`Đã xóa phiên bản bảng điểm ${v.code}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa phiên bản bảng điểm.');
    }
  }

  async function handleConfirmForceDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!forceDeleteTarget) return;
    setForceDeleteError('');
    setForceDeleting(true);
    try {
      await apiFetch(`/api/scorecards/${forceDeleteTarget.id}?force=1`, {
        method: 'DELETE',
        body: JSON.stringify({ confirm_password: forceDeletePassword }),
      });
      const deleted = forceDeleteTarget;
      setForceDeleteTarget(null);
      setForceDeletePassword('');
      onVersionsChanged();
      if (openedVersionId === deleted.id) {
        setOpenedVersionId(null);
        setDetail(null);
      }
      if (selectedVersionId === deleted.id) {
        const remaining = versions.filter((item) => item.id !== deleted.id);
        if (remaining[0]) onSelectVersion(remaining[0].id);
      }
      showToastMsg(`Đã xóa bắt buộc phiên bản bảng điểm ${deleted.code}.`);
    } catch (err) {
      setForceDeleteError(err instanceof Error ? err.message : 'Xóa bắt buộc thất bại.');
    } finally {
      setForceDeleting(false);
    }
  }

  function showToastMsg(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3500);
  }

  async function handleCreateVersion(e: React.FormEvent) {
    e.preventDefault();
    if (creatingVersion) return;
    setError('');
    setCreatingVersion(true);
    try {
      const res = await apiFetch<{ version: ScorecardVersion }>('/api/scorecards', {
        method: 'POST',
        body: JSON.stringify(newVerForm),
      });
      setShowNewVersion(false);
      setNewVerForm({
        title: '',
        year: new Date().getFullYear(),
        period: `Đợt tổng kết năm ${new Date().getFullYear()}`,
        unit_type: 'dia_ban_dan_cu',
      });
      onSelectVersion(res.version.id);
      setOpenedVersionId(res.version.id);
      onVersionsChanged();
      showToastMsg(`Đã tạo phiên bản bảng điểm mới (${res.version.code}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo phiên bản bảng điểm.');
    } finally {
      setCreatingVersion(false);
    }
  }

  async function handleUpdateBlock(versionId: number, unitType: ScorecardUnitType) {
    setError('');
    try {
      await apiFetch(`/api/scorecards/${versionId}/unit-type`, {
        method: 'PATCH',
        body: JSON.stringify({ unit_type: unitType }),
      });
      await loadDetail(versionId);
      onVersionsChanged();
      showToastMsg(`Đã phân loại bảng điểm sang "${SCORECARD_BLOCK_LABELS[unitType]}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật khối áp dụng.');
    }
  }

  async function handleCloneVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError('');
    try {
      const res = await apiFetch<{ version: ScorecardVersion }>(`/api/scorecards/${detail.version.id}/clone`, {
        method: 'POST',
        body: JSON.stringify(cloneForm),
      });
      setShowCloneModal(false);
      onVersionsChanged();
      onSelectVersion(res.version.id);
      showToastMsg('Đã sao chép bộ tiêu chí sang phiên bản mới.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi sao chép bộ tiêu chí.');
    }
  }

  async function handleStatusChange(status: 'published' | 'archived' | 'draft') {
    if (!detail) return;
    setError('');
    try {
      await apiFetch(`/api/scorecards/${detail.version.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadDetail(detail.version.id);
      onVersionsChanged();
      showToastMsg(
        status === 'published'
          ? 'Đã công bố phiên bản bảng điểm để áp dụng cho các Cơ sở Đoàn.'
          : 'Đã cập nhật trạng thái phiên bản bảng điểm.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đổi trạng thái.');
    }
  }

  async function handlePublishSupplementary() {
    if (!detail) return;
    setError('');
    try {
      await apiFetch(`/api/scorecards/${detail.version.id}/publish-supplementary`, {
        method: 'POST',
      });
      await loadDetail(detail.version.id);
      onVersionsChanged();
      showToastMsg('Đã công bố bộ tiêu chí bổ sung! Thang điểm hiệu lực đã được cập nhật.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể công bố bộ tiêu chí bổ sung.');
    }
  }

  function openProtectedModal(action: PendingProtectedAction) {
    setProtectedPassword('');
    setProtectedReason('');
    setProtectedError('');
    setPendingProtected(action);
  }

  async function handleConfirmProtectedAction(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingProtected) return;
    setProtectedError('');
    setProtectedBusy(true);
    try {
      await pendingProtected.execute(protectedPassword, protectedReason.trim());
      setPendingProtected(null);
      setProtectedPassword('');
      setProtectedReason('');
    } catch (err) {
      setProtectedError(err instanceof Error ? err.message : 'Xác nhận mật khẩu thất bại.');
    } finally {
      setProtectedBusy(false);
    }
  }

  async function submitAddGroup(confirmPassword?: string, editReason?: string) {
    if (!detail) return;
    await apiFetch(`/api/scorecards/${detail.version.id}/groups`, {
      method: 'POST',
      body: JSON.stringify({
        ...groupForm,
        section_type: sectionTab,
        max_score: 0,
        ...(confirmPassword ? { confirm_password: confirmPassword } : {}),
        ...(editReason ? { edit_reason: editReason } : {}),
      }),
    });
    setShowGroupModal(false);
    setGroupForm({ code: '', title: '', description: '' });
    await loadDetail(detail.version.id);
    onVersionsChanged();
    showToastMsg('Đã thêm nhóm tiêu chí mới.');
  }

  async function handleAddGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError('');
    if (requiresSuppPassword) {
      openProtectedModal({
        title: `Xác nhận thêm nhóm tiêu chí bổ sung "${groupForm.code}"`,
        description: `Nhóm điểm bổ sung đã công bố và đang có ${activeEvaluations} hồ sơ đánh giá. Vui lòng nhập mật khẩu đăng nhập để xác nhận thao tác.`,
        execute: (pw, reason) => submitAddGroup(pw, reason),
      });
      return;
    }
    try {
      await submitAddGroup();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể thêm nhóm tiêu chí.');
    }
  }

  async function submitDeleteGroup(groupId: number, confirmPassword?: string, editReason?: string) {
    if (!detail) return;
    await apiFetch(`/api/scorecards/${detail.version.id}/groups/${groupId}`, {
      method: 'DELETE',
      ...(confirmPassword
        ? {
            body: JSON.stringify({
              confirm_password: confirmPassword,
              ...(editReason ? { edit_reason: editReason } : {}),
            }),
          }
        : {}),
    });
    await loadDetail(detail.version.id);
    onVersionsChanged();
    showToastMsg('Đã xóa nhóm tiêu chí.');
  }

  async function handleDeleteGroup(groupId: number) {
    if (!detail) return;
    if (requiresSuppPassword) {
      const grp = groups.find((g) => g.id === groupId);
      openProtectedModal({
        title: `Xác nhận xóa nhóm tiêu chí bổ sung ${grp ? `"${grp.code}"` : ''}`,
        description: `Thao tác này sẽ xóa nhóm và toàn bộ tiêu chí con bên trong khi đang có ${activeEvaluations} hồ sơ đánh giá. Thang điểm hiệu lực của các hồ sơ sẽ được tính lại tự động.`,
        execute: (pw, reason) => submitDeleteGroup(groupId, pw, reason),
      });
      return;
    }
    if (!window.confirm('Xóa nhóm tiêu chí này và toàn bộ tiêu chí con bên trong?')) return;
    setError('');
    try {
      await submitDeleteGroup(groupId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa nhóm.');
    }
  }

  function openNewItemModal(groupId: number) {
    setEditingItem(null);
    setItemForm({
      group_id: groupId,
      code: sectionTab === 'supplementary' ? 'BS-1.1' : 'TC-5.1',
      title: '',
      scoring_guide: '',
      evidence_requirement: '',
      target_output: '',
      tracking_product: '',
      item_type: 'normal',
      max_score: '5',
    });
    setShowItemModal(true);
  }

  function openEditItemModal(item: CriteriaItem) {
    setEditingItem(item);
    setItemForm({
      group_id: item.group_id,
      code: item.code,
      title: item.title,
      scoring_guide: item.scoring_guide,
      evidence_requirement: item.evidence_requirement,
      target_output: item.target_output || '',
      tracking_product: item.tracking_product || '',
      item_type: item.item_type || 'normal',
      max_score: String(item.max_score),
    });
    setShowItemModal(true);
  }

  async function submitSaveItem(confirmPassword?: string, editReason?: string) {
    if (!detail) return;
    const payload = {
      group_id: itemForm.group_id,
      code: itemForm.code,
      title: itemForm.title,
      scoring_guide: itemForm.scoring_guide,
      evidence_requirement: itemForm.evidence_requirement,
      target_output: itemForm.target_output,
      tracking_product: itemForm.tracking_product,
      item_type: itemForm.item_type,
      max_score: itemForm.item_type === 'normal' ? Number(itemForm.max_score) : 0,
      ...(confirmPassword ? { confirm_password: confirmPassword } : {}),
      ...(editReason ? { edit_reason: editReason } : {}),
    };
    if (editingItem) {
      await apiFetch(`/api/scorecards/${detail.version.id}/items/${editingItem.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      showToastMsg('Đã cập nhật tiêu chí.');
    } else {
      await apiFetch(`/api/scorecards/${detail.version.id}/items`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToastMsg('Đã thêm tiêu chí mới.');
    }
    setShowItemModal(false);
    await loadDetail(detail.version.id);
    onVersionsChanged();
  }

  async function handleSaveItem(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError('');
    if (requiresSuppPassword) {
      openProtectedModal({
        title: editingItem
          ? `Xác nhận cập nhật tiêu chí bổ sung "${itemForm.code}"`
          : `Xác nhận thêm tiêu chí bổ sung "${itemForm.code}"`,
        description: `Nhóm điểm bổ sung đã công bố và đang có ${activeEvaluations} hồ sơ đánh giá. Vui lòng xác nhận mật khẩu đăng nhập; hệ thống sẽ lưu lịch sử chỉnh sửa và tính lại thang điểm hiệu lực.`,
        execute: (pw, reason) => submitSaveItem(pw, reason),
      });
      return;
    }
    try {
      await submitSaveItem();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu tiêu chí.');
    }
  }

  async function submitDeleteItem(itemId: number, confirmPassword?: string, editReason?: string) {
    if (!detail) return;
    await apiFetch(`/api/scorecards/${detail.version.id}/items/${itemId}`, {
      method: 'DELETE',
      ...(confirmPassword
        ? {
            body: JSON.stringify({
              confirm_password: confirmPassword,
              ...(editReason ? { edit_reason: editReason } : {}),
            }),
          }
        : {}),
    });
    await loadDetail(detail.version.id);
    onVersionsChanged();
    showToastMsg('Đã xóa tiêu chí.');
  }

  async function handleDeleteItem(itemId: number) {
    if (!detail) return;
    if (requiresSuppPassword) {
      const it = items.find((i) => i.id === itemId);
      openProtectedModal({
        title: `Xác nhận xóa tiêu chí bổ sung ${it ? `"${it.code}"` : ''}`,
        description: `Xóa tiêu chí này khi đang có ${activeEvaluations} hồ sơ đánh giá. Thang điểm hiệu lực của các hồ sơ sẽ được tính lại tự động và lịch sử sẽ được lưu lại.`,
        execute: (pw, reason) => submitDeleteItem(itemId, pw, reason),
      });
      return;
    }
    if (!window.confirm('Xóa tiêu chí này khỏi bảng điểm?')) return;
    setError('');
    try {
      await submitDeleteItem(itemId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa tiêu chí.');
    }
  }

  const filteredVersions = versions.filter(
    (v) => blockFilter === 'all' || (v.unit_type ?? 'all') === blockFilter,
  );

  const version = detail?.version ?? null;
  const points = detail?.points ?? null;
  const activeEvaluations = detail?.activeEvaluations ?? 0;
  const groups = detail?.groups ?? [];
  const items = detail?.items ?? [];
  const supplementaryHistory = detail?.supplementaryHistory ?? [];
  const filteredGroups = groups.filter((g) => g.section_type === sectionTab);

  const requiresSuppPassword = Boolean(
    version &&
      version.status !== 'archived' &&
      sectionTab === 'supplementary' &&
      activeEvaluations > 0 &&
      version.supplementary_published,
  );

  const isSectionLocked = Boolean(
    version &&
      (version.status === 'archived' ||
        (activeEvaluations > 0 && sectionTab === 'fixed')),
  );

  return (
    <div className="space-y-5">
      {!openedVersionId ? (
        <>
          {error && (
            <div role="alert" className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm flex items-center justify-between">
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
          )}
          {toast && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-sm font-medium">
              {toast}
            </div>
          )}

          {/* List-only view: Danh sách các bộ tiêu chí theo từng khối */}
          <div className="card-surface p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-bold">Danh sách bộ tiêu chí đánh giá Cơ sở Đoàn</h1>
                <p className="text-xs text-[var(--text-secondary)]">
                  Bấm vào tên bộ tiêu chí để xem và chỉnh sửa chi tiết các nhóm điểm cố định (60đ), bổ sung (40đ), điểm trừ và điểm liệt.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewVersion(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#005baa] hover:bg-[#004a8c] text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" /> Tạo bộ tiêu chí mới
              </button>
            </div>

            {/* Bộ lọc theo khối */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `Tất cả khối (${versions.length})` },
                  { id: 'dia_ban_dan_cu', label: 'Khối Địa bàn dân cư' },
                  { id: 'co_quan', label: 'Khối Cơ quan hành chính' },
                  { id: 'truong_hoc', label: 'Khối Trường học' },
                ] as const
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBlockFilter(b.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    blockFilter === b.id
                      ? 'bg-[#005baa] text-white'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            {filteredVersions.length === 0 ? (
              <div className="p-10 text-center space-y-3 rounded-xl bg-[var(--bg-subtle)]/50">
                <AlertCircle className="w-9 h-9 mx-auto text-[#005baa] opacity-70" />
                <div className="text-sm font-bold">Chưa có bộ tiêu chí nào trong khối này</div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Bấm <strong>Tạo bộ tiêu chí mới</strong> để khởi tạo thang điểm cho khối tương ứng.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-subtle)] text-[var(--text-secondary)] text-xs uppercase">
                      <th className="py-2.5 px-3">Mã</th>
                      <th className="py-2.5 px-3">Khối áp dụng</th>
                      <th className="py-2.5 px-3">Tên bộ tiêu chí</th>
                      <th className="py-2.5 px-3 text-center">Năm</th>
                      <th className="py-2.5 px-3 text-center">Cố định / Bổ sung</th>
                      <th className="py-2.5 px-3 text-center">Trạng thái</th>
                      <th className="py-2.5 px-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredVersions.map((v) => (
                      <tr key={v.id} className="hover:bg-[var(--bg-subtle)]/50 transition">
                        <td className="py-3 px-3 font-mono font-bold text-xs text-[#005baa] dark:text-sky-400 whitespace-nowrap">
                          {v.code}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
                            {SCORECARD_BLOCK_LABELS[v.unit_type ?? 'all'] ?? 'Tất cả các khối'}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectVersion(v.id);
                              setOpenedVersionId(v.id);
                            }}
                            className="text-left font-semibold text-[var(--text-primary)] hover:text-[#005baa] dark:hover:text-sky-400 hover:underline cursor-pointer"
                          >
                            {v.title}
                          </button>
                          <div className="text-[11px] text-[var(--text-secondary)]">{v.period}</div>
                        </td>
                        <td className="py-3 px-3 text-center">{v.year}</td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {v.points ? `${v.points.fixedMax}/60 • ${v.points.supplementaryConfiguredMax}/40` : '—'}
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              v.status === 'published'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                                : v.status === 'archived'
                                  ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
                            }`}
                          >
                            {v.status === 'published' ? 'Đang áp dụng' : v.status === 'draft' ? 'Nháp' : 'Lưu trữ'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectVersion(v.id);
                                setOpenedVersionId(v.id);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#005baa]/10 text-[#005baa] dark:text-sky-400 text-xs font-semibold hover:bg-[#005baa]/20 cursor-pointer"
                            >
                              Xem chi tiết
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteVersion(v)}
                              className="p-1.5 rounded-lg hover:bg-red-100 dark:hover:bg-red-950/50 text-red-600 cursor-pointer"
                              title="Xóa phiên bản bảng điểm"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : loading || !version || !points ? (
        <div className="card-surface p-10 text-center text-sm text-[var(--text-secondary)]">
          Đang tải chi tiết bộ tiêu chí...
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setOpenedVersionId(null)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Quay lại danh sách bộ tiêu chí
            </button>
          </div>

          {/* Header & Version Controls */}
          <div className="card-surface p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-[#005baa] dark:text-sky-300 font-mono text-xs font-bold">
                {version.code}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  version.status === 'published'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                    : version.status === 'archived'
                      ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
                }`}
              >
                {version.status === 'published'
                  ? 'Đang áp dụng'
                  : version.status === 'archived'
                    ? 'Ngừng áp dụng (Lưu trữ)'
                    : 'Bản nháp'}
              </span>
              <select
                aria-label="Phân loại khối áp dụng"
                value={version.unit_type ?? 'all'}
                onChange={(e) => handleUpdateBlock(version.id, e.target.value as ScorecardUnitType)}
                className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-800 cursor-pointer"
              >
                <option value="dia_ban_dan_cu">Khối Địa bàn dân cư</option>
                <option value="co_quan">Khối Cơ quan hành chính</option>
                <option value="truong_hoc">Khối Trường học</option>
                <option value="all">Tất cả các khối</option>
              </select>
              <span className="text-xs text-[var(--text-secondary)]">
                • {activeEvaluations} hồ sơ đang đánh giá
              </span>
            </div>
            <h1 className="text-xl font-bold mt-1">{version.title}</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Năm {version.year} • {version.period} • Công bố: {formatDateTime(version.published_at)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNewVersion(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-color)] text-xs font-semibold hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Tạo phiên bản mới
            </button>
            <button
              type="button"
              onClick={() => {
                setCloneForm({
                  year: version.year + 1,
                  period: `Đợt tổng kết năm ${version.year + 1}`,
                  title: `Bảng điểm đánh giá Cơ sở Đoàn năm ${version.year + 1}`,
                  unit_type: version.unit_type ?? 'all',
                  includeSupplementary: false,
                });
                setShowCloneModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#005baa] text-[#005baa] dark:text-sky-400 dark:border-sky-500 text-xs font-semibold hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Sao chép sang năm/phiên bản mới
            </button>
            {version.status === 'draft' && (
              <button
                type="button"
                onClick={() => handleStatusChange('published')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Công bố phiên bản
              </button>
            )}
            {version.status === 'published' && (
              <button
                type="button"
                onClick={() => handleStatusChange('archived')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-600 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" /> Ngừng áp dụng
              </button>
            )}
          </div>
        </div>

        {/* 60 / 40 / 100 Budget Meters */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[var(--border-subtle)]">
          <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
            <div className="flex items-center justify-between text-xs font-semibold text-blue-800 dark:text-blue-300">
              <span>NHÓM CỐ ĐỊNH (TỐI ĐA 60)</span>
              <span>{points.fixedMax} / 60 điểm</span>
            </div>
            <div className="mt-2 h-2 rounded-full bg-blue-200 dark:bg-blue-900 overflow-hidden">
              <div className="h-full bg-[#005baa] rounded-full" style={{ width: `${Math.min(100, (points.fixedMax / 60) * 100)}%` }} />
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-1.5">
              Còn trống: <strong>{Math.max(0, 60 - points.fixedMax)} điểm</strong>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
            <div className="flex items-center justify-between text-xs font-semibold text-amber-900 dark:text-amber-300">
              <span>NHÓM BỔ SUNG (TỐI ĐA 40)</span>
              <span>{points.supplementaryConfiguredMax} / 40 điểm</span>
            </div>
            <div className="mt-2 h-2 rounded-full bg-amber-200 dark:bg-amber-900 overflow-hidden">
              <div
                className="h-full bg-amber-500 rounded-full"
                style={{ width: `${Math.min(100, (points.supplementaryConfiguredMax / 40) * 100)}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[var(--text-secondary)]">
                {points.supplementaryPublished ? (
                  <strong className="text-emerald-700 dark:text-emerald-400">Đã công bố áp dụng</strong>
                ) : (
                  <span>Chưa công bố (không tính 0 điểm)</span>
                )}
              </span>
              {!points.supplementaryPublished && points.supplementaryConfiguredMax > 0 && version.status !== 'archived' && (
                <button
                  type="button"
                  onClick={handlePublishSupplementary}
                  className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
                >
                  Công bố 40đ
                </button>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-900 dark:text-emerald-300">
              <span>THANG ĐIỂM HIỆU LỰC</span>
              <span>{points.activeMaxScore} / 100 điểm</span>
            </div>
            <div className="mt-2 h-2 rounded-full bg-emerald-200 dark:bg-emerald-900 overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full"
                style={{ width: `${Math.min(100, points.activeMaxScore)}%` }}
              />
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-1.5">
              Tổng thiết lập: <strong>{points.fixedMax + points.supplementaryConfiguredMax}/100</strong>
            </div>
          </div>
        </div>

        {/* Self-assessment Time Window Config */}
        {(() => {
          const nowMs = Date.now();
          const sMs = version.self_assess_start ? new Date(version.self_assess_start).getTime() : null;
          const eMs = version.self_assess_end ? new Date(version.self_assess_end).getTime() : null;
          const hasWindow = Boolean(sMs || eMs);
          let statusLabel = 'Không giới hạn thời gian';
          let statusClass = 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
          if (hasWindow) {
            if (sMs && nowMs < sMs) {
              statusLabel = 'Chưa đến thời gian mở';
              statusClass = 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200';
            } else if (eMs && nowMs > eMs) {
              statusLabel = 'Đã hết hạn tự đánh giá';
              statusClass = 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-200';
            } else {
              statusLabel = 'Đang mở tự đánh giá';
              statusClass = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200';
            }
          }
          return (
            <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#005baa] dark:text-sky-400" />
                  <span className="text-xs font-bold uppercase tracking-wide">
                    Cài đặt thời gian tự đánh giá của Chi đoàn
                  </span>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${statusClass}`}>
                  {statusLabel}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-4">
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    Thời gian mở tự đánh giá
                  </label>
                  <input
                    type="datetime-local"
                    value={windowStart}
                    onChange={(e) => setWindowStart(e.target.value)}
                    disabled={version.status === 'archived'}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    Hạn cuối nộp tự đánh giá
                  </label>
                  <input
                    type="datetime-local"
                    value={windowEnd}
                    onChange={(e) => setWindowEnd(e.target.value)}
                    disabled={version.status === 'archived'}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs"
                  />
                </div>
                <div className="md:col-span-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingWindow || version.status === 'archived'}
                    onClick={() => handleSaveSelfAssessWindow(false)}
                    className="px-3.5 py-2 rounded-lg bg-[#005baa] hover:bg-[#004a8c] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                  >
                    {savingWindow ? 'Đang lưu...' : 'Lưu thời gian'}
                  </button>
                  {(hasWindow || windowStart || windowEnd) && version.status !== 'archived' && (
                    <button
                      type="button"
                      disabled={savingWindow}
                      onClick={() => handleSaveSelfAssessWindow(true)}
                      className="px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 text-xs font-semibold cursor-pointer"
                    >
                      Gỡ giới hạn
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Để trống cả hai ô nếu không giới hạn thời gian. Ngoài khung giờ này, Chi đoàn sẽ bị khóa tự chấm, tải minh chứng và gửi hồ sơ.
              </p>
            </div>
          );
        })()}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
      )}
      {toast && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm font-medium">
          {toast}
        </div>
      )}

      {/* Section Tabs: 60 Fixed vs 40 Supplementary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setSectionTab('fixed')}
            className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer flex items-center gap-2 ${
              sectionTab === 'fixed' ? 'bg-[#005baa] text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            <Layers className="w-4 h-4" />
            60 điểm cố định ({points.fixedMax}/60)
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('supplementary')}
            className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer flex items-center gap-2 ${
              sectionTab === 'supplementary' ? 'bg-amber-500 text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            40 điểm bổ sung ({points.supplementaryConfiguredMax}/40)
          </button>
        </div>

        {!isSectionLocked && (
          <button
            type="button"
            onClick={() => {
              setGroupForm({
                code: sectionTab === 'supplementary' ? `BS-${filteredGroups.length + 1}` : `N-${filteredGroups.length + 1}`,
                title: '',
                description: '',
              });
              setShowGroupModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#005baa] hover:bg-[#004a8c] text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Thêm nhóm tiêu chí {sectionTab === 'supplementary' ? 'bổ sung' : 'cố định'}
          </button>
        )}
      </div>

      {/* Immutability Guard Warning */}
      {isSectionLocked && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs sm:text-sm flex items-center gap-2.5">
          <Lock className="w-4 h-4 shrink-0 text-amber-600" />
          <span>
            {version.status === 'archived'
              ? 'Phiên bản này đã ngừng áp dụng và chỉ để tra cứu. Hãy sao chép sang phiên bản mới để chỉnh sửa.'
              : `Phiên bản này đã có ${activeEvaluations} hồ sơ đang đánh giá nên bộ tiêu chí cố định đã được khóa bảo vệ. Để điều chỉnh, vui lòng nhấn "Sao chép sang năm/phiên bản mới".`}
          </span>
        </div>
      )}

      {/* Password-Protected Supplementary Edit Notice */}
      {requiresSuppPassword && (
        <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200 text-xs sm:text-sm flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 shrink-0 text-[#005baa] dark:text-sky-400 mt-0.5" />
          <span>
            <strong>Cho phép điều chỉnh nhóm điểm bổ sung có xác nhận mật khẩu:</strong> Bộ tiêu chí bổ sung đã công bố và đang có{' '}
            <strong>{activeEvaluations} hồ sơ</strong> đánh giá. Mọi thao tác thêm, sửa hoặc xóa đều yêu cầu{' '}
            <strong>xác nhận lại mật khẩu đăng nhập</strong> và được lưu đầy đủ lịch sử chỉnh sửa cùng người thao tác.
          </span>
        </div>
      )}

      {/* Groups & Criteria List */}
      {filteredGroups.length === 0 ? (
        <div className="card-surface p-10 text-center space-y-3">
          <AlertCircle className="w-10 h-10 mx-auto text-amber-500" />
          <div className="text-base font-bold">
            {sectionTab === 'supplementary'
              ? 'Phần 40 điểm bổ sung hiện đang để trống'
              : 'Chưa có nhóm tiêu chí cố định nào'}
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-lg mx-auto">
            {sectionTab === 'supplementary'
              ? 'Theo quy định, 40 điểm bổ sung ban đầu để trống và không bị tính 0 điểm. Quản trị viên Đoàn xã có thể thêm nhóm tiêu chí, phân bổ tối đa 40 điểm và chỉ áp dụng sau khi nhấn "Công bố 40đ".'
              : 'Hãy nhấn "Thêm nhóm tiêu chí cố định" để bắt đầu thiết lập bộ 60 điểm chuẩn.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredGroups.map((group) => {
            const gItems = items.filter((i) => i.group_id === group.id);
            return (
              <div key={group.id} className="card-surface overflow-hidden">
                <div className="p-4 bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-[#005baa] dark:text-sky-400">
                      Nhóm {group.code}. {group.title} ({group.max_score} điểm)
                    </div>
                    {group.description && (
                      <div className="text-xs text-[var(--text-secondary)] mt-0.5">{group.description}</div>
                    )}
                  </div>
                  {!isSectionLocked && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openNewItemModal(group.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#005baa] hover:bg-[#004a8c] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Thêm tiêu chí con
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGroup(group.id)}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-100 dark:hover:bg-red-950/50 cursor-pointer"
                        title="Xóa nhóm"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="divide-y divide-[var(--border-subtle)]">
                  {gItems.length === 0 ? (
                    <div className="p-4 text-xs text-[var(--text-secondary)] italic">
                      Nhóm này chưa có tiêu chí con nào.
                    </div>
                  ) : (
                    gItems.map((it) => (
                      <div key={it.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-[#005baa] dark:text-sky-300 font-mono text-xs font-bold">
                              {it.code}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                              {it.max_score} điểm
                            </span>
                          </div>
                          <div className="font-semibold text-sm">{it.title}</div>
                          {it.target_output && (
                            <div className="text-xs text-[var(--text-secondary)]">
                              <strong>Chỉ tiêu / đầu ra chính:</strong> {it.target_output}
                            </div>
                          )}
                          {it.tracking_product && (
                            <div className="text-xs text-[var(--text-secondary)] whitespace-pre-line">
                              <strong>Sản phẩm theo dõi:</strong> {it.tracking_product}
                            </div>
                          )}
                          {!it.target_output && it.scoring_guide && (
                            <div className="text-xs text-[var(--text-secondary)]">
                              <strong>Hướng dẫn chấm:</strong> {it.scoring_guide}
                            </div>
                          )}
                        </div>
                        {!isSectionLocked && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditItemModal(it)}
                              className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] text-[#005baa] cursor-pointer"
                              title="Chỉnh sửa tiêu chí"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(it.id)}
                              className="p-1.5 rounded-lg hover:bg-red-100 dark:hover:bg-red-950/50 text-red-600 cursor-pointer"
                              title="Xóa tiêu chí"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Supplementary Edit History */}
      {sectionTab === 'supplementary' && (
        <div className="card-surface p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#005baa] dark:text-sky-400" />
              <h2 className="text-sm font-bold">Lịch sử chỉnh sửa nhóm điểm bổ sung</h2>
            </div>
            <span className="text-xs text-[var(--text-secondary)]">
              {supplementaryHistory.length} thao tác gần nhất
            </span>
          </div>
          {supplementaryHistory.length === 0 ? (
            <div className="text-xs text-[var(--text-secondary)] italic py-2">
              Chưa có lịch sử chỉnh sửa nào cho nhóm điểm bổ sung của bảng điểm này.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {supplementaryHistory.map((log) => {
                let parsed: {
                  passwordConfirmed?: boolean;
                  editReason?: string;
                  before?: { code?: string; title?: string; maxScore?: number };
                  after?: { code?: string; title?: string; maxScore?: number };
                } | null = null;
                if (log.details) {
                  try {
                    parsed =
                      typeof log.details === 'string'
                        ? JSON.parse(log.details)
                        : (log.details as unknown as {
                            passwordConfirmed?: boolean;
                            editReason?: string;
                            before?: { code?: string; title?: string; maxScore?: number };
                            after?: { code?: string; title?: string; maxScore?: number };
                          });
                  } catch {
                    parsed = null;
                  }
                }
                return (
                  <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">{log.actor_name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[10px] font-medium text-[var(--text-secondary)]">
                          {ROLE_LABELS[log.actor_role as keyof typeof ROLE_LABELS] ?? log.actor_role}
                        </span>
                        {parsed?.passwordConfirmed && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                            <ShieldCheck className="w-3 h-3" /> Đã xác nhận mật khẩu
                          </span>
                        )}
                      </div>
                      <div className="text-[var(--text-primary)]">{log.summary}</div>
                      {parsed?.editReason && (
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          <strong>Lý do:</strong> {parsed.editReason}
                        </div>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] shrink-0 whitespace-nowrap">
                      {formatDateTime(log.created_at)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* End Detail View */}
        </>
      )}

      {/* Modal: New Version */}
      {showNewVersion && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateVersion} className="card-surface max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold">Tạo phiên bản bảng điểm mới</h3>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block font-medium mb-1">Khối áp dụng *</label>
                <select
                  value={newVerForm.unit_type}
                  onChange={(e) => setNewVerForm({ ...newVerForm, unit_type: e.target.value as ScorecardUnitType })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="dia_ban_dan_cu">Khối Địa bàn dân cư</option>
                  <option value="co_quan">Khối Cơ quan hành chính</option>
                  <option value="truong_hoc">Khối Trường học</option>
                  <option value="all">Dùng chung tất cả các khối</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Tên bảng điểm *</label>
                <input
                  required
                  value={newVerForm.title}
                  onChange={(e) => setNewVerForm({ ...newVerForm, title: e.target.value })}
                  placeholder="Ví dụ: Bảng điểm đánh giá Cơ sở Đoàn năm 2027"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Năm *</label>
                  <input
                    type="number"
                    required
                    value={newVerForm.year}
                    onChange={(e) => setNewVerForm({ ...newVerForm, year: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Đợt đánh giá *</label>
                  <input
                    required
                    value={newVerForm.period}
                    onChange={(e) => setNewVerForm({ ...newVerForm, period: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewVersion(false)} className="px-4 py-2 rounded-lg border border-[var(--border-color)] text-sm cursor-pointer">Hủy</button>
              <button type="submit" disabled={creatingVersion} className="px-4 py-2 rounded-lg bg-[#005baa] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer">
                {creatingVersion ? 'Đang tạo...' : 'Tạo mới'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Clone Version */}
      {showCloneModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCloneVersion} className="card-surface max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold">Sao chép bộ tiêu chí sang phiên bản mới</h3>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block font-medium mb-1">Khối áp dụng *</label>
                <select
                  value={cloneForm.unit_type}
                  onChange={(e) => setCloneForm({ ...cloneForm, unit_type: e.target.value as ScorecardUnitType })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="dia_ban_dan_cu">Khối Địa bàn dân cư</option>
                  <option value="co_quan">Khối Cơ quan hành chính</option>
                  <option value="truong_hoc">Khối Trường học</option>
                  <option value="all">Dùng chung tất cả các khối</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Tên phiên bản mới *</label>
                <input
                  required
                  value={cloneForm.title}
                  onChange={(e) => setCloneForm({ ...cloneForm, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Năm áp dụng *</label>
                  <input
                    type="number"
                    required
                    value={cloneForm.year}
                    onChange={(e) => setCloneForm({ ...cloneForm, year: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Đợt đánh giá *</label>
                  <input
                    required
                    value={cloneForm.period}
                    onChange={(e) => setCloneForm({ ...cloneForm, period: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={cloneForm.includeSupplementary}
                  onChange={(e) => setCloneForm({ ...cloneForm, includeSupplementary: e.target.checked })}
                />
                Sao chép kèm cả phần tiêu chí bổ sung (mặc định để trống 40 điểm bổ sung)
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCloneModal(false)} className="px-4 py-2 rounded-lg border border-[var(--border-color)] text-sm cursor-pointer">Hủy</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#005baa] text-white text-sm font-semibold cursor-pointer">Sao chép</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add Group */}
      {showGroupModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleAddGroup} className="card-surface max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold">
              Thêm nhóm tiêu chí ({sectionTab === 'supplementary' ? '40 điểm bổ sung' : '60 điểm cố định'})
            </h3>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block font-medium mb-1">Mã nhóm *</label>
                <input
                  required
                  value={groupForm.code}
                  onChange={(e) => setGroupForm({ ...groupForm, code: e.target.value })}
                  placeholder="Ví dụ: BS-I hoặc V"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Tên nhóm tiêu chí *</label>
                <input
                  required
                  value={groupForm.title}
                  onChange={(e) => setGroupForm({ ...groupForm, title: e.target.value })}
                  placeholder="Ví dụ: Nhiệm vụ trọng tâm Chuyển đổi số năm 2026"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Mô tả ngắn</label>
                <textarea
                  rows={2}
                  value={groupForm.description}
                  onChange={(e) => setGroupForm({ ...groupForm, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowGroupModal(false)} className="px-4 py-2 rounded-lg border border-[var(--border-color)] text-sm cursor-pointer">Hủy</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#005baa] text-white text-sm font-semibold cursor-pointer">Lưu nhóm</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add / Edit Criterion Item */}
      {showItemModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveItem} className="card-surface max-w-lg w-full p-6 space-y-4">
            <h3 className="text-lg font-bold">
              {editingItem ? `Chỉnh sửa tiêu chí ${editingItem.code}` : 'Thêm tiêu chí con mới'}
            </h3>
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Mã tiêu chí *</label>
                  <input
                    required
                    value={itemForm.code}
                    onChange={(e) => setItemForm({ ...itemForm, code: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Điểm tối đa *</label>
                  <input
                    type="number"
                    step={0.5}
                    min={0.5}
                    max={40}
                    required
                    value={itemForm.max_score}
                    onChange={(e) => setItemForm({ ...itemForm, max_score: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Nội dung đánh giá *</label>
                <textarea
                  required
                  rows={2}
                  value={itemForm.title}
                  onChange={(e) => setItemForm({ ...itemForm, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Chỉ tiêu / đầu ra chính</label>
                <textarea
                  rows={2}
                  value={itemForm.target_output}
                  onChange={(e) => setItemForm({ ...itemForm, target_output: e.target.value })}
                  placeholder="VD: Mỗi trường >= 02 hoạt động/năm học..."
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Sản phẩm theo dõi</label>
                <textarea
                  rows={2}
                  value={itemForm.tracking_product}
                  onChange={(e) => setItemForm({ ...itemForm, tracking_product: e.target.value })}
                  placeholder="VD: Kế hoạch tổ chức, hình ảnh, bài đăng..."
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Loại tiêu chí</label>
                <select
                  value={itemForm.item_type}
                  onChange={(e) =>
                    setItemForm({ ...itemForm, item_type: e.target.value as 'normal' | 'deduction' | 'disqualifying' })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="normal">Tiêu chí tính điểm chuẩn</option>
                  <option value="deduction">Điểm trừ trực tiếp</option>
                  <option value="disqualifying">Điểm liệt (Hạ bậc thi đua)</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowItemModal(false)} className="px-4 py-2 rounded-lg border border-[var(--border-color)] text-sm cursor-pointer">Hủy</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#005baa] text-white text-sm font-semibold cursor-pointer">
                {editingItem ? 'Lưu thay đổi' : 'Thêm tiêu chí'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Force Delete Scorecard with Admin Password Confirmation */}
      {forceDeleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleConfirmForceDelete} className="card-surface max-w-md w-full p-6 space-y-4 border-red-300 dark:border-red-800">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-600 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-red-700 dark:text-red-400">
                  Xác nhận xóa bắt buộc bảng điểm
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Phiên bản <strong>{forceDeleteTarget.title}</strong> ({forceDeleteTarget.code}) đang có{' '}
                  <strong>{forceDeleteTarget.activeEvaluations} hồ sơ</strong> đã/đang chấm điểm. Xóa bắt buộc sẽ xóa vĩnh viễn toàn bộ dữ liệu chấm điểm liên quan và không thể hoàn tác.
                </p>
              </div>
            </div>

            {forceDeleteError && (
              <div role="alert" className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
                {forceDeleteError}
              </div>
            )}

            <div className="text-sm">
              <label htmlFor="force-delete-password" className="block text-xs font-semibold mb-1.5">
                Nhập mật khẩu đăng nhập Quản trị viên Đoàn xã để xác nhận *
              </label>
              <input
                id="force-delete-password"
                type="password"
                required
                autoFocus
                value={forceDeletePassword}
                onChange={(e) => setForceDeletePassword(e.target.value)}
                placeholder="Nhập mật khẩu tài khoản Admin"
                className="w-full px-3 py-2.5 rounded-lg border border-red-300 dark:border-red-700 bg-[var(--bg-surface)] text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setForceDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-[var(--border-color)] text-sm cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={forceDeleting || !forceDeletePassword}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {forceDeleting ? 'Đang xác thực...' : 'Xác nhận xóa vĩnh viễn'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Password Confirmation for Supplementary Criteria Edits when Active Evaluations Exist */}
      {pendingProtected && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleConfirmProtectedAction} className="card-surface max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-[#005baa] dark:text-sky-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold">{pendingProtected.title}</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1">{pendingProtected.description}</p>
              </div>
            </div>

            {protectedError && (
              <div role="alert" className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
                {protectedError}
              </div>
            )}

            <div className="space-y-3 text-sm">
              <div>
                <label htmlFor="supp-edit-reason" className="block text-xs font-semibold mb-1">
                  Lý do điều chỉnh (tùy chọn, lưu vào lịch sử)
                </label>
                <input
                  id="supp-edit-reason"
                  type="text"
                  value={protectedReason}
                  onChange={(e) => setProtectedReason(e.target.value)}
                  placeholder="VD: Điều chỉnh theo công văn hướng dẫn mới..."
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
              <div>
                <label htmlFor="supp-confirm-password" className="block text-xs font-semibold mb-1">
                  Nhập mật khẩu đăng nhập của bạn để xác nhận *
                </label>
                <input
                  id="supp-confirm-password"
                  type="password"
                  required
                  autoFocus
                  value={protectedPassword}
                  onChange={(e) => setProtectedPassword(e.target.value)}
                  placeholder="Nhập mật khẩu tài khoản hiện tại"
                  className="w-full px-3 py-2.5 rounded-lg border border-[#005baa] bg-[var(--bg-surface)] text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingProtected(null)}
                className="px-4 py-2 rounded-lg border border-[var(--border-color)] text-sm cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={protectedBusy || !protectedPassword}
                className="px-4 py-2 rounded-lg bg-[#005baa] hover:bg-[#004a8c] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {protectedBusy ? 'Đang xác thực...' : 'Xác nhận & Lưu'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
