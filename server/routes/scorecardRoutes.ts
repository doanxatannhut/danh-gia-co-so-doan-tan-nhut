import { Router } from 'express';
import { getDb } from '../db/client.js';
import { requireAuth, requireRoles, verifyPassword, writeAuditLog } from '../auth.js';
import { getVersionPointSummary, recalculateEvaluationTotals } from '../scoring.js';

export const scorecardRouter = Router();

async function getActiveEvalCount(versionId: number): Promise<number> {
  const db = await getDb();
  const res = await db.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM evaluations
     WHERE version_id = $1 AND status <> 'not_started'`,
    [versionId],
  );
  return Number(res.rows[0]?.cnt ?? 0);
}

type ModifyCheckResult =
  | { ok: true; passwordConfirmed: boolean; activeEvals: number; supplementaryPublished: boolean }
  | { ok: false; status: number; error: string; requiresPassword?: boolean };

async function checkCanModifySection(
  versionId: number,
  sectionType: 'fixed' | 'supplementary',
  userId?: number,
  confirmPassword?: string,
): Promise<ModifyCheckResult> {
  const db = await getDb();
  const vRes = await db.query<{ status: string; supplementary_published: boolean }>(
    'SELECT status, supplementary_published FROM scorecard_versions WHERE id = $1',
    [versionId],
  );
  const version = vRes.rows[0];
  if (!version) {
    return { ok: false, status: 404, error: 'Không tìm thấy phiên bản bảng điểm.' };
  }
  if (version.status === 'archived') {
    return {
      ok: false,
      status: 409,
      error: 'Phiên bản bảng điểm đã ngừng áp dụng, không thể chỉnh sửa. Hãy sao chép sang phiên bản mới.',
    };
  }

  const activeEvals = await getActiveEvalCount(versionId);
  if (activeEvals > 0) {
    if (sectionType === 'fixed') {
      return {
        ok: false,
        status: 409,
        error: `Phiên bản này đã có ${activeEvals} hồ sơ đang đánh giá. Không thể thay đổi bộ tiêu chí cố định khi chưa tạo phiên bản mới.`,
      };
    }
    if (sectionType === 'supplementary' && version.supplementary_published) {
      const pw = String(confirmPassword ?? '');
      if (!pw) {
        return {
          ok: false,
          status: 409,
          error: `Nhóm điểm bổ sung đã công bố và có ${activeEvals} hồ sơ đang đánh giá. Vui lòng nhập mật khẩu đăng nhập để xác nhận điều chỉnh.`,
          requiresPassword: true,
        };
      }
      if (!userId) {
        return { ok: false, status: 403, error: 'Không xác định được tài khoản người thao tác.' };
      }
      const userRes = await db.query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = $1',
        [userId],
      );
      const storedHash = userRes.rows[0]?.password_hash;
      if (!storedHash || !verifyPassword(pw, storedHash)) {
        return {
          ok: false,
          status: 403,
          error: 'Mật khẩu xác nhận không chính xác. Thao tác điều chỉnh đã bị hủy.',
        };
      }
      return {
        ok: true,
        passwordConfirmed: true,
        activeEvals,
        supplementaryPublished: true,
      };
    }
  }
  return {
    ok: true,
    passwordConfirmed: false,
    activeEvals,
    supplementaryPublished: Boolean(version.supplementary_published),
  };
}

async function recalculateAllVersionEvaluations(
  db: Awaited<ReturnType<typeof getDb>>,
  versionId: number,
): Promise<void> {
  const evals = await db.query<{ id: number }>('SELECT id FROM evaluations WHERE version_id = $1', [versionId]);
  for (const ev of evals.rows) {
    await recalculateEvaluationTotals(db, ev.id);
  }
}

const VALID_UNIT_TYPES = new Set(['all', 'dia_ban_dan_cu', 'co_quan', 'truong_hoc']);

function normalizeUnitType(raw: unknown, fallback = 'all'): string {
  const val = String(raw ?? '').trim();
  return VALID_UNIT_TYPES.has(val) ? val : fallback;
}

// List all scorecard versions (filtered by block for Chi đoàn or optional ?unitType=)
scorecardRouter.get('/', requireAuth, async (req, res) => {
  try {
    const db = await getDb();
    let filterType = req.query.unitType ? normalizeUnitType(req.query.unitType, '') : '';
    let unitRoleType = '';

    if (req.user!.role === 'unit' && req.user!.unit_id) {
      const uRes = await db.query<{ unit_type: string }>('SELECT unit_type FROM units WHERE id = $1', [req.user!.unit_id]);
      unitRoleType = uRes.rows[0]?.unit_type ?? '';
    }

    const params: unknown[] = [];
    const conds: string[] = [];
    if (unitRoleType) {
      params.push(unitRoleType);
      conds.push(`(unit_type = 'all' OR unit_type = $${params.length})`);
    } else if (filterType && filterType !== 'all') {
      params.push(filterType);
      conds.push(`unit_type = $${params.length}`);
    }
    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';

    const versionsRes = await db.query<{
      id: number;
      code: string;
      title: string;
      year: number;
      period: string;
      unit_type: string;
      version_number: number;
      status: string;
      fixed_max_cap: string;
      supplementary_max_cap: string;
      supplementary_published: boolean;
      supplementary_published_at: string | null;
      published_at: string | null;
      created_at: string;
    }>(
      `SELECT * FROM scorecard_versions ${where} ORDER BY year DESC, version_number DESC, id DESC`,
      params,
    );

    const enriched = await Promise.all(
      versionsRes.rows.map(async (v) => {
        const points = await getVersionPointSummary(db, v.id);
        const activeEvaluations = await getActiveEvalCount(v.id);
        return {
          ...v,
          fixed_max_cap: Number(v.fixed_max_cap),
          supplementary_max_cap: Number(v.supplementary_max_cap),
          points,
          activeEvaluations,
        };
      }),
    );

    res.json({ versions: enriched });
  } catch (err) {
    console.error('List scorecards error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách phiên bản bảng điểm.' });
  }
});

// Get full scorecard detail
scorecardRouter.get('/:id', requireAuth, async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const db = await getDb();
    const vRes = await db.query('SELECT * FROM scorecard_versions WHERE id = $1', [versionId]);
    const version = vRes.rows[0];
    if (!version) {
      res.status(404).json({ error: 'Không tìm thấy phiên bản bảng điểm.' });
      return;
    }

    const groupsRes = await db.query(
      `SELECT * FROM criteria_groups WHERE version_id = $1 ORDER BY sort_order ASC, id ASC`,
      [versionId],
    );
    const itemsRes = await db.query(
      `SELECT * FROM criteria_items WHERE version_id = $1 ORDER BY sort_order ASC, id ASC`,
      [versionId],
    );

    const points = await getVersionPointSummary(db, versionId);
    const activeEvaluations = await getActiveEvalCount(versionId);

    const logsRes = await db.query<{
      id: number;
      actor_id: number | null;
      actor_name: string;
      actor_role: string;
      action: string;
      entity_type: string;
      entity_id: string;
      summary: string;
      details: string | null;
      created_at: string;
    }>(
      `SELECT id, actor_id, actor_name, actor_role, action, entity_type, entity_id, summary, details, created_at
       FROM audit_logs
       WHERE action IN (
         'CREATE_CRITERIA_GROUP',
         'DELETE_CRITERIA_GROUP',
         'CREATE_CRITERION',
         'UPDATE_CRITERION',
         'DELETE_CRITERION',
         'PUBLISH_SUPPLEMENTARY_CRITERIA'
       )
       ORDER BY created_at DESC, id DESC
       LIMIT 200`,
    );

    const supplementaryHistory = logsRes.rows
      .filter((row) => {
        if (row.action === 'PUBLISH_SUPPLEMENTARY_CRITERIA') {
          return String(row.entity_id) === String(versionId);
        }
        if (!row.details) return false;
        try {
          const parsed = (
            typeof row.details === 'string' ? JSON.parse(row.details) : row.details
          ) as { versionId?: number; sectionType?: string };
          return Number(parsed.versionId) === versionId && parsed.sectionType === 'supplementary';
        } catch {
          return false;
        }
      })
      .slice(0, 50);

    res.json({
      version: {
        ...version,
        fixed_max_cap: Number(version.fixed_max_cap),
        supplementary_max_cap: Number(version.supplementary_max_cap),
      },
      points,
      activeEvaluations,
      groups: groupsRes.rows.map((g) => ({ ...g, max_score: Number(g.max_score) })),
      items: itemsRes.rows.map((i) => ({ ...i, max_score: Number(i.max_score) })),
      supplementaryHistory,
    });
  } catch (err) {
    console.error('Get scorecard error:', err);
    res.status(500).json({ error: 'Không thể tải chi tiết bảng điểm.' });
  }
});

// Create new scorecard version (Admin / Reviewer)
scorecardRouter.post('/', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const title = String(req.body?.title ?? '').trim();
    const year = Number(req.body?.year);
    const period = String(req.body?.period ?? '').trim();
    const unitType = normalizeUnitType(req.body?.unit_type, 'all');
    if (!title || !year || !period) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên bảng điểm, năm và đợt đánh giá.' });
      return;
    }

    const db = await getDb();
    const verCountRes = await db.query<{ max_ver: string }>(
      'SELECT COALESCE(MAX(version_number), 0)::text AS max_ver FROM scorecard_versions WHERE year = $1',
      [year],
    );
    const nextVersion = Number(verCountRes.rows[0]?.max_ver ?? 0) + 1;
    const code = `BD-${year}-V${nextVersion}-${Date.now().toString().slice(-3)}`;

    const created = await db.query<{ id: number }>(
      `INSERT INTO scorecard_versions (code, title, year, period, unit_type, version_number, status, fixed_max_cap, supplementary_max_cap, supplementary_published, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'draft', 60, 40, FALSE, $7) RETURNING *`,
      [code, title, year, period, unitType, nextVersion, req.user!.id],
    );

    await writeAuditLog({
      user: req.user!,
      action: 'CREATE_SCORECARD',
      entityType: 'scorecard_version',
      entityId: created.rows[0].id,
      summary: `Tạo phiên bản bảng điểm mới: ${title} (Năm ${year}, khối: ${unitType})`,
    });

    res.status(201).json({ version: created.rows[0] });
  } catch (err) {
    console.error('Create scorecard error:', err);
    res.status(500).json({ error: 'Không thể tạo phiên bản bảng điểm mới.' });
  }
});

// Update block classification (unit_type) of an existing scorecard version
scorecardRouter.patch('/:id/unit-type', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const unitType = normalizeUnitType(req.body?.unit_type, '');
    if (!unitType) {
      res.status(400).json({ error: 'Khối áp dụng không hợp lệ.' });
      return;
    }
    const db = await getDb();
    const updated = await db.query<{ id: number; code: string; title: string; unit_type: string }>(
      `UPDATE scorecard_versions SET unit_type = $1, updated_at = NOW() WHERE id = $2 RETURNING id, code, title, unit_type`,
      [unitType, versionId],
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy phiên bản bảng điểm.' });
      return;
    }
    await writeAuditLog({
      user: req.user!,
      action: 'UPDATE_SCORECARD_BLOCK',
      entityType: 'scorecard_version',
      entityId: versionId,
      summary: `Phân loại bảng điểm ${updated.rows[0].code} sang khối "${unitType}"`,
    });
    res.json({ version: updated.rows[0] });
  } catch (err) {
    console.error('Update scorecard unit_type error:', err);
    res.status(500).json({ error: 'Không thể cập nhật khối áp dụng của bảng điểm.' });
  }
});

// Configure Chi đoàn self-assessment time window (Admin / Reviewer)
scorecardRouter.patch('/:id/self-assess-window', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const rawStart = req.body?.self_assess_start ? String(req.body.self_assess_start).trim() : '';
    const rawEnd = req.body?.self_assess_end ? String(req.body.self_assess_end).trim() : '';

    const startDate = rawStart ? new Date(rawStart) : null;
    const endDate = rawEnd ? new Date(rawEnd) : null;

    if ((startDate && Number.isNaN(startDate.getTime())) || (endDate && Number.isNaN(endDate.getTime()))) {
      res.status(400).json({ error: 'Định dạng thời gian tự đánh giá không hợp lệ.' });
      return;
    }
    if (startDate && endDate && startDate.getTime() >= endDate.getTime()) {
      res.status(400).json({ error: 'Thời gian kết thúc tự đánh giá phải sau thời gian bắt đầu.' });
      return;
    }

    const db = await getDb();
    const updated = await db.query<{
      id: number;
      code: string;
      title: string;
      self_assess_start: string | null;
      self_assess_end: string | null;
    }>(
      `UPDATE scorecard_versions
       SET self_assess_start = $1, self_assess_end = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING id, code, title, self_assess_start, self_assess_end`,
      [startDate ? startDate.toISOString() : null, endDate ? endDate.toISOString() : null, versionId],
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy phiên bản bảng điểm.' });
      return;
    }

    await writeAuditLog({
      user: req.user!,
      action: 'UPDATE_SELF_ASSESS_WINDOW',
      entityType: 'scorecard_version',
      entityId: versionId,
      summary:
        startDate || endDate
          ? `Cài đặt thời gian tự đánh giá cho ${updated.rows[0].code}: từ ${startDate ? startDate.toLocaleString('vi-VN') : 'không giới hạn'} đến ${endDate ? endDate.toLocaleString('vi-VN') : 'không giới hạn'}`
          : `Gỡ giới hạn thời gian tự đánh giá cho ${updated.rows[0].code}`,
    });

    res.json({ version: updated.rows[0] });
  } catch (err) {
    console.error('Update self-assess window error:', err);
    res.status(500).json({ error: 'Không thể cập nhật thời gian tự đánh giá.' });
  }
});

// Delete scorecard version (Admin only)
scorecardRouter.delete('/:id', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const db = await getDb();
    const existing = await db.query<{ code: string; title: string }>(
      'SELECT code, title FROM scorecard_versions WHERE id = $1',
      [versionId],
    );
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy phiên bản bảng điểm.' });
      return;
    }

    const activeCount = await getActiveEvalCount(versionId);
    const forceDelete = req.query.force === '1';
    if (activeCount > 0) {
      if (req.user!.role !== 'admin' || !forceDelete) {
        res.status(409).json({
          error: `Phiên bản đang có ${activeCount} hồ sơ đã/đang chấm điểm. Chỉ Quản trị viên Đoàn xã xác nhận bằng mật khẩu đăng nhập mới được xóa bắt buộc.`,
          requiresAdminPassword: req.user!.role === 'admin',
        });
        return;
      }

      const confirmPassword = String(req.body?.confirm_password ?? '');
      if (!confirmPassword) {
        res.status(400).json({ error: 'Vui lòng nhập mật khẩu đăng nhập Quản trị viên để xác nhận xóa bắt buộc.' });
        return;
      }
      const userRes = await db.query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = $1',
        [req.user!.id],
      );
      const storedHash = userRes.rows[0]?.password_hash;
      if (!storedHash || !verifyPassword(confirmPassword, storedHash)) {
        res.status(403).json({ error: 'Mật khẩu xác nhận không chính xác. Thao tác xóa bắt buộc đã bị hủy.' });
        return;
      }
    }

    await db.query('DELETE FROM scorecard_versions WHERE id = $1', [versionId]);

    await writeAuditLog({
      user: req.user!,
      action: activeCount > 0 ? 'FORCE_DELETE_SCORECARD' : 'DELETE_SCORECARD',
      entityType: 'scorecard_version',
      entityId: versionId,
      summary: `${activeCount > 0 ? `Xóa bắt buộc (có ${activeCount} hồ sơ)` : 'Xóa'} phiên bản bảng điểm ${existing.rows[0].code}: ${existing.rows[0].title}`,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Delete scorecard error:', err);
    res.status(500).json({ error: 'Không thể xóa phiên bản bảng điểm.' });
  }
});

// Clone scorecard from a previous year / version (Admin only)
scorecardRouter.post('/:id/clone', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const sourceId = Number(req.params.id);
    const db = await getDb();
    const srcRes = await db.query<{ title: string; year: number; period: string; unit_type: string }>(
      'SELECT * FROM scorecard_versions WHERE id = $1',
      [sourceId],
    );
    const source = srcRes.rows[0];
    if (!source) {
      res.status(404).json({ error: 'Không tìm thấy phiên bản bảng điểm nguồn.' });
      return;
    }

    const targetYear = Number(req.body?.year) || source.year + 1;
    const targetPeriod = String(req.body?.period ?? '').trim() || `Đợt tổng kết năm ${targetYear}`;
    const targetTitle = String(req.body?.title ?? '').trim() || `Bảng điểm đánh giá Cơ sở Đoàn năm ${targetYear} – ${targetPeriod}`;
    const targetUnitType = normalizeUnitType(req.body?.unit_type, source.unit_type || 'all');
    const includeSupplementary = Boolean(req.body?.includeSupplementary ?? false);

    const verCountRes = await db.query<{ max_ver: string }>(
      'SELECT COALESCE(MAX(version_number), 0)::text AS max_ver FROM scorecard_versions WHERE year = $1',
      [targetYear],
    );
    const nextVersion = Number(verCountRes.rows[0]?.max_ver ?? 0) + 1;
    const code = `BD-${targetYear}-V${nextVersion}-${Date.now().toString().slice(-3)}`;

    const newVerRes = await db.query<{ id: number }>(
      `INSERT INTO scorecard_versions
        (code, title, year, period, unit_type, version_number, status, fixed_max_cap, supplementary_max_cap, supplementary_published, cloned_from_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'draft', 60, 40, FALSE, $7, $8)
       RETURNING *`,
      [code, targetTitle, targetYear, targetPeriod, targetUnitType, nextVersion, sourceId, req.user!.id],
    );
    const newVersionId = newVerRes.rows[0].id;

    const srcGroups = await db.query<{
      id: number;
      section_type: string;
      code: string;
      title: string;
      description: string;
      max_score: string;
      sort_order: number;
    }>(
      `SELECT * FROM criteria_groups WHERE version_id = $1
       AND ($2 = TRUE OR section_type = 'fixed')
       ORDER BY sort_order ASC, id ASC`,
      [sourceId, includeSupplementary],
    );

    const groupMap = new Map<number, number>();
    for (const g of srcGroups.rows) {
      const ng = await db.query<{ id: number }>(
        `INSERT INTO criteria_groups (version_id, section_type, code, title, description, max_score, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [newVersionId, g.section_type, g.code, g.title, g.description, Number(g.max_score), g.sort_order],
      );
      groupMap.set(g.id, ng.rows[0].id);
    }

    const srcItems = await db.query<{
      group_id: number;
      section_type: string;
      code: string;
      title: string;
      scoring_guide: string;
      evidence_requirement: string;
      target_output: string;
      tracking_product: string;
      item_type: string;
      max_score: string;
      sort_order: number;
    }>(
      `SELECT * FROM criteria_items WHERE version_id = $1
       AND ($2 = TRUE OR section_type = 'fixed')
       ORDER BY sort_order ASC, id ASC`,
      [sourceId, includeSupplementary],
    );

    for (const item of srcItems.rows) {
      const mappedGroupId = groupMap.get(item.group_id);
      if (!mappedGroupId) continue;
      await db.query(
        `INSERT INTO criteria_items
          (version_id, group_id, section_type, code, title, scoring_guide, evidence_requirement, target_output, tracking_product, item_type, max_score, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          newVersionId,
          mappedGroupId,
          item.section_type,
          item.code,
          item.title,
          item.scoring_guide,
          item.evidence_requirement,
          item.target_output ?? '',
          item.tracking_product ?? '',
          item.item_type ?? 'normal',
          Number(item.max_score),
          item.sort_order,
        ],
      );
    }

    await writeAuditLog({
      user: req.user!,
      action: 'CLONE_SCORECARD',
      entityType: 'scorecard_version',
      entityId: newVersionId,
      summary: `Sao chép bộ tiêu chí từ "${source.title}" sang "${targetTitle}"`,
      details: { sourceId, includeSupplementary },
    });

    res.status(201).json({ version: newVerRes.rows[0] });
  } catch (err) {
    console.error('Clone scorecard error:', err);
    res.status(500).json({ error: 'Không thể sao chép bộ tiêu chí.' });
  }
});

// Publish or archive scorecard version (Admin only)
scorecardRouter.patch('/:id/status', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const status = String(req.body?.status ?? '');
    if (!['draft', 'published', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Trạng thái không hợp lệ.' });
      return;
    }

    const db = await getDb();
    const points = await getVersionPointSummary(db, versionId);
    if (status === 'published') {
      if (points.fixedMax <= 0) {
        res.status(400).json({ error: 'Không thể công bố bảng điểm khi chưa có tiêu chí cố định nào.' });
        return;
      }
      if (points.fixedMax > 60) {
        res.status(400).json({ error: `Tổng điểm cố định (${points.fixedMax}) vượt quá giới hạn 60 điểm.` });
        return;
      }
      if (points.supplementaryConfiguredMax > 40) {
        res.status(400).json({ error: `Tổng điểm bổ sung (${points.supplementaryConfiguredMax}) vượt quá giới hạn 40 điểm.` });
        return;
      }
    }

    await db.query(
      `UPDATE scorecard_versions
       SET status = $1,
           published_at = CASE WHEN $1 = 'published' AND published_at IS NULL THEN NOW() ELSE published_at END,
           updated_at = NOW()
       WHERE id = $2`,
      [status, versionId],
    );

    // Ensure every active unit has an evaluation record when published
    if (status === 'published') {
      const units = await db.query<{ id: number }>('SELECT id FROM units WHERE active = TRUE');
      for (const u of units.rows) {
        await db.query(
          `INSERT INTO evaluations (version_id, unit_id, status, active_max_score)
           VALUES ($1, $2, 'not_started', $3)
           ON CONFLICT (version_id, unit_id) DO NOTHING`,
          [versionId, u.id, points.activeMaxScore],
        );
      }
    }

    await writeAuditLog({
      user: req.user!,
      action: status === 'published' ? 'PUBLISH_SCORECARD' : status === 'archived' ? 'ARCHIVE_SCORECARD' : 'SET_DRAFT_SCORECARD',
      entityType: 'scorecard_version',
      entityId: versionId,
      summary: `Chuyển trạng thái phiên bản bảng điểm #${versionId} sang "${status}"`,
    });

    res.json({ ok: true, status });
  } catch (err) {
    console.error('Update scorecard status error:', err);
    res.status(500).json({ error: 'Không thể cập nhật trạng thái phiên bản bảng điểm.' });
  }
});

