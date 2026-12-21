'use strict';
/**
 * Đọc tệp .xlsx AN TOÀN (M12). Một tệp .xlsx là một tệp ZIP; kẻ xấu (hoặc tệp hỏng) có thể gửi "zip bomb":
 * tệp chỉ ~300 KB nhưng giải nén ra hàng trăm MB/GB. Đã thử thực tế: thư viện đọc Excel giải nén thẳng trong bộ nhớ
 * nên KHÔNG chặn được và làm SẬP cả tiến trình Node (kể cả khi tệp khai man kích thước trong phần mục lục ZIP).
 * Giới hạn dung lượng tệp tải lên (5 MB) không đủ vì đó là kích thước SAU NÉN.
 *
 * Cách phòng thủ: TỰ đọc mục lục ZIP và tự giải nén TỪNG phần với trần dung lượng ĐẦU RA có thật
 * (zlib `maxOutputLength`, không tin kích thước khai báo), đối chiếu kích thước/CRC, rồi ĐÓNG GÓI LẠI thành một ZIP sạch
 * (không nén) chỉ gồm các phần đã kiểm chứng. Thư viện đọc Excel chỉ bao giờ nhìn thấy ZIP sạch đó, nên không thể bị bom.
 *
 * Ngoài ra từ chối: ZIP64, nhiều đĩa, tệp mã hóa, phương pháp nén lạ, tên phần có "..", đường dẫn tuyệt đối hoặc ký tự lạ,
 * tên trùng, vị trí dữ liệu trỏ ra ngoài tệp.
 */
const zlib = require('node:zlib');
const { zipSync } = require('fflate');

const DEFAULT_LIMITS = Object.freeze({
  maxEntries: 100,                  // một .xlsx thực tế chỉ có chục phần
  maxEntryBytes: 16 * 1024 * 1024,  // một phần (vd sheet1.xml) sau giải nén
  maxTotalBytes: 20 * 1024 * 1024,  // tổng sau giải nén
  maxRawRows: 20000,                // số dòng thô tối đa của một sheet (kể cả dòng trống) sau khi đọc
});

class UnsafeXlsxError extends Error {
  constructor(message) { super(message); this.name = 'UnsafeXlsxError'; }
}
const bad = (m) => new UnsafeXlsxError(m);

const SIG_EOCD = 0x06054b50; const SIG_CD = 0x02014b50; const SIG_LOCAL = 0x04034b50;

