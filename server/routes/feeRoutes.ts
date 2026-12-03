import { Router, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { getDb } from '../db/client.js';
import { requireAuth, requireRoles, verifyPassword, writeAuditLog } from '../auth.js';
import { numberToVietnameseWords } from '../utils/vietnameseMoney.js';

export const feeRouter = Router();

const FEE_DOC_DIR = path.resolve(process.cwd(), 'data', 'fee-documents');
fs.mkdirSync(FEE_DOC_DIR, { recursive: true });

const ALLOWED_DOC_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.pdf', '.doc', '.docx', '.xls', '.xlsx']);

const docUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, FEE_DOC_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_DOC_EXT.has(ext)) {
      cb(new Error('Chỉ chấp nhận tệp ảnh (PNG, JPG, WEBP), PDF, Word hoặc Excel.'));
      return;
    }
    cb(null, true);
  },
});

const excelMemoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function findUnicodeFont(bold = false): string | null {
  const candidates = bold
    ? [
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
        '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
      ]
    : [
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        '/System/Library/Fonts/Supplemental/Arial.ttf',
        '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
      ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function formatVnd(n: number): string {
  return `${Math.round(n).toLocaleString('vi-VN')} đ`;
}

// Enforce strict unit scoping for Chi đoàn role (returns 403 if unit attempts to query another unitId)
function resolveScopedUnitId(req: Request, res: Response, rawUnitId?: unknown): { ok: true; unitId: number | null } | { ok: false } {
  const requested = rawUnitId !== undefined && rawUnitId !== '' && rawUnitId !== null ? Number(rawUnitId) : null;
  if (req.user!.role === 'unit') {
    if (!req.user!.unit_id) {
      res.status(403).json({ error: 'Tài khoản Chi đoàn chưa được gắn đơn vị.' });
      return { ok: false };
    }
    if (requested !== null && requested !== req.user!.unit_id) {
      res.status(403).json({ error: 'Chi đoàn chỉ được phép xem dữ liệu Đoàn phí thuộc đơn vị mình.' });
      return { ok: false };
    }
    return { ok: true, unitId: req.user!.unit_id };
  }
  return { ok: true, unitId: requested && !Number.isNaN(requested) ? requested : null };
}

interface PeriodRow {
  id: number;
  code: string;
  name: string;
  start_date: string;
  end_date: string;
  months_count: number;
  monthly_fee_amount: string;
  salaried_fee_amount: string;
  unsalaried_fee_amount: string;
  remittance_rate: string;
  apply_unit_ids: number[];
  status: 'draft' | 'active' | 'closed';
  note: string;
  created_at: string;
}

async function resolvePeriod(periodIdRaw?: unknown): Promise<PeriodRow | null> {
  const db = await getDb();
  if (periodIdRaw) {
    const r = await db.query<PeriodRow>('SELECT * FROM fee_periods WHERE id = $1', [Number(periodIdRaw)]);
    return r.rows[0] ?? null;
  }
  const r = await db.query<PeriodRow>(
    `SELECT * FROM fee_periods
     ORDER BY CASE status WHEN 'active' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, start_date DESC, id DESC
     LIMIT 1`,
  );
  return r.rows[0] ?? null;
}

function periodAppliesToUnit(period: PeriodRow, unitId: number): boolean {
  const ids = Array.isArray(period.apply_unit_ids) ? period.apply_unit_ids : [];
  if (ids.length === 0) return true;
  return ids.includes(unitId);
}

// ============================================================================
// 1. KỲ THU ĐOÀN PHÍ (FEE PERIODS)
// ============================================================================

feeRouter.get('/periods', requireAuth, async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.query<PeriodRow>(
      `SELECT * FROM fee_periods ORDER BY CASE status WHEN 'active' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, start_date DESC, id DESC`,
    );
    let periods = result.rows.map((p) => ({
      ...p,
      monthly_fee_amount: Number(p.monthly_fee_amount),
      salaried_fee_amount: Number(p.salaried_fee_amount ?? 5000),
      unsalaried_fee_amount: Number(p.unsalaried_fee_amount ?? p.monthly_fee_amount ?? 2000),
      remittance_rate: Number(p.remittance_rate),
      member_period_fee: Number(p.monthly_fee_amount) * Number(p.months_count),
      salaried_period_fee: Number(p.salaried_fee_amount ?? 5000) * Number(p.months_count),
      unsalaried_period_fee: Number(p.unsalaried_fee_amount ?? p.monthly_fee_amount ?? 2000) * Number(p.months_count),
      apply_unit_ids: Array.isArray(p.apply_unit_ids) ? p.apply_unit_ids : [],
    }));
    if (req.user!.role === 'unit' && req.user!.unit_id) {
      periods = periods.filter((p) => p.status !== 'draft' && (p.apply_unit_ids.length === 0 || p.apply_unit_ids.includes(req.user!.unit_id!)));
    }
    res.json({ periods });
  } catch (err) {
    console.error('List fee periods error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách kỳ thu Đoàn phí.' });
  }
});

feeRouter.post('/periods', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const startDate = String(req.body?.start_date ?? '').trim();
    const endDate = String(req.body?.end_date ?? '').trim();
    const monthsCount = Math.max(1, Number(req.body?.months_count) || 6);
    const salariedFeeAmount = req.body?.salaried_fee_amount !== undefined
      ? Number(req.body.salaried_fee_amount)
      : 5000;
    const unsalariedFeeAmount = req.body?.unsalaried_fee_amount !== undefined
      ? Number(req.body.unsalaried_fee_amount)
      : req.body?.monthly_fee_amount !== undefined
        ? Number(req.body.monthly_fee_amount)
        : 2000;
    const monthlyFeeAmount = unsalariedFeeAmount;
    const remittanceRate =
      req.body?.remittance_rate !== undefined && req.body?.remittance_rate !== ''
        ? Number(req.body.remittance_rate)
        : 33.3333;
    const applyUnitIds = Array.isArray(req.body?.apply_unit_ids)
      ? req.body.apply_unit_ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    const status = ['draft', 'active', 'closed'].includes(String(req.body?.status)) ? String(req.body.status) : 'active';
    const note = String(req.body?.note ?? '').trim();

    if (!name || !startDate || !endDate || Number.isNaN(salariedFeeAmount) || salariedFeeAmount < 0 || Number.isNaN(unsalariedFeeAmount) || unsalariedFeeAmount < 0 || Number.isNaN(remittanceRate) || remittanceRate < 0 || remittanceRate > 100) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên kỳ thu, thời gian, mức thu hợp lệ và tỷ lệ phân bổ (0–100%).' });
      return;
    }

    const code = `DP-${startDate.slice(0, 4)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const db = await getDb();
    const inserted = await db.query<PeriodRow>(
      `INSERT INTO fee_periods (code, name, start_date, end_date, months_count, monthly_fee_amount, salaried_fee_amount, unsalaried_fee_amount, remittance_rate, apply_unit_ids, status, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13) RETURNING *`,
      [code, name, startDate, endDate, monthsCount, monthlyFeeAmount, salariedFeeAmount, unsalariedFeeAmount, remittanceRate, JSON.stringify(applyUnitIds), status, note, req.user!.id],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'CREATE_FEE_PERIOD',
      entityType: 'fee_period',
      entityId: inserted.rows[0].id,
      summary: `Tạo kỳ thu Đoàn phí "${name}" (Có lương ${formatVnd(salariedFeeAmount)}/th, Không lương ${formatVnd(unsalariedFeeAmount)}/th × ${monthsCount} tháng, nộp Đoàn xã ${remittanceRate}%)`,
    });

    res.status(201).json({
      period: {
        ...inserted.rows[0],
        monthly_fee_amount: Number(inserted.rows[0].monthly_fee_amount),
        salaried_fee_amount: Number(inserted.rows[0].salaried_fee_amount),
        unsalaried_fee_amount: Number(inserted.rows[0].unsalaried_fee_amount),
        remittance_rate: Number(inserted.rows[0].remittance_rate),
      },
    });
  } catch (err) {
    console.error('Create fee period error:', err);
    res.status(500).json({ error: 'Không thể tạo kỳ thu Đoàn phí.' });
  }
});

feeRouter.patch('/periods/:id', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const curRes = await db.query<PeriodRow>('SELECT * FROM fee_periods WHERE id = $1', [id]);
    const cur = curRes.rows[0];
    if (!cur) {
      res.status(404).json({ error: 'Không tìm thấy kỳ thu.' });
      return;
    }

    const name = String(req.body?.name ?? cur.name).trim();
    const startDate = String(req.body?.start_date ?? cur.start_date).trim();
    const endDate = String(req.body?.end_date ?? cur.end_date).trim();
    const monthsCount = req.body?.months_count !== undefined ? Math.max(1, Number(req.body.months_count)) : cur.months_count;
    const salariedFeeAmount = req.body?.salaried_fee_amount !== undefined ? Number(req.body.salaried_fee_amount) : Number(cur.salaried_fee_amount ?? 5000);
    const unsalariedFeeAmount = req.body?.unsalaried_fee_amount !== undefined
      ? Number(req.body.unsalaried_fee_amount)
      : req.body?.monthly_fee_amount !== undefined
        ? Number(req.body.monthly_fee_amount)
        : Number(cur.unsalaried_fee_amount ?? cur.monthly_fee_amount ?? 2000);
    const monthlyFeeAmount = unsalariedFeeAmount;
    const remittanceRate = req.body?.remittance_rate !== undefined ? Number(req.body.remittance_rate) : Number(cur.remittance_rate);
    const applyUnitIds = Array.isArray(req.body?.apply_unit_ids)
      ? req.body.apply_unit_ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : cur.apply_unit_ids;
    const status = ['draft', 'active', 'closed'].includes(String(req.body?.status)) ? String(req.body.status) : cur.status;
    const note = req.body?.note !== undefined ? String(req.body.note).trim() : cur.note;

    const updated = await db.query<PeriodRow>(
      `UPDATE fee_periods
       SET name = $1, start_date = $2, end_date = $3, months_count = $4, monthly_fee_amount = $5,
           salaried_fee_amount = $6, unsalaried_fee_amount = $7,
           remittance_rate = $8, apply_unit_ids = $9::jsonb, status = $10, note = $11, updated_at = NOW()
       WHERE id = $12 RETURNING *`,
      [name, startDate, endDate, monthsCount, monthlyFeeAmount, salariedFeeAmount, unsalariedFeeAmount, remittanceRate, JSON.stringify(applyUnitIds), status, note, id],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'UPDATE_FEE_PERIOD',
      entityType: 'fee_period',
      entityId: id,
      summary: `Cập nhật kỳ thu "${name}" (Trạng thái: ${status}, mức thu ${formatVnd(monthlyFeeAmount)}/tháng, tỷ lệ nộp ${remittanceRate}%)`,
    });

    res.json({ period: updated.rows[0] });
  } catch (err) {
    console.error('Update fee period error:', err);
    res.status(500).json({ error: 'Không thể cập nhật kỳ thu.' });
  }
});

feeRouter.delete('/periods/:id', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const txCnt = await db.query<{ cnt: string }>(
      `SELECT (
        (SELECT COUNT(*) FROM fee_collections WHERE period_id = $1 AND status = 'confirmed') +
        (SELECT COUNT(*) FROM fee_remittances WHERE period_id = $1 AND status = 'confirmed')
      )::text AS cnt`,
      [id],
    );
    if (Number(txCnt.rows[0]?.cnt ?? 0) > 0) {
      res.status(409).json({ error: 'Không thể xóa kỳ thu đã có giao dịch thu/nộp được xác nhận. Hãy chuyển trạng thái sang "Đã kết thúc".' });
      return;
    }
    await db.query('DELETE FROM fee_periods WHERE id = $1', [id]);
    await writeAuditLog({
      user: req.user!,
      action: 'DELETE_FEE_PERIOD',
      entityType: 'fee_period',
      entityId: id,
      summary: `Xóa kỳ thu Đoàn phí #${id}`,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete fee period error:', err);
    res.status(500).json({ error: 'Không thể xóa kỳ thu.' });
  }
});

