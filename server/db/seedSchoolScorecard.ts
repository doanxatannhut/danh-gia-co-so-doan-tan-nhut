import type { DbClient } from './client.js';

interface SeedItem {
  code: string;
  title: string;
  max_score: number;
  target_output: string;
  tracking_product: string;
  item_type?: 'normal' | 'deduction' | 'disqualifying';
}

interface SeedGroup {
  section_type: 'fixed' | 'supplementary';
  code: string;
  title: string;
  description: string;
  max_score: number;
  items: SeedItem[];
}

const SCHOOL_TEACHER_2026_GROUPS: SeedGroup[] = [
  {
    section_type: 'fixed',
    code: 'I',
    title: 'BỘ TIÊU CHÍ (Phụ lục 1)',
    description: 'Thang điểm chuẩn: 20 điểm',
    max_score: 20,
    items: [
      {
        code: 'I.1',
        title: 'Giáo dục chính trị, pháp luật',
        max_score: 1,
        target_output: '100% cán bộ Đoàn, đoàn viên kiểm tra đạt yêu cầu; tuyên truyền ≥ 80% thanh niên',
        tracking_product: 'Hướng dẫn học tập, kiểm tra; tổng hợp kết quả',
      },
      {
        code: 'I.2',
        title: 'Truyền thống, văn hóa đọc',
        max_score: 2,
        target_output: 'Mỗi trường ≥ 02 hoạt động truyền thống/năm học',
        tracking_product: 'Chuyên đề 9/1, 26/3, di tích, văn hóa đọc',
      },
      {
        code: 'I.3',
        title: 'Trường học an toàn, chăm lo học sinh',
        max_score: 1,
        target_output: 'Mỗi trường ≥ 01 diễn đàn tình bạn đẹp hoặc Sẵn sàng tuổi 18',
        tracking_product: 'Tư vấn tâm lý, sức khỏe, phòng chống bạo lực',
      },
      {
        code: 'I.4',
        title: 'Học tập, hướng nghiệp, ngoại ngữ',
        max_score: 1,
        target_output: 'Mỗi trường ≥ 01 hoạt động nâng cao hiệu quả học tập',
        tracking_product: 'CLB học tập, hướng nghiệp, kỹ năng số',
      },
      {
        code: 'I.5',
        title: 'Văn hóa, văn nghệ, thể thao',
        max_score: 2,
        target_output: 'Mỗi trường ≥ 02 hoạt động/năm học',
        tracking_product: 'Hội thao, ngày hội văn nghệ, rèn luyện thể chất',
      },
      {
        code: 'I.6',
        title: 'Tình nguyện, công trình thanh niên',
        max_score: 1,
        target_output: 'Mỗi đoàn viên, thanh niên ≥ 03 hoạt động tình nguyện; mỗi trường 01 dự án theo định hướng',
        tracking_product: 'Xuân tình nguyện, Hoa Phượng Đỏ, dự án có đầu ra',
      },
      {
        code: 'I.7',
        title: 'Không gian xanh, công trình chi đoàn',
        max_score: 2,
        target_output: 'Mỗi người chăm sóc 01 cây/góc xanh; mỗi chi đoàn ≥ 01 công trình',
        tracking_product: 'Giao chăm sóc, kiểm tra công trình',
      },
      {
        code: 'I.8',
        title: 'Danh hiệu, nhân rộng điển hình',
        max_score: 1,
        target_output: 'Hồ sơ đạt tiêu chuẩn theo thông báo chuyên đề; không ấn định số hồ sơ',
        tracking_product: 'Nhà giáo trẻ tiêu biểu',
      },
      {
        code: 'I.9',
        title: 'Chuyển đổi số, quản lý đoàn viên',
        max_score: 2,
        target_output: '100% quản lý theo yêu cầu hệ thống; 100% đoàn viên mới học, kiểm tra lý luận chính trị',
        tracking_product: 'Sổ/thẻ điện tử, dữ liệu, ứng dụng Thanh niên Việt Nam',
      },
      {
        code: 'I.10',
        title: 'Phát triển Đoàn, Đảng',
        max_score: 3,
        target_output: 'Phấn đấu ≥ 60% đoàn viên xuất sắc; tỷ lệ đoàn viên/học sinh 80%; ĐV ưu tú theo chỉ tiêu cấp ủy',
        tracking_product: 'Theo dõi kết nạp, rèn luyện, giới thiệu Đoàn viên ưu tú',
      },
      {
        code: 'I.11',
        title: 'Sinh hoạt chi đoàn',
        max_score: 3,
        target_output: 'Mỗi chi đoàn ≥ 01 sinh hoạt chủ điểm/học kỳ',
        tracking_product: 'Đảm bảo mỗi tháng 01 lần. Không sinh hoạt 01 tháng trừ 0,25 điểm.',
      },
      {
        code: 'I.12',
        title: 'Sự chỉ đạo của cấp ủy đơn vị',
        max_score: 1,
        target_output: 'Giao ban và phối hợp cấp ủy, Ban Giám hiệu ít nhất 01 lần/học kỳ',
        tracking_product: 'Kế hoạch tổ chức, hình ảnh và bài viết',
      },
    ],
  },
  {
    section_type: 'fixed',
    code: 'II',
    title: 'BỘ TIÊU CHÍ (Phụ lục 2)',
    description: 'Thang điểm chuẩn: 30 điểm',
    max_score: 30,
    items: [
      {
        code: 'II.1',
        title: 'Giáo dục truyền thống',
        max_score: 2,
        target_output: '02 hoạt động/trường',
        tracking_product: 'Chương trình 07, thông báo gốc',
      },
      {
        code: 'II.2',
        title: 'Diễn đàn tình bạn đẹp / Sẵn sàng tuổi 18',
        max_score: 1,
        target_output: '01 diễn đàn hoặc chương trình/trường',
        tracking_product: 'Chỉ tiêu định lượng',
      },
      {
        code: 'II.3',
        title: 'Hoạt động nâng cao hiệu quả học tập',
        max_score: 1,
        target_output: '01 hoạt động/trường',
        tracking_product: 'Chỉ tiêu định lượng',
      },
      {
        code: 'II.4',
        title: 'Thể thao hoặc văn hóa, văn nghệ',
        max_score: 2,
        target_output: '02 hoạt động/trường',
        tracking_product: 'Chỉ tiêu định lượng',
      },
      {
        code: 'II.5',
        title: 'Dự án tình nguyện theo định hướng',
        max_score: 1,
        target_output: '01 dự án/trường',
        tracking_product: 'Theo phụ lục triển khai trong bản gốc',
      },
      {
        code: 'II.6',
        title: 'Sinh hoạt chủ điểm chi đoàn',
        max_score: 2,
        target_output: '01 buổi/chi đoàn/học kỳ = 02 buổi/năm học',
        tracking_product: 'Có Kế hoạch, hình ảnh và bài đăng',
      },
      {
        code: 'II.7',
        title: 'Công trình thanh niên chi đoàn',
        max_score: 5,
        target_output: '01 công trình/chi đoàn',
        tracking_product: '- Có đăng ký: +1 điểm;\n- Kế hoạch triển khai: +1 điểm;\n- Báo cáo kết quả thực hiện: +2 điểm;\n- Hình ảnh và bài đăng facebook: +1 điểm.',
      },
      {
        code: 'II.8',
        title: 'Tình nguyện của đoàn viên, thanh niên',
        max_score: 1,
        target_output: '03 lần/người/năm học',
        tracking_product: 'Theo cá nhân, không quy thành 03 sự kiện/trường',
      },
      {
        code: 'II.9',
        title: 'Cây xanh hoặc góc xanh',
        max_score: 2,
        target_output: '01 cây hoặc 01 góc xanh/người',
        tracking_product: 'Theo dõi chăm sóc thực chất, tránh đếm trùng góc xanh',
      },
      {
        code: 'II.10',
        title: 'Kiểm tra nghị quyết đối với cán bộ Đoàn, đoàn viên',
        max_score: 2,
        target_output: '100% đạt yêu cầu',
        tracking_product: 'Theo dõi trên ứng dụng',
      },
      {
        code: 'II.11',
        title: 'Tuyên truyền chính sách, nghị quyết',
        max_score: 1,
        target_output: 'Ít nhất 80% thanh niên',
        tracking_product: 'Số người duy nhất được tuyên truyền',
      },
      {
        code: 'II.12',
        title: 'Đoàn viên xếp loại xuất sắc',
        max_score: 1,
        target_output: 'Phấn đấu 60% đoàn viên',
        tracking_product: 'Chỉ tiêu phấn đấu',
      },
      {
        code: 'II.13',
        title: 'Tỷ lệ đoàn viên trên học sinh',
        max_score: 2,
        target_output: 'Phấn đấu đạt 80%',
        tracking_product: 'Phân biệt tỷ lệ với chỉ tiêu kết nạp mới',
      },
      {
        code: 'II.14',
        title: 'Đoàn viên mới học, kiểm tra lý luận chính trị',
        max_score: 3,
        target_output: '100% đoàn viên mới',
        tracking_product: 'Theo dõi trên ứng dụng',
      },
      {
        code: 'II.15',
        title: 'Giới thiệu đoàn viên ưu tú cho Đảng',
        max_score: 2,
        target_output: 'Theo chỉ tiêu cấp ủy giao',
        tracking_product: 'Kết nạp đảng + 1 điểm/người',
      },
      {
        code: 'II.16',
        title: 'Danh hiệu, học bổng, hỗ trợ học sinh',
        max_score: 2,
        target_output: 'Theo điều kiện và thông báo chuyên đề',
        tracking_product: 'Có danh sách minh chứng, ký tên đóng dấu của nhà trường',
      },
    ],
  },
  {
    section_type: 'supplementary',
    code: 'III',
    title: 'HOẠT ĐỘNG CẤP XÃ',
    description: 'Thang điểm chuẩn: 30 điểm',
    max_score: 30,
    items: [
      {
        code: 'III.1',
        title: '100% Đoàn viên đăng ký thực hiện Chương trình Rèn luyện Đoàn viên, phân loại Đoàn viên đảm bảo tiến độ và yêu cầu trên Phần mềm Quản lý đoàn viên',
        max_score: 5,
        target_output: 'Số lượng đoàn viên hoàn thành/tổng số đoàn viên đăng ký (trên Phần mềm Quản lý đoàn viên)',
        tracking_product: '',
      },
      {
        code: 'III.2',
        title: 'Thực hiện đúng quy trình bình chọn Đoàn viên ưu tú và gửi hồ sơ đúng tiến độ',
        max_score: 2,
        target_output: 'Có thực hiện trên Phần mềm quản lý đoàn viên',
        tracking_product: '',
      },
      {
        code: 'III.3',
        title: 'Đảm bảo tham gia các cuộc họp giao ban đúng thành phần, số lượng theo quy định. Vắng họp không có lý do -1đ/buổi vắng. Vắng họp có lý do -0,5đ/buổi vắng',
        max_score: 3,
        target_output: 'Theo kết quả điểm danh của cấp xã.',
        tracking_product: '',
      },
      {
        code: 'III.4',
        title: 'Hoạt động theo chỉ đạo của cấp xã',
        max_score: 20,
        target_output: '',
        tracking_product: '',
      },
    ],
  },
  {
    section_type: 'fixed',
    code: 'IV',
    title: 'ĐIỂM SÁNG TẠO (tối đa 10đ)',
    description: 'Thang điểm chuẩn: 10 điểm',
    max_score: 10,
    items: [
      {
        code: 'IV.1',
        title: 'Mô hình: 05 điểm/mô hình được công nhận',
        max_score: 5,
        target_output: 'Liệt kê tên các mô hình đề xuất công nhận (đính kèm báo cáo Mô hình)',
        tracking_product: '',
      },
      {
        code: 'IV.2',
        title: 'Giải pháp: 2,5 điểm/giải pháp được công nhận',
        max_score: 5,
        target_output: 'Liệt kê tên các giải pháp đề xuất công nhận (đính kèm báo cáo Giải pháp)',
        tracking_product: '',
      },
    ],
  },
  {
    section_type: 'supplementary',
    code: 'V',
    title: 'HOẠT ĐỘNG CỤM THI ĐUA (theo chỉ đạo của Ban Thường vụ Đoàn xã)',
    description: 'Thang điểm chuẩn: 5 điểm',
    max_score: 5,
    items: [
      {
        code: 'V.1',
        title: 'Hoạt động Cụm thi đua (theo chỉ đạo của Ban Thường vụ Đoàn xã)',
        max_score: 5,
        target_output: 'Điểm do Cụm chấm và đề xuất (Phải đảm bảo các tiêu chí: có xây dựng văn bản hoạt động cụm và phân công thực hiện, báo cáo hoạt động cụm)',
        tracking_product: '',
      },
    ],
  },
  {
    section_type: 'supplementary',
    code: 'VI',
    title: 'ĐIỂM THƯỞNG (do Thường trực Đoàn xã đề xuất)',
    description: 'Thang điểm chuẩn: 5 điểm',
    max_score: 5,
    items: [
      {
        code: 'VI.1',
        title: 'Đơn vị được chọn thực hiện điểm hoạt động cấp xã (01 điểm/hoạt động)',
        max_score: 2,
        target_output: 'Minh chứng văn bản của Đoàn xã',
        tracking_product: '',
      },
      {
        code: 'VI.2',
        title: 'Tham gia đạt giải cao trong Hội thi của Thành Đoàn (Nhất, Nhì, Ba), Trung ương Đoàn (Nhất, Nhì, Ba, Khuyến khích) tổ chức hoặc phối hợp tổ chức',
        max_score: 3,
        target_output: 'Liệt kê giải cao nhất - Thí sinh/tập thể đạt giải - Hội thi: + 01đ/giải (chỉ tính giải cao nhất ở 01 Hội thi)',
        tracking_product: '',
      },
    ],
  },
  {
    section_type: 'supplementary',
    code: 'VII',
    title: 'ĐIỂM TRỪ: Trừ trực tiếp vào các nội dung hoạt động theo chỉ đạo của Ban Thường vụ Đoàn xã',
    description: 'Nhập số âm (VD: -1, -2) để trừ trực tiếp vào tổng điểm',
    max_score: 0,
    items: [
      {
        code: 'VII.1',
        title: 'Điểm trừ trực tiếp theo chỉ đạo của Ban Thường vụ Đoàn xã',
        max_score: 0,
        target_output: 'Trừ trực tiếp vào các nội dung hoạt động theo chỉ đạo của Ban Thường vụ Đoàn xã',
        tracking_product: 'Nhập 0 nếu không bị trừ điểm; nhập số âm (VD: -1, -2) nếu có điểm trừ',
        item_type: 'deduction',
      },
    ],
  },
  {
    section_type: 'supplementary',
    code: 'VIII',
    title: 'ĐIỂM LIỆT: Hạ bậc thi đua',
    description: 'Đánh dấu nếu đơn vị vi phạm một trong các tiêu chí điểm liệt dưới đây',
    max_score: 0,
    items: [
      {
        code: 'VIII.1',
        title: 'Chưa đóng đủ Đoàn phí trong năm học 2026 - 2027 hoặc còn nợ Đoàn phí của thời gian trước đó.',
        max_score: 0,
        target_output: 'Hạ bậc thi đua nếu vi phạm',
        tracking_product: 'Kiểm tra sổ thu, nộp Đoàn phí',
        item_type: 'disqualifying',
      },
      {
        code: 'VIII.2',
        title: 'Không đảm bảo các nội dung thực hiện theo Thông báo số 104-TB/ĐTN ngày 17/11/2026 về việc triển khai thực hiện các nhiệm vụ, chỉ tiêu trọng tâm công tác Đoàn và phong trào thanh niên khu vực trường học năm học 2026 - 2027',
        max_score: 0,
        target_output: 'Hạ bậc thi đua nếu vi phạm',
        tracking_product: 'Đối chiếu Thông báo số 104-TB/ĐTN ngày 17/11/2026',
        item_type: 'disqualifying',
      },
      {
        code: 'VIII.3',
        title: 'Tập thể cơ sở Đoàn vi phạm kỷ luật, ảnh hưởng đến uy tín của Đoàn hoặc nội bộ đơn vị mất đoàn kết nghiêm trọng.',
        max_score: 0,
        target_output: 'Hạ bậc thi đua nếu vi phạm',
        tracking_product: 'Kết luận của cấp ủy / Ban Thường vụ Đoàn xã',
        item_type: 'disqualifying',
      },
      {
        code: 'VIII.4',
        title: 'Không xây dựng chương trình công tác Đoàn và phong trào thanh thiếu nhi năm học 2026 - 2027 của Chi đoàn và không thực hiện hồ sơ kiểm tra công tác Đoàn và phong trào thanh thiếu nhi năm học 2026 - 2027.',
        max_score: 0,
        target_output: 'Hạ bậc thi đua nếu vi phạm',
        tracking_product: 'Chương trình công tác năm học & Hồ sơ kiểm tra',
        item_type: 'disqualifying',
      },
      {
        code: 'VIII.5',
        title: 'Không triển khai chương trình Rèn luyện Đoàn viên trên Phần mềm Quản lý đoàn viên.',
        max_score: 0,
        target_output: 'Hạ bậc thi đua nếu vi phạm',
        tracking_product: 'Dữ liệu Phần mềm Quản lý đoàn viên',
        item_type: 'disqualifying',
      },
      {
        code: 'VIII.6',
        title: 'Không đảm bảo đầy đủ dữ liệu của 100% đoàn viên của Chi đoàn trên Phần mềm Quản lý đoàn viên (thông tin cá nhân; cấp thẻ đoàn viên; nhận xét, đánh giá đoàn viên trên phần mềm).',
        max_score: 0,
        target_output: 'Hạ bậc thi đua nếu vi phạm',
        tracking_product: 'Dữ liệu 100% đoàn viên trên Phần mềm Quản lý đoàn viên',
        item_type: 'disqualifying',
      },
    ],
  },
];

