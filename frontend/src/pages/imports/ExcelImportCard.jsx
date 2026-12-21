import { useState } from 'react';
import { ApiError } from '../../api/client';
import { excelApi } from '../../api/services';
import { saveBlob } from '../../components/download';
import { Alert, Button, Card, Field } from '../../components/ui';

/**
 * Nhập hàng loạt từ tệp Excel THEO MẪU CỦA HỆ THỐNG (backend xử lý cả tệp trong MỘT transaction: có một lỗi thì không lưu gì).
 * Luồng 3 bước để người dùng không phải đoán: (1) tải tệp mẫu, (2) "Kiểm tra tệp" = chạy thử `dryRun` (không ghi gì, báo lỗi theo dòng),
 * (3) "Nhập vào hệ thống" chỉ bật khi kiểm tra không còn lỗi.
 *  - kind='questions' (Admin, giáo viên): hỗ trợ nhóm câu hỏi, multiple_select, cập nhật theo externalId.
 *  - kind='students' (chỉ Admin): tạo tài khoản học viên; kết quả là TỆP Excel CÓ MẬT KHẨU TẠM, tải về ngay và không được lưu lại ở đâu khác.
 */
export default function ExcelImportCard({ kind }) {
  const isStudents = kind === 'students';
  const [template, setTemplate] = useState('input');
  const [file, setFile] = useState(null);
  const [fileId, setFileId] = useState(null);
  const [status, setStatus] = useState('published');
  const [check, setCheck] = useState(null);
  const [result, setResult] = useState(null);
  const [rowErrors, setRowErrors] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');

  const reset = (f) => { setFile(f); setFileId(null); setCheck(null); setResult(null); setRowErrors([]); setError(null); };

  const run = async (label, fn) => {
    setBusy(label);
    setError(null);
    setRowErrors([]);
    try {
      await fn();
    } catch (err) {
      // IMPORT_FAILED: lỗi theo dòng/cột trong tệp; hiện thành bảng thay vì một câu chung chung.
      if (err instanceof ApiError && err.details.some((d) => d.row != null || d.sheet)) setRowErrors(err.details);
      setError(err);
    } finally {
      setBusy('');
    }
  };

  const ensureUpload = async () => {
    if (fileId) return fileId;
    const id = await excelApi.uploadImportFile(file);
    setFileId(id);
    return id;
  };

  const downloadTemplate = () => run('template', async () => {
    const { blob, filename } = await (isStudents ? excelApi.studentTemplate(template) : excelApi.questionTemplate());
    if (isStudents) assertXlsx(blob);
    saveBlob(blob, filename || (isStudents ? 'mau-import-hoc-vien.xlsx' : 'mau-import-cau-hoi.xlsx'));
  });

  const runCheck = () => run('check', async () => {
    const id = await ensureUpload();
    const res = isStudents ? await excelApi.importStudents(id, { dryRun: true }) : await excelApi.importQuestions(id, { status, dryRun: true });
    setCheck(res.data);
    setResult(null);
  });

  const runImport = () => run('import', async () => {
    setCheck(null);
    const id = await ensureUpload();
    if (isStudents) {
      const { blob, filename } = await excelApi.importStudentsXlsx(id);
      assertXlsx(blob);
      saveBlob(blob, filename || 'ket-qua-import-hoc-vien.xlsx');
      setResult({ downloaded: true });
    } else {
      setResult((await excelApi.importQuestions(id, { status })).data);
    }
    setCheck(null);
    setFileId(null); // lần nhập sau (nếu có) phải tải lại tệp, tránh nhập trùng nhầm
  });

  const ready = check && check.valid;
  return (
    <Card title={isStudents ? 'Nhập học viên từ Excel' : 'Nhập câu hỏi từ tệp Excel của hệ thống (khuyên dùng)'}
      actions={<div className="row">
        {isStudents && <select aria-label="Mẫu nhập học viên" value={template} onChange={(e) => setTemplate(e.target.value)}>
          <option value="input">INPUT theo mã học viên hoặc email</option>
          <option value="legacy">Students theo email</option>
        </select>}
        <Button variant="ghost" disabled={!!busy} loading={busy === 'template'} onClick={downloadTemplate}>Tải tệp mẫu (.xlsx)</Button>
      </div>}>
      <div className="stack">
        <p className="muted small">
          {isStudents
            ? 'Mỗi dòng một học viên. Hệ thống tạo mật khẩu tạm và trả về tệp Excel kết quả để bạn gửi cho học viên (tệp chỉ tải về một lần, không lưu trên máy chủ).'
            : 'Hỗ trợ đủ 6 dạng tự chấm (kể cả chọn nhiều đáp án) và nhóm câu hỏi (đoạn đọc, bộ ghép nối). Import lại cùng mã `externalId` sẽ CẬP NHẬT chứ không tạo trùng. Cả tệp được kiểm tra trước; một lỗi thì không lưu gì.'}
        </p>
        <Field label="Tệp .xlsx (tối đa 5 MB)">
          <input type="file" accept=".xlsx" disabled={!!busy} onChange={(e) => reset(e.target.files?.[0] || null)} />
        </Field>
        {!isStudents && (
          <Field label="Trạng thái của câu mới tạo">
            <select value={status} onChange={(e) => { setStatus(e.target.value); setCheck(null); }}>
              <option value="published">Công bố ngay</option>
              <option value="draft">Lưu nháp</option>
            </select>
          </Field>
        )}
        <div className="row">
          <Button variant="ghost" disabled={!file || !!busy} loading={busy === 'check'} onClick={runCheck}>Kiểm tra tệp</Button>
          <Button disabled={!ready || !!busy} loading={busy === 'import'} onClick={runImport}>Nhập vào hệ thống</Button>
        </div>

        {!rowErrors.length && <Alert error={error} />}
        {isStudents && error?.status === 0 && <p>Kiểm tra lịch sử nhập và tài khoản trước khi nhập lại. Nếu tài khoản đã được tạo, Admin có thể đặt lại mật khẩu từng học viên.</p>}
        {check && (check.valid
          ? <Alert kind="success">Tệp hợp lệ: {check.totalRows} dòng{check.summary && isStudents ? ` — ${check.summary.usersCreated} tài khoản mới, ${check.summary.usersExisting} đã có, ${check.summary.enrollmentsCreated} ghi danh mới hoặc kích hoạt lại, ${check.summary.enrollmentsSkipped} đã ghi danh` : check.summary ? ` — sẽ tạo ${check.summary.questionsCreated ?? 0} câu mới, cập nhật ${check.summary.questionsUpdated ?? 0} câu, ${check.summary.groupsCreated ?? 0} nhóm mới, cập nhật ${check.summary.groupsUpdated ?? 0} nhóm` : ''}. Bấm "Nhập vào hệ thống" để ghi.</Alert>
          : <Alert>Tệp có {check.errorCount} lỗi. Sửa trong Excel rồi chọn lại tệp.</Alert>)}
        {check && !check.valid && <ErrorTable errors={check.errors} total={check.errorCount} />}
        {rowErrors.length > 0 && <><Alert>Không nhập được: tệp có lỗi, chưa có gì được lưu.</Alert><ErrorTable errors={rowErrors} /></>}
        {result && (result.downloaded
          ? <Alert kind="success">Đã nhập xong và tải tệp kết quả. Gửi thông tin đăng nhập cho từng học viên qua kênh riêng.</Alert>
          : <Alert kind="success">Đã nhập xong: {result.summary?.questionsCreated ?? 0} câu mới, {result.summary?.questionsUpdated ?? 0} câu cập nhật, {result.summary?.groupsCreated ?? 0} nhóm mới, {result.summary?.groupsUpdated ?? 0} nhóm cập nhật.</Alert>)}
      </div>
    </Card>
  );
}

function assertXlsx(blob) {
  if (blob.type !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
    throw new Error('Phản hồi không phải tệp Excel. Kiểm tra kết quả nhập trước khi thử lại.');
  }
}

function ErrorTable({ errors, total }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Sheet</th><th>Dòng</th><th>Cột</th><th>Lỗi</th></tr></thead>
        <tbody>
          {errors.map((e, i) => <tr key={i}><td>{e.sheet || '—'}</td><td>{e.row ?? '—'}</td><td>{e.field || '—'}</td><td>{e.message}</td></tr>)}
        </tbody>
      </table>
      {total > errors.length && <small className="muted">Chỉ hiện {errors.length}/{total} lỗi đầu tiên.</small>}
    </div>
  );
}