// Publish Supplementary 40-point criteria (Admin only)
scorecardRouter.post('/:id/publish-supplementary', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const db = await getDb();
    const points = await getVersionPointSummary(db, versionId);

    if (points.supplementaryConfiguredMax <= 0) {
      res.status(400).json({ error: 'Chưa có tiêu chí bổ sung nào được thiết lập để công bố.' });
      return;
    }
    if (points.supplementaryConfiguredMax > 40) {
      res.status(400).json({ error: `Tổng điểm bổ sung (${points.supplementaryConfiguredMax}) vượt quá giới hạn 40 điểm.` });
      return;
    }
    if (points.fixedMax + points.supplementaryConfiguredMax > 100) {
      res.status(400).json({ error: 'Tổng điểm toàn hệ thống không được vượt quá 100 điểm.' });
      return;
    }

    await db.query(
      `UPDATE scorecard_versions
       SET supplementary_published = TRUE,
           supplementary_published_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [versionId],
    );

    // Recalculate active_max_score for all evaluations of this version
    const evals = await db.query<{ id: number }>('SELECT id FROM evaluations WHERE version_id = $1', [versionId]);
    for (const ev of evals.rows) {
      await recalculateEvaluationTotals(db, ev.id);
    }

    await writeAuditLog({
      user: req.user!,
      action: 'PUBLISH_SUPPLEMENTARY_CRITERIA',
      entityType: 'scorecard_version',
      entityId: versionId,
      summary: `Công bố bộ tiêu chí bổ sung (${points.supplementaryConfiguredMax}/40 điểm) cho bảng điểm #${versionId}`,
    });

    res.json({ ok: true, supplementaryMax: points.supplementaryConfiguredMax });
  } catch (err) {
    console.error('Publish supplementary error:', err);
    res.status(500).json({ error: 'Không thể công bố bộ tiêu chí bổ sung.' });
  }
});

