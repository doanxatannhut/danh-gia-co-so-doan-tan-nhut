import type { DbClient } from './client.js';
import { hashPassword } from '../auth.js';
import { seedSchoolTeacher2026Scorecard } from './seedSchoolScorecard.js';

const MOCK_USERNAMES = [
  'thamdinh',
  'cd_ap1',
  'cd_ap2',
  'cd_ap3',
  'cd_ap4',
  'cd_thcs',
  'cd_th',
  'cd_cq',
  'cd_caqs',
];

const MOCK_UNIT_CODES = [
  'CD-AP1',
  'CD-AP2',
  'CD-AP3',
  'CD-AP4',
  'CD-THCS',
  'CD-TH',
  'CD-CQ',
  'CD-CAQS',
];

interface OfficialUnitSeed {
  code: string;
  name: string;
  unit_type: 'dia_ban_dan_cu' | 'truong_hoc' | 'co_quan';
  salaried_count: number;
  unsalaried_count: number;
}

const OFFICIAL_UNITS: OfficialUnitSeed[] = [
  // I. ĐOÀN CƠ SỞ (1–5)
  { code: 'CD-BVBC', name: 'Đoàn Bệnh viện Đa khoa Bình Chánh', unit_type: 'co_quan', salaried_count: 78, unsalaried_count: 0 },
  { code: 'D-BVNDTP', name: 'Đoàn Bệnh viện Nhi Đồng Thành phố', unit_type: 'co_quan', salaried_count: 270, unsalaried_count: 0 },
  { code: 'D-BVTMHH', name: 'Đoàn Bệnh viện Truyền máu Huyết học', unit_type: 'co_quan', salaried_count: 149, unsalaried_count: 0 },
  { code: 'DT-GDNN-GDTX', name: 'Đoàn Trung tâm Giáo dục nghề nghiệp - Giáo dục thường xuyên Bình Chánh', unit_type: 'truong_hoc', salaried_count: 0, unsalaried_count: 167 },
  { code: 'DT-THPT-TT', name: 'Đoàn Trường Trung học phổ thông Tân Túc', unit_type: 'truong_hoc', salaried_count: 0, unsalaried_count: 1001 },

  // II. CHI ĐOÀN KHỐI CƠ QUAN – DOANH NGHIỆP – LLVT – GIÁO VIÊN (6–16)
  { code: 'CD-KHAIHOAN', name: 'Chi đoàn Công ty Cổ phần Sản xuất Giày Khải Hoàn', unit_type: 'co_quan', salaried_count: 20, unsalaried_count: 0 },
  { code: 'CDGV-GDNN', name: 'Chi đoàn giáo viên Trung tâm Giáo dục nghề nghiệp - Giáo dục thường xuyên Bình Chánh', unit_type: 'truong_hoc', salaried_count: 21, unsalaried_count: 0 },
  { code: 'CDGV-THPT-TT', name: 'Chi đoàn giáo viên Trường Trung học phổ thông Tân Túc', unit_type: 'truong_hoc', salaried_count: 14, unsalaried_count: 0 },
  { code: 'CD-VHXH', name: 'Chi đoàn Phòng Văn hóa - Xã hội xã Tân Nhựt', unit_type: 'co_quan', salaried_count: 5, unsalaried_count: 0 },
  { code: 'D-MTTQ', name: 'Chi đoàn Cơ quan Ủy ban Mặt trận Tổ quốc Việt Nam xã Tân Nhựt', unit_type: 'co_quan', salaried_count: 4, unsalaried_count: 0 },
  { code: 'CD-BQLDA', name: 'Chi đoàn Ban Quản lý dự án đầu tư xây dựng xã Tân Nhựt', unit_type: 'co_quan', salaried_count: 7, unsalaried_count: 0 },
  { code: 'CD-VPDKDD', name: 'Chi đoàn Chi nhánh Văn phòng đăng ký đất đai khu vực Bình Chánh', unit_type: 'co_quan', salaried_count: 17, unsalaried_count: 0 },
  { code: 'CD-TYT', name: 'Chi đoàn Trạm Y tế xã Tân Nhựt', unit_type: 'co_quan', salaried_count: 7, unsalaried_count: 0 },
  { code: 'CD-CAX', name: 'Chi đoàn Công an xã Tân Nhựt', unit_type: 'co_quan', salaried_count: 25, unsalaried_count: 0 },
  { code: 'CD-QSX', name: 'Chi đoàn Quân sự xã Tân Nhựt', unit_type: 'co_quan', salaried_count: 47, unsalaried_count: 0 },
  { code: 'CD-BDTT', name: 'Chi đoàn Bưu điện Trung tâm Bình Chánh', unit_type: 'co_quan', salaried_count: 8, unsalaried_count: 0 },

  // 26 CHI ĐOÀN ẤP — KHỐI ĐỊA BÀN DÂN CƯ (17–42)
  { code: 'CD-AP01', name: 'Chi đoàn Ấp 1', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 12 },
  { code: 'CD-AP02', name: 'Chi đoàn Ấp 2', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 6 },
  { code: 'CD-AP03', name: 'Chi đoàn Ấp 3', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 8 },
  { code: 'CD-AP04', name: 'Chi đoàn Ấp 4', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 7 },
  { code: 'CD-AP05', name: 'Chi đoàn Ấp 5', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 6 },
  { code: 'CD-AP06', name: 'Chi đoàn Ấp 6', unit_type: 'dia_ban_dan_cu', salaried_count: 2, unsalaried_count: 8 },
  { code: 'CD-AP07', name: 'Chi đoàn Ấp 7', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 5 },
  { code: 'CD-AP08', name: 'Chi đoàn Ấp 8', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 7 },
  { code: 'CD-AP09', name: 'Chi đoàn Ấp 9', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 6 },
  { code: 'CD-AP10', name: 'Chi đoàn Ấp 10', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 8 },
  { code: 'CD-AP11', name: 'Chi đoàn Ấp 11', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 5 },
  { code: 'CD-AP12', name: 'Chi đoàn Ấp 12', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 6 },
  { code: 'CD-AP13', name: 'Chi đoàn Ấp 13', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 7 },
  { code: 'CD-AP14', name: 'Chi đoàn Ấp 14', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 5 },
  { code: 'CD-AP15', name: 'Chi đoàn Ấp 15', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 9 },
  { code: 'CD-AP16', name: 'Chi đoàn Ấp 16', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 6 },
  { code: 'CD-AP17', name: 'Chi đoàn Ấp 17', unit_type: 'dia_ban_dan_cu', salaried_count: 2, unsalaried_count: 6 },
  { code: 'CD-AP18', name: 'Chi đoàn Ấp 18', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 14 },
  { code: 'CD-AP19', name: 'Chi đoàn Ấp 19', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 13 },
  { code: 'CD-AP20', name: 'Chi đoàn Ấp 20', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 14 },
  { code: 'CD-AP21', name: 'Chi đoàn Ấp 21', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 9 },
  { code: 'CD-AP22', name: 'Chi đoàn Ấp 22', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 10 },
  { code: 'CD-AP23', name: 'Chi đoàn Ấp 23', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 6 },
  { code: 'CD-AP24', name: 'Chi đoàn Ấp 24', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 5 },
  { code: 'CD-AP25', name: 'Chi đoàn Ấp 25', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 7 },
  { code: 'CD-AP26', name: 'Chi đoàn Ấp 26', unit_type: 'dia_ban_dan_cu', salaried_count: 1, unsalaried_count: 14 },

  // 17 CHI ĐOÀN TRƯỜNG HỌC (43–59)
  { code: 'CD-MN-HAD', name: 'Chi đoàn Trường Mầm non Hoa Anh Đào', unit_type: 'truong_hoc', salaried_count: 15, unsalaried_count: 0 },
  { code: 'CD-MN-BB', name: 'Chi đoàn Trường Mầm non BaBy', unit_type: 'truong_hoc', salaried_count: 14, unsalaried_count: 0 },
  { code: 'CD-MN-HA', name: 'Chi đoàn Trường Mầm non Hoàng Anh', unit_type: 'truong_hoc', salaried_count: 7, unsalaried_count: 0 },
  { code: 'CD-TH-TN', name: 'Chi đoàn Trường Tiểu học Tân Nhựt', unit_type: 'truong_hoc', salaried_count: 15, unsalaried_count: 0 },
  { code: 'CD-TH-TK', name: 'Chi đoàn Trường Tiểu học Tân Kiên', unit_type: 'truong_hoc', salaried_count: 19, unsalaried_count: 0 },
  { code: 'CD-TH-LTV', name: 'Chi đoàn Trường Tiểu học Lương Thế Vinh', unit_type: 'truong_hoc', salaried_count: 27, unsalaried_count: 0 },
  { code: 'CD-TH-TT', name: 'Chi đoàn Trường Tiểu học Tân Túc', unit_type: 'truong_hoc', salaried_count: 14, unsalaried_count: 1 },
  { code: 'CD-THCS-TN', name: 'Chi đoàn Trường THCS Tân Nhựt', unit_type: 'truong_hoc', salaried_count: 27, unsalaried_count: 0 },
  { code: 'CD-THCS-TK', name: 'Chi đoàn Trường THCS Tân Kiên', unit_type: 'truong_hoc', salaried_count: 22, unsalaried_count: 0 },
  { code: 'CD-THCS-TT', name: 'Chi đoàn Trường THCS Tân Túc', unit_type: 'truong_hoc', salaried_count: 9, unsalaried_count: 0 },
  { code: 'CD-MN-MT', name: 'Chi đoàn Trường Mầm non Minh Thư', unit_type: 'truong_hoc', salaried_count: 6, unsalaried_count: 0 },
  { code: 'CD-MN-HHD', name: 'Chi đoàn Trường Mầm non Hoa Hướng Dương', unit_type: 'truong_hoc', salaried_count: 4, unsalaried_count: 0 },
  { code: 'CD-MN-HQ', name: 'Chi đoàn Trường Mầm non Hoa Quỳnh', unit_type: 'truong_hoc', salaried_count: 14, unsalaried_count: 1 },
  { code: 'CD-MG-TNAU', name: 'Chi đoàn Lớp Mẫu giáo Thỏ Nâu', unit_type: 'truong_hoc', salaried_count: 6, unsalaried_count: 0 },
  { code: 'CD-MG-VQST', name: 'Chi đoàn Lớp Mầm non Vương Quốc Sáng Tạo', unit_type: 'truong_hoc', salaried_count: 5, unsalaried_count: 1 },
  { code: 'CD-MG-TK', name: 'Chi đoàn Lớp Mẫu giáo Tân Kiên', unit_type: 'truong_hoc', salaried_count: 5, unsalaried_count: 0 },
  { code: 'CD-MG-NS', name: 'Chi đoàn Lớp Mẫu giáo Ngôi Sao', unit_type: 'truong_hoc', salaried_count: 4, unsalaried_count: 0 },

  // 3 CHI ĐOÀN DOANH NGHIỆP & KHU LƯU TRÚ (60–62)
  { code: 'CD-HAUMING', name: 'Chi đoàn Công ty TNHH Thương mại Hau Ming', unit_type: 'co_quan', salaried_count: 6, unsalaried_count: 0 },
  { code: 'CD-HOAPHAT', name: 'Chi đoàn Công ty TNHH Đo đạc - Thiết kế - Xây dựng Hòa Phát', unit_type: 'co_quan', salaried_count: 3, unsalaried_count: 0 },
  { code: 'CD-KLTCN', name: 'Chi đoàn Khu lưu trú Công nhân Lê Minh Xuân', unit_type: 'dia_ban_dan_cu', salaried_count: 0, unsalaried_count: 3 },
];