/** Trả về Buffer của một ZIP sạch (các phần không nén) hoặc ném UnsafeXlsxError. */
function sanitizeXlsx(buf, limits = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw bad('The file is not a valid .xlsx workbook.');

  // 1) Tìm bản ghi cuối mục lục (EOCD): nằm trong 22 + 65535 byte cuối (phần chú thích ZIP tối đa 65535 byte).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i -= 1) if (buf.readUInt32LE(i) === SIG_EOCD) { eocd = i; break; }
  if (eocd < 0) throw bad('The file is not a valid .xlsx workbook.');
  const diskNo = buf.readUInt16LE(eocd + 4); const cdDisk = buf.readUInt16LE(eocd + 6);
  const entriesHere = buf.readUInt16LE(eocd + 8); const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12); const cdOffset = buf.readUInt32LE(eocd + 16);
  if (diskNo !== 0 || cdDisk !== 0 || entriesHere !== total) throw bad('Multi-disk archives are not supported.');
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw bad('ZIP64 archives are not supported.');
  if (total === 0 || total > L.maxEntries) throw bad(`The workbook has an unexpected number of parts (${total}).`);
  if (cdOffset + cdSize > eocd) throw bad('The file is not a valid .xlsx workbook.');

  // 2) Đi qua mục lục, kiểm tra và giải nén từng phần với trần đầu ra thật.
  const files = {}; let totalBytes = 0; let p = cdOffset;
  for (let n = 0; n < total; n += 1) {
    if (p + 46 > eocd || buf.readUInt32LE(p) !== SIG_CD) throw bad('The file is not a valid .xlsx workbook.');
    const flags = buf.readUInt16LE(p + 8); const method = buf.readUInt16LE(p + 10); const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20); const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28); const extraLen = buf.readUInt16LE(p + 30); const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen + extraLen + commentLen > eocd) throw bad('The file is not a valid .xlsx workbook.');
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 1) throw bad('Encrypted workbooks are not supported.');
    if (csize === 0xffffffff || usize === 0xffffffff || localOff === 0xffffffff) throw bad('ZIP64 archives are not supported.');
    if (name.endsWith('/')) continue; // thư mục: bỏ qua (xlsx không cần)
    // eslint-disable-next-line no-control-regex
    if (!name || name.length > 255 || /[\u0000-\u001f\\]/.test(name) || name.startsWith('/') || name.split('/').includes('..') || /^[A-Za-z]:/.test(name)) throw bad('The workbook contains an unsafe part name.');
    if (Object.hasOwn(files, name)) throw bad('The workbook contains duplicate parts.');
    if (method !== 0 && method !== 8) throw bad('Unsupported compression method in the workbook.');
    if (usize > L.maxEntryBytes) throw bad('The workbook is too large once decompressed.');

    // Vị trí dữ liệu: đọc tiêu đề cục bộ để biết dữ liệu bắt đầu ở đâu; phải nằm TRƯỚC mục lục và trong tệp.
    if (localOff + 30 > cdOffset || buf.readUInt32LE(localOff) !== SIG_LOCAL) throw bad('The file is not a valid .xlsx workbook.');
    const dataStart = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
    const dataEnd = dataStart + csize;
    if (dataEnd > cdOffset || dataEnd > buf.length) throw bad('The file is not a valid .xlsx workbook.');
    const data = buf.subarray(dataStart, dataEnd);

    let content;
    if (method === 0) {
      if (csize !== usize) throw bad('The file is not a valid .xlsx workbook.');
      content = data;
    } else {
      // Trần ĐẦU RA: dù mục lục khai gì, zlib sẽ dừng và ném lỗi nếu dữ liệu thật vượt trần. Đây là chỗ chặn bom.
      const cap = Math.min(L.maxEntryBytes, L.maxTotalBytes - totalBytes);
      try { content = zlib.inflateRawSync(data, { maxOutputLength: Math.max(cap, 1) }); } catch (err) {
        if (err.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError) throw bad('The workbook is too large once decompressed.');
        throw bad('The file is not a valid .xlsx workbook.');
      }
    }
    if (L.studentWorkbook) {
      if (/vbaProject\.bin$/i.test(name) || (name === '[Content_Types].xml' && /macroEnabled/i.test(content.toString('utf8')))) {
        throw bad('Macro-enabled workbooks are not supported.');
      }
      if (/^xl\/worksheets\/[^/]+\.xml$/i.test(name) && /<(?:[\w.-]+:)?f(?=[\s/>])/.test(content.toString('utf8'))) {
        throw bad('Student workbooks must not contain Excel formulas.');
      }
    }
    if (content.length !== usize) throw bad('The workbook declares sizes that do not match its content.');
    if (typeof zlib.crc32 === 'function' && zlib.crc32(content) !== crc) throw bad('The workbook is corrupted (checksum mismatch).');
    totalBytes += content.length;
    if (totalBytes > L.maxTotalBytes) throw bad('The workbook is too large once decompressed.');
    files[name] = new Uint8Array(content.buffer, content.byteOffset, content.length);
  }
  if (Object.keys(files).length === 0) throw bad('The file is not a valid .xlsx workbook.');
  return Buffer.from(zipSync(files, { level: 0 }));
}

// read-excel-file là ESM thuần: nạp động (giống file-type) và chỉ nạp một lần.
let readerModule;
const loadReader = () => (readerModule ??= import('read-excel-file/node'));

/**
 * Đọc mọi sheet của một tệp .xlsx (Buffer) thành [{ sheet, data: [[ô, ...], ...] }].
 * Công thức KHÔNG BAO GIỜ được thực thi: thư viện chỉ đọc giá trị đã lưu sẵn trong tệp (ô công thức chưa có giá trị lưu đọc ra null).
 */
async function readWorkbook(buf, limits = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const clean = sanitizeXlsx(buf, L);
  let sheets;
  try {
    const { default: readXlsxFile } = await loadReader();
    sheets = await readXlsxFile(clean);
  } catch (err) {
    if (err instanceof UnsafeXlsxError) throw err;
    throw bad('The file could not be read as an .xlsx workbook.');
  }
  for (const s of sheets) if (s.data.length > L.maxRawRows) throw bad(`Sheet "${s.sheet}" has too many rows.`);
  return sheets;
}

module.exports = { DEFAULT_LIMITS, UnsafeXlsxError, sanitizeXlsx, readWorkbook };
