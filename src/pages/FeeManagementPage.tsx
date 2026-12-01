import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  LayoutGrid,
  BookOpen,
  Send,
  CalendarRange,
  Scale,
  Receipt,
  FolderOpen,
  FileBarChart2,
  Plus,
  Search,
  Upload,
  Download,
  Printer,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Eye,
  Trash2,
  Edit3,
  FileSpreadsheet,
  FileText,
  Users,
  RefreshCw,
  MessageSquarePlus,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import type { AuthUser } from '../types';
import { apiFetch } from '../utils/api';

type FeeSubTab =
  | 'overview'
  | 'collections'
  | 'remittances'
  | 'periods'
  | 'reconciliation'
  | 'receipts'
  | 'documents'
  | 'reports';

interface FeePeriod {
  id: number;
  code: string;
  name: string;
  start_date: string;
  end_date: string;
  months_count: number;
  monthly_fee_amount: number;
  salaried_fee_amount?: number;
  unsalaried_fee_amount?: number;
  remittance_rate: number;
  member_period_fee: number;
  salaried_period_fee?: number;
  unsalaried_period_fee?: number;
  apply_unit_ids: number[];
  status: 'draft' | 'active' | 'closed';
  note: string;
}

interface FeeUnit {
  id: number;
  code: string;
  name: string;
  unit_type: string;
  secretary_name: string;
  member_count: number;
  salaried_count?: number;
  unsalaried_count?: number;
}

interface UnpaidMember {
  id: number;
  full_name: string;
  member_code: string;
  position: string;
  due: number;
  paid: number;
  remaining: number;
}

interface UnitFeeSummary {
  unit_id: number;
  unit_code: string;
  unit_name: string;
  secretary_name: string;
  salaried_count?: number;
  unsalaried_count?: number;
  total_members: number;
  liable_members: number;
  member_period_fee: number;
  salaried_period_fee?: number;
  total_due: number;
  total_collected: number;
  pending_collect: number;
  total_remaining_collect: number;
  remittance_rate: number;
  remittance_due: number;
  remittance_due_from_collected: number;
  remitted_declared: number;
  remitted_confirmed: number;
  remitted_pending: number;
  remaining_remit: number;
  completion_pct: number;
  unpaid_count: number;
  unpaid_members: UnpaidMember[];
  doc_count: number;
  anomalies: string[];
  unit_status: 'completed' | 'pending_review' | 'incomplete';
  inspection_status: 'pending' | 'matched' | 'needs_supplement' | 'confirmed';
  reviewer_note: string;
  unit_request_note: string;
  inspected_at: string | null;
}

interface OverviewResponse {
  scope: 'unit' | 'commune';
  period: FeePeriod | null;
  ownUnit?: UnitFeeSummary | null;
  receipts?: FeeReceiptItem[];
  history?: CollectionTx[];
  kpis?: {
    totalLiableMembers: number;
    totalDue: number;
    totalCollected: number;
    totalRemainingCollect: number;
    totalRemittanceDue: number;
    totalRemitted: number;
    totalRemainingRemit: number;
    completedUnits: number;
    incompleteUnits: number;
    pendingUnits: number;
  } | null;
  units?: UnitFeeSummary[];
  charts?: {
    monthlyCollections: { month: string; amount: number }[];
    unitRemittances: { code: string; name: string; phaiNop: number; daNop: number; tyLe: number }[];
    periodComparison: { name: string; daThu: number; daNop: number }[];
  } | null;
}

interface LedgerMember {
  member_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  member_code: string;
  full_name: string;
  position: string;
  fee_exempt: boolean;
  due_amount: number;
  paid_amount: number;
  remaining_amount: number;
  last_collected_date: string;
  collector_name: string;
  tx_count: number;
  status: 'paid' | 'partial' | 'unpaid' | 'exempt';
}

interface CollectionTx {
  id: number;
  tx_code: string;
  period_id: number;
  unit_id: number;
  unit_code?: string;
  unit_name?: string;
  member_id: number;
  member_name: string;
  member_code?: string;
  amount: number;
  collected_date: string;
  collector_name: string;
  payment_method: 'cash' | 'transfer';
  status: 'pending' | 'confirmed' | 'cancelled';
  note: string;
  receipt_no?: string | null;
}

interface RemittanceTx {
  id: number;
  tx_code: string;
  period_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  amount: number;
  remitted_date: string;
  payment_method: 'cash' | 'transfer';
  payer_name: string;
  receiver_name: string;
  status: 'pending_confirm' | 'confirmed' | 'needs_supplement';
  supplement_note: string;
  note: string;
  receipt_no?: string | null;
}

interface FeeReceiptItem {
  id: number;
  receipt_no: string;
  source_type: 'collection' | 'remittance';
  source_id: number;
  period_id: number;
  period_name: string;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  payer_name: string;
  payer_address: string;
  payer_cccd?: string;
  payer_cccd_date?: string;
  receiver_name?: string;
  reason: string;
  amount: number;
  amount_in_words: string;
  receipt_date: string;
  print_count: number;
  last_printed_at: string | null;
}

interface FeeDocumentItem {
  id: number;
  period_id: number | null;
  period_name: string | null;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  doc_type: string;
  title: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  uploader_name: string;
  uploaded_at: string;
}

const DOC_TYPE_LABELS: Record<string, string> = {
  receipt: 'Phiếu thu',
  collection_book: 'Sổ thu Đoàn phí',
  remittance_book: 'Sổ nộp Đoàn phí',
  bank_slip: 'Chứng từ chuyển khoản',
  summary_table: 'Bảng tổng hợp',
  inspection_minutes: 'Biên bản kiểm tra',
  other: 'Chứng từ khác',
};