export async function seedSchoolTeacher2026Scorecard(db: DbClient): Promise<void> {
  const code = 'BD-TH-GV-2026-2027';
  const existing = await db.query<{ id: number }>(
    'SELECT id FROM scorecard_versions WHERE code = $1',
    [code],
  );
  if (existing.rows.length > 0) {
    await db.query(`UPDATE scorecard_versions SET unit_type = 'truong_hoc' WHERE code = $1 AND unit_type = 'all'`, [code]);
    return;
  }

  const adminRes = await db.query<{ id: number }>(
    `SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`,
  );
  const adminId = adminRes.rows[0]?.id ?? null;

  const verRes = await db.query<{ id: number }>(
    `INSERT INTO scorecard_versions
      (code, title, year, period, version_number, status, unit_type, fixed_max_cap, supplementary_max_cap, supplementary_published, supplementary_published_at, published_at, created_by)
     VALUES
      ($1, $2, 2026, $3, 1, 'published', 'truong_hoc', 60, 40, TRUE, NOW(), NOW(), $4)
     RETURNING id`,
    [
      code,
      'Thang điểm thi đua Công tác Đoàn và phong trào thanh thiếu nhi khu vực trường học – Năm học 2026 - 2027 (Chi đoàn giáo viên)',
      'Năm học 2026 - 2027 (Chi đoàn giáo viên)',
      adminId,
    ],
  );
  const versionId = verRes.rows[0].id;

  let groupOrder = 1;
  let itemOrder = 1;
  for (const g of SCHOOL_TEACHER_2026_GROUPS) {
    const gRes = await db.query<{ id: number }>(
      `INSERT INTO criteria_groups (version_id, section_type, code, title, description, max_score, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [versionId, g.section_type, g.code, g.title, g.description, g.max_score, groupOrder++],
    );
    const groupId = gRes.rows[0].id;

    for (const it of g.items) {
      await db.query(
        `INSERT INTO criteria_items
          (version_id, group_id, section_type, code, title, scoring_guide, evidence_requirement, target_output, tracking_product, item_type, max_score, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          versionId,
          groupId,
          g.section_type,
          it.code,
          it.title,
          it.tracking_product,
          it.target_output,
          it.target_output,
          it.tracking_product,
          it.item_type ?? 'normal',
          it.max_score,
          itemOrder++,
        ],
      );
    }
  }
}
