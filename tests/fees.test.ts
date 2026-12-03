import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import type { Server } from 'node:http';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tannhut-fees-test-'));
const socketPath = path.join(tempDir, 'fees.sock');
process.env.PGLITE_DATA_DIR = path.join(tempDir, 'pgdata');

const { createApp } = await import('../server/index.js');
const { getDb } = await import('../server/db/client.js');
const { numberToVietnameseWords } = await import('../server/utils/vietnameseMoney.js');

let server: Server;

interface TestResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  json: <T = any>() => T;
}

function request(
  method: string,
  reqPath: string,
  options: { cookie?: string; body?: unknown } = {},
): Promise<TestResponse> {
  return new Promise((resolve, reject) => {
    const payload = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const headers: Record<string, string> = {};
    if (options.cookie) headers.Cookie = options.cookie;
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(payload));
    }

    const req = http.request({ socketPath, path: reqPath, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: buf,
          json: () => JSON.parse(buf.toString('utf8')),
        });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function loginAs(username: string, password: string): Promise<string> {
  const res = await request('POST', '/api/auth/login', { body: { username, password } });
  assert.equal(res.status, 200, `Login failed for ${username}`);
  return res.headers['set-cookie']![0].split(';')[0];
}

test.before(async () => {
  const app = await createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(socketPath, () => resolve());
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const db = await getDb();
  await db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('Vietnamese money-to-words converter produces accurate text for receipts', () => {
  assert.equal(numberToVietnameseWords(24000), 'Hai mươi tư nghìn đồng chẵn.');
  assert.equal(numberToVietnameseWords(1050000), 'Một triệu không trăm năm mươi nghìn đồng chẵn.');
  assert.equal(numberToVietnameseWords(0), 'Không đồng chẵn.');
});

test('Fee Management: Full operational lifecycle + strict 3-role RBAC (Admin, Cán bộ Đoàn xã, Chi đoàn)', async () => {
  const adminCookie = await loginAs('admin', 'admin123');

  // Create a Cán bộ Đoàn xã (reviewer) using existing admin user API
  const createReviewer = await request('POST', '/api/admin/users', {
    cookie: adminCookie,
    body: {
      username: 'canbo_doanphi',
      password: 'Password@123',
      full_name: 'Nguyễn Văn Cán Bộ',
      role: 'reviewer',
      title: 'Cán bộ Đoàn xã phụ trách Đoàn phí',
    },
  });
  assert.equal(createReviewer.status, 201);

  const reviewerCookie = await loginAs('canbo_doanphi', 'Password@123');
  const unit1Cookie = await loginAs('CD-AP01', 'Bcda@1234');

  // Fetch units to get IDs of CD-AP01 and CD-AP02
  const unitsRes = await request('GET', '/api/fees/units', { cookie: reviewerCookie });
  assert.equal(unitsRes.status, 200);
  const units = unitsRes.json().units as { id: number; code: string; name: string }[];
  const ap01 = units.find((u) => u.code === 'CD-AP01')!;
  const ap02 = units.find((u) => u.code === 'CD-AP02')!;
  assert.ok(ap01 && ap02);

  // 1. Cán bộ Đoàn xã creates a configurable fee period (2,000/month x 12 months = 24,000, remittance_rate = 33.33%)
  const periodRes = await request('POST', '/api/fees/periods', {
    cookie: reviewerCookie,
    body: {
      name: 'Đoàn phí năm 2026',
      start_date: '2026-01-01',
      end_date: '2026-12-31',
      months_count: 12,
      monthly_fee_amount: 2000,
      remittance_rate: 33.33,
      status: 'active',
    },
  });
  assert.equal(periodRes.status, 201);
  const periodId = periodRes.json().period.id as number;

  // 2. Add youth members across CD-AP01 (2 members) and CD-AP02 (1 member)
  const m1Res = await request('POST', '/api/fees/members', {
    cookie: reviewerCookie,
    body: { unit_id: ap01.id, full_name: 'Trần Văn A', position: 'Đoàn viên' },
  });
  assert.equal(m1Res.status, 201);
  const m1Id = m1Res.json().member.id as number;

  const m2Res = await request('POST', '/api/fees/members', {
    cookie: reviewerCookie,
    body: { unit_id: ap01.id, full_name: 'Lê Thị B', position: 'Phó Bí thư' },
  });
  assert.equal(m2Res.status, 201);
  const m2Id = m2Res.json().member.id as number;

  const m3Res = await request('POST', '/api/fees/members', {
    cookie: adminCookie,
    body: { unit_id: ap02.id, full_name: 'Phạm Văn C', position: 'Đoàn viên' },
  });
  assert.equal(m3Res.status, 201);

  // 3. Partial cumulative collections for m1 (10,000 + 14,000 = 24,000 confirmed) + pending tx for m2
  const c1 = await request('POST', '/api/fees/collections', {
    cookie: reviewerCookie,
    body: { period_id: periodId, member_id: m1Id, amount: 10000, collected_date: '2026-03-10', status: 'confirmed' },
  });
  assert.equal(c1.status, 201);
  const tx1Id = c1.json().transactions[0].id as number;

  const c2 = await request('POST', '/api/fees/collections', {
    cookie: reviewerCookie,
    body: { period_id: periodId, member_id: m1Id, amount: 14000, collected_date: '2026-06-15', status: 'confirmed' },
  });
  assert.equal(c2.status, 201);

  const cPending = await request('POST', '/api/fees/collections', {
    cookie: reviewerCookie,
    body: { period_id: periodId, member_id: m2Id, amount: 24000, collected_date: '2026-06-16', status: 'pending' },
  });
  assert.equal(cPending.status, 201);
  const pendingTxId = cPending.json().transactions[0].id as number;

  // Verify cumulative sum in ledger
  const ledgerRes = await request('GET', `/api/fees/collections?periodId=${periodId}&unitId=${ap01.id}`, {
    cookie: reviewerCookie,
  });
  assert.equal(ledgerRes.status, 200);
  const m1Row = ledgerRes.json().ledger.find((x: any) => x.member_id === m1Id);
  assert.equal(m1Row.due_amount, 24000);
  assert.equal(m1Row.paid_amount, 24000);
  assert.equal(m1Row.remaining_amount, 0);
  assert.equal(m1Row.status, 'paid');

  // 4. Official receipt rule: BLOCKED (409) for pending tx, ALLOWED (201) for confirmed tx
  const badRc = await request('POST', '/api/fees/receipts', {
    cookie: reviewerCookie,
    body: { source_type: 'collection', source_id: pendingTxId },
  });
  assert.equal(badRc.status, 409);

  const goodRc = await request('POST', '/api/fees/receipts', {
    cookie: reviewerCookie,
    body: { source_type: 'collection', source_id: tx1Id },
  });
  assert.equal(goodRc.status, 201);
  const receipt = goodRc.json().receipt;
  assert.ok(receipt.receipt_no.startsWith('PT-2026-'));
  assert.equal(receipt.amount_in_words, 'Mười nghìn đồng chẵn.');

  // Print receipt log + PDF export
  const printRes = await request('POST', `/api/fees/receipts/${receipt.id}/print`, { cookie: reviewerCookie });
  assert.equal(printRes.status, 200);
  assert.equal(printRes.json().print_count, 1);

  const pdfRcRes = await request('GET', `/api/fees/receipts/pdf?ids=${receipt.id}`, { cookie: reviewerCookie });
  assert.equal(pdfRcRes.status, 200);
  assert.ok(String(pdfRcRes.headers['content-type']).includes('application/pdf'));

  // 5. Remittance ratio check: CD-AP01 has 5 seeded + 2 added = 7 liable members => totalDue = 168,000 => remittanceDue (33.33%) = 55,994 (NOT 24,000!)
  const remPost = await request('POST', '/api/fees/remittances', {
    cookie: reviewerCookie,
    body: {
      period_id: periodId,
      unit_id: ap01.id,
      amount: 8000,
      remitted_date: '2026-06-20',
      payment_method: 'transfer',
      payer_name: 'Bí thư Ấp 1',
      status: 'confirmed',
    },
  });
  assert.equal(remPost.status, 201);
  assert.ok(remPost.json().receipt, 'Expected receipt to be auto-created on confirmed remittance');
  assert.ok(String(remPost.json().receipt.receipt_no).startsWith('PT-2026-'));
  assert.equal(remPost.json().remittance.receipt_no, remPost.json().receipt.receipt_no);

  const recRes = await request('GET', `/api/fees/reconciliation?periodId=${periodId}`, { cookie: reviewerCookie });
  assert.equal(recRes.status, 200);
  const ap01Rec = recRes.json().rows.find((r: any) => r.unit_id === ap01.id);
  assert.equal(ap01Rec.salaried_count, 1);
  assert.equal(ap01Rec.unsalaried_count, 12);
  assert.equal(ap01Rec.liable_members, 13);
  const expectedAp01Due = (1 * 5000 + 12 * 2000) * 12; // Mặc định: 5.000đ/tháng có lương, 2.000đ/tháng không lương
  assert.equal(ap01Rec.total_due, expectedAp01Due);
  assert.equal(ap01Rec.total_collected, 24000);
  assert.equal(ap01Rec.remittance_due, Math.round(expectedAp01Due / 3));
  assert.equal(ap01Rec.remitted_confirmed, 8000);
  assert.ok(ap01Rec.anomalies.length > 0);

  // 6. STRICT RBAC CHECKS FOR CHI ĐOÀN (unit1Cookie = CD-AP01)
  const unitOverview = await request('GET', `/api/fees/overview?periodId=${periodId}`, { cookie: unit1Cookie });
  assert.equal(unitOverview.status, 200);
  const unitOvBody = unitOverview.json();
  assert.equal(unitOvBody.scope, 'unit');
  assert.equal(unitOvBody.ownUnit.unit_id, ap01.id);
  assert.ok(Array.isArray(unitOvBody.receipts) && unitOvBody.receipts.length >= 1);
  assert.equal(unitOvBody.kpis, undefined); // ZERO commune-wide totals leaked!
  assert.equal(unitOvBody.units, undefined); // ZERO other units leaked!

  // Chi đoàn CAN download its own receipt PDF, but another Chi đoàn gets 403
  const ownRcPdf = await request('GET', `/api/fees/receipts/pdf?ids=${receipt.id}`, { cookie: unit1Cookie });
  assert.equal(ownRcPdf.status, 200);
  assert.ok(String(ownRcPdf.headers['content-type']).includes('application/pdf'));

  const unit2Cookie = await loginAs('CD-AP02', 'Bcda@1234');
  const otherRcPdf = await request('GET', `/api/fees/receipts/pdf?ids=${receipt.id}`, { cookie: unit2Cookie });
  assert.equal(otherRcPdf.status, 403);

  // Cross-unit parameter tampering MUST return 403
  assert.equal((await request('GET', `/api/fees/members?unitId=${ap02.id}`, { cookie: unit1Cookie })).status, 403);
  assert.equal((await request('GET', `/api/fees/collections?periodId=${periodId}&unitId=${ap02.id}`, { cookie: unit1Cookie })).status, 403);
  assert.equal((await request('GET', `/api/fees/documents?unitId=${ap02.id}`, { cookie: unit1Cookie })).status, 403);
  assert.equal((await request('GET', `/api/fees/export/excel?periodId=${periodId}&unitId=${ap02.id}`, { cookie: unit1Cookie })).status, 403);

  // Staff-only endpoints MUST return 403 for Chi đoàn
  assert.equal((await request('POST', '/api/fees/periods', { cookie: unit1Cookie, body: { name: 'Hack' } })).status, 403);
  assert.equal((await request('POST', '/api/fees/members', { cookie: unit1Cookie, body: { unit_id: ap01.id, full_name: 'Hack' } })).status, 403);
  assert.equal((await request('POST', '/api/fees/collections', { cookie: unit1Cookie, body: { period_id: periodId, member_id: m1Id, amount: 5000 } })).status, 403);
  assert.equal((await request('POST', '/api/fees/remittances', { cookie: unit1Cookie, body: { period_id: periodId, unit_id: ap01.id, amount: 5000 } })).status, 403);
  assert.equal((await request('GET', `/api/fees/reconciliation?periodId=${periodId}`, { cookie: unit1Cookie })).status, 403);
  assert.equal((await request('GET', `/api/fees/receipts?periodId=${periodId}`, { cookie: unit1Cookie })).status, 403);

  // Chi đoàn CAN submit an adjustment request (without modifying official numbers)
  const reqRes = await request('POST', '/api/fees/unit-request', {
    cookie: unit1Cookie,
    body: { period_id: periodId, note: 'Đề nghị xác nhận khoản đóng 24.000đ của Lê Thị B' },
  });
  assert.equal(reqRes.status, 200);

  // 7. Export Excel & PDF reports
  const excelRes = await request('GET', `/api/fees/export/excel?periodId=${periodId}`, { cookie: adminCookie });
  assert.equal(excelRes.status, 200);
  assert.ok(String(excelRes.headers['content-type']).includes('spreadsheetml'));

  const pdfRes = await request('GET', `/api/fees/export/pdf?periodId=${periodId}`, { cookie: adminCookie });
  assert.equal(pdfRes.status, 200);
  assert.ok(String(pdfRes.headers['content-type']).includes('application/pdf'));
});
