'use strict';
/**
 * Danh sách trắng loại tệp và quy tắc theo mục đích sử dụng (purpose).
 *
 * Với mỗi đuôi tệp, `detected` là các kết quả mà thư viện nhận diện theo NỘI DUNG (magic bytes) được coi là hợp lệ.
 * Tệp phải khớp CẢ đuôi lẫn nội dung: đổi tên malware.exe thành bai.pdf sẽ bị chặn.
 * MIME lưu trong DB và gửi khi tải LUÔN lấy từ bảng này, không bao giờ từ client.
 */
const OFFICE = 'application/vnd.openxmlformats-officedocument';
const FILE_TYPES = {
  pdf:  { mime: 'application/pdf', detected: ['pdf'], kind: 'document' },
  // .doc/.ppt/.xls cũ đều là container OLE2 ("cfb"); không phân biệt được loại bên trong nên chấp nhận cfb.
  doc:  { mime: 'application/msword', detected: ['cfb'], kind: 'document' },
  ppt:  { mime: 'application/vnd.ms-powerpoint', detected: ['cfb'], kind: 'document' },
  xls:  { mime: 'application/vnd.ms-excel', detected: ['cfb'], kind: 'document' },
  docx: { mime: `${OFFICE}.wordprocessingml.document`, detected: ['docx'], kind: 'document' },
  pptx: { mime: `${OFFICE}.presentationml.presentation`, detected: ['pptx'], kind: 'document' },
  xlsx: { mime: `${OFFICE}.spreadsheetml.sheet`, detected: ['xlsx'], kind: 'document' },
  mp3:  { mime: 'audio/mpeg', detected: ['mp3'], kind: 'audio' },
  wav:  { mime: 'audio/wav', detected: ['wav'], kind: 'audio' },
  mp4:  { mime: 'video/mp4', detected: ['mp4'], kind: 'video' },
  webm: { mime: 'video/webm', detected: ['webm'], kind: 'video' },
};

const DOCS = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx'];
const MEDIA = ['mp3', 'wav', 'mp4', 'webm'];

/**
 * Ai được tải lên với mục đích nào và loại tệp nào.
 *  - Học viên chỉ được tải bài nộp (submission); không được tải tài liệu học tập hay nhận xét.
 *  - 'other' không có trong bảng nên KHÔNG tải lên được qua API.
 */
const PURPOSE_RULES = {
  lesson_resource: { roles: ['admin', 'teacher'], exts: [...DOCS, ...MEDIA] },
  listening_audio: { roles: ['admin', 'teacher'], exts: ['mp3', 'wav'] },
  feedback:        { roles: ['admin', 'teacher'], exts: ['pdf', 'doc', 'docx', 'ppt', 'pptx', ...MEDIA] },
  import:          { roles: ['admin', 'teacher'], exts: ['xlsx'] },
  submission:      { roles: ['student'], exts: ['pdf', 'doc', 'docx', 'ppt', 'pptx', ...MEDIA] },
};

// Loại tài nguyên bài học -> loại tệp (kind) phù hợp.
const RESOURCE_KIND = { video: 'video', audio: 'audio', document: 'document' };

const KNOWN_EXTENSIONS = Object.keys(FILE_TYPES);

/**
 * Làm sạch tên tệp CHỈ để hiển thị (không dùng làm đường dẫn): bỏ thư mục, ký tự điều khiển,
 * ký tự đảo chiều văn bản (dùng để giả đuôi như "bai\u202Efdp.exe"), giới hạn độ dài nhưng giữ đuôi.
 */
function sanitizeDisplayName(raw, fallbackExt) {
  let name = String(raw ?? '').normalize('NFC').replace(/\\/g, '/').split('/').pop();
  // eslint-disable-next-line no-control-regex
  name = name.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  if (name.startsWith('.')) name = name.replace(/^\.+/, '');
  if (name.length > 200) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : '';
    name = name.slice(0, 200 - ext.length) + ext;
  }
  return name || `file.${fallbackExt}`;
}

module.exports = { FILE_TYPES, PURPOSE_RULES, RESOURCE_KIND, KNOWN_EXTENSIONS, sanitizeDisplayName };
