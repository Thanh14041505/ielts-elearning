/** Giá trị cố định của đề thi — khớp ENUM trong bảng assessments (sql/02_schema.sql). */
export const ASSESSMENT_TYPES = {
  practice: 'Luyện tập',
  assignment: 'Bài tập',
  mock_test: 'Thi thử',
};

export const RELEASE_POLICIES = {
  after_submit: 'Ngay sau khi nộp bài',
  after_grading: 'Sau khi giáo viên chấm xong',
  after_close: 'Sau khi đề đóng',
  manual: 'Giáo viên công bố thủ công',
};

/** ISO (UTC) -> giá trị cho <input type="datetime-local"> theo giờ máy người dùng. */
export function isoToLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Giá trị datetime-local (giờ máy) -> ISO UTC gửi backend. */
export const localInputToIso = (v) => (v ? new Date(v).toISOString() : null);