// ============================================================================
// 2. QUẢN LÝ ĐOÀN VIÊN LIÊN KẾT CHI ĐOÀN
// ============================================================================

feeRouter.get('/units', requireAuth, async (req, res) => {
  try {
    const db = await getDb();
    if (req.user!.role === 'unit') {
      const r = await db.query(
        'SELECT id, code, name, unit_type, secretary_name, member_count, salaried_count, unsalaried_count FROM units WHERE id = $1',
        [req.user!.unit_id],
      );
      res.json({ units: r.rows });
      return;
    }
    const r = await db.query(
      'SELECT id, code, name, unit_type, secretary_name, member_count, salaried_count, unsalaried_count FROM units WHERE active = TRUE ORDER BY id ASC',
    );
    res.json({ units: r.rows });
  } catch (err) {
    console.error('Fee units error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách Cơ sở Đoàn.' });
  }
});

// Update salaried & unsalaried member counts of a Chi đoàn directly (no individual names required)
feeRouter.patch('/units/:unitId/member-count', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const unitId = Number(req.params.unitId);
    const salaried = req.body?.salaried_count !== undefined ? Math.max(0, Math.min(5000, Math.floor(Number(req.body.salaried_count)))) : null;
    const unsalaried = req.body?.unsalaried_count !== undefined ? Math.max(0, Math.min(5000, Math.floor(Number(req.body.unsalaried_count)))) : null;
    const fallbackTotal = req.body?.member_count !== undefined ? Math.max(0, Math.min(5000, Math.floor(Number(req.body.member_count)))) : null;

    if (!unitId || (salaried === null && unsalaried === null && fallbackTotal === null)) {
      res.status(400).json({ error: 'Vui lòng nhập số lượng đoàn viên có lương / không lương hợp lệ.' });
      return;
    }
    const db = await getDb();
    const uRes = await db.query<{ id: number; code: string; name: string; salaried_count: number; unsalaried_count: number }>(
      'SELECT id, code, name, salaried_count, unsalaried_count FROM units WHERE id = $1',
      [unitId],
    );
    const unit = uRes.rows[0];
    if (!unit) {
      res.status(404).json({ error: 'Không tìm thấy Cơ sở Đoàn.' });
      return;
    }

    const nextSalaried = salaried !== null ? salaried : (fallbackTotal !== null ? 0 : unit.salaried_count);
    const nextUnsalaried = unsalaried !== null ? unsalaried : (fallbackTotal !== null ? fallbackTotal : unit.unsalaried_count);
    const nextTotal = nextSalaried + nextUnsalaried;

    await db.query(
      'UPDATE units SET salaried_count = $1, unsalaried_count = $2, member_count = $3 WHERE id = $4',
      [nextSalaried, nextUnsalaried, nextTotal, unitId],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'UPDATE_UNIT_MEMBER_COUNT',
      entityType: 'unit',
      entityId: String(unitId),
      summary: `Cập nhật số lượng đoàn viên ${unit.name}: ${nextSalaried} có lương, ${nextUnsalaried} không lương (Tổng ${nextTotal} ĐV)`,
    });

    res.json({ ok: true, unit_id: unitId, salaried_count: nextSalaried, unsalaried_count: nextUnsalaried, member_count: nextTotal });
  } catch (err) {
    console.error('Update unit member count error:', err);
    res.status(500).json({ error: 'Không thể cập nhật số lượng đoàn viên.' });
  }
});

feeRouter.get('/members', requireAuth, async (req, res) => {
  try {
    const scope = resolveScopedUnitId(req, res, req.query.unitId);
    if (!scope.ok) return;

    const db = await getDb();
    const params: unknown[] = [];
    let where = 'WHERE m.active = TRUE';
    if (scope.unitId) {
      params.push(scope.unitId);
      where += ` AND m.unit_id = $${params.length}`;
    }

    const result = await db.query(
      `SELECT m.*, u.code AS unit_code, u.name AS unit_name
       FROM youth_members m
       JOIN units u ON u.id = m.unit_id
       ${where}
       ORDER BY u.code ASC, m.full_name ASC`,
      params,
    );
    res.json({ members: result.rows });
  } catch (err) {
    console.error('List youth members error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách đoàn viên.' });
  }
});

feeRouter.post('/members', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const unitId = Number(req.body?.unit_id);
    const fullName = String(req.body?.full_name ?? '').trim();
    const memberCode = String(req.body?.member_code ?? '').trim();
    const dob = String(req.body?.dob ?? '').trim();
    const phone = String(req.body?.phone ?? '').trim();
    const joinDate = String(req.body?.join_date ?? '').trim();
    const position = String(req.body?.position ?? 'Đoàn viên').trim() || 'Đoàn viên';
    const feeExempt = Boolean(req.body?.fee_exempt ?? false);

    if (!unitId || !fullName) {
      res.status(400).json({ error: 'Vui lòng chọn Chi đoàn và nhập họ tên đoàn viên.' });
      return;
    }

    const db = await getDb();
    const inserted = await db.query(
      `INSERT INTO youth_members (unit_id, member_code, full_name, dob, phone, join_date, position, fee_exempt, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE) RETURNING *`,
      [unitId, memberCode, fullName, dob, phone, joinDate, position, feeExempt],
    );

    await db.query(
      `UPDATE units SET member_count = (SELECT COUNT(*)::int FROM youth_members WHERE unit_id = $1 AND active = TRUE) WHERE id = $1`,
      [unitId],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'CREATE_YOUTH_MEMBER',
      entityType: 'youth_member',
      entityId: String(inserted.rows[0].id),
      summary: `Thêm đoàn viên "${fullName}" vào đơn vị #${unitId}`,
    });

    res.status(201).json({ member: inserted.rows[0] });
  } catch (err) {
    console.error('Create member error:', err);
    res.status(500).json({ error: 'Không thể thêm đoàn viên.' });
  }
});

feeRouter.patch('/members/:id', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const curRes = await db.query<{
      unit_id: number;
      member_code: string;
      full_name: string;
      dob: string;
      phone: string;
      join_date: string;
      position: string;
      fee_exempt: boolean;
      active: boolean;
    }>('SELECT * FROM youth_members WHERE id = $1', [id]);
    const cur = curRes.rows[0];
    if (!cur) {
      res.status(404).json({ error: 'Không tìm thấy đoàn viên.' });
      return;
    }

    const unitId = req.body?.unit_id !== undefined ? Number(req.body.unit_id) : cur.unit_id;
    const fullName = String(req.body?.full_name ?? cur.full_name).trim();
    const memberCode = String(req.body?.member_code ?? cur.member_code).trim();
    const dob = String(req.body?.dob ?? cur.dob).trim();
    const phone = String(req.body?.phone ?? cur.phone).trim();
    const joinDate = String(req.body?.join_date ?? cur.join_date).trim();
    const position = String(req.body?.position ?? cur.position).trim();
    const feeExempt = req.body?.fee_exempt !== undefined ? Boolean(req.body.fee_exempt) : cur.fee_exempt;

    await db.query(
      `UPDATE youth_members
       SET unit_id = $1, member_code = $2, full_name = $3, dob = $4, phone = $5, join_date = $6, position = $7, fee_exempt = $8, updated_at = NOW()
       WHERE id = $9`,
      [unitId, memberCode, fullName, dob, phone, joinDate, position, feeExempt, id],
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('Update member error:', err);
    res.status(500).json({ error: 'Không thể cập nhật đoàn viên.' });
  }
});

feeRouter.delete('/members/:id', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const cur = await db.query<{ unit_id: number; full_name: string }>('SELECT unit_id, full_name FROM youth_members WHERE id = $1', [id]);
    if (cur.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy đoàn viên.' });
      return;
    }
    await db.query('UPDATE youth_members SET active = FALSE, updated_at = NOW() WHERE id = $1', [id]);
    await db.query(
      `UPDATE units SET member_count = (SELECT COUNT(*)::int FROM youth_members WHERE unit_id = $1 AND active = TRUE) WHERE id = $1`,
      [cur.rows[0].unit_id],
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete member error:', err);
    res.status(500).json({ error: 'Không thể xóa đoàn viên.' });
  }
});

// ============================================================================
// 3. DASHBOARD TỔNG QUAN ĐOÀN PHÍ (ROLE-ADAPTIVE, STRICT ISOLATION)
// ============================================================================