// Create criteria group (Admin / Reviewer)
scorecardRouter.post('/:id/groups', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const sectionType = req.body?.section_type === 'supplementary' ? 'supplementary' : 'fixed';
    const confirmPassword = String(req.body?.confirm_password ?? '');
    const editReason = String(req.body?.edit_reason ?? '').trim();
    const modCheck = await checkCanModifySection(versionId, sectionType, req.user!.id, confirmPassword);
    if (!modCheck.ok) {
      res.status(modCheck.status).json({ error: modCheck.error, requiresPassword: modCheck.requiresPassword });
      return;
    }

    const code = String(req.body?.code ?? '').trim();
    const title = String(req.body?.title ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const maxScore = Number(req.body?.max_score ?? 0);

    if (!code || !title) {
      res.status(400).json({ error: 'Vui lòng nhập mã nhóm và tên nhóm tiêu chí.' });
      return;
    }
    if (Number.isNaN(maxScore) || maxScore < 0) {
      res.status(400).json({ error: 'Điểm tối đa của nhóm không hợp lệ.' });
      return;
    }

    const db = await getDb();
    const ordRes = await db.query<{ max_ord: string }>(
      'SELECT COALESCE(MAX(sort_order), 0)::text AS max_ord FROM criteria_groups WHERE version_id = $1',
      [versionId],
    );
    const nextOrder = Number(ordRes.rows[0]?.max_ord ?? 0) + 1;

    const inserted = await db.query(
      `INSERT INTO criteria_groups (version_id, section_type, code, title, description, max_score, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [versionId, sectionType, code, title, description, maxScore, nextOrder],
    );

    const prefix = modCheck.passwordConfirmed
      ? `[Xác nhận mật khẩu • ${modCheck.activeEvals} hồ sơ] `
      : '';
    await writeAuditLog({
      user: req.user!,
      action: 'CREATE_CRITERIA_GROUP',
      entityType: 'criteria_group',
      entityId: String(inserted.rows[0].id),
      summary: `${prefix}Thêm nhóm tiêu chí ${code} (${sectionType === 'fixed' ? '60 điểm cố định' : '40 điểm bổ sung'}): ${title}`,
      details: {
        versionId,
        sectionType,
        passwordConfirmed: modCheck.passwordConfirmed,
        activeEvaluations: modCheck.activeEvals,
        editReason: editReason || undefined,
        code,
        title,
      },
    });

    res.status(201).json({ group: { ...inserted.rows[0], max_score: Number(inserted.rows[0].max_score) } });
  } catch (err) {
    console.error('Create group error:', err);
    res.status(500).json({ error: 'Không thể tạo nhóm tiêu chí.' });
  }
});

// Delete criteria group (Admin / Reviewer)
scorecardRouter.delete('/:id/groups/:groupId', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const groupId = Number(req.params.groupId);
    const confirmPassword = String(req.body?.confirm_password ?? '');
    const editReason = String(req.body?.edit_reason ?? '').trim();
    const db = await getDb();
    const gRes = await db.query<{ section_type: 'fixed' | 'supplementary'; code: string; title: string }>(
      'SELECT section_type, code, title FROM criteria_groups WHERE id = $1 AND version_id = $2',
      [groupId, versionId],
    );
    const group = gRes.rows[0];
    if (!group) {
      res.status(404).json({ error: 'Không tìm thấy nhóm tiêu chí.' });
      return;
    }
    const modCheck = await checkCanModifySection(versionId, group.section_type, req.user!.id, confirmPassword);
    if (!modCheck.ok) {
      res.status(modCheck.status).json({ error: modCheck.error, requiresPassword: modCheck.requiresPassword });
      return;
    }

    await db.query('DELETE FROM criteria_groups WHERE id = $1', [groupId]);

    if (group.section_type === 'supplementary' && modCheck.supplementaryPublished) {
      await recalculateAllVersionEvaluations(db, versionId);
    }

    const prefix = modCheck.passwordConfirmed
      ? `[Xác nhận mật khẩu • ${modCheck.activeEvals} hồ sơ] `
      : '';
    await writeAuditLog({
      user: req.user!,
      action: 'DELETE_CRITERIA_GROUP',
      entityType: 'criteria_group',
      entityId: groupId,
      summary: `${prefix}Xóa nhóm tiêu chí ${group.code}: ${group.title}`,
      details: {
        versionId,
        sectionType: group.section_type,
        passwordConfirmed: modCheck.passwordConfirmed,
        activeEvaluations: modCheck.activeEvals,
        editReason: editReason || undefined,
        code: group.code,
        title: group.title,
      },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Delete group error:', err);
    res.status(500).json({ error: 'Không thể xóa nhóm tiêu chí.' });
  }
});

// Create criterion item (Admin only, strict 60/40/100 validation)
scorecardRouter.post('/:id/items', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const groupId = Number(req.body?.group_id);
    const code = String(req.body?.code ?? '').trim();
    const title = String(req.body?.title ?? '').trim();
    const scoringGuide = String(req.body?.scoring_guide ?? '').trim();
    const evidenceReq = String(req.body?.evidence_requirement ?? '').trim();
    const targetOutput = String(req.body?.target_output ?? '').trim();
    const trackingProduct = String(req.body?.tracking_product ?? '').trim();
    const itemType = ['normal', 'deduction', 'disqualifying'].includes(String(req.body?.item_type))
      ? String(req.body.item_type)
      : 'normal';
    const maxScore = itemType === 'normal' ? Number(req.body?.max_score) : 0;

    if (!groupId || !code || !title || Number.isNaN(maxScore) || (itemType === 'normal' && maxScore <= 0)) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ nhóm, mã tiêu chí, nội dung và điểm tối đa (> 0).' });
      return;
    }

    const db = await getDb();
    const gRes = await db.query<{ section_type: 'fixed' | 'supplementary' }>(
      'SELECT section_type FROM criteria_groups WHERE id = $1 AND version_id = $2',
      [groupId, versionId],
    );
    const group = gRes.rows[0];
    if (!group) {
      res.status(404).json({ error: 'Không tìm thấy nhóm tiêu chí.' });
      return;
    }

    const confirmPassword = String(req.body?.confirm_password ?? '');
    const editReason = String(req.body?.edit_reason ?? '').trim();
    const modCheck = await checkCanModifySection(versionId, group.section_type, req.user!.id, confirmPassword);
    if (!modCheck.ok) {
      res.status(modCheck.status).json({ error: modCheck.error, requiresPassword: modCheck.requiresPassword });
      return;
    }

    // Validate 60 / 40 / 100 caps
    const points = await getVersionPointSummary(db, versionId);
    if (group.section_type === 'fixed' && points.fixedMax + maxScore > 60) {
      res.status(400).json({
        error: `Tổng điểm nhóm tiêu chí cố định không được vượt quá 60 điểm (hiện tại: ${points.fixedMax}, thêm: ${maxScore}).`,
      });
      return;
    }
    if (group.section_type === 'supplementary' && points.supplementaryConfiguredMax + maxScore > 40) {
      res.status(400).json({
        error: `Tổng điểm nhóm tiêu chí bổ sung không được vượt quá 40 điểm (hiện tại: ${points.supplementaryConfiguredMax}, thêm: ${maxScore}).`,
      });
      return;
    }
    if (points.fixedMax + points.supplementaryConfiguredMax + maxScore > 100) {
      res.status(400).json({ error: 'Tổng điểm tối đa toàn hệ thống không được vượt quá 100 điểm.' });
      return;
    }

    const ordRes = await db.query<{ max_ord: string }>(
      'SELECT COALESCE(MAX(sort_order), 0)::text AS max_ord FROM criteria_items WHERE version_id = $1',
      [versionId],
    );
    const nextOrder = Number(ordRes.rows[0]?.max_ord ?? 0) + 1;

    const inserted = await db.query(
      `INSERT INTO criteria_items
        (version_id, group_id, section_type, code, title, scoring_guide, evidence_requirement, target_output, tracking_product, item_type, max_score, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [versionId, groupId, group.section_type, code, title, scoringGuide, evidenceReq, targetOutput, trackingProduct, itemType, maxScore, nextOrder],
    );

    // Sync group max_score to sum of its items
    await db.query(
      `UPDATE criteria_groups
       SET max_score = COALESCE((SELECT SUM(max_score) FROM criteria_items WHERE group_id = $1), 0)
       WHERE id = $1`,
      [groupId],
    );

    if (group.section_type === 'supplementary' && modCheck.supplementaryPublished) {
      await recalculateAllVersionEvaluations(db, versionId);
    }

    const prefix = modCheck.passwordConfirmed
      ? `[Xác nhận mật khẩu • ${modCheck.activeEvals} hồ sơ] `
      : '';
    await writeAuditLog({
      user: req.user!,
      action: 'CREATE_CRITERION',
      entityType: 'criteria_item',
      entityId: String(inserted.rows[0].id),
      summary: `${prefix}Thêm tiêu chí ${code} (${maxScore} điểm): ${title}`,
      details: {
        versionId,
        sectionType: group.section_type,
        passwordConfirmed: modCheck.passwordConfirmed,
        activeEvaluations: modCheck.activeEvals,
        editReason: editReason || undefined,
        code,
        title,
        maxScore,
      },
    });

    res.status(201).json({ item: { ...inserted.rows[0], max_score: Number(inserted.rows[0].max_score) } });
  } catch (err) {
    console.error('Create item error:', err);
    res.status(500).json({ error: 'Không thể thêm tiêu chí mới.' });
  }
});

