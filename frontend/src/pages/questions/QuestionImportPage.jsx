import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { assessmentsApi, classesApi, questionsApi, USE_MOCK_QUESTIONS } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { Alert, Button, Card, Field, PageHeader, Spinner } from '../../components/ui';
import { SKILLS, difficultyName } from './questionTypes';
import { TEMPLATE_CSV, buildRows } from './importCsv';
import ExcelImportCard from '../imports/ExcelImportCard';
import { MAX_FILE_BYTES, downloadTemplateXlsx, readQuestionTable } from './questionExcel';

const STATUS_LABEL = { ok: 'Hợp lệ', warning: 'Cảnh báo', error: 'Lỗi' };

export default function QuestionImportPage() {
  const { user } = useAuth();
  const topics = useAsync(() => questionsApi.topics(), []);
  // Để cảnh báo câu trùng: lấy nội dung các câu đang có (dữ liệu giả: đủ nhanh; API thật nên kiểm tra phía server).
  const existing = useAsync(() => questionsApi.list({ pageSize: 100 }), []);
  const classes = useAsync(() => classesApi.list({ pageSize: 100 }), []);

  const [fileName, setFileName] = useState('');
  const [table, setTable] = useState(null);
  const [readError, setReadError] = useState('');
  const [defaultSkill, setDefaultSkill] = useState('reading');
  const [publish, setPublish] = useState(true);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [makeTest, setMakeTest] = useState(false);
  const [test, setTest] = useState({ title: '', classId: '', timeLimitMinutes: 15, isPublicPractice: false });
  const [titleTouched, setTitleTouched] = useState(false); // người dùng đã tự đặt tên đề thì không ghi đè
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  const existingPrompts = useMemo(
    () => new Set((existing.data?.data || []).map((q) => String(q.content?.prompt || '').toLowerCase().replace(/\s+/g, ' ')).filter(Boolean)),
    [existing.data],
  );
  const result = useMemo(
    () => (table && topics.data ? buildRows(table, { defaultSkill, topics: topics.data, existingPrompts }) : null),
    [table, topics.data, defaultSkill, existingPrompts],
  );
  const isDup = (r) => r.warnings.some((w) => w.startsWith('Trùng nội dung'));
  const importable = (result?.rows || []).filter((r) => r.status !== 'error' && !(skipDuplicates && isDup(r)));
  const counts = (result?.rows || []).reduce((c, r) => ({ ...c, [r.status]: (c[r.status] || 0) + 1 }), {});

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = ''; // để chọn lại đúng file đó vẫn kích hoạt onChange
    setDone(null);
    setError(null);
    setReadError('');
    setTable(null);
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) {
      setReadError('File quá lớn (tối đa 2 MB).');
      return;
    }
    setFileName(f.name);
    try {
      const rows = await readQuestionTable(f);
      if (rows.length < 2) setReadError('File không có dòng dữ liệu nào (cần dòng tiêu đề + ít nhất 1 câu).');
      else if (rows.length > 501) setReadError('Tối đa 500 câu mỗi lần nhập.');
      else setTable(rows);
    } catch (err) {
      setReadError(err.message || 'Không đọc được file.');
      return;
    }
    if (!titleTouched) setTest((t) => ({ ...t, title: `Luyện tập: ${f.name.replace(/\.(csv|xlsx)$/i, '')}` }));
  };

  const downloadTemplateCsv = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mau-nhap-cau-hoi.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const runImport = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await questionsApi.importRows(
        importable.map((r) => ({ line: r.line, payload: r.payload })),
        { status: publish || makeTest ? 'published' : 'draft' },
      );
      let assessment = null;
      if (makeTest && res.created.length) {
        const sections = [{
          skill: defaultSkill, title: SKILLS.find((s) => s.code === defaultSkill)?.name,
          questions: res.created.map((c) => ({ questionId: c.id })),
        }];
        assessment = await assessmentsApi.create({
          title: test.title || 'Đề luyện tập', assessmentType: 'practice',
          classId: test.isPublicPractice ? null : (test.classId ? Number(test.classId) : null),
          isPublicPractice: test.isPublicPractice,
          timeLimitMinutes: test.timeLimitMinutes ? Number(test.timeLimitMinutes) : null,
          maxAttempts: 3, releasePolicy: 'after_submit', sections,
        });
        assessment = await assessmentsApi.publish(assessment.id);
      }
      setDone({ ...res, assessment });
      setTable(null);
      existing.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const shown = (result?.rows || []).filter((r) => !onlyProblems || r.status !== 'ok');
  const testReady = !makeTest || test.isPublicPractice || test.classId;

  return (
    <>
      {!USE_MOCK_QUESTIONS && <ExcelImportCard kind="questions" />}
      <PageHeader title="Nhập câu hỏi từ file" subtitle={<><Link to="/questions">← Ngân hàng câu hỏi</Link> · hiện hỗ trợ câu trắc nghiệm (A–D)</>} />
      {USE_MOCK_QUESTIONS && <Alert kind="info">Đang dùng <strong>dữ liệu giả</strong>: câu nhập vào chỉ lưu trong trình duyệt này.</Alert>}

      {done && (
        <Alert kind="success">
          Đã nhập <strong>{done.createdCount}</strong> câu vào ngân hàng.{' '}
          {done.failed.length > 0 && `${done.failed.length} dòng bị server từ chối: ${done.failed.map((f) => `dòng ${f.line} (${f.errors.join(', ')})`).join('; ')}. `}
          <Link to="/questions">Xem ngân hàng</Link>
          {done.assessment && <> · <Link to={`/assessments/${done.assessment.id}`}>Mở đề "{done.assessment.title}" (đã công bố)</Link></>}
        </Alert>
      )}
      <Alert error={error} />

      <Card title="1. Chọn file Excel hoặc CSV">
        <div className="stack">
          <p className="small muted">
            Cột bắt buộc: <code>question_text</code>, <code>option_a</code>, <code>option_b</code>, <code>correct_answer</code>.
            Không bắt buộc: <code>option_c</code>, <code>option_d</code>, <code>difficulty</code> (Easy/Medium/Hard), <code>topic</code>, <code>skill</code>, <code>explanation</code>, <code>points</code>.
            Mỗi câu <strong>một</strong> đáp án đúng (A, B, C hoặc D). Nhận file <strong>.xlsx</strong> (đọc sheet đầu tiên) hoặc <strong>.csv</strong> (dấu phân cách <code>,</code> hoặc <code>;</code>).
            File xuất từ ngân hàng câu hỏi cũng nhập lại được.
          </p>
          <div className="row">
            <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} aria-label="Chọn file Excel hoặc CSV" />
            <Button variant="ghost" onClick={() => downloadTemplateXlsx().catch(() => setReadError('Không tạo được file mẫu.'))}>Tải file mẫu (.xlsx)</Button>
            <Button variant="ghost" onClick={downloadTemplateCsv}>Mẫu .csv</Button>
          </div>
          {readError && <Alert>{readError}</Alert>}
          <div className="form-grid">
            <Field label="Kỹ năng mặc định" hint="Dùng khi file không có cột skill">
              <select value={defaultSkill} onChange={(e) => setDefaultSkill(e.target.value)}>
                {SKILLS.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Trạng thái sau khi nhập" hint={makeTest ? 'Tạo đề cần câu đã công bố' : ''}>
              <select value={publish || makeTest ? 'published' : 'draft'} disabled={makeTest} onChange={(e) => setPublish(e.target.value === 'published')}>
                <option value="published">Công bố</option>
                <option value="draft">Để nháp (duyệt lại sau)</option>
              </select>
            </Field>
          </div>
          <label className="check"><input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} /> Bỏ qua câu trùng với câu đã có trong ngân hàng</label>
        </div>
      </Card>

      {(topics.loading || existing.loading) && table && <Spinner />}

      {result && result.missingColumns.length > 0 && (
        <Alert>File thiếu cột bắt buộc: {result.missingColumns.join(', ')}. Dòng đầu tiên của file phải là tên cột — xem file mẫu.</Alert>
      )}

      {result && result.rows.length > 0 && (
        <>
          <Card title={`2. Xem trước — ${fileName}`}
            actions={<label className="check"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Chỉ xem dòng có vấn đề</label>}>
            <div className="row">
              <span className="badge badge-active">{counts.ok || 0} hợp lệ</span>
              <span className="badge badge-planned">{counts.warning || 0} cảnh báo</span>
              <span className="badge badge-locked">{counts.error || 0} lỗi (sẽ bỏ qua)</span>
            </div>
            <div className="table-wrap top-gap">
              <table>
                <thead><tr><th>Dòng</th><th style={{ width: '38%' }}>Câu hỏi</th><th>Đáp án đúng</th><th>Độ khó</th><th>Trạng thái</th></tr></thead>
                <tbody>
                  {shown.map((r) => {
                    const c = r.payload.content;
                    const ans = r.payload.answerKey.answer;
                    const right = ans ? `${ans}. ${c.options.find((o) => o.value === ans)?.text ?? '?'}` : '';
                    return (
                      <tr key={r.line} className={`import-${r.status}`}>
                        <td className="muted">{r.line}</td>
                        <td><span className="clamp">{c.prompt || <em className="muted">(trống)</em>}</span><small className="muted">{c.options.length} lựa chọn</small></td>
                        <td>{right || '—'}</td>
                        <td>{difficultyName(r.payload.difficulty)}</td>
                        <td>
                          <span className={`badge badge-${r.status === 'ok' ? 'active' : r.status === 'warning' ? 'planned' : 'locked'}`}>{STATUS_LABEL[r.status]}</span>
                          {[...r.errors, ...r.warnings].map((m) => <small key={m} className={`block ${r.errors.includes(m) ? 'field-error' : 'muted'}`}>{m}</small>)}
                          {skipDuplicates && isDup(r) && <small className="block muted">→ sẽ bỏ qua</small>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="3. Nhập">
            <div className="stack">
              {user.role !== 'manager' && (
                <label className="check"><input type="checkbox" checked={makeTest} onChange={(e) => setMakeTest(e.target.checked)} /> Tạo luôn một đề luyện tập từ các câu này (công bố ngay, học viên làm được)</label>
              )}
              {makeTest && (
                <div className="form-grid inset">
                  <Field label="Tên đề"><input value={test.title} onChange={(e) => { setTitleTouched(true); setTest({ ...test, title: e.target.value }); }} /></Field>
                  <Field label="Giao cho lớp">
                    <select value={test.classId} disabled={test.isPublicPractice} onChange={(e) => setTest({ ...test, classId: e.target.value })}>
                      <option value="">— Chọn lớp —</option>
                      {classes.data?.data.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Thời gian (phút)" hint="Bỏ trống = không giới hạn">
                    <input type="number" min={1} value={test.timeLimitMinutes} onChange={(e) => setTest({ ...test, timeLimitMinutes: e.target.value })} />
                  </Field>
                  {user.role === 'admin' && (
                    <label className="check form-actions"><input type="checkbox" checked={test.isPublicPractice} onChange={(e) => setTest({ ...test, isPublicPractice: e.target.checked, classId: '' })} /> Luyện tập công khai (mọi học viên)</label>
                  )}
                </div>
              )}
              <div className="row">
                <Button loading={busy} disabled={!importable.length || !testReady} onClick={runImport}>
                  Nhập {importable.length} câu{makeTest ? ' và tạo đề' : ''}
                </Button>
                {!testReady && <small className="field-error">Chọn lớp cho đề (hoặc đặt luyện tập công khai).</small>}
              </div>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