async function computeUnitFeeSummary(period: PeriodRow, unitFilterId: number | null) {
  const db = await getDb();
  const monthsCount = Number(period.months_count);
  const salariedMonthly = Number(period.salaried_fee_amount ?? 5000);
  const unsalariedMonthly = Number(period.unsalaried_fee_amount ?? period.monthly_fee_amount ?? 2000);
  const memberPeriodFee = unsalariedMonthly * monthsCount;
  const salariedPeriodFee = salariedMonthly * monthsCount;
  const remittanceRate = Number(period.remittance_rate);

  const unitsRes = await db.query<{
    id: number;
    code: string;
    name: string;
    secretary_name: string;
    salaried_count: number;
    unsalaried_count: number;
    member_count: number;
  }>(
    unitFilterId
      ? 'SELECT id, code, name, secretary_name, salaried_count, unsalaried_count, member_count FROM units WHERE id = $1 AND active = TRUE'
      : 'SELECT id, code, name, secretary_name, salaried_count, unsalaried_count, member_count FROM units WHERE active = TRUE ORDER BY id ASC',
    unitFilterId ? [unitFilterId] : [],
  );

  const applicableUnits = unitsRes.rows.filter((u) => periodAppliesToUnit(period, u.id));
  const unitIds = applicableUnits.map((u) => u.id);
  if (unitIds.length === 0) return [];

  const membersRes = await db.query<{
    id: number;
    unit_id: number;
    full_name: string;
    member_code: string;
    position: string;
    fee_exempt: boolean;
  }>(
    `SELECT id, unit_id, full_name, member_code, position, fee_exempt
     FROM youth_members WHERE active = TRUE AND unit_id = ANY($1::int[])`,
    [unitIds],
  );

  const colRes = await db.query<{
    unit_id: number;
    member_id: number;
    status: string;
    total: string;
  }>(
    `SELECT unit_id, member_id, status, COALESCE(SUM(amount), 0)::text AS total
     FROM fee_collections
     WHERE period_id = $1 AND unit_id = ANY($2::int[]) AND status <> 'cancelled'
     GROUP BY unit_id, member_id, status`,
    [period.id, unitIds],
  );

  const remRes = await db.query<{
    unit_id: number;
    status: string;
    total: string;
  }>(
    `SELECT unit_id, status, COALESCE(SUM(amount), 0)::text AS total
     FROM fee_remittances
     WHERE period_id = $1 AND unit_id = ANY($2::int[])
     GROUP BY unit_id, status`,
    [period.id, unitIds],
  );

  const docRes = await db.query<{ unit_id: number; cnt: string }>(
    `SELECT unit_id, COUNT(*)::text AS cnt FROM fee_documents
     WHERE period_id = $1 AND unit_id = ANY($2::int[])
     GROUP BY unit_id`,
    [period.id, unitIds],
  );

  const inspRes = await db.query<{
    unit_id: number;
    status: string;
    reviewer_note: string;
    unit_request_note: string;
    inspected_at: string | null;
  }>(
    `SELECT unit_id, status, reviewer_note, unit_request_note, inspected_at
     FROM fee_inspections WHERE period_id = $1 AND unit_id = ANY($2::int[])`,
    [period.id, unitIds],
  );

  const docCountMap = new Map(docRes.rows.map((r) => [r.unit_id, Number(r.cnt)]));
  const inspMap = new Map(inspRes.rows.map((r) => [r.unit_id, r]));

  return applicableUnits.map((u) => {
    const uMembers = membersRes.rows.filter((m) => m.unit_id === u.id);
    const liableMembers = uMembers.filter((m) => !m.fee_exempt);
    const salariedCount = Number(u.salaried_count ?? 0);
    const unsalariedCount = Number(u.unsalaried_count ?? 0);
    const totalCount = salariedCount + unsalariedCount;
    const totalDue =
      totalCount > 0
        ? salariedCount * salariedPeriodFee + unsalariedCount * memberPeriodFee
        : liableMembers.length * memberPeriodFee;

    let totalCollected = 0;
    let pendingCollect = 0;
    const paidByMember = new Map<number, number>();
    for (const c of colRes.rows) {
      if (c.unit_id !== u.id) continue;
      const amt = Number(c.total);
      if (c.status === 'confirmed') {
        totalCollected += amt;
        paidByMember.set(c.member_id, (paidByMember.get(c.member_id) ?? 0) + amt);
      } else if (c.status === 'pending') {
        pendingCollect += amt;
      }
    }

    const totalRemainingCollect = Math.max(0, totalDue - totalCollected);
    // Remittance due defaults to exact 1/3 (33.33% / 33.3333%) of total collected base
    const isOneThird = Math.abs(remittanceRate - 33.3333) < 0.05;
    const remittanceDue = isOneThird ? Math.round(totalDue / 3) : Math.round((totalDue * remittanceRate) / 100);
    const remittanceDueFromCollected = isOneThird
      ? Math.round(totalCollected / 3)
      : Math.round((totalCollected * remittanceRate) / 100);

    let remittedConfirmed = 0;
    let remittedPending = 0;
    let remittedNeedsSupplement = 0;
    for (const r of remRes.rows) {
      if (r.unit_id !== u.id) continue;
      const amt = Number(r.total);
      if (r.status === 'confirmed') remittedConfirmed += amt;
      else if (r.status === 'pending_confirm') remittedPending += amt;
      else if (r.status === 'needs_supplement') remittedNeedsSupplement += amt;
    }
    const remittedDeclared = remittedConfirmed + remittedPending + remittedNeedsSupplement;
    const remainingRemit = Math.max(0, remittanceDue - remittedConfirmed);
    const completionPct =
      remittanceDue > 0 ? Math.min(100, Math.round((remittedConfirmed / remittanceDue) * 100)) : 0;

    const unpaidMembers = liableMembers
      .map((m) => {
        const paid = paidByMember.get(m.id) ?? 0;
        const remaining = Math.max(0, memberPeriodFee - paid);
        return { ...m, due: memberPeriodFee, paid, remaining };
      })
      .filter((m) => m.remaining > 0);

    const docCount = docCountMap.get(u.id) ?? 0;
    const inspection = inspMap.get(u.id);

    // Auto-detect remittance anomalies
    const anomalies: string[] = [];
    if (remainingRemit > 0) anomalies.push(`Chưa nộp đủ về Đoàn xã (còn ${formatVnd(remainingRemit)})`);
    if (remittedPending > 0) anomalies.push(`Có ${formatVnd(remittedPending)} đã nộp chờ Đoàn xã xác nhận tiếp nhận`);
    if (remittedDeclared > 0 && docCount === 0) anomalies.push('Thiếu chứng từ xác nhận nộp');
    if (inspection?.unit_request_note) anomalies.push('Chi đoàn có đề nghị điều chỉnh/giải trình');

    const unitStatus: 'completed' | 'pending_review' | 'incomplete' =
      remittanceDue > 0 && remainingRemit === 0
        ? 'completed'
        : remittedPending > 0 || Boolean(inspection?.unit_request_note)
          ? 'pending_review'
          : 'incomplete';

    return {
      unit_id: u.id,
      unit_code: u.code,
      unit_name: u.name,
      secretary_name: u.secretary_name,
      salaried_count: salariedCount,
      unsalaried_count: unsalariedCount,
      total_members: totalCount > 0 ? totalCount : uMembers.length,
      liable_members: totalCount > 0 ? totalCount : liableMembers.length,
      member_period_fee: memberPeriodFee,
      salaried_period_fee: salariedPeriodFee,
      total_due: totalDue,
      total_collected: totalCollected,
      pending_collect: pendingCollect,
      total_remaining_collect: totalRemainingCollect,
      remittance_rate: remittanceRate,
      remittance_due: remittanceDue,
      remittance_due_from_collected: remittanceDueFromCollected,
      remitted_declared: remittedDeclared,
      remitted_confirmed: remittedConfirmed,
      remitted_pending: remittedPending,
      remaining_remit: remainingRemit,
      completion_pct: completionPct,
      unpaid_count: unpaidMembers.length,
      unpaid_members: unpaidMembers,
      doc_count: docCount,
      anomalies,
      unit_status: unitStatus,
      inspection_status: inspection?.status ?? 'pending',
      reviewer_note: inspection?.reviewer_note ?? '',
      unit_request_note: inspection?.unit_request_note ?? '',
      inspected_at: inspection?.inspected_at ?? null,
    };
  });
}

function remittedDueCheck(a: number, b: number) {
  return Math.abs(a - b) <= 500 ? a : b;
}

feeRouter.get('/overview', requireAuth, async (req, res) => {
  try {
    const period = await resolvePeriod(req.query.periodId);
    if (!period) {
      res.json({ period: null, scope: req.user!.role === 'unit' ? 'unit' : 'commune', kpis: null, units: [], charts: null });
      return;
    }

    const db = await getDb();
    const isUnit = req.user!.role === 'unit';
    const unitRows = await computeUnitFeeSummary(period, isUnit ? req.user!.unit_id : null);

    // Strictly return ONLY own-unit figures & own-unit receipts for Chi đoàn role (ZERO commune-wide data!)
    if (isUnit) {
      const own = unitRows[0] ?? null;
      const ownReceiptsRes = await db.query(
        `SELECT fr.*, u.code AS unit_code, u.name AS unit_name, p.name AS period_name
         FROM fee_receipts fr
         JOIN units u ON u.id = fr.unit_id
         JOIN fee_periods p ON p.id = fr.period_id
         WHERE fr.period_id = $1 AND fr.unit_id = $2
         ORDER BY fr.created_at DESC, fr.id DESC`,
        [period.id, req.user!.unit_id],
      );
      res.json({
        scope: 'unit',
        period: {
          ...period,
          monthly_fee_amount: Number(period.monthly_fee_amount),
          remittance_rate: Number(period.remittance_rate),
          member_period_fee: Number(period.monthly_fee_amount) * Number(period.months_count),
        },
        ownUnit: own,
        receipts: ownReceiptsRes.rows.map((r) => ({ ...r, amount: Number(r.amount) })),
      });
      return;
    }

    // Admin & Cán bộ Đoàn xã: Full commune-wide overview + 4 charts
    const kpis = {
      totalLiableMembers: unitRows.reduce((s, u) => s + u.liable_members, 0),
      totalDue: unitRows.reduce((s, u) => s + u.total_due, 0),
      totalCollected: unitRows.reduce((s, u) => s + u.total_collected, 0),
      totalRemainingCollect: unitRows.reduce((s, u) => s + u.total_remaining_collect, 0),
      totalRemittanceDue: unitRows.reduce((s, u) => s + u.remittance_due, 0),
      totalRemitted: unitRows.reduce((s, u) => s + u.remitted_confirmed, 0),
      totalRemainingRemit: unitRows.reduce((s, u) => s + u.remaining_remit, 0),
      completedUnits: unitRows.filter((u) => u.unit_status === 'completed').length,
      incompleteUnits: unitRows.filter((u) => u.unit_status === 'incomplete').length,
      pendingUnits: unitRows.filter((u) => u.unit_status === 'pending_review').length,
    };

    // Chart 1: Monthly collection trend
    const monthlyRes = await db.query<{ ym: string; total: string }>(
      `SELECT SUBSTRING(collected_date, 1, 7) AS ym, COALESCE(SUM(amount), 0)::text AS total
       FROM fee_collections
       WHERE period_id = $1 AND status = 'confirmed'
       GROUP BY SUBSTRING(collected_date, 1, 7)
       ORDER BY ym ASC`,
      [period.id],
    );

    // Chart 4: Period comparison
    const periodCmpRes = await db.query<{
      name: string;
      collected: string;
      remitted: string;
    }>(
      `SELECT p.name,
              COALESCE((SELECT SUM(c.amount) FROM fee_collections c WHERE c.period_id = p.id AND c.status = 'confirmed'), 0)::text AS collected,
              COALESCE((SELECT SUM(r.amount) FROM fee_remittances r WHERE r.period_id = p.id AND r.status = 'confirmed'), 0)::text AS remitted
       FROM fee_periods p
       ORDER BY p.start_date ASC
       LIMIT 8`,
    );

    res.json({
      scope: 'commune',
      period: {
        ...period,
        monthly_fee_amount: Number(period.monthly_fee_amount),
        remittance_rate: Number(period.remittance_rate),
        member_period_fee: Number(period.monthly_fee_amount) * Number(period.months_count),
      },
      kpis,
      units: unitRows,
      charts: {
        monthlyCollections: monthlyRes.rows.map((r) => ({ month: r.ym, amount: Number(r.total) })),
        unitRemittances: unitRows
          .filter((u) => u.total_due > 0 || u.total_collected > 0)
          .slice(0, 15)
          .map((u) => ({
            code: u.unit_code,
            name: u.unit_name,
            phaiNop: u.remittance_due,
            daNop: u.remitted_confirmed,
            tyLe: u.completion_pct,
          })),
        periodComparison: periodCmpRes.rows.map((r) => ({
          name: r.name,
          daThu: Number(r.collected),
          daNop: Number(r.remitted),
        })),
      },
    });
  } catch (err) {
    console.error('Fee overview error:', err);
    res.status(500).json({ error: 'Không thể tải tổng quan Đoàn phí.' });
  }
});

// ============================================================================
// 4. SỔ THU ĐOÀN PHÍ (COLLECTIONS + BATCH + EXCEL IMPORT)
// ============================================================================

