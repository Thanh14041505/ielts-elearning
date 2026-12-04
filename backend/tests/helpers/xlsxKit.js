'use strict';
/**
 * Dụng cụ test cho import/export Excel: dựng tệp .xlsx từ mảng, và dựng các tệp "xấu" (zip bomb, khai man kích thước...).
 * Dùng chính thư viện ghi xlsx của hệ thống để tệp test giống tệp thật.
 */
const zlib = require('node:zlib');
const { zipSync, unzipSync } = require('fflate');
const { QUESTION_COLUMNS, GROUP_COLUMNS } = require('../../src/modules/importExport/questionExcel');

let writer;
const loadWriter = async () => (writer ??= (await import('write-excel-file/node')).default);

const QH = QUESTION_COLUMNS.map((c) => c.key);
const GH = GROUP_COLUMNS.map((c) => c.key);
// Dựng một dòng theo tên cột: q({ externalId: 'Q1', ... }) -> mảng đúng thứ tự cột (cột không nêu = ô trống).
const q = (o, header = QH) => header.map((k) => o[k] ?? null);
const g = (o) => q(o, GH);

const cell = (v) => (v === null || v === undefined ? null : typeof v === 'number' ? { value: v, type: Number } : { value: String(v), type: String });
/** sheets: { Questions: [[...], ...], Groups: [...] } (dòng đầu là tiêu đề). Trả Buffer .xlsx. */
async function makeXlsx(sheets) {
  const write = await loadWriter();
  const list = Object.entries(sheets).map(([sheet, rows]) => ({ sheet, data: rows.map((r) => r.map(cell)) }));
  return write(list).toBuffer();
}
// Tiện: một workbook chỉ có sheet Questions (tiêu đề chuẩn) và các dòng cho trước.
const questionsOnly = (rows, extra = {}) => makeXlsx({ Questions: [QH, ...rows], ...extra });

/** Lấy lại các phần của một .xlsx (để thay một phần rồi đóng gói lại: dựng tệp bom/khai man). */
const parts = (buf) => unzipSync(new Uint8Array(buf));
/** Đóng gói lại với phần `name` có nội dung `data`, nén thật (deflate) để tệp bom nhỏ. */
function repack(buf, replace, level = 9) {
  const files = { ...parts(buf) };
  for (const [name, data] of Object.entries(replace)) files[name] = data;
  return Buffer.from(zipSync(files, { level }));
}
/** Tệp .xlsx mà sheet1.xml giải nén ra `bytes` byte khoảng trắng (nén rất nhỏ) => zip bomb. */
async function bomb(bytes) {
  const base = await questionsOnly([q({ externalId: 'B1', skillCode: 'reading', type: 'fill_blank', prompt: 'x', answer: 'y', maxWords: 1 })]);
  const sheet = Buffer.from(parts(base)['xl/worksheets/sheet1.xml']).toString('utf8');
  const head = sheet.slice(0, sheet.indexOf('<sheetData>') + '<sheetData>'.length);
  return repack(base, { 'xl/worksheets/sheet1.xml': Buffer.concat([Buffer.from(head), Buffer.alloc(bytes, 0x20), Buffer.from('</sheetData></worksheet>')]) });
}
/** Sửa kích thước giải nén khai báo trong MỤC LỤC của zip (khai man) cho mọi phần. */
function lieAboutSizes(buf, size = 1000) {
  const b = Buffer.from(buf);
  for (let i = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); i >= 0; i = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), i + 4)) b.writeUInt32LE(size, i + 24);
  return b;
}
/** Thêm một phần "đệm" không nén có dung lượng `bytes` để tệp nặng mà vẫn là xlsx hợp lệ (thử giới hạn 5 MB). */
function padded(buf, bytes) {
  const noise = Buffer.alloc(bytes); for (let i = 0; i < bytes; i += 4096) require('node:crypto').randomFillSync(noise, i, Math.min(4096, bytes - i));
  const files = { ...parts(buf), 'docProps/padding.bin': new Uint8Array(noise) };
  return Buffer.from(zipSync(files, { level: 0 }));
}

module.exports = { QH, GH, q, g, makeXlsx, questionsOnly, parts, repack, bomb, lieAboutSizes, padded, zlib };