// Update criterion item (Admin only)
scorecardRouter.patch('/:id/items/:itemId', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const itemId = Number(req.params.itemId);
    const db = await getDb();
    const existingRes = await db.query<{
      id: number;
      group_id: number;
      section_type: 'fixed' | 'supplementary';
      code: string;
      title: string;
      scoring_guide: string;
      evidence_requirement: string;
      target_output: string;
      tracking_product: string;
      item_type: string;
      max_score: string;
    }>('SELECT * FROM criteria_items WHERE id = $1 AND version_id = $2', [itemId, versionId]);
    const existing = existingRes.rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy tiêu chí.' });
      return;
    }

    const confirmPassword = String(req.body?.confirm_password ?? '');
    const editReason = String(req.body?.edit_reason ?? '').trim();
    const modCheck = await checkCanModifySection(versionId, existing.section_type, req.user!.id, confirmPassword);
    if (!modCheck.ok) {
      res.status(modCheck.status).json({ error: modCheck.error, requiresPassword: modCheck.requiresPassword });
      return;
    }

    const code = String(req.body?.code ?? existing.code).trim();
    const title = String(req.body?.title ?? existing.title).trim();
    const scoringGuide = String(req.body?.scoring_guide ?? existing.scoring_guide).trim();
    const evidenceReq = String(req.body?.evidence_requirement ?? existing.evidence_requirement).trim();
    const targetOutput = String(req.body?.target_output ?? existing.target_output ?? '').trim();
    const trackingProduct = String(req.body?.tracking_product ?? existing.tracking_product ?? '').trim();
    const itemType = ['normal', 'deduction', 'disqualifying'].includes(String(req.body?.item_type))
      ? String(req.body.item_type)
      : existing.item_type || 'normal';
    const newMax = itemType === 'normal'
      ? (req.body?.max_score !== undefined ? Number(req.body.max_score) : Number(existing.max_score))
      : 0;
    const oldMax = Number(existing.max_score);

    if (!code || !title || Number.isNaN(newMax) || (itemType === 'normal' && newMax <= 0)) {
      res.status(400).json({ error: 'Thông tin tiêu chí không hợp lệ.' });
      return;
    }

    const points = await getVersionPointSummary(db, versionId);
    const delta = newMax - oldMax;
    if (existing.section_type === 'fixed' && points.fixedMax + delta > 60) {
      res.status(400).json({ error: `Tổng điểm cố định không được vượt quá 60 điểm (sau điều chỉnh: ${points.fixedMax + delta}).` });
      return;
    }
    if (existing.section_type === 'supplementary' && points.supplementaryConfiguredMax + delta > 40) {
      res.status(400).json({ error: `Tổng điểm bổ sung không được vượt quá 40 điểm (sau điều chỉnh: ${points.supplementaryConfiguredMax + delta}).` });
      return;
    }

    const updated = await db.query(
      `UPDATE criteria_items
       SET code = $1, title = $2, scoring_guide = $3, evidence_requirement = $4, target_output = $5, tracking_product = $6, item_type = $7, max_score = $8
       WHERE id = $9 RETURNING *`,
      [code, title, scoringGuide, evidenceReq, targetOutput, trackingProduct, itemType, newMax, itemId],
    );

    await db.query(
      `UPDATE criteria_groups
       SET max_score = COALESCE((SELECT SUM(max_score) FROM criteria_items WHERE group_id = $1), 0)
       WHERE id = $1`,
      [existing.group_id],
    );

    if (existing.section_type === 'supplementary' && modCheck.supplementaryPublished) {
      await recalculateAllVersionEvaluations(db, versionId);
    }

    const prefix = modCheck.passwordConfirmed
      ? `[Xác nhận mật khẩu • ${modCheck.activeEvals} hồ sơ] `
      : '';
    await writeAuditLog({
      user: req.user!,
      action: 'UPDATE_CRITERION',
      entityType: 'criteria_item',
      entityId: itemId,
      summary: `${prefix}Cập nhật tiêu chí ${code} (${oldMax} → ${newMax} điểm): ${title}`,
      details: {
        versionId,
        sectionType: existing.section_type,
        passwordConfirmed: modCheck.passwordConfirmed,
        activeEvaluations: modCheck.activeEvals,
        editReason: editReason || undefined,
        before: { code: existing.code, title: existing.title, maxScore: oldMax },
        after: { code, title, maxScore: newMax },
      },
    });

    res.json({ item: { ...updated.rows[0], max_score: Number(updated.rows[0].max_score) } });
  } catch (err) {
    console.error('Update item error:', err);
    res.status(500).json({ error: 'Không thể cập nhật tiêu chí.' });
  }
});