feeRouter.get('/collections', requireAuth, async (req, res) => {
  try {
    const scope = resolveScopedUnitId(req, res, req.query.unitId);
    if (!scope.ok) return;
    const period = await resolvePeriod(req.query.periodId);
    if (!period) {
      res.json({ period: null, ledger: [], transactions: [] });
      return;
    }

    const db = await getDb();
    const memberPeriodFee = Number(period.monthly_fee_amount) * Number(period.months_count);

    const params: unknown[] = [];
    let memberWhere = 'WHERE m.active = TRUE';
    if (scope.unitId) {
      params.push(scope.unitId);
      memberWhere += ` AND m.unit_id = $${params.length}`;
    }

    const membersRes = await db.query<{
      id: number;
      unit_id: number;
      unit_code: string;
      unit_name: string;
      member_code: string;
      full_name: string;
      position: string;
      fee_exempt: boolean;
    }>(
      `SELECT m.id, m.unit_id, u.code AS unit_code, u.name AS unit_name,
              m.member_code, m.full_name, m.position, m.fee_exempt
       FROM youth_members m
       JOIN units u ON u.id = m.unit_id
       ${memberWhere}
       ORDER BY u.code ASC, m.full_name ASC`,
      params,
    );

    const txParams: unknown[] = [period.id];
    let txWhere = `WHERE c.period_id = $1 AND c.status <> 'cancelled'`;
    if (scope.unitId) {
      txParams.push(scope.unitId);
      txWhere += ` AND c.unit_id = $${txParams.length}`;
    }

    const txRes = await db.query<{
      id: number;
      tx_code: string;
      period_id: number;
      unit_id: number;
      unit_code: string;
      unit_name: string;
      member_id: number;
      member_name: string;
      amount: string;
      collected_date: string;
      collector_name: string;
      payment_method: string;
      status: string;
      note: string;
      receipt_no: string | null;
      created_at: string;
    }>(
      `SELECT c.*, u.code AS unit_code, u.name AS unit_name, m.full_name AS member_name,
              fr.receipt_no
       FROM fee_collections c
       JOIN units u ON u.id = c.unit_id
       JOIN youth_members m ON m.id = c.member_id
       LEFT JOIN fee_receipts fr ON fr.source_type = 'collection' AND fr.source_id = c.id
       ${txWhere}
       ORDER BY c.collected_date DESC, c.id DESC`,
      txParams,
    );

    const paidMap = new Map<number, { paid: number; lastDate: string; lastCollector: string; txCount: number }>();
    for (const tx of txRes.rows) {
      if (tx.status !== 'confirmed') continue;
      const prev = paidMap.get(tx.member_id) ?? { paid: 0, lastDate: '', lastCollector: '', txCount: 0 };
      paidMap.set(tx.member_id, {
        paid: prev.paid + Number(tx.amount),
        lastDate: prev.lastDate || tx.collected_date,
        lastCollector: prev.lastCollector || tx.collector_name,
        txCount: prev.txCount + 1,
      });
    }

    const ledger = membersRes.rows.map((m) => {
      const due = m.fee_exempt ? 0 : memberPeriodFee;
      const info = paidMap.get(m.id);
      const paid = info?.paid ?? 0;
      const remaining = Math.max(0, due - paid);
      return {
        member_id: m.id,
        unit_id: m.unit_id,
        unit_code: m.unit_code,
        unit_name: m.unit_name,
        member_code: m.member_code,
        full_name: m.full_name,
        position: m.position,
        fee_exempt: m.fee_exempt,
        due_amount: due,
        paid_amount: paid,
        remaining_amount: remaining,
        last_collected_date: info?.lastDate ?? '',
        collector_name: info?.lastCollector ?? '',
        tx_count: info?.txCount ?? 0,
        status: m.fee_exempt ? 'exempt' : remaining === 0 && due > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
      };
    });

    res.json({
      period: {
        ...period,
        monthly_fee_amount: Number(period.monthly_fee_amount),
        remittance_rate: Number(period.remittance_rate),
        member_period_fee: memberPeriodFee,
      },
      ledger,
      transactions: txRes.rows.map((t) => ({ ...t, amount: Number(t.amount) })),
    });
  } catch (err) {
    console.error('List collections error:', err);
    res.status(500).json({ error: 'Không thể tải sổ thu Đoàn phí.' });
  }
});

// Record fee collection by Chi đoàn count/amount (no member names required!)
feeRouter.post('/collections/by-unit', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const periodId = Number(req.body?.period_id);
    const unitId = Number(req.body?.unit_id);
    const amountInput = Number(req.body?.amount);
    const paidCountInput = Number(req.body?.paid_member_count);
    const collectedDate = String(req.body?.collected_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const collectorName = String(req.body?.collector_name || req.user!.full_name).trim();
    const paymentMethod = req.body?.payment_method === 'transfer' ? 'transfer' : 'cash';
    const note = String(req.body?.note ?? '').trim();

    if (!periodId || !unitId) {
      res.status(400).json({ error: 'Vui lòng chọn kỳ thu và Chi đoàn.' });
      return;
    }

    const db = await getDb();
    const pRes = await db.query<PeriodRow>('SELECT * FROM fee_periods WHERE id = $1', [periodId]);
    const period = pRes.rows[0];
    if (!period) {
      res.status(404).json({ error: 'Không tìm thấy kỳ thu.' });
      return;
    }
    const memberFee = Number(period.monthly_fee_amount) * Number(period.months_count);

    // Ensure unit has at least 1 representative member slot for FK
    let repRes = await db.query<{ id: number }>(
      'SELECT id FROM youth_members WHERE unit_id = $1 AND active = TRUE ORDER BY id ASC LIMIT 1',
      [unitId],
    );
    let repMemberId = repRes.rows[0]?.id;
    if (!repMemberId) {
      const uRow = await db.query<{ code: string; name: string }>('SELECT code, name FROM units WHERE id = $1', [unitId]);
      const insM = await db.query<{ id: number }>(
        `INSERT INTO youth_members (unit_id, member_code, full_name, position, fee_exempt, active)
         VALUES ($1, $2, $3, 'Đại diện Chi đoàn', FALSE, TRUE) RETURNING id`,
        [unitId, `DV-${uRow.rows[0]?.code ?? unitId}-01`, `Đoàn viên ${uRow.rows[0]?.name ?? ''}`],
      );
      repMemberId = insM.rows[0].id;
    }

    const amount = !Number.isNaN(amountInput) && amountInput > 0
      ? amountInput
      : !Number.isNaN(paidCountInput) && paidCountInput > 0
        ? paidCountInput * memberFee
        : 0;

    if (amount <= 0) {
      res.status(400).json({ error: 'Vui lòng nhập số tiền thu hợp lệ (> 0).' });
      return;
    }

    const txCode = `THU-${collectedDate.slice(0, 4)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const ins = await db.query(
      `INSERT INTO fee_collections
        (tx_code, period_id, unit_id, member_id, amount, collected_date, collector_name, payment_method, status, note, created_by, confirmed_by, confirmed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'confirmed', $9, $10, $10, NOW()) RETURNING *`,
      [txCode, periodId, unitId, repMemberId, amount, collectedDate, collectorName, paymentMethod, note, req.user!.id],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'RECORD_UNIT_FEE_COLLECTION',
      entityType: 'fee_collection',
      entityId: `${periodId}-${unitId}`,
      summary: `Ghi nhận thu Đoàn phí theo Chi đoàn #${unitId}: ${formatVnd(amount)}`,
    });

    res.status(201).json({ ok: true, count: 1, transactions: [ins.rows[0]] });
  } catch (err) {
    console.error('Record unit collection error:', err);
    res.status(500).json({ error: 'Không thể ghi nhận thu Đoàn phí theo Chi đoàn.' });
  }
});

// Record single or batch fee collections (Admin & Cán bộ Đoàn xã ONLY)
feeRouter.post('/collections', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const periodId = Number(req.body?.period_id);
    const items: { member_id: number; amount: number; collected_date?: string; collector_name?: string; payment_method?: string; note?: string; status?: string }[] =
      Array.isArray(req.body?.items)
        ? req.body.items
        : [
            {
              member_id: Number(req.body?.member_id),
              amount: Number(req.body?.amount),
              collected_date: req.body?.collected_date,
              collector_name: req.body?.collector_name,
              payment_method: req.body?.payment_method,
              note: req.body?.note,
              status: req.body?.status,
            },
          ];

    if (!periodId || items.length === 0) {
      res.status(400).json({ error: 'Vui lòng chọn kỳ thu và ít nhất một đoàn viên.' });
      return;
    }

    const db = await getDb();
    const pRes = await db.query<PeriodRow>('SELECT * FROM fee_periods WHERE id = $1', [periodId]);
    if (pRes.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy kỳ thu.' });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const created: Record<string, unknown>[] = [];

    for (const item of items) {
      const memberId = Number(item.member_id);
      const amount = Number(item.amount);
      if (!memberId || Number.isNaN(amount) || amount <= 0) continue;

      const mRes = await db.query<{ unit_id: number; full_name: string }>('SELECT unit_id, full_name FROM youth_members WHERE id = $1', [memberId]);
      if (mRes.rows.length === 0) continue;

      const unitId = mRes.rows[0].unit_id;
      const collectedDate = String(item.collected_date || req.body?.collected_date || today).slice(0, 10);
      const collectorName = String(item.collector_name || req.body?.collector_name || req.user!.full_name).trim();
      const paymentMethod = item.payment_method === 'transfer' || req.body?.payment_method === 'transfer' ? 'transfer' : 'cash';
      const status = item.status === 'pending' ? 'pending' : 'confirmed';
      const note = String(item.note || req.body?.note || '').trim();
      const txCode = `THU-${collectedDate.slice(0, 4)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      const ins = await db.query(
        `INSERT INTO fee_collections
          (tx_code, period_id, unit_id, member_id, amount, collected_date, collector_name, payment_method, status, note, created_by, confirmed_by, confirmed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
        [
          txCode,
          periodId,
          unitId,
          memberId,
          amount,
          collectedDate,
          collectorName,
          paymentMethod,
          status,
          note,
          req.user!.id,
          status === 'confirmed' ? req.user!.id : null,
          status === 'confirmed' ? new Date().toISOString() : null,
        ],
      );
      created.push(ins.rows[0]);
    }

    if (created.length === 0) {
      res.status(400).json({ error: 'Không có giao dịch thu hợp lệ nào được ghi nhận.' });
      return;
    }

    await writeAuditLog({
      user: req.user!,
      action: 'RECORD_FEE_COLLECTION',
      entityType: 'fee_collection',
      entityId: String(periodId),
      summary: `Ghi nhận ${created.length} giao dịch thu Đoàn phí cho kỳ thu #${periodId}`,
    });

    res.status(201).json({ ok: true, count: created.length, transactions: created });
  } catch (err) {
    console.error('Record collection error:', err);
    res.status(500).json({ error: 'Không thể ghi nhận giao dịch thu Đoàn phí.' });
  }
});

// Import youth members + optional collection amounts from Excel (.xlsx)
feeRouter.post('/collections/import-excel', requireAuth, requireRoles('admin', 'reviewer'), excelMemoryUpload.single('file'), async (req, res) => {
  try {
    const file = req.file;
    const periodId = Number(req.body?.period_id);
    if (!file || !periodId) {
      res.status(400).json({ error: 'Vui lòng chọn kỳ thu và tệp Excel (.xlsx).' });
      return;
    }

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) {
      res.status(400).json({ error: 'Tệp Excel không có dữ liệu.' });
      return;
    }

    const db = await getDb();
    const unitsRes = await db.query<{ id: number; code: string; name: string }>('SELECT id, code, name FROM units WHERE active = TRUE');
    const unitByCode = new Map(unitsRes.rows.map((u) => [u.code.toUpperCase(), u.id]));
    const unitByName = new Map(unitsRes.rows.map((u) => [u.name.toLowerCase(), u.id]));

    let importedMembers = 0;
    let importedTx = 0;
    const today = new Date().toISOString().slice(0, 10);

    // Expected columns: A=Mã/Tên Chi đoàn, B=Họ tên đoàn viên, C=Số tiền thu (optional), D=Ngày thu (optional), E=Ghi chú
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const unitCell = String(row.getCell(1).value ?? '').trim();
      const nameCell = String(row.getCell(2).value ?? '').trim();
      const amountVal = Number(row.getCell(3).value ?? 0);
      const dateCell = String(row.getCell(4).value ?? today).trim().slice(0, 10) || today;
      const noteCell = String(row.getCell(5).value ?? '').trim();

      if (!unitCell || !nameCell) continue;
      const unitId = unitByCode.get(unitCell.toUpperCase()) ?? unitByName.get(unitCell.toLowerCase());
      if (!unitId) continue;

      let memberRes = await db.query<{ id: number }>(
        'SELECT id FROM youth_members WHERE unit_id = $1 AND LOWER(full_name) = LOWER($2) AND active = TRUE LIMIT 1',
        [unitId, nameCell],
      );
      let memberId = memberRes.rows[0]?.id;
      if (!memberId) {
        const ins = await db.query<{ id: number }>(
          `INSERT INTO youth_members (unit_id, full_name, position, active) VALUES ($1, $2, 'Đoàn viên', TRUE) RETURNING id`,
          [unitId, nameCell],
        );
        memberId = ins.rows[0].id;
        importedMembers += 1;
      }

      if (!Number.isNaN(amountVal) && amountVal > 0) {
        const txCode = `THU-${today.slice(0, 4)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        await db.query(
          `INSERT INTO fee_collections
            (tx_code, period_id, unit_id, member_id, amount, collected_date, collector_name, payment_method, status, note, created_by, confirmed_by, confirmed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'cash', 'confirmed', $8, $9, $9, NOW())`,
          [txCode, periodId, unitId, memberId, amountVal, dateCell, req.user!.full_name, noteCell || 'Nhập từ Excel', req.user!.id],
        );
        importedTx += 1;
      }
    }

    await writeAuditLog({
      user: req.user!,
      action: 'IMPORT_FEE_EXCEL',
      entityType: 'fee_collection',
      entityId: String(periodId),
      summary: `Nhập Excel sổ thu kỳ #${periodId}: thêm ${importedMembers} đoàn viên, ghi nhận ${importedTx} giao dịch thu`,
    });

    res.json({ ok: true, importedMembers, importedTx });
  } catch (err) {
    console.error('Import fee Excel error:', err);
    res.status(500).json({ error: 'Không thể đọc tệp Excel. Hãy kiểm tra đúng định dạng .xlsx (Cột A: Mã/Tên Chi đoàn, Cột B: Họ tên, Cột C: Số tiền).' });
  }
});