const PERIOD_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  active: { label: 'Đang triển khai', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' },
  draft: { label: 'Nháp', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  closed: { label: 'Đã kết thúc', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
};

function formatVnd(n: number): string {
  return `${Math.round(n || 0).toLocaleString('vi-VN')} đ`;
}

function formatDateVi(d?: string | null): string {
  if (!d) return '—';
  const [y, m, day] = d.slice(0, 10).split('-');
  if (y && m && day) return `${day}/${m}/${y}`;
  return d;
}

interface Props {
  user: AuthUser;
}

export const FeeManagementPage: React.FC<Props> = ({ user }) => {
  const isStaff = user.role === 'admin' || user.role === 'reviewer';
  const isAdmin = user.role === 'admin';

  const [subTab, setSubTab] = useState<FeeSubTab>('overview');
  const [periods, setPeriods] = useState<FeePeriod[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<number | null>(null);
  const [units, setUnits] = useState<FeeUnit[]>([]);
  const [selectedUnitFilter, setSelectedUnitFilter] = useState<string>('');
  const [searchText, setSearchText] = useState('');

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [ledger, setLedger] = useState<LedgerMember[]>([]);
  const [collections, setCollections] = useState<CollectionTx[]>([]);
  const [remittanceSummaries, setRemittanceSummaries] = useState<UnitFeeSummary[]>([]);
  const [remittances, setRemittances] = useState<RemittanceTx[]>([]);
  const [reconciliationRows, setReconciliationRows] = useState<UnitFeeSummary[]>([]);
  const [receipts, setReceipts] = useState<FeeReceiptItem[]>([]);
  const [documents, setDocuments] = useState<FeeDocumentItem[]>([]);

  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modals & Interactive States
  const [showPeriodModal, setShowPeriodModal] = useState(false);
  const [editingPeriod, setEditingPeriod] = useState<FeePeriod | null>(null);
  const [periodForm, setPeriodForm] = useState({
    name: '',
    start_date: `${new Date().getFullYear()}-01-01`,
    end_date: `${new Date().getFullYear()}-06-30`,
    months_count: 6,
    monthly_fee_amount: 2000,
    salaried_fee_amount: 5000,
    unsalaried_fee_amount: 2000,
    remittance_rate: 33.3333,
    status: 'active' as 'draft' | 'active' | 'closed',
    note: '',
  });

  const [showMemberModal, setShowMemberModal] = useState(false);
  const [memberForm, setMemberForm] = useState({
    unit_id: '',
    full_name: '',
    member_code: '',
    dob: '',
    phone: '',
    position: 'Đoàn viên',
    fee_exempt: false,
  });

  const [showCollectModal, setShowCollectModal] = useState(false);
  const [collectUnitId, setCollectUnitId] = useState<string>('');
  const [collectPaidCount, setCollectPaidCount] = useState<string>('5');
  const [collectForm, setCollectForm] = useState({
    amount: '',
    collected_date: new Date().toISOString().slice(0, 10),
    collector_name: user.full_name,
    payment_method: 'cash' as 'cash' | 'transfer',
    note: '',
  });

  const [showRemitModal, setShowRemitModal] = useState(false);
  const [remitForm, setRemitForm] = useState({
    unit_id: '',
    amount: '',
    remitted_date: new Date().toISOString().slice(0, 10),
    payment_method: 'transfer' as 'cash' | 'transfer',
    payer_name: '',
    payer_cccd: '',
    payer_cccd_date: '',
    receiver_name: user.full_name,
    status: 'confirmed' as 'pending_confirm' | 'confirmed',
    note: '',
  });

  const [receiptEditForm, setReceiptEditForm] = useState({
    payer_name: '',
    payer_cccd: '',
    payer_cccd_date: '',
    receiver_name: '',
    reason: '',
    receipt_date: '',
  });

  const [inspectTarget, setInspectTarget] = useState<UnitFeeSummary | null>(null);
  const [inspectForm, setInspectForm] = useState({
    status: 'confirmed' as 'pending' | 'matched' | 'needs_supplement' | 'confirmed',
    reviewer_note: '',
  });

  const [selectedReceiptIds, setSelectedReceiptIds] = useState<number[]>([]);
  const [previewReceipt, setPreviewReceipt] = useState<FeeReceiptItem | null>(null);
  const [printBatchReceipts, setPrintBatchReceipts] = useState<FeeReceiptItem[]>([]);

  const [showDocModal, setShowDocModal] = useState(false);
  const [docForm, setDocForm] = useState({
    unit_id: '',
    doc_type: 'bank_slip',
    title: '',
    file: null as File | null,
  });

  const [unitRequestNote, setUnitRequestNote] = useState('');
  const [reportSubView, setReportSubView] = useState<'summary' | 'unpaid' | 'remit' | 'inspection'>('summary');
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [resetScope, setResetScope] = useState<'current' | 'all'>('all');
  const [resetIncludePeriods, setResetIncludePeriods] = useState(false);
  const [resetting, setResetting] = useState(false);

  const notify = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 4500);
  }, []);

  const loadBase = useCallback(async () => {
    try {
      const [pRes, uRes] = await Promise.all([
        apiFetch<{ periods: FeePeriod[] }>('/api/fees/periods'),
        apiFetch<{ units: FeeUnit[] }>('/api/fees/units'),
      ]);
      setPeriods(pRes.periods);
      setUnits(uRes.units);
      setSelectedPeriodId((prev) => {
        if (prev && pRes.periods.some((p) => p.id === prev)) return prev;
        return pRes.periods[0]?.id ?? null;
      });
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  const loadActiveData = useCallback(async () => {
    if (!selectedPeriodId && subTab !== 'periods') return;
    setLoading(true);
    try {
      const pParam = selectedPeriodId ? `periodId=${selectedPeriodId}` : '';
      const uParam = isStaff && selectedUnitFilter ? `&unitId=${selectedUnitFilter}` : '';

      if (!isStaff) {
        const [ov, docs] = await Promise.all([
          apiFetch<OverviewResponse>(`/api/fees/overview?${pParam}`),
          apiFetch<{ documents: FeeDocumentItem[] }>(`/api/fees/documents?${pParam}`),
        ]);
        setOverview(ov);
        setReceipts(ov.receipts ?? []);
        setDocuments(docs.documents);
        return;
      }

      if (subTab === 'overview' || subTab === 'reports') {
        const ov = await apiFetch<OverviewResponse>(`/api/fees/overview?${pParam}`);
        setOverview(ov);
      } else if (subTab === 'collections') {
        const [ov, col] = await Promise.all([
          apiFetch<OverviewResponse>(`/api/fees/overview?${pParam}`),
          apiFetch<{ ledger: LedgerMember[]; transactions: CollectionTx[] }>(
            `/api/fees/collections?${pParam}${uParam}`,
          ),
        ]);
        setOverview(ov);
        setLedger(col.ledger);
        setCollections(col.transactions);
      } else if (subTab === 'remittances') {
        const rem = await apiFetch<{ summaries: UnitFeeSummary[]; remittances: RemittanceTx[] }>(
          `/api/fees/remittances?${pParam}${uParam}`,
        );
        setRemittanceSummaries(rem.summaries);
        setRemittances(rem.remittances);
      } else if (subTab === 'reconciliation') {
        const rec = await apiFetch<{ rows: UnitFeeSummary[] }>(`/api/fees/reconciliation?${pParam}`);
        setReconciliationRows(rec.rows);
      } else if (subTab === 'receipts') {
        const rc = await apiFetch<{ receipts: FeeReceiptItem[] }>(`/api/fees/receipts?${pParam}`);
        setReceipts(rc.receipts);
      } else if (subTab === 'documents') {
        const docs = await apiFetch<{ documents: FeeDocumentItem[] }>(`/api/fees/documents?${pParam}${uParam}`);
        setDocuments(docs.documents);
      }
    } catch (err) {
      notify('err', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [isStaff, notify, selectedPeriodId, selectedUnitFilter, subTab]);

  useEffect(() => {
    loadActiveData();
  }, [loadActiveData]);

  const currentPeriod = useMemo(
    () => periods.find((p) => p.id === selectedPeriodId) ?? null,
    [periods, selectedPeriodId],
  );

  useEffect(() => {
    if (!previewReceipt) return;
    setReceiptEditForm({
      payer_name: previewReceipt.payer_name || '',
      payer_cccd: previewReceipt.payer_cccd || '',
      payer_cccd_date: previewReceipt.payer_cccd_date || '',
      receiver_name: previewReceipt.receiver_name || user.full_name,
      reason: previewReceipt.reason || '',
      receipt_date: previewReceipt.receipt_date || new Date().toISOString().slice(0, 10),
    });
  }, [previewReceipt, user.full_name]);

  // ==================== ACTIONS ====================

  async function handleSavePeriod(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingPeriod) {
        await apiFetch(`/api/fees/periods/${editingPeriod.id}`, {
          method: 'PATCH',
          body: JSON.stringify(periodForm),
        });
        notify('ok', 'Đã cập nhật kỳ thu Đoàn phí.');
      } else {
        const res = await apiFetch<{ period: FeePeriod }>('/api/fees/periods', {
          method: 'POST',
          body: JSON.stringify(periodForm),
        });
        setSelectedPeriodId(res.period.id);
        notify('ok', 'Đã tạo kỳ thu Đoàn phí mới.');
      }
      setShowPeriodModal(false);
      setEditingPeriod(null);
      await loadBase();
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleDeletePeriod(id: number) {
    if (!window.confirm('Xác nhận xóa kỳ thu Đoàn phí này?')) return;
    try {
      await apiFetch(`/api/fees/periods/${id}`, { method: 'DELETE' });
      notify('ok', 'Đã xóa kỳ thu.');
      await loadBase();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/fees/members', {
        method: 'POST',
        body: JSON.stringify({ ...memberForm, unit_id: Number(memberForm.unit_id) }),
      });
      notify('ok', `Đã thêm đoàn viên "${memberForm.full_name}".`);
      setShowMemberModal(false);
      setMemberForm({
        unit_id: selectedUnitFilter || String(units[0]?.id ?? ''),
        full_name: '',
        member_code: '',
        dob: '',
        phone: '',
        position: 'Đoàn viên',
        fee_exempt: false,
      });
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleUpdateMemberCount(unit: UnitFeeSummary) {
    const rawSal = window.prompt(
      `Nhập số đoàn viên CÓ LƯƠNG của ${unit.unit_name}:`,
      String(unit.salaried_count ?? 0),
    );
    if (rawSal === null) return;
    const rawUnsal = window.prompt(
      `Nhập số đoàn viên KHÔNG LƯƠNG của ${unit.unit_name}:`,
      String(unit.unsalaried_count ?? 0),
    );
    if (rawUnsal === null) return;
    const salaried_count = Math.floor(Number(rawSal));
    const unsalaried_count = Math.floor(Number(rawUnsal));
    if (
      Number.isNaN(salaried_count) ||
      salaried_count < 0 ||
      Number.isNaN(unsalaried_count) ||
      unsalaried_count < 0
    ) {
      notify('err', 'Số lượng đoàn viên phải là số nguyên >= 0.');
      return;
    }
    try {
      await apiFetch(`/api/fees/units/${unit.unit_id}/member-count`, {
        method: 'PATCH',
        body: JSON.stringify({ salaried_count, unsalaried_count }),
      });
      notify(
        'ok',
        `Đã cập nhật ${unit.unit_name}: ${salaried_count} có lương, ${unsalaried_count} không lương (Tổng ${salaried_count + unsalaried_count} ĐV).`,
      );
      await loadBase();
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleSaveReceiptMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!previewReceipt) return;
    try {
      const res = await apiFetch<{ receipt: FeeReceiptItem }>(`/api/fees/receipts/${previewReceipt.id}`, {
        method: 'PATCH',
        body: JSON.stringify(receiptEditForm),
      });
      setPreviewReceipt(res.receipt);
      notify('ok', 'Đã lưu thông tin Giấy biên nhận (Biểu mẫu số 08).');
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleRecordCollection(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPeriodId) return;
    if (!collectUnitId) {
      notify('err', 'Vui lòng chọn Chi đoàn trước khi ghi nhận thu.');
      return;
    }
    try {
      const unitLabel = units.find((u) => String(u.id) === collectUnitId)?.name ?? 'Chi đoàn';
      const res = await apiFetch<{ count: number }>('/api/fees/collections/by-unit', {
        method: 'POST',
        body: JSON.stringify({
          period_id: selectedPeriodId,
          unit_id: Number(collectUnitId),
          paid_member_count: Number(collectPaidCount) || undefined,
          amount: Number(collectForm.amount) || undefined,
          collected_date: collectForm.collected_date,
          collector_name: collectForm.collector_name,
          payment_method: collectForm.payment_method,
          note: collectForm.note || `Thu Đoàn phí – ${unitLabel}`,
        }),
      });
      notify('ok', `Đã ghi nhận thu Đoàn phí cho ${unitLabel} (${res.count} suất ĐV).`);
      setShowCollectModal(false);
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleImportExcel(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedPeriodId) return;
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('period_id', String(selectedPeriodId));
      const res = await fetch('/api/fees/collections/import-excel', {
        method: 'POST',
        credentials: 'include',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Nhập Excel thất bại.');
      notify('ok', `Nhập Excel thành công: thêm ${data.importedMembers} đoàn viên, ${data.importedTx} giao dịch thu.`);
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleUpdateCollectionStatus(id: number, status: 'confirmed' | 'cancelled') {
    if (status === 'cancelled' && !window.confirm('Xác nhận hủy giao dịch thu này?')) return;
    try {
      await apiFetch(`/api/fees/collections/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify('ok', status === 'confirmed' ? 'Đã xác nhận giao dịch thu.' : 'Đã hủy giao dịch thu.');
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleRecordRemittance(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPeriodId) return;
    try {
      await apiFetch('/api/fees/remittances', {
        method: 'POST',
        body: JSON.stringify({
          period_id: selectedPeriodId,
          unit_id: Number(remitForm.unit_id),
          amount: Number(remitForm.amount),
          remitted_date: remitForm.remitted_date,
          payment_method: remitForm.payment_method,
          payer_name: remitForm.payer_name,
          payer_cccd: remitForm.payer_cccd,
          payer_cccd_date: remitForm.payer_cccd_date,
          receiver_name: remitForm.receiver_name,
          status: remitForm.status,
          note: remitForm.note,
        }),
      });
      notify('ok', 'Đã ghi nhận giao dịch nộp Đoàn phí về Đoàn xã.');
      setShowRemitModal(false);
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleReviewRemittance(id: number, status: 'confirmed' | 'needs_supplement') {
    let supplement_note = '';
    if (status === 'needs_supplement') {
      supplement_note = window.prompt('Nhập nội dung yêu cầu Chi đoàn bổ sung chứng từ / giải trình:') ?? '';
      if (!supplement_note.trim()) return;
    }
    try {
      await apiFetch(`/api/fees/remittances/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, supplement_note }),
      });
      notify('ok', status === 'confirmed' ? 'Đã xác nhận tiếp nhận tiền nộp.' : 'Đã gửi yêu cầu bổ sung chứng từ.');
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleSaveInspection(e: React.FormEvent) {
    e.preventDefault();
    if (!inspectTarget || !selectedPeriodId) return;
    try {
      await apiFetch(`/api/fees/reconciliation/${inspectTarget.unit_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          period_id: selectedPeriodId,
          status: inspectForm.status,
          reviewer_note: inspectForm.reviewer_note,
          discrepancy_summary: inspectTarget.anomalies.join('; '),
        }),
      });
      notify('ok', `Đã lưu kết quả đối chiếu cho ${inspectTarget.unit_name}.`);
      setInspectTarget(null);
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleIssueReceipt(sourceType: 'collection' | 'remittance', sourceId: number) {
    try {
      const res = await apiFetch<{ receipt: FeeReceiptItem; existed?: boolean }>('/api/fees/receipts', {
        method: 'POST',
        body: JSON.stringify({ source_type: sourceType, source_id: sourceId }),
      });
      notify('ok', res.existed ? `Phiếu thu ${res.receipt.receipt_no} đã tồn tại.` : `Đã phát hành phiếu thu ${res.receipt.receipt_no}.`);
      setPreviewReceipt(res.receipt);
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handlePrintSingle(rc: FeeReceiptItem) {
    try {
      await apiFetch(`/api/fees/receipts/${rc.id}/print`, { method: 'POST' });
      setPrintBatchReceipts([rc]);
      window.setTimeout(() => {
        window.print();
      }, 150);
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handlePrintBatch() {
    const targets = receipts.filter((r) => selectedReceiptIds.includes(r.id));
    if (targets.length === 0) {
      notify('err', 'Hãy tick chọn ít nhất một phiếu thu để in hàng loạt.');
      return;
    }
    try {
      await Promise.all(targets.map((r) => apiFetch(`/api/fees/receipts/${r.id}/print`, { method: 'POST' })));
      setPrintBatchReceipts(targets);
      window.setTimeout(() => {
        window.print();
      }, 150);
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleUploadDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!docForm.file || !docForm.unit_id) {
      notify('err', 'Vui lòng chọn Cơ sở Đoàn và tệp chứng từ.');
      return;
    }
    try {
      const fd = new FormData();
      fd.append('file', docForm.file);
      fd.append('unit_id', docForm.unit_id);
      if (selectedPeriodId) fd.append('period_id', String(selectedPeriodId));
      fd.append('doc_type', docForm.doc_type);
      fd.append('title', docForm.title);
      const res = await fetch('/api/fees/documents', {
        method: 'POST',
        credentials: 'include',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Tải lên chứng từ thất bại.');
      notify('ok', 'Đã lưu trữ chứng từ Đoàn phí.');
      setShowDocModal(false);
      setDocForm({ unit_id: '', doc_type: 'bank_slip', title: '', file: null });
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleDeleteDocument(id: number) {
    if (!window.confirm('Xác nhận xóa chứng từ này?')) return;
    try {
      await apiFetch(`/api/fees/documents/${id}`, { method: 'DELETE' });
      notify('ok', 'Đã xóa chứng từ.');
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  async function handleResetFeeData(e: React.FormEvent) {
    e.preventDefault();
    if (!resetPassword.trim()) return;
    setResetting(true);
    try {
      await apiFetch('/api/fees/reset-data', {
        method: 'POST',
        body: JSON.stringify({
          confirm_password: resetPassword,
          period_id: resetScope === 'current' ? selectedPeriodId : null,
          include_periods: resetScope === 'all' && resetIncludePeriods,
        }),
      });
      setShowResetModal(false);
      setResetPassword('');
      notify('ok', 'Đã xóa sạch dữ liệu thu, nộp và biên nhận Đoàn phí.');
      await loadBase();
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    } finally {
      setResetting(false);
    }
  }

  async function handleUnitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPeriodId || !unitRequestNote.trim()) return;
    try {
      await apiFetch('/api/fees/unit-request', {
        method: 'POST',
        body: JSON.stringify({ period_id: selectedPeriodId, note: unitRequestNote.trim() }),
      });
      notify('ok', 'Đã gửi đề nghị đối chiếu/điều chỉnh đến Cán bộ Đoàn xã.');
      setUnitRequestNote('');
      await loadActiveData();
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }

  // ==================== FILTERED LISTS ====================
  const filteredLedger = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return ledger;
    return ledger.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        m.unit_name.toLowerCase().includes(q) ||
        m.unit_code.toLowerCase().includes(q) ||
        m.member_code.toLowerCase().includes(q),
    );
  }, [ledger, searchText]);

  const filteredReceipts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return receipts;
    return receipts.filter(
      (r) =>
        r.receipt_no.toLowerCase().includes(q) ||
        r.payer_name.toLowerCase().includes(q) ||
        r.unit_name.toLowerCase().includes(q),
    );
  }, [receipts, searchText]);

  const staffTabs: { id: FeeSubTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Tổng quan', icon: <LayoutGrid className="w-4 h-4" /> },
    { id: 'remittances', label: 'Sổ trích nộp Đoàn xã', icon: <Send className="w-4 h-4" /> },
    { id: 'periods', label: 'Theo dõi kỳ thu', icon: <CalendarRange className="w-4 h-4" /> },
    { id: 'reconciliation', label: 'Kiểm tra & đối chiếu', icon: <Scale className="w-4 h-4" /> },
    { id: 'receipts', label: 'Giấy biên nhận', icon: <Receipt className="w-4 h-4" /> },
    { id: 'documents', label: 'Chứng từ', icon: <FolderOpen className="w-4 h-4" /> },
    { id: 'reports', label: 'Báo cáo thống kê', icon: <FileBarChart2 className="w-4 h-4" /> },
  ];

  // ============================================================================
  // RENDER: CHI ĐOÀN (UNIT ROLE — XEM SỐ TIỀN CẦN NỘP, TRẠNG THÁI ĐÃ NỘP / CHƯA NỘP & XEM BIÊN NHẬN)
  // ============================================================================
  if (!isStaff) {
    const own = overview?.ownUnit ?? null;
    const isPaidUnit = Boolean(
      own &&
        ((own.remittance_due > 0 && own.remaining_remit === 0) ||
          (own.total_due > 0 && own.total_remaining_collect === 0 && own.remitted_confirmed >= own.remittance_due)),
    );
    return (
      <div className="space-y-6">
        {/* Print-only view for Chi đoàn viewing their own receipt */}
        {printBatchReceipts.length > 0 && (
          <div className="hidden print:block space-y-8">
            {printBatchReceipts.map((rc) => (
              <div key={rc.id} className="break-after-page p-6 border border-slate-400 rounded-lg bg-white text-slate-900">
                <PrintableReceiptContent receipt={rc} />
              </div>
            ))}
          </div>
        )}

        <div className="no-print space-y-6">
          {toast && (
            <div
              className={`px-4 py-3 rounded-xl text-sm font-medium flex items-center justify-between ${
                toast.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200'
                  : 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/50 dark:text-red-200'
              }`}
            >
              <span>{toast.text}</span>
              <button type="button" onClick={() => setToast(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="card-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#005baa]/10 text-[#005baa] dark:text-sky-400 flex items-center justify-center">
                <Wallet className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg font-bold">Đoàn phí đơn vị: {user.unit_name || 'Chi đoàn'}</h1>
                <p className="text-xs text-[var(--text-secondary)]">
                  Tra cứu số tiền Đoàn phí cần nộp về Đoàn xã, trạng thái nộp và xem Giấy biên nhận (Biểu mẫu số 08)
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedPeriodId ?? ''}
                onChange={(e) => setSelectedPeriodId(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-sm font-medium"
              >
                {periods.length === 0 && <option value="">Chưa có kỳ thu</option>}
                {periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatDateVi(p.start_date)} – {formatDateVi(p.end_date)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!currentPeriod || !own ? (
            <div className="card-surface p-10 text-center text-sm text-[var(--text-secondary)]">
              Hiện chưa có kỳ thu Đoàn phí nào đang được Đoàn xã kích hoạt cho đơn vị của bạn.
            </div>
          ) : (
            <>
              {/* Trạng thái nộp Đoàn phí nổi bật */}
              <div
                className={`rounded-2xl p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isPaidUnit
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-200'
                }`}
              >
                <div className="flex items-center gap-3.5">
                  {isPaidUnit ? (
                    <CheckCircle2 className="w-9 h-9 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-9 h-9 text-amber-600 dark:text-amber-400 shrink-0" />
                  )}
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider opacity-80">
                      Trạng thái nộp Đoàn phí – {currentPeriod.name}
                    </div>
                    <div className="text-xl font-extrabold mt-0.5">
                      {isPaidUnit ? 'ĐÃ NỘP ĐỦ ĐOÀN PHÍ' : 'CHƯA NỘP ĐỦ ĐOÀN PHÍ'}
                    </div>
                    <div className="text-xs mt-1 opacity-90">
                      Thời hạn hoàn thành: <strong>{formatDateVi(currentPeriod.end_date)}</strong> • Có lương:{' '}
                      <strong>{formatVnd(currentPeriod.salaried_fee_amount ?? 5000)}/tháng</strong> • Không lương:{' '}
                      <strong>{formatVnd(currentPeriod.unsalaried_fee_amount ?? 2000)}/tháng</strong> × {currentPeriod.months_count} tháng (Trích nộp Đoàn xã {currentPeriod.remittance_rate}%)
                    </div>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <div className="text-xs opacity-80">Số tiền cần nộp về Đoàn xã</div>
                  <div className="text-2xl font-extrabold text-[#005baa] dark:text-sky-400">
                    {formatVnd(own.remittance_due)}
                  </div>
                  {!isPaidUnit && (
                    <div className="text-xs font-semibold text-red-600 dark:text-red-400">
                      Còn phải nộp: {formatVnd(own.remaining_remit)}
                    </div>
                  )}
                </div>
              </div>

              {/* 4 chỉ số gọn nhẹ của Chi đoàn */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard
                  label="Số lượng đoàn viên"
                  value={`${own.liable_members} ĐV`}
                  sub={`Có lương: ${own.salaried_count ?? 0} • Không lương: ${own.unsalaried_count ?? 0}`}
                />
                <KpiCard label="Số tiền cần nộp Đoàn xã" value={formatVnd(own.remittance_due)} accent="blue" />
                <KpiCard label="Đã nộp (Đoàn xã xác nhận)" value={formatVnd(own.remitted_confirmed)} accent="emerald" />
                <KpiCard label="Còn phải nộp" value={formatVnd(own.remaining_remit)} accent={own.remaining_remit > 0 ? 'red' : 'emerald'} />
              </div>

              {/* Giấy biên nhận (Biểu mẫu số 08) của Chi đoàn */}
              <div className="card-surface p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-base flex items-center gap-2">
                      <Receipt className="w-5 h-5 text-[#005baa]" />
                      Giấy biên nhận Đoàn phí (Biểu mẫu số 08)
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Sau khi Đoàn xã xác nhận tiếp nhận tiền nộp và phát hành biên nhận, Chi đoàn có thể xem trực tiếp hoặc tải PDF tại đây.
                    </p>
                  </div>
                </div>

                {receipts.length === 0 ? (
                  <div className="p-6 rounded-xl bg-[var(--bg-subtle)] text-center text-sm text-[var(--text-secondary)]">
                    Chưa có Giấy biên nhận nào cho kỳ này.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {receipts.map((rc) => (
                      <div
                        key={rc.id}
                        className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 text-xs">
                          <div className="font-mono font-bold text-sm text-[#005baa] dark:text-sky-400">
                            Số biên nhận: {rc.receipt_no}
                          </div>
                          <div className="font-medium">
                            {rc.reason} • Ngày {formatDateVi(rc.receipt_date)}
                          </div>
                          <div className="text-[var(--text-secondary)]">
                            Người nộp: <strong>{rc.payer_name}</strong> • Số tiền:{' '}
                            <strong className="text-emerald-700 dark:text-emerald-400">{formatVnd(rc.amount)}</strong>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewReceipt(rc)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold hover:bg-[#004a8c] cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                            Xem biên nhận
                          </button>
                          <a
                            href={`/api/fees/receipts/pdf?ids=${rc.id}`}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-color)] text-xs font-semibold hover:bg-[var(--bg-subtle)]"
                          >
                            <Download className="w-4 h-4 text-red-600" />
                            Tải PDF
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Đề nghị điều chỉnh / giải trình đến Đoàn xã */}
              <div className="card-surface p-5 space-y-3">
                <h2 className="font-bold text-sm">Gửi phản hồi / đề nghị điều chỉnh số liệu đến Đoàn xã</h2>
                {own.reviewer_note && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs">
                    <strong>Phản hồi từ Cán bộ Đoàn xã:</strong> {own.reviewer_note}
                  </div>
                )}
                {own.unit_request_note && (
                  <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs">
                    <strong>Đề nghị gần nhất của Chi đoàn:</strong> {own.unit_request_note}
                  </div>
                )}
                <form onSubmit={handleUnitRequest} className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={unitRequestNote}
                    onChange={(e) => setUnitRequestNote(e.target.value)}
                    placeholder="Nhập đề nghị điều chỉnh số lượng đoàn viên hoặc phản hồi..."
                    className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs"
                    required
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold hover:bg-[#004a8c] cursor-pointer shrink-0"
                  >
                    <MessageSquarePlus className="w-4 h-4" />
                    Gửi Đoàn xã
                  </button>
                </form>
              </div>
            </>
          )}

          {/* Modal xem biên nhận (chỉ xem & in / tải PDF cho Chi đoàn) */}
          {previewReceipt && (
            <Modal title={`Giấy biên nhận (Biểu mẫu số 08) – ${previewReceipt.receipt_no}`} onClose={() => setPreviewReceipt(null)} wide>
              <div className="space-y-4">
                <div className="p-6 rounded-xl border border-slate-300 bg-white text-slate-900">
                  <PrintableReceiptContent receipt={previewReceipt} />
                </div>
                <div className="flex justify-end gap-2">
                  <a
                    href={`/api/fees/receipts/pdf?ids=${previewReceipt.id}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-color)] text-xs font-semibold"
                  >
                    <Download className="w-4 h-4 text-red-600" />
                    Tải PDF (2 liên A4)
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setPrintBatchReceipts([previewReceipt]);
                      window.setTimeout(() => window.print(), 150);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    In biên nhận
                  </button>
                </div>
              </div>
            </Modal>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // RENDER: ADMIN & CÁN BỘ ĐOÀN XÃ (FULL 8 SUB-MODULES)
  // ============================================================================
  const kpis = overview?.kpis;
  const allUnpaidMembers = useMemo(() => {
    const out: (UnpaidMember & { unit_code: string; unit_name: string })[] = [];
    for (const u of overview?.units ?? []) {
      for (const m of u.unpaid_members) {
        out.push({ ...m, unit_code: u.unit_code, unit_name: u.unit_name });
      }
    }
    return out;
  }, [overview]);

  return (
    <div className="space-y-5">
      {/* PRINT-ONLY BATCH / SINGLE RECEIPT VIEW */}
      {printBatchReceipts.length > 0 && (
        <div className="hidden print:block space-y-8">
          {printBatchReceipts.map((rc) => (
            <div key={rc.id} className="break-after-page p-6 border border-slate-400 rounded-lg bg-white text-slate-900">
              <PrintableReceiptContent receipt={rc} />
            </div>
          ))}
        </div>
      )}

      <div className="no-print space-y-5">
        {toast && (
          <div
            className={`px-4 py-3 rounded-xl text-sm font-medium flex items-center justify-between ${
              toast.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200'
                : 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/50 dark:text-red-200'
            }`}
          >
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Header & Period Selector */}
        <div className="card-surface p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#005baa] text-white flex items-center justify-center shadow-sm shrink-0">
              <Wallet className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">Quản lý Thu, Nộp Đoàn phí</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                Phân hệ tài chính Đoàn xã Tân Nhựt • Liên kết {units.length} Cơ sở Đoàn & danh sách đoàn viên
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Chọn kỳ thu Đoàn phí"
              value={selectedPeriodId ?? ''}
              onChange={(e) => setSelectedPeriodId(Number(e.target.value))}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-sm font-medium min-w-[220px]"
            >
              {periods.length === 0 && <option value="">Chưa có kỳ thu nào</option>}
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.remittance_rate}% nộp xã)
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setEditingPeriod(null);
                setPeriodForm({
                  name: `Đoàn phí 6 tháng đầu năm ${new Date().getFullYear()}`,
                  start_date: `${new Date().getFullYear()}-01-01`,
                  end_date: `${new Date().getFullYear()}-06-30`,
                  months_count: 6,
                  monthly_fee_amount: 2000,
                  salaried_fee_amount: 5000,
                  unsalaried_fee_amount: 2000,
                  remittance_rate: 33.3333,
                  status: 'active',
                  note: '',
                });
                setShowPeriodModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold hover:bg-[#004a8c] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tạo kỳ thu
            </button>

            <button
              type="button"
              onClick={loadActiveData}
              className="p-2 rounded-xl border border-[var(--border-color)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              title="Làm mới dữ liệu"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setResetPassword('');
                  setResetScope('all');
                  setResetIncludePeriods(false);
                  setShowResetModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:border-red-800 dark:text-red-300 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Xóa dữ liệu thu
              </button>
            )}
          </div>
        </div>

        {/* 8 Sub-Module Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {staffTabs.map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  active
                    ? 'bg-[#005baa] text-white shadow-sm'
                    : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Empty Period Prompt */}
        {!currentPeriod && subTab !== 'periods' ? (
          <div className="card-surface p-10 text-center space-y-3">
            <CalendarRange className="w-10 h-10 mx-auto text-[#005baa] opacity-70" />
            <div className="font-bold text-base">Chưa có kỳ thu Đoàn phí nào được thiết lập</div>
            <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
              Hãy nhấn <strong>Tạo kỳ thu</strong> để cấu hình thời gian, mức thu Đoàn phí theo quy định hiện hành và tỷ lệ phân bổ nộp về Đoàn xã.
            </p>
          </div>
        ) : (
          <>
            {/* ==================== TAB 1: TỔNG QUAN ==================== */}
            {subTab === 'overview' && kpis && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                  <KpiCard label="Tổng ĐV toàn xã" value={`${kpis.totalLiableMembers.toLocaleString('vi-VN')} ĐV`} />
                  <KpiCard label="Tổng cơ sở thu (100%)" value={formatVnd(kpis.totalDue)} />
                  <KpiCard
                    label="Phải trích nộp Đoàn xã (1/3)"
                    value={formatVnd(kpis.totalRemittanceDue)}
                    sub="Mặc định 1/3 số Đoàn phí thu"
                    accent="blue"
                  />
                  <KpiCard label="Đã nộp Đoàn xã" value={formatVnd(kpis.totalRemitted)} accent="emerald" />
                  <KpiCard label="Còn phải nộp" value={formatVnd(kpis.totalRemainingRemit)} accent="red" />
                  <KpiCard label="Đơn vị đã nộp đủ" value={String(kpis.completedUnits)} accent="emerald" />
                  <KpiCard label="Đơn vị chưa nộp đủ" value={String(kpis.incompleteUnits)} accent="amber" />
                  <KpiCard label="Đơn vị chờ xác nhận" value={String(kpis.pendingUnits)} accent="blue" />
                </div>

                {/* Charts */}
                {overview?.charts && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="card-surface p-5 space-y-3">
                      <h3 className="font-bold text-sm">Tình hình thu Đoàn phí theo tháng</h3>
                      {overview.charts.monthlyCollections.length === 0 ? (
                        <div className="h-56 flex items-center justify-center text-xs text-[var(--text-secondary)]">
                          Chưa có giao dịch thu xác nhận trong kỳ này.
                        </div>
                      ) : (
                        <div className="h-56">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={overview.charts.monthlyCollections}>
                              <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                              <YAxis tick={{ fontSize: 11 }} />
                              <Tooltip formatter={(v) => formatVnd(Number(v ?? 0))} />
                              <Bar dataKey="amount" name="Đã thu (đ)" fill="#005baa" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>

                    <div className="card-surface p-5 space-y-3">
                      <h3 className="font-bold text-sm">Nộp Đoàn phí về Đoàn xã theo đơn vị</h3>
                      {overview.charts.unitRemittances.length === 0 ? (
                        <div className="h-56 flex items-center justify-center text-xs text-[var(--text-secondary)]">
                          Chưa có số liệu thu/nộp theo đơn vị.
                        </div>
                      ) : (
                        <div className="h-56">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={overview.charts.unitRemittances}>
                              <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                              <XAxis dataKey="code" tick={{ fontSize: 10 }} />
                              <YAxis tick={{ fontSize: 11 }} />
                              <Tooltip formatter={(v) => formatVnd(Number(v ?? 0))} />
                              <Legend wrapperStyle={{ fontSize: 11 }} />
                              <Bar dataKey="phaiNop" name="Phải nộp" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                              <Bar dataKey="daNop" name="Đã nộp" fill="#10b981" radius={[4, 4, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>

                    <div className="card-surface p-5 space-y-3 lg:col-span-2">
                      <h3 className="font-bold text-sm">So sánh thu – nộp giữa các kỳ thu</h3>
                      <div className="h-56">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={overview.charts.periodComparison}>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                            <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                            <YAxis tick={{ fontSize: 11 }} />
                            <Tooltip formatter={(v) => formatVnd(Number(v ?? 0))} />
                            <Legend wrapperStyle={{ fontSize: 11 }} />
                            <Bar dataKey="daThu" name="Tổng đã thu" fill="#005baa" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="daNop" name="Tổng đã nộp Đoàn xã" fill="#10b981" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                )}

                {/* Unit progress table */}
                <div className="card-surface p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm">Tình hình trích nộp Đoàn phí về Đoàn xã (1/3) theo từng Cơ sở Đoàn</h3>
                    <span className="text-xs text-[var(--text-secondary)]">
                      Hiển thị {overview?.units?.length ?? 0} đơn vị
                    </span>
                  </div>
                  <div className="overflow-x-auto max-h-[420px]">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-[var(--bg-surface)]">
                        <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                          <th className="py-2.5 px-2.5">Mã ĐV</th>
                          <th className="py-2.5 px-2.5">Cơ sở Đoàn</th>
                          <th className="py-2.5 px-2.5 text-center">Tổng ĐV</th>
                          <th className="py-2.5 px-2.5 text-center">Có lương</th>
                          <th className="py-2.5 px-2.5 text-center">Không lương</th>
                          <th className="py-2.5 px-2.5 text-right">Tổng cơ sở thu</th>
                          <th className="py-2.5 px-2.5 text-right">Trích nộp xã (1/3)</th>
                          <th className="py-2.5 px-2.5 text-right">Đã nộp xã</th>
                          <th className="py-2.5 px-2.5 text-center">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {(overview?.units ?? []).map((u) => {
                          const paidFull = u.remittance_due > 0 && u.remaining_remit === 0;
                          return (
                            <tr key={u.unit_id} className="hover:bg-[var(--bg-subtle)]/50">
                              <td className="py-2 px-2.5 font-mono font-semibold text-[#005baa] dark:text-sky-400">{u.unit_code}</td>
                              <td className="py-2 px-2.5 font-medium">{u.unit_name}</td>
                              <td className="py-2 px-2.5 text-center font-semibold">{u.liable_members}</td>
                              <td className="py-2 px-2.5 text-center text-[#005baa] dark:text-sky-400">{u.salaried_count ?? 0}</td>
                              <td className="py-2 px-2.5 text-center text-[var(--text-secondary)]">{u.unsalaried_count ?? 0}</td>
                              <td className="py-2 px-2.5 text-right">{formatVnd(u.total_due)}</td>
                              <td className="py-2 px-2.5 text-right font-semibold text-[#005baa] dark:text-sky-400">{formatVnd(u.remittance_due)}</td>
                              <td className="py-2 px-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">{formatVnd(u.remitted_confirmed)}</td>
                              <td className="py-2 px-2.5 text-center">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-full font-semibold ${
                                    paidFull
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  }`}
                                >
                                  {paidFull ? 'Đã nộp' : 'Chưa nộp'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 2: SỔ THU ĐOÀN PHÍ (THEO SỐ LƯỢNG ĐOÀN VIÊN TỪNG CHI ĐOÀN) ==================== */}
            {subTab === 'collections' && (
              <div className="space-y-5">
                <div className="card-surface p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedUnitFilter}
                      onChange={(e) => setSelectedUnitFilter(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs font-medium"
                    >
                      <option value="">Tất cả Cơ sở Đoàn ({units.length})</option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code} – {u.name}
                        </option>
                      ))}
                    </select>
                    <div className="relative">
                      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
                      <input
                        type="text"
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        placeholder="Tìm tên Chi đoàn, mã ĐV..."
                        className="pl-9 pr-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs w-56"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const defaultUnit = selectedUnitFilter || String(units[0]?.id ?? '');
                        const summary = (overview?.units ?? []).find((x) => String(x.unit_id) === defaultUnit);
                        const unpaidCnt = summary?.unpaid_count ?? summary?.liable_members ?? 5;
                        setCollectUnitId(defaultUnit);
                        setCollectPaidCount(String(unpaidCnt));
                        setCollectForm({
                          amount: String(summary ? summary.total_remaining_collect : unpaidCnt * (currentPeriod?.member_period_fee ?? 0)),
                          collected_date: new Date().toISOString().slice(0, 10),
                          collector_name: user.full_name,
                          payment_method: 'cash',
                          note: '',
                        });
                        setShowCollectModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold hover:bg-[#004a8c] cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Ghi nhận thu theo Chi đoàn
                    </button>

                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-color)] text-xs font-semibold hover:bg-[var(--bg-subtle)] cursor-pointer">
                      <Upload className="w-4 h-4 text-emerald-600" />
                      Nhập Excel
                      <input type="file" accept=".xlsx" onChange={handleImportExcel} className="hidden" />
                    </label>
                  </div>
                </div>

                {/* Sổ thu theo số lượng đoàn viên của từng Chi đoàn (không cần nhập tên từng đoàn viên) */}
                <div className="card-surface p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-sm">Sổ thu Đoàn phí theo từng Chi đoàn (quản lý theo số lượng đoàn viên)</h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Mức thu kỳ này: <strong>Có lương {formatVnd(currentPeriod?.salaried_fee_amount ?? 5000)}/tháng</strong> •{' '}
                        <strong>Không lương {formatVnd(currentPeriod?.unsalaried_fee_amount ?? currentPeriod?.monthly_fee_amount ?? 2000)}/tháng</strong> × {currentPeriod?.months_count ?? 6} tháng • Bấm vào số ĐV để cập nhật Có lương / Không lương.
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto max-h-[460px]">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-[var(--bg-surface)]">
                        <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                          <th className="py-2.5 px-2.5">Mã ĐV</th>
                          <th className="py-2.5 px-2.5">Cơ sở Đoàn</th>
                          <th className="py-2.5 px-2.5 text-center">Tổng ĐV</th>
                          <th className="py-2.5 px-2.5 text-center">Có lương</th>
                          <th className="py-2.5 px-2.5 text-center">Không lương</th>
                          <th className="py-2.5 px-2.5 text-right">Tổng cơ sở thu</th>
                          <th className="py-2.5 px-2.5 text-right">Trích nộp xã</th>
                          <th className="py-2.5 px-2.5 text-right">Đã thu</th>
                          <th className="py-2.5 px-2.5 text-right">Còn thiếu</th>
                          <th className="py-2.5 px-2.5 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {(overview?.units ?? [])
                          .filter((u) => {
                            if (selectedUnitFilter && String(u.unit_id) !== selectedUnitFilter) return false;
                            const q = searchText.trim().toLowerCase();
                            if (!q) return true;
                            return u.unit_name.toLowerCase().includes(q) || u.unit_code.toLowerCase().includes(q);
                          })
                          .map((u) => (
                            <tr key={u.unit_id} className="hover:bg-[var(--bg-subtle)]/50">
                              <td className="py-2 px-2.5 font-mono font-semibold text-[#005baa] dark:text-sky-400">{u.unit_code}</td>
                              <td className="py-2 px-2.5 font-medium">{u.unit_name}</td>
                              <td className="py-2 px-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateMemberCount(u)}
                                  title="Bấm để sửa số ĐV có lương & không lương"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[#005baa]/10 hover:text-[#005baa] font-bold cursor-pointer"
                                >
                                  <Users className="w-3 h-3" />
                                  {u.liable_members}
                                </button>
                              </td>
                              <td className="py-2 px-2.5 text-center font-semibold text-[#005baa] dark:text-sky-400">
                                {u.salaried_count ?? 0}
                              </td>
                              <td className="py-2 px-2.5 text-center text-[var(--text-secondary)]">
                                {u.unsalaried_count ?? 0}
                              </td>
                              <td className="py-2 px-2.5 text-right font-medium">{formatVnd(u.total_due)}</td>
                              <td className="py-2 px-2.5 text-right font-semibold text-[#005baa] dark:text-sky-400">
                                {formatVnd(u.remittance_due)}
                              </td>
                              <td className="py-2 px-2.5 text-right text-emerald-700 dark:text-emerald-400 font-semibold">
                                {formatVnd(u.total_collected)}
                              </td>
                              <td className="py-2 px-2.5 text-right text-amber-700 dark:text-amber-400 font-semibold">
                                {formatVnd(u.total_remaining_collect)}
                              </td>
                              <td className="py-2 px-2.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCollectUnitId(String(u.unit_id));
                                    setCollectPaidCount(String(u.liable_members));
                                    setCollectForm({
                                      amount: String(u.total_remaining_collect > 0 ? u.total_remaining_collect : u.total_due),
                                      collected_date: new Date().toISOString().slice(0, 10),
                                      collector_name: user.full_name,
                                      payment_method: 'cash',
                                      note: '',
                                    });
                                    setShowCollectModal(true);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#005baa] text-white font-semibold hover:bg-[#004a8c] cursor-pointer"
                                >
                                  Thu Đoàn phí
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Lịch sử giao dịch thu */}
                <div className="card-surface p-5 space-y-3">
                  <h3 className="font-bold text-sm">Lịch sử giao dịch thu chi tiết ({collections.length})</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                          <th className="py-2 px-2">Mã GD</th>
                          <th className="py-2 px-2">Đoàn viên</th>
                          <th className="py-2 px-2">Chi đoàn</th>
                          <th className="py-2 px-2 text-right">Số tiền</th>
                          <th className="py-2 px-2">Ngày thu</th>
                          <th className="py-2 px-2">Người thu</th>
                          <th className="py-2 px-2">Trạng thái</th>
                          <th className="py-2 px-2 text-right">Phiếu thu / Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {collections.map((c) => (
                          <tr key={c.id} className="hover:bg-[var(--bg-subtle)]/50">
                            <td className="py-2 px-2 font-mono">{c.tx_code}</td>
                            <td className="py-2 px-2 font-medium">{c.member_name}</td>
                            <td className="py-2 px-2 text-[var(--text-secondary)]">{c.unit_name}</td>
                            <td className="py-2 px-2 text-right font-semibold">{formatVnd(c.amount)}</td>
                            <td className="py-2 px-2">{formatDateVi(c.collected_date)}</td>
                            <td className="py-2 px-2">{c.collector_name}</td>
                            <td className="py-2 px-2">
                              {c.status === 'confirmed' ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-semibold">
                                  Đã xác nhận
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">Chờ xác nhận</span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right space-x-1.5 whitespace-nowrap">
                              {c.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateCollectionStatus(c.id, 'confirmed')}
                                  className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                                >
                                  Xác nhận
                                </button>
                              )}
                              {c.status === 'confirmed' && (
                                <button
                                  type="button"
                                  onClick={() => handleIssueReceipt('collection', c.id)}
                                  className="px-2 py-1 rounded bg-[#005baa] text-white font-semibold cursor-pointer"
                                >
                                  {c.receipt_no ? `Xem ${c.receipt_no}` : 'Tạo phiếu thu'}
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateCollectionStatus(c.id, 'cancelled')}
                                  className="px-2 py-1 rounded bg-red-50 text-red-700 font-semibold cursor-pointer"
                                >
                                  Hủy
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 2: SỔ TRÍCH NỘP ĐOÀN PHÍ VỀ ĐOÀN XÃ (1/3) ==================== */}
            {subTab === 'remittances' && (
              <div className="space-y-5">
                <div className="card-surface p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
                      <input
                        type="text"
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        placeholder="Tìm tên Cơ sở Đoàn, mã ĐV..."
                        className="pl-9 pr-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs w-60"
                      />
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Có lương: <strong>{formatVnd(currentPeriod?.salaried_fee_amount ?? 5000)}/th</strong> • Không lương:{' '}
                      <strong>{formatVnd(currentPeriod?.unsalaried_fee_amount ?? 2000)}/th</strong> × {currentPeriod?.months_count ?? 6} tháng •{' '}
                      <strong className="text-[#005baa] dark:text-sky-400">Trích nộp Đoàn xã: 1/3</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const defaultUnit = selectedUnitFilter || String(units[0]?.id ?? '');
                      const summary = remittanceSummaries.find((x) => String(x.unit_id) === defaultUnit);
                      setRemitForm({
                        unit_id: defaultUnit,
                        amount: summary ? String(summary.remaining_remit || summary.remittance_due) : '',
                        remitted_date: new Date().toISOString().slice(0, 10),
                        payment_method: 'transfer',
                        payer_name: '',
                        payer_cccd: '',
                        payer_cccd_date: '',
                        receiver_name: user.full_name,
                        status: 'confirmed',
                        note: '',
                      });
                      setShowRemitModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold hover:bg-[#004a8c] cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Ghi nhận trích nộp về Đoàn xã
                  </button>
                </div>

                <div className="card-surface p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-sm">Bảng theo dõi trích nộp Đoàn phí về Đoàn xã (mặc định 1/3 số Đoàn phí thu)</h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Bấm vào <strong>Tổng ĐV</strong> để điều chỉnh số ĐV Có lương / Không lương • Bấm <strong>Ghi nhận nộp</strong> để xác nhận tiền nộp và cấp Giấy biên nhận (Biểu mẫu số 08).
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto max-h-[460px]">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-[var(--bg-surface)]">
                        <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                          <th className="py-2.5 px-2">Đơn vị</th>
                          <th className="py-2.5 px-2 text-center">Tổng ĐV</th>
                          <th className="py-2.5 px-2 text-center">Có lương</th>
                          <th className="py-2.5 px-2 text-center">Không lương</th>
                          <th className="py-2.5 px-2 text-right">Tổng cơ sở thu</th>
                          <th className="py-2.5 px-2 text-right">Trích nộp xã (1/3)</th>
                          <th className="py-2.5 px-2 text-right">Đã nộp xác nhận</th>
                          <th className="py-2.5 px-2 text-right">Còn phải nộp</th>
                          <th className="py-2.5 px-2 text-center">Trạng thái</th>
                          <th className="py-2.5 px-2 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {remittanceSummaries
                          .filter((u) => {
                            const q = searchText.trim().toLowerCase();
                            if (!q) return true;
                            return u.unit_name.toLowerCase().includes(q) || u.unit_code.toLowerCase().includes(q);
                          })
                          .map((u) => {
                            const paidFull = u.remittance_due > 0 && u.remaining_remit === 0;
                            return (
                              <tr key={u.unit_id} className="hover:bg-[var(--bg-subtle)]/50">
                                <td className="py-2 px-2 font-medium">
                                  <span className="font-mono text-[#005baa] dark:text-sky-400 mr-1.5">{u.unit_code}</span>
                                  {u.unit_name}
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateMemberCount(u)}
                                    title="Bấm để sửa số ĐV có lương & không lương"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[#005baa]/10 hover:text-[#005baa] font-bold cursor-pointer"
                                  >
                                    <Users className="w-3 h-3" />
                                    {u.liable_members}
                                  </button>
                                </td>
                                <td className="py-2 px-2 text-center font-semibold text-[#005baa] dark:text-sky-400">{u.salaried_count ?? 0}</td>
                                <td className="py-2 px-2 text-center text-[var(--text-secondary)]">{u.unsalaried_count ?? 0}</td>
                                <td className="py-2 px-2 text-right">{formatVnd(u.total_due)}</td>
                                <td className="py-2 px-2 text-right font-semibold text-[#005baa] dark:text-sky-400">{formatVnd(u.remittance_due)}</td>
                                <td className="py-2 px-2 text-right text-emerald-700 dark:text-emerald-400 font-semibold">{formatVnd(u.remitted_confirmed)}</td>
                                <td className="py-2 px-2 text-right text-red-600 font-semibold">{formatVnd(u.remaining_remit)}</td>
                                <td className="py-2 px-2 text-center">
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded-full font-semibold ${
                                      paidFull
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                    }`}
                                  >
                                    {paidFull ? 'Đã nộp' : 'Chưa nộp'}
                                  </span>
                                </td>
                                <td className="py-2 px-2 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRemitForm({
                                        unit_id: String(u.unit_id),
                                        amount: String(u.remaining_remit > 0 ? u.remaining_remit : u.remittance_due),
                                        remitted_date: new Date().toISOString().slice(0, 10),
                                        payment_method: 'transfer',
                                        payer_name: '',
                                        payer_cccd: '',
                                        payer_cccd_date: '',
                                        receiver_name: user.full_name,
                                        status: 'confirmed',
                                        note: '',
                                      });
                                      setShowRemitModal(true);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-[#005baa] text-white font-semibold hover:bg-[#004a8c] cursor-pointer"
                                  >
                                    Ghi nhận nộp
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card-surface p-5 space-y-3">
                  <h3 className="font-bold text-sm">Danh sách giao dịch nộp Đoàn phí ({remittances.length})</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                          <th className="py-2 px-2">Mã GD</th>
                          <th className="py-2 px-2">Đơn vị nộp</th>
                          <th className="py-2 px-2 text-right">Số tiền</th>
                          <th className="py-2 px-2">Ngày nộp / Hình thức</th>
                          <th className="py-2 px-2">Người nộp / Tiếp nhận</th>
                          <th className="py-2 px-2">Trạng thái</th>
                          <th className="py-2 px-2 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {remittances.map((r) => (
                          <tr key={r.id} className="hover:bg-[var(--bg-subtle)]/50">
                            <td className="py-2 px-2 font-mono">{r.tx_code}</td>
                            <td className="py-2 px-2 font-medium">{r.unit_name}</td>
                            <td className="py-2 px-2 text-right font-bold">{formatVnd(r.amount)}</td>
                            <td className="py-2 px-2">
                              {formatDateVi(r.remitted_date)} • {r.payment_method === 'transfer' ? 'Chuyển khoản' : 'Tiền mặt'}
                            </td>
                            <td className="py-2 px-2">
                              {r.payer_name || '—'} → {r.receiver_name || '—'}
                            </td>
                            <td className="py-2 px-2">
                              {r.status === 'confirmed' ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">Đã tiếp nhận</span>
                              ) : r.status === 'needs_supplement' ? (
                                <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-semibold" title={r.supplement_note}>
                                  Yêu cầu bổ sung
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">Chờ xác nhận</span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right space-x-1.5 whitespace-nowrap">
                              {r.status !== 'confirmed' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleReviewRemittance(r.id, 'confirmed')}
                                    className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                                  >
                                    Xác nhận nộp
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleReviewRemittance(r.id, 'needs_supplement')}
                                    className="px-2 py-1 rounded bg-amber-100 text-amber-800 font-semibold cursor-pointer"
                                  >
                                    Bổ sung CT
                                  </button>
                                </>
                              )}
                              {r.status === 'confirmed' && (
                                <button
                                  type="button"
                                  onClick={() => handleIssueReceipt('remittance', r.id)}
                                  className="px-2 py-1 rounded bg-[#005baa] text-white font-semibold cursor-pointer"
                                >
                                  {r.receipt_no ? `Xem ${r.receipt_no}` : 'Tạo phiếu thu'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 4: THEO DÕI KỲ THU ==================== */}
            {subTab === 'periods' && (
              <div className="card-surface p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm">Danh sách các kỳ thu Đoàn phí</h3>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPeriod(null);
                      setPeriodForm({
                        name: `Đoàn phí 6 tháng đầu năm ${new Date().getFullYear()}`,
                        start_date: `${new Date().getFullYear()}-01-01`,
                        end_date: `${new Date().getFullYear()}-06-30`,
                        months_count: 6,
                        monthly_fee_amount: 2000,
                        salaried_fee_amount: 5000,
                        unsalaried_fee_amount: 2000,
                        remittance_rate: 33.3333,
                        status: 'active',
                        note: '',
                      });
                      setShowPeriodModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Tạo kỳ thu mới
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {periods.map((p) => {
                    const st = PERIOD_STATUS_LABELS[p.status] ?? PERIOD_STATUS_LABELS.active;
                    return (
                      <div key={p.id} className="p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm">{p.name}</div>
                            <div className="text-xs text-[var(--text-secondary)] font-mono">{p.code}</div>
                          </div>
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div>
                            Thời gian: <strong>{formatDateVi(p.start_date)} – {formatDateVi(p.end_date)}</strong> ({p.months_count} tháng)
                          </div>
                          <div>
                            Có lương: <strong className="text-[#005baa] dark:text-sky-400">{formatVnd(p.salaried_fee_amount ?? 5000)}/tháng</strong>
                          </div>
                          <div>
                            Không lương: <strong>{formatVnd(p.unsalaried_fee_amount ?? p.monthly_fee_amount ?? 2000)}/tháng</strong>
                          </div>
                          <div>
                            Trích nộp Đoàn xã: <strong className="text-emerald-700 dark:text-emerald-400">{p.remittance_rate}%</strong>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPeriod(p);
                              setPeriodForm({
                                name: p.name,
                                start_date: p.start_date,
                                end_date: p.end_date,
                                months_count: p.months_count,
                                monthly_fee_amount: p.monthly_fee_amount,
                                salaried_fee_amount: p.salaried_fee_amount ?? 5000,
                                unsalaried_fee_amount: p.unsalaried_fee_amount ?? p.monthly_fee_amount ?? 2000,
                                remittance_rate: p.remittance_rate,
                                status: p.status,
                                note: p.note,
                              });
                              setShowPeriodModal(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] text-xs font-semibold hover:bg-[var(--bg-surface)] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Chỉnh sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePeriod(p.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Xóa
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ==================== TAB 5: KIỂM TRA & ĐỐI CHIẾU 3 NGUỒN ==================== */}
            {subTab === 'reconciliation' && (
              <div className="card-surface p-5 space-y-4">
                <div>
                  <h3 className="font-bold text-sm">Đối chiếu 3 nguồn: Sổ thu Chi đoàn – Sổ nộp Chi đoàn – Sổ tiếp nhận Đoàn xã</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Hệ thống tự động phát hiện thiếu giao dịch, chênh lệch số tiền, thiếu chứng từ, chưa nộp đủ và đề nghị điều chỉnh từ Chi đoàn.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                        <th className="py-2.5 px-2">Cơ sở Đoàn</th>
                        <th className="py-2.5 px-2 text-right">1. Sổ thu ĐV</th>
                        <th className="py-2.5 px-2 text-right">2. Sổ nộp khai báo</th>
                        <th className="py-2.5 px-2 text-right">3. Tiếp nhận Đoàn xã</th>
                        <th className="py-2.5 px-2">Phát hiện tự động / Giải trình</th>
                        <th className="py-2.5 px-2">Kết quả KT</th>
                        <th className="py-2.5 px-2 text-right">Xử lý</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {reconciliationRows
                        .filter((r) => r.total_due > 0 || r.remitted_declared > 0 || Boolean(r.unit_request_note))
                        .map((r) => (
                          <tr key={r.unit_id} className="hover:bg-[var(--bg-subtle)]/50 align-top">
                            <td className="py-2.5 px-2 font-medium">
                              <div className="font-mono text-[#005baa]">{r.unit_code}</div>
                              <div>{r.unit_name}</div>
                            </td>
                            <td className="py-2.5 px-2 text-right">
                              <div>{formatVnd(r.total_collected)}</div>
                              <div className="text-[11px] text-[var(--text-secondary)]">/ {formatVnd(r.total_due)}</div>
                            </td>
                            <td className="py-2.5 px-2 text-right">{formatVnd(r.remitted_declared)}</td>
                            <td className="py-2.5 px-2 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                              {formatVnd(r.remitted_confirmed)}
                            </td>
                            <td className="py-2.5 px-2 space-y-1 max-w-xs">
                              {r.anomalies.length === 0 ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Khớp số liệu
                                </span>
                              ) : (
                                r.anomalies.map((a, idx) => (
                                  <div key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 mr-1 rounded bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200 text-[11px]">
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    {a}
                                  </div>
                                ))
                              )}
                              {r.unit_request_note && (
                                <div className="p-2 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200 text-[11px]">
                                  <strong>Chi đoàn gửi:</strong> {r.unit_request_note}
                                </div>
                              )}
                              {r.reviewer_note && (
                                <div className="text-[11px] text-[var(--text-secondary)]">
                                  <strong>Ghi chú KT:</strong> {r.reviewer_note}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-2">
                              <InspectionBadge status={r.inspection_status} />
                            </td>
                            <td className="py-2.5 px-2 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectTarget(r);
                                  setInspectForm({
                                    status: r.inspection_status === 'pending' ? 'confirmed' : r.inspection_status,
                                    reviewer_note: r.reviewer_note,
                                  });
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#005baa] text-white font-semibold cursor-pointer"
                              >
                                Kiểm tra
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ==================== TAB 6: PHIẾU THU CHÍNH THỨC ==================== */}
            {subTab === 'receipts' && (
              <div className="space-y-4">
                <div className="card-surface p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="Tra cứu số phiếu, người nộp, chi đoàn..."
                      className="pl-9 pr-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs w-72"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePrintBatch}
                      disabled={selectedReceiptIds.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      In hàng loạt ({selectedReceiptIds.length})
                    </button>
                    {selectedReceiptIds.length > 0 && (
                      <a
                        href={`/api/fees/receipts/pdf?ids=${selectedReceiptIds.join(',')}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-color)] text-xs font-semibold hover:bg-[var(--bg-subtle)]"
                      >
                        <Download className="w-4 h-4 text-red-600" />
                        Xuất PDF hàng loạt
                      </a>
                    )}
                  </div>
                </div>

                <div className="card-surface p-5">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                          <th className="py-2 px-2 w-8">
                            <input
                              type="checkbox"
                              checked={filteredReceipts.length > 0 && selectedReceiptIds.length === filteredReceipts.length}
                              onChange={(e) =>
                                setSelectedReceiptIds(e.target.checked ? filteredReceipts.map((r) => r.id) : [])
                              }
                            />
                          </th>
                          <th className="py-2 px-2">Số phiếu thu</th>
                          <th className="py-2 px-2">Người nộp</th>
                          <th className="py-2 px-2">Đơn vị / Chi đoàn</th>
                          <th className="py-2 px-2 text-right">Số tiền</th>
                          <th className="py-2 px-2">Ngày lập</th>
                          <th className="py-2 px-2 text-center">Lượt in</th>
                          <th className="py-2 px-2 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {filteredReceipts.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="py-8 text-center text-[var(--text-secondary)]">
                              Chưa có phiếu thu nào. Hãy vào <strong>Sổ thu</strong> hoặc <strong>Sổ nộp</strong> và bấm <strong>Tạo phiếu thu</strong> cho các giao dịch đã xác nhận.
                            </td>
                          </tr>
                        ) : (
                          filteredReceipts.map((rc) => (
                            <tr key={rc.id} className="hover:bg-[var(--bg-subtle)]/50">
                              <td className="py-2 px-2">
                                <input
                                  type="checkbox"
                                  checked={selectedReceiptIds.includes(rc.id)}
                                  onChange={(e) =>
                                    setSelectedReceiptIds((prev) =>
                                      e.target.checked ? [...prev, rc.id] : prev.filter((id) => id !== rc.id),
                                    )
                                  }
                                />
                              </td>
                              <td className="py-2 px-2 font-mono font-bold text-[#005baa] dark:text-sky-400">{rc.receipt_no}</td>
                              <td className="py-2 px-2 font-medium">{rc.payer_name}</td>
                              <td className="py-2 px-2 text-[var(--text-secondary)]">{rc.unit_name}</td>
                              <td className="py-2 px-2 text-right font-bold">{formatVnd(rc.amount)}</td>
                              <td className="py-2 px-2">{formatDateVi(rc.receipt_date)}</td>
                              <td className="py-2 px-2 text-center">{rc.print_count}</td>
                              <td className="py-2 px-2 text-right space-x-1.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setPreviewReceipt(rc)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-color)] font-semibold hover:bg-[var(--bg-subtle)] cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  Xem trước
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePrintSingle(rc)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#005baa] text-white font-semibold cursor-pointer"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  In
                                </button>
                                <a
                                  href={`/api/fees/receipts/pdf?ids=${rc.id}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-50 text-red-700 font-semibold"
                                >
                                  PDF
                                </a>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 7: QUẢN LÝ CHỨNG TỪ ==================== */}
            {subTab === 'documents' && (
              <div className="space-y-4">
                <div className="card-surface p-4 flex flex-wrap items-center justify-between gap-3">
                  <select
                    value={selectedUnitFilter}
                    onChange={(e) => setSelectedUnitFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs font-medium"
                  >
                    <option value="">Tất cả Cơ sở Đoàn</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code} – {u.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setDocForm((f) => ({ ...f, unit_id: selectedUnitFilter || String(units[0]?.id ?? '') }));
                      setShowDocModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    Tải lên chứng từ
                  </button>
                </div>

                <div className="card-surface p-5">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                          <th className="py-2 px-2">Tiêu đề chứng từ</th>
                          <th className="py-2 px-2">Loại</th>
                          <th className="py-2 px-2">Cơ sở Đoàn</th>
                          <th className="py-2 px-2">Người tải</th>
                          <th className="py-2 px-2 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {documents.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-[var(--text-secondary)]">
                              Chưa có chứng từ nào được lưu trữ.
                            </td>
                          </tr>
                        ) : (
                          documents.map((d) => (
                            <tr key={d.id} className="hover:bg-[var(--bg-subtle)]/50">
                              <td className="py-2 px-2 font-medium">{d.title}</td>
                              <td className="py-2 px-2">{DOC_TYPE_LABELS[d.doc_type] ?? d.doc_type}</td>
                              <td className="py-2 px-2">{d.unit_name}</td>
                              <td className="py-2 px-2 text-[var(--text-secondary)]">{d.uploader_name}</td>
                              <td className="py-2 px-2 text-right space-x-2">
                                <a
                                  href={`/api/fees/documents/${d.id}/download`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[#005baa] dark:text-sky-400 font-semibold hover:underline"
                                >
                                  Xem
                                </a>
                                <a
                                  href={`/api/fees/documents/${d.id}/download?download=1`}
                                  className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                                >
                                  Tải
                                </a>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDocument(d.id)}
                                  className="text-red-600 font-semibold hover:underline cursor-pointer"
                                >
                                  Xóa
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 8: BÁO CÁO THỐNG KÊ ==================== */}
            {subTab === 'reports' && (
              <div className="space-y-4">
                <div className="card-surface p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'summary', label: 'Tổng thu toàn xã & chi đoàn' },
                      { id: 'unpaid', label: `ĐV chưa đóng (${allUnpaidMembers.length})` },
                      { id: 'remit', label: 'Tình hình nộp về Đoàn xã' },
                      { id: 'inspection', label: 'Kết quả kiểm tra' },
                    ].map((btn) => (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => setReportSubView(btn.id as typeof reportSubView)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          reportSubView === btn.id
                            ? 'bg-[#005baa] text-white'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`/api/fees/export/excel?periodId=${selectedPeriodId}`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Xuất Excel
                    </a>
                    <a
                      href={`/api/fees/export/pdf?periodId=${selectedPeriodId}`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold"
                    >
                      <FileText className="w-4 h-4" />
                      Xuất PDF
                    </a>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-color)] text-xs font-semibold cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      In trực tiếp
                    </button>
                  </div>
                </div>

                <div className="card-surface p-5 overflow-x-auto">
                  {reportSubView === 'unpaid' ? (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                          <th className="py-2 px-2">Chi đoàn</th>
                          <th className="py-2 px-2">Họ tên đoàn viên</th>
                          <th className="py-2 px-2 text-right">Phải đóng</th>
                          <th className="py-2 px-2 text-right">Đã đóng</th>
                          <th className="py-2 px-2 text-right">Còn thiếu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {allUnpaidMembers.map((m) => (
                          <tr key={`${m.unit_code}-${m.id}`}>
                            <td className="py-2 px-2">{m.unit_name}</td>
                            <td className="py-2 px-2 font-medium">{m.full_name}</td>
                            <td className="py-2 px-2 text-right">{formatVnd(m.due)}</td>
                            <td className="py-2 px-2 text-right">{formatVnd(m.paid)}</td>
                            <td className="py-2 px-2 text-right text-red-600 font-semibold">{formatVnd(m.remaining)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-left uppercase text-[var(--text-secondary)]">
                          <th className="py-2 px-2">Mã ĐV</th>
                          <th className="py-2 px-2">Cơ sở Đoàn</th>
                          <th className="py-2 px-2 text-right">ĐV</th>
                          <th className="py-2 px-2 text-right">Phải thu</th>
                          <th className="py-2 px-2 text-right">Đã thu</th>
                          <th className="py-2 px-2 text-right">Phải nộp xã</th>
                          <th className="py-2 px-2 text-right">Đã nộp xã</th>
                          <th className="py-2 px-2 text-right">Còn phải nộp</th>
                          <th className="py-2 px-2">Kiểm tra</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {(overview?.units ?? []).map((u) => (
                          <tr key={u.unit_id}>
                            <td className="py-2 px-2 font-mono">{u.unit_code}</td>
                            <td className="py-2 px-2 font-medium">{u.unit_name}</td>
                            <td className="py-2 px-2 text-right">{u.liable_members}</td>
                            <td className="py-2 px-2 text-right">{formatVnd(u.total_due)}</td>
                            <td className="py-2 px-2 text-right">{formatVnd(u.total_collected)}</td>
                            <td className="py-2 px-2 text-right">{formatVnd(u.remittance_due)}</td>
                            <td className="py-2 px-2 text-right">{formatVnd(u.remitted_confirmed)}</td>
                            <td className="py-2 px-2 text-right text-red-600 font-semibold">{formatVnd(u.remaining_remit)}</td>
                            <td className="py-2 px-2">
                              <InspectionBadge status={u.inspection_status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* ==================== MODALS ==================== */}
        {showResetModal && (
          <Modal title="Xóa dữ liệu thu, nộp Đoàn phí (Quản trị viên)" onClose={() => setShowResetModal(false)}>
            <form onSubmit={handleResetFeeData} className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Cảnh báo thao tác không thể hoàn tác
                </div>
                <p>
                  Toàn bộ giao dịch sổ thu, sổ nộp, giấy biên nhận, chứng từ và kết quả đối chiếu Đoàn phí trong phạm vi đã chọn sẽ bị xóa vĩnh viễn. Danh sách 55 Cơ sở Đoàn và số lượng đoàn viên vẫn được giữ nguyên.
                </p>
              </div>
              <div>
                <label className="font-semibold block mb-1">Phạm vi xóa</label>
                <select
                  value={resetScope}
                  onChange={(e) => setResetScope(e.target.value as 'current' | 'all')}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="all">Xóa toàn bộ dữ liệu thu, nộp của tất cả các kỳ</option>
                  {currentPeriod && (
                    <option value="current">Chỉ xóa dữ liệu của kỳ đang chọn ({currentPeriod.name})</option>
                  )}
                </select>
              </div>
              {resetScope === 'all' && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={resetIncludePeriods}
                    onChange={(e) => setResetIncludePeriods(e.target.checked)}
                  />
                  Xóa luôn danh sách các kỳ thu Đoàn phí
                </label>
              )}
              <div>
                <label className="font-semibold block mb-1">Mật khẩu đăng nhập Quản trị viên *</label>
                <input
                  type="password"
                  required
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="Nhập mật khẩu đăng nhập Admin để xác nhận..."
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowResetModal(false)} className="px-3 py-2 rounded-lg border border-[var(--border-color)] cursor-pointer">
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {resetting ? 'Đang xóa...' : 'Xác nhận xóa dữ liệu'}
                </button>
              </div>
            </form>
          </Modal>
        )}

        {showPeriodModal && (
          <Modal title={editingPeriod ? 'Chỉnh sửa kỳ thu Đoàn phí' : 'Tạo kỳ thu Đoàn phí mới'} onClose={() => setShowPeriodModal(false)}>
            <form onSubmit={handleSavePeriod} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Tên kỳ thu *</label>
                <input
                  required
                  value={periodForm.name}
                  onChange={(e) => setPeriodForm({ ...periodForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  placeholder="VD: Đoàn phí Quý I/2026 hoặc Năm 2026"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Ngày bắt đầu *</label>
                  <input
                    type="date"
                    required
                    value={periodForm.start_date}
                    onChange={(e) => setPeriodForm({ ...periodForm, start_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Ngày kết thúc *</label>
                  <input
                    type="date"
                    required
                    value={periodForm.end_date}
                    onChange={(e) => setPeriodForm({ ...periodForm, end_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">ĐV có lương / tháng (đ) *</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={periodForm.salaried_fee_amount}
                    onChange={(e) => setPeriodForm({ ...periodForm, salaried_fee_amount: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">ĐV không lương / tháng (đ) *</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={periodForm.unsalaried_fee_amount}
                    onChange={(e) =>
                      setPeriodForm({
                        ...periodForm,
                        unsalaried_fee_amount: Number(e.target.value),
                        monthly_fee_amount: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Số tháng *</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    required
                    value={periodForm.months_count}
                    onChange={(e) => setPeriodForm({ ...periodForm, months_count: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Trích nộp Đoàn xã (%) *</label>
                  <input
                    type="number"
                    step="0.0001"
                    min={0}
                    max={100}
                    required
                    value={periodForm.remittance_rate}
                    onChange={(e) => setPeriodForm({ ...periodForm, remittance_rate: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <div>
                <label className="font-semibold block mb-1">Trạng thái</label>
                <select
                  value={periodForm.status}
                  onChange={(e) => setPeriodForm({ ...periodForm, status: e.target.value as 'draft' | 'active' | 'closed' })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="active">Đang triển khai</option>
                  <option value="draft">Nháp</option>
                  <option value="closed">Đã kết thúc</option>
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1">Ghi chú / Quy định áp dụng</label>
                <textarea
                  rows={2}
                  value={periodForm.note}
                  onChange={(e) => setPeriodForm({ ...periodForm, note: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowPeriodModal(false)} className="px-3 py-2 rounded-lg border border-[var(--border-color)] cursor-pointer">
                  Hủy
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#005baa] text-white font-semibold cursor-pointer">
                  Lưu kỳ thu
                </button>
              </div>
            </form>
          </Modal>
        )}

        {showMemberModal && (
          <Modal title="Thêm đoàn viên vào Cơ sở Đoàn" onClose={() => setShowMemberModal(false)}>
            <form onSubmit={handleAddMember} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Chi đoàn *</label>
                <select
                  required
                  value={memberForm.unit_id}
                  onChange={(e) => setMemberForm({ ...memberForm, unit_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="">-- Chọn Cơ sở Đoàn --</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} – {u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1">Họ và tên đoàn viên *</label>
                <input
                  required
                  value={memberForm.full_name}
                  onChange={(e) => setMemberForm({ ...memberForm, full_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Mã thẻ đoàn</label>
                  <input
                    value={memberForm.member_code}
                    onChange={(e) => setMemberForm({ ...memberForm, member_code: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Chức vụ</label>
                  <input
                    value={memberForm.position}
                    onChange={(e) => setMemberForm({ ...memberForm, position: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={memberForm.fee_exempt}
                  onChange={(e) => setMemberForm({ ...memberForm, fee_exempt: e.target.checked })}
                />
                Thuộc diện miễn đóng Đoàn phí
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowMemberModal(false)} className="px-3 py-2 rounded-lg border border-[var(--border-color)] cursor-pointer">
                  Hủy
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#005baa] text-white font-semibold cursor-pointer">
                  Lưu đoàn viên
                </button>
              </div>
            </form>
          </Modal>
        )}

        {showCollectModal && (
          <Modal title="Ghi nhận thu Đoàn phí theo Chi đoàn" onClose={() => setShowCollectModal(false)}>
            <form onSubmit={handleRecordCollection} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Chi đoàn *</label>
                <select
                  required
                  value={collectUnitId}
                  onChange={(e) => {
                    const uid = e.target.value;
                    setCollectUnitId(uid);
                    const u = (overview?.units ?? []).find((x) => String(x.unit_id) === uid);
                    if (u) {
                      const cnt = u.unpaid_count > 0 ? u.unpaid_count : u.liable_members;
                      setCollectPaidCount(String(cnt));
                      setCollectForm((prev) => ({
                        ...prev,
                        amount: String(u.total_remaining_collect > 0 ? u.total_remaining_collect : u.total_due),
                      }));
                    }
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="">-- Chọn Chi đoàn --</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} – {u.name} ({u.member_count} ĐV)
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const u = (overview?.units ?? []).find((x) => String(x.unit_id) === collectUnitId);
                if (!u) return null;
                return (
                  <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 grid grid-cols-3 gap-2 text-center">
                    <div>
                      <div className="text-[11px] text-[var(--text-secondary)]">Tổng số ĐV</div>
                      <div className="font-bold text-sm">{u.liable_members} ĐV</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--text-secondary)]">Đã thu</div>
                      <div className="font-bold text-sm text-emerald-700 dark:text-emerald-400">{formatVnd(u.total_collected)}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--text-secondary)]">Còn thiếu</div>
                      <div className="font-bold text-sm text-amber-700 dark:text-amber-400">{formatVnd(u.total_remaining_collect)}</div>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Số lượng ĐV đóng</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={collectPaidCount}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCollectPaidCount(val);
                      const n = Number(val);
                      if (!Number.isNaN(n) && n > 0 && currentPeriod) {
                        setCollectForm((prev) => ({ ...prev, amount: String(n * currentPeriod.member_period_fee) }));
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Số tiền thu (đ) *</label>
                  <input
                    type="number"
                    min={1000}
                    required
                    value={collectForm.amount}
                    onChange={(e) => setCollectForm({ ...collectForm, amount: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Ngày thu *</label>
                  <input
                    type="date"
                    required
                    value={collectForm.collected_date}
                    onChange={(e) => setCollectForm({ ...collectForm, collected_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Hình thức</label>
                  <select
                    value={collectForm.payment_method}
                    onChange={(e) => setCollectForm({ ...collectForm, payment_method: e.target.value as 'cash' | 'transfer' })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  >
                    <option value="cash">Tiền mặt</option>
                    <option value="transfer">Chuyển khoản</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="font-semibold block mb-1">Người thu</label>
                <input
                  value={collectForm.collector_name}
                  onChange={(e) => setCollectForm({ ...collectForm, collector_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Ghi chú</label>
                <input
                  value={collectForm.note}
                  onChange={(e) => setCollectForm({ ...collectForm, note: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCollectModal(false)} className="px-3 py-2 rounded-lg border border-[var(--border-color)] cursor-pointer">
                  Hủy
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#005baa] text-white font-semibold cursor-pointer">
                  Xác nhận ghi thu
                </button>
              </div>
            </form>
          </Modal>
        )}

        {showRemitModal && (
          <Modal title="Ghi nhận nộp Đoàn phí về Đoàn xã" onClose={() => setShowRemitModal(false)}>
            <form onSubmit={handleRecordRemittance} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Đơn vị nộp *</label>
                <select
                  required
                  value={remitForm.unit_id}
                  onChange={(e) => setRemitForm({ ...remitForm, unit_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="">-- Chọn Cơ sở Đoàn --</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} – {u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Số tiền nộp (đ) *</label>
                  <input
                    type="number"
                    min={1000}
                    required
                    value={remitForm.amount}
                    onChange={(e) => setRemitForm({ ...remitForm, amount: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Ngày nộp *</label>
                  <input
                    type="date"
                    required
                    value={remitForm.remitted_date}
                    onChange={(e) => setRemitForm({ ...remitForm, remitted_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Họ và tên người nộp</label>
                  <input
                    value={remitForm.payer_name}
                    onChange={(e) => setRemitForm({ ...remitForm, payer_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Người nhận (Đoàn xã)</label>
                  <input
                    value={remitForm.receiver_name}
                    onChange={(e) => setRemitForm({ ...remitForm, receiver_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Số CCCD người nộp</label>
                  <input
                    value={remitForm.payer_cccd}
                    onChange={(e) => setRemitForm({ ...remitForm, payer_cccd: e.target.value })}
                    placeholder="VD: 079200012345"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Cấp ngày</label>
                  <input
                    value={remitForm.payer_cccd_date}
                    onChange={(e) => setRemitForm({ ...remitForm, payer_cccd_date: e.target.value })}
                    placeholder="VD: 15/05/2021"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Hình thức</label>
                  <select
                    value={remitForm.payment_method}
                    onChange={(e) => setRemitForm({ ...remitForm, payment_method: e.target.value as 'cash' | 'transfer' })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  >
                    <option value="transfer">Chuyển khoản</option>
                    <option value="cash">Tiền mặt</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Trạng thái tiếp nhận</label>
                  <select
                    value={remitForm.status}
                    onChange={(e) => setRemitForm({ ...remitForm, status: e.target.value as 'pending_confirm' | 'confirmed' })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                  >
                    <option value="confirmed">Xác nhận đã tiếp nhận</option>
                    <option value="pending_confirm">Chờ đối chiếu xác nhận</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowRemitModal(false)} className="px-3 py-2 rounded-lg border border-[var(--border-color)] cursor-pointer">
                  Hủy
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#005baa] text-white font-semibold cursor-pointer">
                  Lưu sổ nộp
                </button>
              </div>
            </form>
          </Modal>
        )}

        {inspectTarget && (
          <Modal title={`Kiểm tra đối chiếu – ${inspectTarget.unit_name}`} onClose={() => setInspectTarget(null)}>
            <form onSubmit={handleSaveInspection} className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-[var(--bg-subtle)] space-y-1">
                <div>Sổ thu Chi đoàn: <strong>{formatVnd(inspectTarget.total_collected)}</strong> / {formatVnd(inspectTarget.total_due)}</div>
                <div>Phải nộp Đoàn xã ({inspectTarget.remittance_rate}%): <strong>{formatVnd(inspectTarget.remittance_due)}</strong></div>
                <div>Đã tiếp nhận tại Đoàn xã: <strong>{formatVnd(inspectTarget.remitted_confirmed)}</strong></div>
              </div>
              <div>
                <label className="font-semibold block mb-1">Kết luận kiểm tra</label>
                <select
                  value={inspectForm.status}
                  onChange={(e) => setInspectForm({ ...inspectForm, status: e.target.value as typeof inspectForm.status })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="matched">Khớp số liệu</option>
                  <option value="confirmed">Đã xác nhận hoàn thành</option>
                  <option value="needs_supplement">Yêu cầu bổ sung chứng từ / điều chỉnh</option>
                  <option value="pending">Chờ kiểm tra lại</option>
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1">Ghi chú / Yêu cầu của Cán bộ Đoàn xã</label>
                <textarea
                  rows={3}
                  value={inspectForm.reviewer_note}
                  onChange={(e) => setInspectForm({ ...inspectForm, reviewer_note: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setInspectTarget(null)} className="px-3 py-2 rounded-lg border border-[var(--border-color)] cursor-pointer">
                  Hủy
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#005baa] text-white font-semibold cursor-pointer">
                  Lưu kết quả
                </button>
              </div>
            </form>
          </Modal>
        )}

        {showDocModal && (
          <Modal title="Tải lên chứng từ Đoàn phí" onClose={() => setShowDocModal(false)}>
            <form onSubmit={handleUploadDocument} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Cơ sở Đoàn *</label>
                <select
                  required
                  value={docForm.unit_id}
                  onChange={(e) => setDocForm({ ...docForm, unit_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <option value="">-- Chọn Cơ sở Đoàn --</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} – {u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1">Loại chứng từ</label>
                <select
                  value={docForm.doc_type}
                  onChange={(e) => setDocForm({ ...docForm, doc_type: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  {Object.entries(DOC_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1">Tiêu đề</label>
                <input
                  value={docForm.title}
                  onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                  placeholder="VD: Ủy nhiệm chi nộp Đoàn phí Quý I"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Tệp đính kèm (Ảnh, PDF, Word, Excel) *</label>
                <input
                  type="file"
                  required
                  accept=".png,.jpg,.jpeg,.webp,.pdf,.doc,.docx,.xls,.xlsx"
                  onChange={(e) => setDocForm({ ...docForm, file: e.target.files?.[0] ?? null })}
                  className="w-full text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowDocModal(false)} className="px-3 py-2 rounded-lg border border-[var(--border-color)] cursor-pointer">
                  Hủy
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#005baa] text-white font-semibold cursor-pointer">
                  Tải lên
                </button>
              </div>
            </form>
          </Modal>
        )}

        {previewReceipt && (
          <Modal title={`Giấy biên nhận (Biểu mẫu số 08) – ${previewReceipt.receipt_no}`} onClose={() => setPreviewReceipt(null)} wide>
            <div className="space-y-4">
              {/* Chỉnh nhanh thông tin Biểu mẫu số 08 trước khi in / xuất PDF */}
              <form onSubmit={handleSaveReceiptMeta} className="p-3.5 rounded-xl bg-[var(--bg-subtle)] space-y-2.5 text-xs">
                <div className="font-bold text-[#005baa] dark:text-sky-400">Điền / cập nhật thông tin trên Giấy biên nhận (Biểu mẫu số 08)</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="font-semibold block mb-1">Họ tên người nộp</label>
                    <input
                      value={receiptEditForm.payer_name}
                      onChange={(e) => setReceiptEditForm({ ...receiptEditForm, payer_name: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Số CCCD</label>
                    <input
                      value={receiptEditForm.payer_cccd}
                      onChange={(e) => setReceiptEditForm({ ...receiptEditForm, payer_cccd: e.target.value })}
                      placeholder="Nhập số CCCD..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Cấp ngày</label>
                    <input
                      value={receiptEditForm.payer_cccd_date}
                      onChange={(e) => setReceiptEditForm({ ...receiptEditForm, payer_cccd_date: e.target.value })}
                      placeholder="VD: 15/05/2021"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="font-semibold block mb-1">Người nhận</label>
                    <input
                      value={receiptEditForm.receiver_name}
                      onChange={(e) => setReceiptEditForm({ ...receiptEditForm, receiver_name: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Ngày biên nhận</label>
                    <input
                      type="date"
                      value={receiptEditForm.receipt_date}
                      onChange={(e) => setReceiptEditForm({ ...receiptEditForm, receipt_date: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Nội dung nhận tiền</label>
                    <input
                      value={receiptEditForm.reason}
                      onChange={(e) => setReceiptEditForm({ ...receiptEditForm, reason: e.target.value })}
                      placeholder="VD: Trích nộp đoàn phí 6 tháng đầu năm 2026"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 cursor-pointer"
                  >
                    Lưu thông tin biên nhận
                  </button>
                </div>
              </form>

              <div className="p-6 rounded-xl border border-slate-300 bg-white text-slate-900">
                <PrintableReceiptContent receipt={previewReceipt} />
              </div>
              <div className="flex justify-end gap-2">
                <a
                  href={`/api/fees/receipts/pdf?ids=${previewReceipt.id}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-color)] text-xs font-semibold"
                >
                  <Download className="w-4 h-4 text-red-600" />
                  Xuất PDF (2 liên A4)
                </a>
                <button
                  type="button"
                  onClick={() => handlePrintSingle(previewReceipt)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#005baa] text-white text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  In giấy biên nhận
                </button>
              </div>
            </div>
          </Modal>
        )}
      </div>
    </div>
  );
};

// ==================== HELPER COMPONENTS ====================

const KpiCard: React.FC<{ label: string; value: string; sub?: string; accent?: 'blue' | 'emerald' | 'amber' | 'red' }> = ({
  label,
  value,
  sub,
  accent,
}) => {
  const accentCls =
    accent === 'emerald'
      ? 'text-emerald-700 dark:text-emerald-400'
      : accent === 'amber'
        ? 'text-amber-700 dark:text-amber-400'
        : accent === 'red'
          ? 'text-red-600 dark:text-red-400'
          : accent === 'blue'
            ? 'text-[#005baa] dark:text-sky-400'
            : 'text-[var(--text-primary)]';
  return (
    <div className="card-surface p-4 space-y-1">
      <div className="text-[11px] font-medium text-[var(--text-secondary)]">{label}</div>
      <div className={`text-lg font-extrabold tracking-tight ${accentCls}`}>{value}</div>
      {sub && <div className="text-[11px] text-[var(--text-secondary)]">{sub}</div>}
    </div>
  );
};

const MemberStatusBadge: React.FC<{ status: LedgerMember['status'] }> = ({ status }) => {
  if (status === 'paid') {
    return <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-semibold">Đã đóng đủ</span>;
  }
  if (status === 'partial') {
    return <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 font-semibold">Đóng một phần</span>;
  }
  if (status === 'exempt') {
    return <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 font-semibold">Miễn đóng</span>;
  }
  return <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-semibold">Chưa đóng</span>;
};

const InspectionBadge: React.FC<{ status: UnitFeeSummary['inspection_status'] }> = ({ status }) => {
  if (status === 'confirmed' || status === 'matched') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
        <CheckCircle2 className="w-3 h-3" /> {status === 'confirmed' ? 'Đã xác nhận' : 'Khớp số liệu'}
      </span>
    );
  }
  if (status === 'needs_supplement') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-semibold">
        <XCircle className="w-3 h-3" /> Cần bổ sung
      </span>
    );
  }
  return <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">Chờ kiểm tra</span>;
};

const ReceiptCopyForm08: React.FC<{ receipt: FeeReceiptItem }> = ({ receipt }) => {
  const [yyyy, mm, dd] = (receipt.receipt_date || '').split('-');
  const dateText = dd && mm && yyyy ? `Ngày ${dd} tháng ${Number(mm)} năm ${yyyy}` : receipt.receipt_date;
  return (
    <div className="space-y-3 text-sm leading-relaxed text-slate-900">
      <div className="flex items-start justify-between text-xs">
        <div className="font-bold uppercase tracking-tight">ĐOÀN XÃ TÂN NHỰT, TPHCM</div>
        <div className="text-right">
          <div className="font-bold">Biểu mẫu số 08</div>
          <div>
            Số biên nhận: <strong>{receipt.receipt_no}</strong>
          </div>
        </div>
      </div>

      <div className="text-center py-1">
        <div className="text-lg font-extrabold tracking-wide uppercase">GIẤY BIÊN NHẬN</div>
        <div className="text-xs italic text-slate-700">{dateText}</div>
      </div>

      <div className="space-y-1 text-[13px]">
        <div>
          Họ và tên người nộp: <strong>{receipt.payer_name || '........................................'}</strong>
        </div>
        <div>
          Địa chỉ: <strong>{receipt.payer_address}, Đoàn xã Tân Nhựt.</strong>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            Số CCCD: <strong>{receipt.payer_cccd || '............................'}</strong>
          </div>
          <div>
            Cấp ngày: <strong>{receipt.payer_cccd_date || '....................'}</strong>
          </div>
        </div>
        <div>
          Nội dung nhận tiền: <strong>{receipt.reason}</strong>
        </div>
        <div>
          Số tiền (bằng số): <strong className="text-[#005baa] text-sm">{formatVnd(receipt.amount)}</strong>
        </div>
        <div>
          Số tiền (bằng chữ): <strong className="italic">{receipt.amount_in_words}</strong>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 pt-4 pb-2 text-center text-xs">
        <div className="flex flex-col justify-between min-h-[86px]">
          <div className="font-bold">Người nộp</div>
          <div className="font-bold pt-12">{receipt.payer_name || ''}</div>
        </div>
        <div className="flex flex-col justify-between min-h-[86px]">
          <div className="font-bold leading-snug">
            Xác nhận của
            <br />
            Thường trực Đoàn xã Tân Nhựt
          </div>
          <div className="pt-12" />
        </div>
        <div className="flex flex-col justify-between min-h-[86px]">
          <div className="font-bold">Người Nhận</div>
          <div className="font-bold pt-12">{receipt.receiver_name || ''}</div>
        </div>
      </div>
    </div>
  );
};

const PrintableReceiptContent: React.FC<{ receipt: FeeReceiptItem }> = ({ receipt }) => (
  <div className="space-y-5">
    <ReceiptCopyForm08 receipt={receipt} />
    <div className="border-t-2 border-dashed border-slate-400 my-2" />
    <ReceiptCopyForm08 receipt={receipt} />
  </div>
);

const Modal: React.FC<{ title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }> = ({
  title,
  onClose,
  wide,
  children,
}) => (
  <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
    <div className={`w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden`}>
      <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
        <h3 className="font-bold text-sm">{title}</h3>
        <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-5 max-h-[82vh] overflow-y-auto">{children}</div>
    </div>
  </div>
);