// Delete criterion item (Admin only)
scorecardRouter.delete('/:id/items/:itemId', requireAuth, requireRoles('admin', 'reviewer'), async (req, res) => {
  try {
    const versionId = Number(req.params.id);
    const itemId = Number(req.params.itemId);
    const db = await getDb();
    const existingRes = await db.query<{
      group_id: number;
      section_type: 'fixed' | 'supplementary';
      code: string;
      title: string;
    }>('SELECT group_id, section_type, code, title FROM criteria_items WHERE id = $1 AND version_id = $2', [itemId, versionId]);
    const existing = existingRes.rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy tiêu chí.' });
      return;
    }

    const confirmPassword = String(req.body?.confirm_password ?? '');
    const editReason = String(req.body?.edit_reason ?? '').trim();
    const modCheck = await checkCanModifySection(versionId, existing.section_type, req.user!.id, confirmPassword);
    if (!modCheck.ok) {
      res.status(modCheck.status).json({ error: modCheck.error, requiresPassword: modCheck.requiresPassword });
      return;
    }

    await db.query('DELETE FROM criteria_items WHERE id = $1', [itemId]);
    await db.query(
      `UPDATE criteria_groups
       SET max_score = COALESCE((SELECT SUM(max_score) FROM criteria_items WHERE group_id = $1), 0)
       WHERE id = $1`,
      [existing.group_id],
    );

    if (existing.section_type === 'supplementary' && modCheck.supplementaryPublished) {
      await recalculateAllVersionEvaluations(db, versionId);
    }

    const prefix = modCheck.passwordConfirmed
      ? `[Xác nhận mật khẩu • ${modCheck.activeEvals} hồ sơ] `
      : '';
    await writeAuditLog({
      user: req.user!,
      action: 'DELETE_CRITERION',
      entityType: 'criteria_item',
      entityId: itemId,
      summary: `${prefix}Xóa tiêu chí ${existing.code}: ${existing.title}`,
      details: {
        versionId,
        sectionType: existing.section_type,
        passwordConfirmed: modCheck.passwordConfirmed,
        activeEvaluations: modCheck.activeEvals,
        editReason: editReason || undefined,
        code: existing.code,
        title: existing.title,
      },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Delete item error:', err);
    res.status(500).json({ error: 'Không thể xóa tiêu chí.' });
  }
});