feeRouter.patch('/collections/:id', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const curRes = await db.query<{ status: string; amount: string; tx_code: string }>(
      'SELECT status, amount, tx_code FROM fee_collections WHERE id = $1',
      [id],
    );
    const cur = curRes.rows[0];
    if (!cur) {
      res.status(404).json({ error: 'Không tìm thấy giao dịch thu.' });
      return;
    }

    const status = ['pending', 'confirmed', 'cancelled'].includes(String(req.body?.status)) ? String(req.body.status) : cur.status;
    if (cur.status === 'confirmed' && status === 'cancelled' && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Giao dịch đã xác nhận chỉ có Quản trị viên mới được phép hủy.' });
      return;
    }

    const amount = req.body?.amount !== undefined ? Number(req.body.amount) : Number(cur.amount);
    const note = req.body?.note !== undefined ? String(req.body.note).trim() : undefined;

    await db.query(
      `UPDATE fee_collections
       SET status = $1, amount = $2, note = COALESCE($3, note),
           confirmed_by = CASE WHEN $1 = 'confirmed' THEN $4 ELSE confirmed_by END,
           confirmed_at = CASE WHEN $1 = 'confirmed' AND confirmed_at IS NULL THEN NOW() ELSE confirmed_at END,
           updated_at = NOW()
       WHERE id = $5`,
      [status, amount, note ?? null, req.user!.id, id],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'UPDATE_FEE_COLLECTION',
      entityType: 'fee_collection',
      entityId: id,
      summary: `Cập nhật giao dịch thu ${cur.tx_code} → trạng thái "${status}" (${formatVnd(amount)})`,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Update collection error:', err);
    res.status(500).json({ error: 'Không thể cập nhật giao dịch thu.' });
  }
});

feeRouter.delete('/collections/:id', requireAuth, requireRoles('admin'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const cur = await db.query<{ tx_code: string }>('SELECT tx_code FROM fee_collections WHERE id = $1', [id]);
    if (cur.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy giao dịch thu.' });
      return;
    }
    await db.query(`DELETE FROM fee_receipts WHERE source_type = 'collection' AND source_id = $1`, [id]);
    await db.query('DELETE FROM fee_collections WHERE id = $1', [id]);
    await writeAuditLog({
      user: req.user!,
      action: 'DELETE_FEE_COLLECTION',
      entityType: 'fee_collection',
      entityId: id,
      summary: `Xóa giao dịch thu ${cur.rows[0].tx_code}`,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete collection error:', err);
    res.status(500).json({ error: 'Không thể xóa giao dịch thu.' });
  }
});

// Admin-only reset all fee collection/remittance/receipt/inspection data (password confirmed)
feeRouter.post('/reset-data', requireAuth, requireRoles('admin'), async (req, res) => {
  try {
    const confirmPassword = String(req.body?.confirm_password ?? '');
    const periodId = req.body?.period_id ? Number(req.body.period_id) : null;
    const includePeriods = Boolean(req.body?.include_periods ?? false);

    if (!confirmPassword) {
      res.status(400).json({ error: 'Vui lòng nhập mật khẩu đăng nhập Quản trị viên để xác nhận xóa dữ liệu Đoàn phí.' });
      return;
    }
    const db = await getDb();
    const uRes = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
    const storedHash = uRes.rows[0]?.password_hash;
    if (!storedHash || !verifyPassword(confirmPassword, storedHash)) {
      res.status(403).json({ error: 'Mật khẩu xác nhận không chính xác. Thao tác xóa đã bị hủy.' });
      return;
    }

    if (periodId && !includePeriods) {
      const docs = await db.query<{ stored_name: string }>('SELECT stored_name FROM fee_documents WHERE period_id = $1', [periodId]);
      for (const d of docs.rows) {
        const fp = path.join(FEE_DOC_DIR, path.basename(d.stored_name));
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      }
      await db.query('DELETE FROM fee_receipts WHERE period_id = $1', [periodId]);
      await db.query('DELETE FROM fee_collections WHERE period_id = $1', [periodId]);
      await db.query('DELETE FROM fee_remittances WHERE period_id = $1', [periodId]);
      await db.query('DELETE FROM fee_documents WHERE period_id = $1', [periodId]);
      await db.query('DELETE FROM fee_inspections WHERE period_id = $1', [periodId]);
    } else {
      const docs = await db.query<{ stored_name: string }>('SELECT stored_name FROM fee_documents');
      for (const d of docs.rows) {
        const fp = path.join(FEE_DOC_DIR, path.basename(d.stored_name));
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      }
      await db.query('DELETE FROM fee_receipts');
      await db.query('DELETE FROM fee_collections');
      await db.query('DELETE FROM fee_remittances');
      await db.query('DELETE FROM fee_documents');
      await db.query('DELETE FROM fee_inspections');
      if (includePeriods) {
        await db.query('DELETE FROM fee_periods');
      }
    }

    await writeAuditLog({
      user: req.user!,
      action: 'RESET_FEE_DATA',
      entityType: 'fee_system',
      entityId: periodId ? String(periodId) : 'all',
      summary: periodId && !includePeriods
        ? `Xóa toàn bộ dữ liệu thu, nộp, biên nhận Đoàn phí của kỳ #${periodId}`
        : `Xóa toàn bộ dữ liệu thu, nộp, biên nhận Đoàn phí${includePeriods ? ' (gồm cả các kỳ thu)' : ''}`,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Reset fee data error:', err);
    res.status(500).json({ error: 'Không thể xóa dữ liệu thu, nộp Đoàn phí.' });
  }
});

// ============================================================================
// 5. SỔ NỘP ĐOÀN PHÍ VỀ ĐOÀN XÃ (REMITTANCES — ADMIN & CÁN BỘ ĐOÀN XÃ)
// ============================================================================

feeRouter.get('/remittances', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const period = await resolvePeriod(req.query.periodId);
    if (!period) {
      res.json({ period: null, summaries: [], remittances: [] });
      return;
    }
    const unitId = req.query.unitId ? Number(req.query.unitId) : null;
    const summaries = await computeUnitFeeSummary(period, unitId);

    const db = await getDb();
    const params: unknown[] = [period.id];
    let where = 'WHERE r.period_id = $1';
    if (unitId) {
      params.push(unitId);
      where += ` AND r.unit_id = $${params.length}`;
    }

    const remRes = await db.query(
      `SELECT r.*, u.code AS unit_code, u.name AS unit_name, fr.receipt_no
       FROM fee_remittances r
       JOIN units u ON u.id = r.unit_id
       LEFT JOIN fee_receipts fr ON fr.source_type = 'remittance' AND fr.source_id = r.id
       ${where}
       ORDER BY r.remitted_date DESC, r.id DESC`,
      params,
    );

    res.json({
      period: {
        ...period,
        monthly_fee_amount: Number(period.monthly_fee_amount),
        remittance_rate: Number(period.remittance_rate),
      },
      summaries,
      remittances: remRes.rows.map((r) => ({ ...r, amount: Number(r.amount) })),
    });
  } catch (err) {
    console.error('List remittances error:', err);
    res.status(500).json({ error: 'Không thể tải sổ nộp Đoàn phí.' });
  }
});

async function issueReceiptForRemittance(
  db: Awaited<ReturnType<typeof getDb>>,
  remittanceId: number,
  user: { id: number; full_name: string; role: 'admin' | 'reviewer' | 'unit' },
): Promise<Record<string, unknown> | null> {
  const exist = await db.query(
    `SELECT fr.*, u.code AS unit_code, u.name AS unit_name, p.name AS period_name
     FROM fee_receipts fr
     JOIN units u ON u.id = fr.unit_id
     JOIN fee_periods p ON p.id = fr.period_id
     WHERE fr.source_type = 'remittance' AND fr.source_id = $1`,
    [remittanceId],
  );
  if (exist.rows.length > 0) {
    return { ...exist.rows[0], amount: Number(exist.rows[0].amount) };
  }

  const rRes = await db.query<{
    period_id: number;
    unit_id: number;
    amount: string;
    remitted_date: string;
    status: string;
    payer_name: string;
    payer_cccd: string;
    payer_cccd_date: string;
    receiver_name: string;
    unit_code: string;
    unit_name: string;
    period_name: string;
  }>(
    `SELECT r.period_id, r.unit_id, r.amount::text, r.remitted_date, r.status,
            r.payer_name, r.payer_cccd, r.payer_cccd_date, r.receiver_name,
            u.code AS unit_code, u.name AS unit_name, p.name AS period_name
     FROM fee_remittances r
     JOIN units u ON u.id = r.unit_id
     JOIN fee_periods p ON p.id = r.period_id
     WHERE r.id = $1`,
    [remittanceId],
  );
  const r = rRes.rows[0];
  if (!r || r.status !== 'confirmed') return null;

  const amount = Number(r.amount);
  const payerName = r.payer_name || `Đại diện ${r.unit_name}`;
  const payerAddress = r.unit_name;
  const payerCccd = r.payer_cccd || '';
  const payerCccdDate = r.payer_cccd_date || '';
  const receiverName = r.receiver_name || user.full_name;
  const reason = `Trích nộp đoàn phí – ${r.period_name}`;
  const receiptDate = r.remitted_date;

  const cntRes = await db.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM fee_receipts');
  const seq = String(Number(cntRes.rows[0]?.cnt ?? 0) + 1).padStart(4, '0');
  const receiptNo = `PT-${receiptDate.slice(0, 4)}-${seq}-${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
  const amountInWords = numberToVietnameseWords(amount);

  const inserted = await db.query(
    `INSERT INTO fee_receipts
      (receipt_no, source_type, source_id, period_id, unit_id, payer_name, payer_address, payer_cccd, payer_cccd_date, receiver_name, reason, amount, amount_in_words, receipt_date, created_by)
     VALUES ($1, 'remittance', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *`,
    [
      receiptNo,
      remittanceId,
      r.period_id,
      r.unit_id,
      payerName,
      payerAddress,
      payerCccd,
      payerCccdDate,
      receiverName,
      reason,
      amount,
      amountInWords,
      receiptDate,
      user.id,
    ],
  );

  await writeAuditLog({
    user,
    action: 'ISSUE_FEE_RECEIPT',
    entityType: 'fee_receipt',
    entityId: String(inserted.rows[0].id),
    summary: `Tự động phát hành giấy biên nhận ${receiptNo} (${formatVnd(amount)}) – ${payerName}`,
  });

  return {
    ...inserted.rows[0],
    amount: Number(inserted.rows[0].amount),
    unit_code: r.unit_code,
    unit_name: r.unit_name,
    period_name: r.period_name,
  };
}

feeRouter.post('/remittances', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const periodId = Number(req.body?.period_id);
    const unitId = Number(req.body?.unit_id);
    const amount = Number(req.body?.amount);
    const remittedDate = String(req.body?.remitted_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const paymentMethod = req.body?.payment_method === 'transfer' ? 'transfer' : 'cash';
    const payerName = String(req.body?.payer_name ?? '').trim();
    const payerCccd = String(req.body?.payer_cccd ?? '').trim();
    const payerCccdDate = String(req.body?.payer_cccd_date ?? '').trim();
    const receiverName = String(req.body?.receiver_name || req.user!.full_name).trim();
    const status = req.body?.status === 'pending_confirm' ? 'pending_confirm' : 'confirmed';
    const note = String(req.body?.note ?? '').trim();

    if (!periodId || !unitId || Number.isNaN(amount) || amount <= 0) {
      res.status(400).json({ error: 'Vui lòng chọn kỳ thu, đơn vị nộp và số tiền nộp hợp lệ (> 0).' });
      return;
    }

    const txCode = `NOP-${remittedDate.slice(0, 4)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const db = await getDb();
    const inserted = await db.query(
      `INSERT INTO fee_remittances
        (tx_code, period_id, unit_id, amount, remitted_date, payment_method, payer_name, payer_cccd, payer_cccd_date, receiver_name, status, note, created_by, confirmed_by, confirmed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
      [
        txCode,
        periodId,
        unitId,
        amount,
        remittedDate,
        paymentMethod,
        payerName,
        payerCccd,
        payerCccdDate,
        receiverName,
        status,
        note,
        req.user!.id,
        status === 'confirmed' ? req.user!.id : null,
        status === 'confirmed' ? new Date().toISOString() : null,
      ],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'RECORD_FEE_REMITTANCE',
      entityType: 'fee_remittance',
      entityId: String(inserted.rows[0].id),
      summary: `Ghi nhận sổ nộp ${txCode} của đơn vị #${unitId}: ${formatVnd(amount)} (${status})`,
    });

    let receipt: Record<string, unknown> | null = null;
    if (status === 'confirmed') {
      receipt = await issueReceiptForRemittance(db, Number(inserted.rows[0].id), req.user!);
    }

    res.status(201).json({
      remittance: {
        ...inserted.rows[0],
        amount: Number(inserted.rows[0].amount),
        receipt_no: (receipt?.receipt_no as string | undefined) ?? null,
      },
      receipt,
    });
  } catch (err) {
    console.error('Create remittance error:', err);
    res.status(500).json({ error: 'Không thể ghi nhận giao dịch nộp Đoàn phí.' });
  }
});