export async function seedIfEmpty(db: DbClient): Promise<void> {
  // 1. Clean up any previously seeded mock data & sample scorecards
  await db.query(`DELETE FROM units WHERE code = ANY($1::text[])`, [MOCK_UNIT_CODES]);
  await db.query(`DELETE FROM users WHERE username = ANY($1::text[])`, [MOCK_USERNAMES]);
  await db.query(`DELETE FROM scorecard_versions WHERE code IN ('BD-2025-V1', 'BD-2026-V1', 'BD-2026-V1-313') OR title = 'Mô phỏng Bảng điểm 2026'`);
  await db.query(`DELETE FROM audit_logs WHERE entity_id IN ('CD-AP1', 'CD-AP3') OR actor_name = 'Trần Thị Bích Thảo'`);

  // 2. Ensure default Admin account exists (ONLY account created by default)
  const existingAdmin = await db.query<{ id: number }>(
    `SELECT id FROM users WHERE role = 'admin' LIMIT 1`,
  );

  if (existingAdmin.rows.length === 0) {
    const adminPass = hashPassword(process.env.ADMIN_INITIAL_PASSWORD || 'admin123');
    await db.query(
      `INSERT INTO users (username, password_hash, full_name, role, unit_id, title)
       VALUES ('admin', $1, 'Quản trị viên Đoàn xã Tân Nhựt', 'admin', NULL, 'Quản trị viên hệ thống')`,
      [adminPass],
    );
  }

  // 3. Seed all 62 official Cơ sở Đoàn trực thuộc Đoàn xã Tân Nhựt với số lượng đoàn viên Có lương & Không lương
  const defaultUnitPassHash = hashPassword(process.env.DEFAULT_UNIT_PASSWORD || 'Bcda@1234');
  for (const u of OFFICIAL_UNITS) {
    const total = u.salaried_count + u.unsalaried_count;
    await db.query(
      `INSERT INTO units (code, name, unit_type, secretary_name, phone, member_count, salaried_count, unsalaried_count, active)
       VALUES ($1, $2, $3, '', '', $4, $5, $6, TRUE)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name,
             unit_type = EXCLUDED.unit_type,
             salaried_count = CASE WHEN units.salaried_count = 0 AND units.unsalaried_count = 0 THEN EXCLUDED.salaried_count ELSE units.salaried_count END,
             unsalaried_count = CASE WHEN units.salaried_count = 0 AND units.unsalaried_count = 0 THEN EXCLUDED.unsalaried_count ELSE units.unsalaried_count END,
             member_count = CASE WHEN units.salaried_count = 0 AND units.unsalaried_count = 0 THEN EXCLUDED.member_count ELSE (units.salaried_count + units.unsalaried_count) END`,
      [u.code, u.name, u.unit_type, total, u.salaried_count, u.unsalaried_count],
    );
  }

  // Ensure every active Cơ sở Đoàn has a direct login account (username = lower(code), password = Bcda@1234)
  // and 1 lightweight representative member slot for FK compatibility
  const allUnits = await db.query<{ id: number; code: string; name: string }>(
    `SELECT id, code, name FROM units WHERE active = TRUE ORDER BY id ASC`,
  );
  for (const unit of allUnits.rows) {
    await db.query(
      `INSERT INTO users (username, password_hash, full_name, role, unit_id, title, active)
       VALUES ($1, $2, $3, 'unit', $4, 'Tài khoản Cơ sở Đoàn', TRUE)
       ON CONFLICT (username) DO NOTHING`,
      [unit.code.toLowerCase(), defaultUnitPassHash, unit.name, unit.id],
    );

    const mCntRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM youth_members WHERE unit_id = $1 AND active = TRUE`,
      [unit.id],
    );
    if (Number(mCntRes.rows[0]?.cnt ?? 0) === 0) {
      await db.query(
        `INSERT INTO youth_members (unit_id, member_code, full_name, dob, phone, join_date, position, fee_exempt, active)
         VALUES ($1, $2, $3, '', '', '', 'Đại diện Chi đoàn', FALSE, TRUE)`,
        [unit.id, `DV-${unit.code}-01`, `Đoàn viên ${unit.name}`],
      );
    }
  }

  // 4. Seed official 2026-2027 School Teacher Youth Union Scorecard (100 pts, 8 sections I–VIII)
  await seedSchoolTeacher2026Scorecard(db);
}