feeRouter.patch('/remittances/:id', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const curRes = await db.query<{ tx_code: string; status: string }>('SELECT tx_code, status FROM fee_remittances WHERE id = $1', [id]);
    if (curRes.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy giao dịch nộp.' });
      return;
    }

    const status = ['pending_confirm', 'confirmed', 'needs_supplement'].includes(String(req.body?.status))
      ? String(req.body.status)
      : curRes.rows[0].status;
    const supplementNote = String(req.body?.supplement_note ?? '').trim();

    await db.query(
      `UPDATE fee_remittances
       SET status = $1,
           supplement_note = CASE WHEN $2 <> '' THEN $2 ELSE supplement_note END,
           confirmed_by = CASE WHEN $1 = 'confirmed' THEN $3 ELSE confirmed_by END,
           confirmed_at = CASE WHEN $1 = 'confirmed' THEN NOW() ELSE confirmed_at END,
           updated_at = NOW()
       WHERE id = $4`,
      [status, supplementNote, req.user!.id, id],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'REVIEW_FEE_REMITTANCE',
      entityType: 'fee_remittance',
      entityId: id,
      summary: `Cập nhật giao dịch nộp ${curRes.rows[0].tx_code} → "${status}"${supplementNote ? ` (${supplementNote})` : ''}`,
    });

    let receipt: Record<string, unknown> | null = null;
    if (status === 'confirmed') {
      receipt = await issueReceiptForRemittance(db, id, req.user!);
    }

    res.json({ ok: true, receipt });
  } catch (err) {
    console.error('Update remittance error:', err);
    res.status(500).json({ error: 'Không thể cập nhật giao dịch nộp.' });
  }
});

feeRouter.delete('/remittances/:id', requireAuth, requireRoles('admin'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const cur = await db.query<{ tx_code: string }>('SELECT tx_code FROM fee_remittances WHERE id = $1', [id]);
    if (cur.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy giao dịch nộp.' });
      return;
    }
    await db.query(`DELETE FROM fee_receipts WHERE source_type = 'remittance' AND source_id = $1`, [id]);
    await db.query('DELETE FROM fee_remittances WHERE id = $1', [id]);
    await writeAuditLog({
      user: req.user!,
      action: 'DELETE_FEE_REMITTANCE',
      entityType: 'fee_remittance',
      entityId: id,
      summary: `Xóa giao dịch nộp ${cur.rows[0].tx_code}`,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete remittance error:', err);
    res.status(500).json({ error: 'Không thể xóa giao dịch nộp.' });
  }
});

// ============================================================================
// 6. KIỂM TRA & ĐỐI CHIẾU 3 NGUỒN + ĐỀ NGHỊ ĐIỀU CHỈNH TỪ CHI ĐOÀN
// ============================================================================

feeRouter.get('/reconciliation', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const period = await resolvePeriod(req.query.periodId);
    if (!period) {
      res.json({ period: null, rows: [] });
      return;
    }
    const rows = await computeUnitFeeSummary(period, null);
    res.json({
      period: {
        ...period,
        monthly_fee_amount: Number(period.monthly_fee_amount),
        remittance_rate: Number(period.remittance_rate),
      },
      rows,
    });
  } catch (err) {
    console.error('Reconciliation error:', err);
    res.status(500).json({ error: 'Không thể chạy kiểm tra đối chiếu 3 nguồn.' });
  }
});

feeRouter.patch('/reconciliation/:unitId', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const unitId = Number(req.params.unitId);
    const periodId = Number(req.body?.period_id);
    const status = ['pending', 'matched', 'needs_supplement', 'confirmed'].includes(String(req.body?.status))
      ? String(req.body.status)
      : 'confirmed';
    const reviewerNote = String(req.body?.reviewer_note ?? '').trim();
    const discrepancySummary = String(req.body?.discrepancy_summary ?? '').trim();

    if (!periodId || !unitId) {
      res.status(400).json({ error: 'Thiếu kỳ thu hoặc đơn vị.' });
      return;
    }

    const db = await getDb();
    await db.query(
      `INSERT INTO fee_inspections (period_id, unit_id, status, discrepancy_summary, reviewer_note, inspected_by, inspected_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
       ON CONFLICT (period_id, unit_id)
       DO UPDATE SET status = EXCLUDED.status, discrepancy_summary = EXCLUDED.discrepancy_summary,
                     reviewer_note = EXCLUDED.reviewer_note, inspected_by = EXCLUDED.inspected_by,
                     inspected_at = NOW(), updated_at = NOW()`,
      [periodId, unitId, status, discrepancySummary, reviewerNote, req.user!.id],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'INSPECT_UNIT_FEE',
      entityType: 'fee_inspection',
      entityId: `${periodId}-${unitId}`,
      summary: `Kiểm tra đối chiếu Đoàn phí đơn vị #${unitId} (kỳ #${periodId}) → "${status}"`,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Save inspection error:', err);
    res.status(500).json({ error: 'Không thể lưu kết quả kiểm tra đối chiếu.' });
  }
});

// Chi đoàn gửi yêu cầu điều chỉnh / giải trình (không tự sửa số liệu chính thức!)
feeRouter.post('/unit-request', requireAuth, requireRoles('unit'), async (req, res) => {
  try {
    const periodId = Number(req.body?.period_id);
    const note = String(req.body?.note ?? '').trim();
    if (!periodId || !note) {
      res.status(400).json({ error: 'Vui lòng chọn kỳ thu và nhập nội dung đề nghị điều chỉnh.' });
      return;
    }
    const unitId = req.user!.unit_id!;
    const db = await getDb();
    await db.query(
      `INSERT INTO fee_inspections (period_id, unit_id, status, unit_request_note, updated_at)
       VALUES ($1, $2, 'pending', $3, NOW())
       ON CONFLICT (period_id, unit_id)
       DO UPDATE SET unit_request_note = EXCLUDED.unit_request_note, status = 'pending', updated_at = NOW()`,
      [periodId, unitId, note],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'UNIT_FEE_ADJUSTMENT_REQUEST',
      entityType: 'fee_inspection',
      entityId: `${periodId}-${unitId}`,
      summary: `Chi đoàn gửi đề nghị đối chiếu/điều chỉnh Đoàn phí: ${note.slice(0, 120)}`,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Unit request error:', err);
    res.status(500).json({ error: 'Không thể gửi đề nghị điều chỉnh.' });
  }
});

// ============================================================================
// 7. PHIẾU THU CHÍNH THỨC & IN HÀNG LOẠT & XUẤT PDF (ADMIN & CÁN BỘ ĐOÀN XÃ)
// ============================================================================

feeRouter.get('/receipts', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const db = await getDb();
    const params: unknown[] = [];
    let where = '';
    if (req.query.periodId) {
      params.push(Number(req.query.periodId));
      where = `WHERE fr.period_id = $${params.length}`;
    }
    const result = await db.query(
      `SELECT fr.*, u.code AS unit_code, u.name AS unit_name, p.name AS period_name
       FROM fee_receipts fr
       JOIN units u ON u.id = fr.unit_id
       JOIN fee_periods p ON p.id = fr.period_id
       ${where}
       ORDER BY fr.created_at DESC, fr.id DESC`,
      params,
    );
    res.json({ receipts: result.rows.map((r) => ({ ...r, amount: Number(r.amount) })) });
  } catch (err) {
    console.error('List receipts error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách phiếu thu.' });
  }
});

feeRouter.post('/receipts', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const sourceType = req.body?.source_type === 'remittance' ? 'remittance' : 'collection';
    const sourceId = Number(req.body?.source_id);
    if (!sourceId) {
      res.status(400).json({ error: 'Thiếu mã giao dịch nguồn để tạo phiếu thu.' });
      return;
    }

    const db = await getDb();
    // Return existing receipt if already issued for this transaction
    const exist = await db.query('SELECT * FROM fee_receipts WHERE source_type = $1 AND source_id = $2', [sourceType, sourceId]);
    if (exist.rows.length > 0) {
      res.json({ receipt: { ...exist.rows[0], amount: Number(exist.rows[0].amount) }, existed: true });
      return;
    }

    let periodId = 0;
    let unitId = 0;
    let payerName = String(req.body?.payer_name ?? '').trim();
    let payerAddress = '';
    let payerCccd = String(req.body?.payer_cccd ?? '').trim();
    let payerCccdDate = String(req.body?.payer_cccd_date ?? '').trim();
    let receiverName = String(req.body?.receiver_name || req.user!.full_name).trim();
    let reason = String(req.body?.reason ?? '').trim();
    let amount = 0;
    let receiptDate = new Date().toISOString().slice(0, 10);

    if (sourceType === 'collection') {
      const cRes = await db.query<{
        period_id: number;
        unit_id: number;
        amount: string;
        collected_date: string;
        collector_name: string;
        status: string;
        member_name: string;
        unit_name: string;
        period_name: string;
      }>(
        `SELECT c.period_id, c.unit_id, c.amount::text, c.collected_date, c.collector_name, c.status,
                m.full_name AS member_name, u.name AS unit_name, p.name AS period_name
         FROM fee_collections c
         JOIN youth_members m ON m.id = c.member_id
         JOIN units u ON u.id = c.unit_id
         JOIN fee_periods p ON p.id = c.period_id
         WHERE c.id = $1`,
        [sourceId],
      );
      const c = cRes.rows[0];
      if (!c) {
        res.status(404).json({ error: 'Không tìm thấy giao dịch thu.' });
        return;
      }
      if (c.status !== 'confirmed') {
        res.status(409).json({ error: 'Chỉ được tạo biên nhận chính thức cho giao dịch đã được xác nhận thu tiền.' });
        return;
      }
      periodId = c.period_id;
      unitId = c.unit_id;
      if (!payerName) payerName = `Đại diện ${c.unit_name}`;
      payerAddress = c.unit_name;
      if (!receiverName) receiverName = c.collector_name || req.user!.full_name;
      if (!reason) reason = `Trích nộp đoàn phí – ${c.period_name}`;
      amount = Number(c.amount);
      receiptDate = c.collected_date;
    } else {
      const rRes = await db.query<{
        period_id: number;
        unit_id: number;
        amount: string;
        remitted_date: string;
        status: string;
        payer_name: string;
        payer_cccd: string;
        payer_cccd_date: string;
        receiver_name: string;
        unit_name: string;
        period_name: string;
      }>(
        `SELECT r.period_id, r.unit_id, r.amount::text, r.remitted_date, r.status,
                r.payer_name, r.payer_cccd, r.payer_cccd_date, r.receiver_name,
                u.name AS unit_name, p.name AS period_name
         FROM fee_remittances r
         JOIN units u ON u.id = r.unit_id
         JOIN fee_periods p ON p.id = r.period_id
         WHERE r.id = $1`,
        [sourceId],
      );
      const r = rRes.rows[0];
      if (!r) {
        res.status(404).json({ error: 'Không tìm thấy giao dịch nộp.' });
        return;
      }
      if (r.status !== 'confirmed') {
        res.status(409).json({ error: 'Chỉ được tạo biên nhận chính thức cho giao dịch nộp đã được Đoàn xã xác nhận.' });
        return;
      }
      periodId = r.period_id;
      unitId = r.unit_id;
      if (!payerName) payerName = r.payer_name || `Đại diện ${r.unit_name}`;
      payerAddress = r.unit_name;
      if (!payerCccd) payerCccd = r.payer_cccd || '';
      if (!payerCccdDate) payerCccdDate = r.payer_cccd_date || '';
      if (!receiverName) receiverName = r.receiver_name || req.user!.full_name;
      if (!reason) reason = `Trích nộp đoàn phí – ${r.period_name}`;
      amount = Number(r.amount);
      receiptDate = r.remitted_date;
    }

    const cntRes = await db.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM fee_receipts');
    const seq = String(Number(cntRes.rows[0]?.cnt ?? 0) + 1).padStart(4, '0');
    const receiptNo = `PT-${receiptDate.slice(0, 4)}-${seq}-${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
    const amountInWords = numberToVietnameseWords(amount);

    const inserted = await db.query(
      `INSERT INTO fee_receipts
        (receipt_no, source_type, source_id, period_id, unit_id, payer_name, payer_address, payer_cccd, payer_cccd_date, receiver_name, reason, amount, amount_in_words, receipt_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
      [receiptNo, sourceType, sourceId, periodId, unitId, payerName, payerAddress, payerCccd, payerCccdDate, receiverName, reason, amount, amountInWords, receiptDate, req.user!.id],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'ISSUE_FEE_RECEIPT',
      entityType: 'fee_receipt',
      entityId: String(inserted.rows[0].id),
      summary: `Phát hành giấy biên nhận ${receiptNo} (${formatVnd(amount)}) – ${payerName}`,
    });

    res.status(201).json({ receipt: { ...inserted.rows[0], amount: Number(inserted.rows[0].amount) } });
  } catch (err) {
    console.error('Create receipt error:', err);
    res.status(500).json({ error: 'Không thể tạo giấy biên nhận chính thức.' });
  }
});

// Update Form 08 metadata (Người nộp, CCCD, Ngày cấp, Người nhận, Nội dung) on a receipt
feeRouter.patch('/receipts/:id', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const curRes = await db.query('SELECT * FROM fee_receipts WHERE id = $1', [id]);
    const cur = curRes.rows[0] as Record<string, string> | undefined;
    if (!cur) {
      res.status(404).json({ error: 'Không tìm thấy giấy biên nhận.' });
      return;
    }
    const payerName = req.body?.payer_name !== undefined ? String(req.body.payer_name).trim() : cur.payer_name;
    const payerCccd = req.body?.payer_cccd !== undefined ? String(req.body.payer_cccd).trim() : cur.payer_cccd;
    const payerCccdDate = req.body?.payer_cccd_date !== undefined ? String(req.body.payer_cccd_date).trim() : cur.payer_cccd_date;
    const receiverName = req.body?.receiver_name !== undefined ? String(req.body.receiver_name).trim() : cur.receiver_name;
    const reason = req.body?.reason !== undefined ? String(req.body.reason).trim() : cur.reason;
    const receiptDate = req.body?.receipt_date !== undefined ? String(req.body.receipt_date).slice(0, 10) : cur.receipt_date;

    const updated = await db.query(
      `UPDATE fee_receipts
       SET payer_name = $1, payer_cccd = $2, payer_cccd_date = $3, receiver_name = $4, reason = $5, receipt_date = $6
       WHERE id = $7 RETURNING *`,
      [payerName, payerCccd, payerCccdDate, receiverName, reason, receiptDate, id],
    );
    res.json({ receipt: { ...updated.rows[0], amount: Number(updated.rows[0].amount) } });
  } catch (err) {
    console.error('Update receipt error:', err);
    res.status(500).json({ error: 'Không thể cập nhật thông tin giấy biên nhận.' });
  }
});

feeRouter.post('/receipts/:id/print', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const updated = await db.query<{ receipt_no: string; print_count: number }>(
      `UPDATE fee_receipts
       SET print_count = print_count + 1, last_printed_at = NOW(), last_printed_by = $1
       WHERE id = $2 RETURNING receipt_no, print_count`,
      [req.user!.id, id],
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy phiếu thu.' });
      return;
    }
    await writeAuditLog({
      user: req.user!,
      action: 'PRINT_FEE_RECEIPT',
      entityType: 'fee_receipt',
      entityId: id,
      summary: `In phiếu thu ${updated.rows[0].receipt_no} (lần thứ ${updated.rows[0].print_count})`,
    });
    res.json({ ok: true, print_count: updated.rows[0].print_count });
  } catch (err) {
    console.error('Log print receipt error:', err);
    res.status(500).json({ error: 'Không thể ghi nhận lịch sử in phiếu thu.' });
  }
});

// Export single or batch Giấy biên nhận PDF (Admin/Reviewer: all, Unit: strictly own unit only)
feeRouter.get('/receipts/pdf', requireAuth, async (req, res) => {
  try {
    const ids = String(req.query.ids ?? '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length === 0) {
      res.status(400).json({ error: 'Vui lòng chọn ít nhất một giấy biên nhận để xuất PDF.' });
      return;
    }

    const db = await getDb();
    const rRes = await db.query<{
      id: number;
      unit_id: number;
      receipt_no: string;
      payer_name: string;
      payer_address: string;
      payer_cccd: string;
      payer_cccd_date: string;
      receiver_name: string;
      reason: string;
      amount: string;
      amount_in_words: string;
      receipt_date: string;
    }>('SELECT * FROM fee_receipts WHERE id = ANY($1::int[]) ORDER BY id ASC', [ids]);

    if (rRes.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy giấy biên nhận.' });
      return;
    }

    if (req.user!.role === 'unit' && rRes.rows.some((r) => r.unit_id !== req.user!.unit_id)) {
      res.status(403).json({ error: 'Chi đoàn chỉ được phép xem và tải giấy biên nhận của đơn vị mình.' });
      return;
    }

    // Record print count for each exported receipt
    await db.query(
      `UPDATE fee_receipts SET print_count = print_count + 1, last_printed_at = NOW(), last_printed_by = $1 WHERE id = ANY($2::int[])`,
      [req.user!.id, ids],
    );

    // Biểu mẫu số 08 — GIẤY BIÊN NHẬN (2 liên trên 1 trang A4 dọc)
    const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 36 });
    const filename = rRes.rows.length === 1 ? `Giay-bien-nhan-${rRes.rows[0].receipt_no}.pdf` : `Giay-bien-nhan-hang-loat-${Date.now()}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    doc.pipe(res);

    const regFont = findUnicodeFont(false);
    const boldFont = findUnicodeFont(true);
    if (regFont) doc.registerFont('VN-Reg', regFont);
    if (boldFont) doc.registerFont('VN-Bold', boldFont);
    const fReg = regFont ? 'VN-Reg' : 'Helvetica';
    const fBold = boldFont ? 'VN-Bold' : 'Helvetica-Bold';

    const drawCopy = (rc: (typeof rRes.rows)[number], topY: number) => {
      const [yyyy, mm, dd] = (rc.receipt_date || '').split('-');
      const dateStr = dd && mm && yyyy ? `Ngày ${dd} tháng ${Number(mm)} năm ${yyyy}` : rc.receipt_date;
      const left = 42;
      const pageW = 511;

      doc.font(fBold).fontSize(10.5).fillColor('#0f172a').text('ĐOÀN XÃ TÂN NHỰT, TPHCM', left, topY);
      doc.font(fBold).fontSize(9.5).text('Biểu mẫu số 08', left + 290, topY, { width: 221, align: 'right' });
      doc.font(fReg).fontSize(9.5).text(`Số biên nhận: ${rc.receipt_no}`, left + 290, topY + 14, { width: 221, align: 'right' });

      doc.font(fBold).fontSize(15).fillColor('#0f172a').text('GIẤY BIÊN NHẬN', left, topY + 34, { width: pageW, align: 'center' });
      doc.font(fReg).fontSize(10).fillColor('#334155').text(dateStr, left, topY + 54, { width: pageW, align: 'center' });

      let y = topY + 78;
      doc.font(fReg).fontSize(10.5).fillColor('#0f172a');
      doc.text('Họ và tên người nộp: ', left, y, { continued: true }).font(fBold).text(rc.payer_name || '........................................');
      y += 20;
      doc.font(fReg).text('Địa chỉ: ', left, y, { continued: true }).font(fBold).text(`${rc.payer_address}, Đoàn xã Tân Nhựt.`);
      y += 20;
      doc.font(fReg).text(`Số CCCD: ${rc.payer_cccd || '................................'}`, left, y);
      doc.font(fReg).text(`Cấp ngày: ${rc.payer_cccd_date || '....................'}`, left + 270, y);
      y += 20;
      doc.font(fReg).text('Nội dung nhận tiền: ', left, y, { continued: true }).font(fBold).text(rc.reason, { width: pageW - 105 });
      y += 24;
      doc.font(fReg).text('Số tiền (bằng số): ', left, y, { continued: true }).font(fBold).fillColor('#005baa').text(formatVnd(Number(rc.amount)));
      y += 20;
      doc.font(fReg).fillColor('#0f172a').text('Số tiền (bằng chữ): ', left, y, { continued: true }).font(fBold).text(rc.amount_in_words, { width: pageW - 105 });

      const sigY = topY + 236;
      const colW = 170;
      doc.font(fBold).fontSize(9.5).fillColor('#0f172a').text('Người nộp', left, sigY, { width: colW, align: 'center' });
      doc.font(fBold).fontSize(9.5).text('Xác nhận của\nThường trực Đoàn xã Tân Nhựt', left + colW, sigY, { width: colW, align: 'center' });
      doc.font(fBold).fontSize(9.5).text('Người Nhận', left + colW * 2, sigY, { width: colW, align: 'center' });

      doc.font(fBold).fontSize(9.5).fillColor('#0f172a').text(rc.payer_name || '', left, sigY + 76, { width: colW, align: 'center' });
      doc.font(fBold).fontSize(9.5).text(rc.receiver_name || '', left + colW * 2, sigY + 76, { width: colW, align: 'center' });
    };

    rRes.rows.forEach((rc, idx) => {
      if (idx > 0) doc.addPage();
      drawCopy(rc, 38);
      // Dashed cut line between Liên 1 and Liên 2
      doc.save().moveTo(36, 420).lineTo(559, 420).dash(5, { space: 4 }).strokeColor('#94a3b8').stroke().restore();
      drawCopy(rc, 444);
    });

    doc.end();
  } catch (err) {
    console.error('Export receipts PDF error:', err);
    res.status(500).json({ error: 'Không thể xuất PDF phiếu thu.' });
  }
});

// ============================================================================
// 8. QUẢN LÝ CHỨNG TỪ ĐOÀN PHÍ (PROTECTED BY UNIT)
// ============================================================================

feeRouter.get('/documents', requireAuth, async (req, res) => {
  try {
    const scope = resolveScopedUnitId(req, res, req.query.unitId);
    if (!scope.ok) return;

    const db = await getDb();
    const params: unknown[] = [];
    const conds: string[] = [];
    if (scope.unitId) {
      params.push(scope.unitId);
      conds.push(`d.unit_id = $${params.length}`);
    }
    if (req.query.periodId) {
      params.push(Number(req.query.periodId));
      conds.push(`d.period_id = $${params.length}`);
    }
    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT d.*, u.code AS unit_code, u.name AS unit_name, p.name AS period_name, us.full_name AS uploader_name
       FROM fee_documents d
       JOIN units u ON u.id = d.unit_id
       LEFT JOIN fee_periods p ON p.id = d.period_id
       LEFT JOIN users us ON us.id = d.uploaded_by
       ${where}
       ORDER BY d.uploaded_at DESC`,
      params,
    );
    res.json({ documents: result.rows });
  } catch (err) {
    console.error('List fee documents error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách chứng từ.' });
  }
});

feeRouter.post(
  '/documents',
  requireAuth,
  requireRoles('admin', 'reviewer'),
  (req, res, next) => {
    docUpload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Lỗi tải lên chứng từ.' });
        return;
      }
      next();
    });
  },
  async (req, res) => {
    try {
      const file = req.file;
      const unitId = Number(req.body?.unit_id);
      const periodId = req.body?.period_id ? Number(req.body.period_id) : null;
      const docType = ['receipt', 'collection_book', 'remittance_book', 'bank_slip', 'summary_table', 'inspection_minutes', 'other'].includes(String(req.body?.doc_type))
        ? String(req.body.doc_type)
        : 'other';
      const title = String(req.body?.title ?? '').trim() || (file ? Buffer.from(file.originalname, 'latin1').toString('utf8') : 'Chứng từ');

      if (!file || !unitId) {
        if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(400).json({ error: 'Vui lòng chọn Cơ sở Đoàn và tệp chứng từ.' });
        return;
      }

      const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const db = await getDb();
      const inserted = await db.query(
        `INSERT INTO fee_documents (period_id, unit_id, doc_type, title, original_name, stored_name, mime_type, size_bytes, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [periodId, unitId, docType, title, originalName, file.filename, file.mimetype, file.size, req.user!.id],
      );

      await writeAuditLog({
        user: req.user!,
        action: 'UPLOAD_FEE_DOCUMENT',
        entityType: 'fee_document',
        entityId: String(inserted.rows[0].id),
        summary: `Tải lên chứng từ "${title}" cho đơn vị #${unitId}`,
      });

      res.status(201).json({ document: inserted.rows[0] });
    } catch (err) {
      console.error('Upload fee doc error:', err);
      res.status(500).json({ error: 'Không thể lưu chứng từ.' });
    }
  },
);

feeRouter.get('/documents/:id/download', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const dRes = await db.query<{ unit_id: number; original_name: string; stored_name: string; mime_type: string }>(
      'SELECT unit_id, original_name, stored_name, mime_type FROM fee_documents WHERE id = $1',
      [id],
    );
    const doc = dRes.rows[0];
    if (!doc) {
      res.status(404).json({ error: 'Không tìm thấy chứng từ.' });
      return;
    }
    if (req.user!.role === 'unit' && doc.unit_id !== req.user!.unit_id) {
      res.status(403).json({ error: 'Bạn không có quyền truy cập chứng từ của đơn vị khác.' });
      return;
    }

    const fullPath = path.join(FEE_DOC_DIR, path.basename(doc.stored_name));
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Tệp chứng từ không còn tồn tại trên máy chủ.' });
      return;
    }
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(doc.original_name)}`);
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    console.error('Download fee doc error:', err);
    res.status(500).json({ error: 'Không thể tải chứng từ.' });
  }
});

feeRouter.delete('/documents/:id', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    const dRes = await db.query<{ stored_name: string; title: string }>('SELECT stored_name, title FROM fee_documents WHERE id = $1', [id]);
    if (dRes.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy chứng từ.' });
      return;
    }
    await db.query('DELETE FROM fee_documents WHERE id = $1', [id]);
    const fullPath = path.join(FEE_DOC_DIR, path.basename(dRes.rows[0].stored_name));
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete fee doc error:', err);
    res.status(500).json({ error: 'Không thể xóa chứng từ.' });
  }
});

// ============================================================================
// 9. BÁO CÁO THỐNG KÊ XUẤT EXCEL & PDF (STRICT RBAC)
// ============================================================================

feeRouter.get('/export/excel', requireAuth, async (req, res) => {
  try {
    const scope = resolveScopedUnitId(req, res, req.query.unitId);
    if (!scope.ok) return;
    const period = await resolvePeriod(req.query.periodId);
    if (!period) {
      res.status(404).json({ error: 'Chưa có kỳ thu Đoàn phí.' });
      return;
    }

    const rows = await computeUnitFeeSummary(period, scope.unitId);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Dashboard Tuổi trẻ Tân Nhựt';

    const ws = wb.addWorksheet('Tổng hợp Đoàn phí');
    ws.mergeCells('A1:L1');
    ws.getCell('A1').value = 'ĐOÀN TNCS HỒ CHÍ MINH XÃ TÂN NHỰT – BÁO CÁO THU, NỘP ĐOÀN PHÍ';
    ws.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF005BAA' } };
    ws.getCell('A1').alignment = { horizontal: 'center' };

    ws.mergeCells('A2:L2');
    ws.getCell('A2').value = `Kỳ thu: ${period.name} (${period.start_date} – ${period.end_date}) | Có lương: ${formatVnd(Number(period.salaried_fee_amount ?? 5000))}/tháng • Không lương: ${formatVnd(Number(period.unsalaried_fee_amount ?? 2000))}/tháng × ${period.months_count} tháng | Trích nộp Đoàn xã: ${period.remittance_rate}%`;
    ws.getCell('A2').font = { italic: true, size: 10 };
    ws.getCell('A2').alignment = { horizontal: 'center' };
    ws.addRow([]);

    const header = ws.addRow([
      'Mã ĐV',
      'Tên Cơ sở Đoàn',
      'Tổng ĐV',
      'ĐV có lương',
      'ĐV không lương',
      'Tổng cơ sở thu',
      'Đã thu',
      'Còn chưa thu',
      'Trích nộp Đoàn xã',
      'Đã nộp xác nhận',
      'Còn phải nộp',
      'Hoàn thành (%)',
    ]);
    header.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF005BAA' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    for (const r of rows) {
      ws.addRow([
        r.unit_code,
        r.unit_name,
        r.liable_members,
        r.salaried_count,
        r.unsalaried_count,
        r.total_due,
        r.total_collected,
        r.total_remaining_collect,
        r.remittance_due,
        r.remitted_confirmed,
        r.remaining_remit,
        `${r.completion_pct}%`,
      ]);
    }

    ws.columns = [
      { width: 14 },
      { width: 34 },
      { width: 10 },
      { width: 12 },
      { width: 14 },
      { width: 16 },
      { width: 16 },
      { width: 16 },
      { width: 18 },
      { width: 18 },
      { width: 16 },
      { width: 14 },
    ];

    const filename = `Bao-cao-Doan-phi-${period.code}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Export fee Excel error:', err);
    res.status(500).json({ error: 'Không thể xuất báo cáo Đoàn phí Excel.' });
  }
});

feeRouter.get('/export/pdf', requireAuth, async (req, res) => {
  try {
    const scope = resolveScopedUnitId(req, res, req.query.unitId);
    if (!scope.ok) return;
    const period = await resolvePeriod(req.query.periodId);
    if (!period) {
      res.status(404).json({ error: 'Chưa có kỳ thu Đoàn phí.' });
      return;
    }

    const rows = await computeUnitFeeSummary(period, scope.unitId);
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 34 });
    const filename = `Bao-cao-Doan-phi-${period.code}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    doc.pipe(res);

    const regFont = findUnicodeFont(false);
    const boldFont = findUnicodeFont(true);
    if (regFont) doc.registerFont('VN-Reg', regFont);
    if (boldFont) doc.registerFont('VN-Bold', boldFont);
    const fReg = regFont ? 'VN-Reg' : 'Helvetica';
    const fBold = boldFont ? 'VN-Bold' : 'Helvetica-Bold';

    doc.font(fBold).fontSize(13).fillColor('#005baa').text('ĐOÀN TNCS HỒ CHÍ MINH XÃ TÂN NHỰT – DASHBOARD TUỔI TRẺ TÂN NHỰT', { align: 'center' });
    doc.font(fBold).fontSize(12).fillColor('#0f172a').text(`BÁO CÁO TÌNH HÌNH THU, NỘP ĐOÀN PHÍ – ${period.name.toUpperCase()}`, { align: 'center' });
    doc.font(fReg).fontSize(9).fillColor('#475569').text(
      `Thời gian: ${period.start_date} – ${period.end_date} | Có lương: ${formatVnd(Number(period.salaried_fee_amount ?? 5000))}/tháng • Không lương: ${formatVnd(Number(period.unsalaried_fee_amount ?? 2000))}/tháng × ${period.months_count} tháng | Trích nộp Đoàn xã: ${period.remittance_rate}%`,
      { align: 'center' },
    );
    doc.moveDown(1);

    const cols = [
      { label: 'Mã ĐV', x: 34, w: 68 },
      { label: 'Tên Cơ sở Đoàn', x: 102, w: 190 },
      { label: 'ĐV', x: 292, w: 36 },
      { label: 'Phải thu', x: 328, w: 80 },
      { label: 'Đã thu', x: 408, w: 80 },
      { label: 'Phải nộp xã', x: 488, w: 84 },
      { label: 'Đã nộp xã', x: 572, w: 84 },
      { label: 'Còn nộp', x: 656, w: 80 },
      { label: 'Tỷ lệ', x: 736, w: 66 },
    ];

    let y = doc.y;
    doc.rect(34, y, 768, 24).fill('#005baa');
    doc.font(fBold).fontSize(8.5).fillColor('#ffffff');
    for (const c of cols) doc.text(c.label, c.x + 3, y + 7, { width: c.w - 6 });
    y += 24;

    doc.font(fReg).fontSize(8.5);
    rows.forEach((r, i) => {
      if (y > 530) {
        doc.addPage();
        y = 40;
      }
      if (i % 2 === 1) doc.rect(34, y, 768, 20).fill('#f8fafc');
      doc.fillColor('#0f172a');
      const vals = [
        r.unit_code,
        r.unit_name,
        String(r.liable_members),
        formatVnd(r.total_due),
        formatVnd(r.total_collected),
        formatVnd(r.remittance_due),
        formatVnd(r.remitted_confirmed),
        formatVnd(r.remaining_remit),
        `${r.completion_pct}%`,
      ];
      cols.forEach((c, ci) => doc.text(vals[ci], c.x + 3, y + 5, { width: c.w - 6 }));
      y += 20;
    });

    doc.end();
  } catch (err) {
    console.error('Export fee PDF error:', err);
    res.status(500).json({ error: 'Không thể xuất báo cáo Đoàn phí PDF.' });
  }
});
