/**
 * Ô trả lời của học viên theo từng dạng câu hỏi. Chỉ dùng `content` (không bao giờ có đáp án).
 * value/onChange theo định dạng `answer` mô tả trong src/api/mock/grading.js.
 */
import { useState } from 'react';
import { countWords } from '../questions/questionTypes';
import { SubmissionFiles } from './SubmissionFiles';
import { VoiceRecorder, pickRecordingFormat } from './VoiceRecorder';
import { FillBlankText } from '../questions/QuestionEditors';

export function AnswerInput({ qid, type, content, value, onChange, disabled, onFile, onRemoveFile }) {
  const c = content || {};
  const v = value || {};
  const name = `q-${qid}`;

  switch (type) {
    // Một đáp án (trắc nghiệm, True/False/Not Given): answer = { value }
    case 'multiple_choice':
    case 'true_false_not_given': {
      const tf = type === 'true_false_not_given';
      return (
        <div className="stack tight">
          <p className="prewrap q-prompt">{c.prompt}</p>
          <div className={tf ? 'row' : 'stack tight'}>
            {c.options?.map((o) => (
              <label key={o.value} className={`choice${tf ? ' pill' : ''} ${v.value === o.value ? 'on' : ''}`}>
                <input type="radio" name={name} disabled={disabled} checked={v.value === o.value} onChange={() => onChange({ value: o.value })} />
                {tf ? o.text : <><strong>{o.value}.</strong> {o.text}</>}
              </label>
            ))}
          </div>
        </div>
      );
    }

    // Điền từ: một ô, đặt vào chỗ ______ của đề. answer = { text }
    case 'fill_blank': {
      const words = countWords(v.text);
      return (
        <>
          <FillBlankText prompt={c.prompt || ''} maxWords={c.maxWords}
            input={<input className="blank" aria-label="Câu trả lời" placeholder={c.placeholder || ''} disabled={disabled}
              style={{ width: `${Math.min(40, 8 + 6 * (c.maxWords || 1))}ch` }}
              value={v.text || ''} onChange={(e) => onChange({ text: e.target.value })} />} />
          {words > c.maxWords && <small className="field-error">Đang có {words} từ, vượt giới hạn {c.maxWords} từ.</small>}
        </>
      );
    }

    case 'matching': {
      const pairs = v.pairs || {};
      return (
        <div className="stack tight">
          <p className="q-prompt">{c.prompt}</p>
          <div className="two-col">
            <div className="stack tight">
              {c.items?.map((it) => (
                <div key={it.id} className="row">
                  <strong>{it.id}.</strong> <span className="grow">{it.text}</span>
                  <select className="narrow-select" disabled={disabled} value={pairs[it.id] || ''}
                    onChange={(e) => onChange({ pairs: { ...pairs, [it.id]: e.target.value } })}>
                    <option value="">—</option>
                    {c.options?.map((o) => <option key={o.id} value={o.id}>{o.id}</option>)}
                  </select>
                </div>
              ))}
            </div>
            <ul className="plain options-box">
              {c.options?.map((o) => <li key={o.id}><strong>{o.id}</strong> {o.text}</li>)}
            </ul>
          </div>
        </div>
      );
    }

    case 'short_answer': {
      const words = countWords(v.text);
      return (
        <div className="stack tight">
          <p className="prewrap q-prompt">{c.prompt}</p>
          <small className="muted">Không quá {c.maxWords} từ</small>
          <input disabled={disabled} value={v.text || ''} onChange={(e) => onChange({ text: e.target.value })} />
          {words > c.maxWords && <small className="field-error">Đang có {words} từ, vượt giới hạn {c.maxWords} từ.</small>}
        </div>
      );
    }

    case 'essay': {
      const words = countWords(v.text);
      return (
        <div className="stack tight">
          <p className="prewrap q-prompt">{c.prompt}</p>
          <textarea rows={14} disabled={disabled} value={v.text || ''} onChange={(e) => onChange({ text: e.target.value })} />
          <small className={words < c.minWords ? 'field-error' : 'muted'}>{words} / tối thiểu {c.minWords} từ</small>
        </div>
      );
    }

    // Chọn nhiều đáp án (IELTS "Choose TWO letters"): answer = { values: ['A', 'C'] }. Chọn ít hơn N vẫn được (điểm một phần).
    case 'multiple_select': {
      const chosen = v.values || [];
      const n = c.selectCount || 2;
      const toggle = (val) => onChange({ values: chosen.includes(val) ? chosen.filter((x) => x !== val) : [...chosen, val] });
      return (
        <div className="stack tight">
          <p className="prewrap q-prompt">{c.prompt}</p>
          <small className="muted">Chọn {n} đáp án</small>
          {c.options?.map((o) => (
            <label key={o.value} className={`choice ${chosen.includes(o.value) ? 'on' : ''}`}>
              <input type="checkbox" disabled={disabled || (!chosen.includes(o.value) && chosen.length >= n)}
                checked={chosen.includes(o.value)} onChange={() => toggle(o.value)} />
              <strong>{o.value}.</strong> {o.text}
            </label>
          ))}
        </div>
      );
    }

    case 'file_submission':
      if (onFile) return <FileUpload c={c} files={v.files || []} disabled={disabled} onFile={onFile} onRemoveFile={onRemoveFile} />;
      return (
        <div className="stack tight">
          <p className="prewrap q-prompt">{c.prompt}</p>
          <small className="muted">Định dạng: {c.allowedTypes?.join(', ')}</small>
          {/* TODO: chờ API POST /files. Hiện chỉ ghi lại tên + dung lượng tệp, chưa tải tệp lên server. */}
          <input type="file" disabled={disabled} accept={c.allowedTypes?.map((t) => `.${t}`).join(',')}
            onChange={(e) => {
              const f = e.target.files?.[0];
              onChange({ files: f ? [{ name: f.name, size: f.size }] : [] });
            }} />
          {v.files?.length > 0 && <small>Đã chọn: {v.files[0].name} ({Math.round(v.files[0].size / 1024)} KB)</small>}
          <small className="muted">Tạm thời chỉ lưu tên tệp — tải tệp thật lên sẽ có khi backend xong API tệp.</small>
        </div>
      );

    default:
      return null;
  }
}

/** Nộp bài Speaking với backend thật: tải tệp lên máy chủ ngay khi chọn (không chờ bấm nộp). */
function FileUpload({ c, files, disabled, onFile, onRemoveFile }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const exts = c.allowedExtensions || c.allowedTypes || [];
  const full = files.length >= (c.maxFiles || 1);
  const send = async (f) => {
    setBusy(true);
    setError('');
    try {
      await onFile(f);
    } catch (err) {
      setError(err.message || 'Không tải được tệp.');
    } finally {
      setBusy(false);
    }
  };
  const pick = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) send(f);
  };
  const recFormat = pickRecordingFormat(exts); // null nếu trình duyệt không ghi âm được hoặc định dạng không được phép
  return (
    <div className="stack tight">
      <p className="prewrap q-prompt">{c.prompt}</p>
      <small className="muted">Định dạng: {exts.join(', ')} · tối đa {c.maxFiles || 1} tệp{c.maxDurationSeconds ? ` · gợi ý ≤ ${c.maxDurationSeconds} giây` : ''}</small>
      <SubmissionFiles files={files} disabled={disabled || busy} onRemove={onRemoveFile} />
      {!full && recFormat && <VoiceRecorder format={recFormat} maxSeconds={c.maxDurationSeconds} disabled={disabled || busy} onRecorded={async (f) => { await onFile(f); }} />}
      {!full && <input type="file" disabled={disabled || busy} accept={exts.map((t) => `.${t}`).join(',')} onChange={pick} />}
      {busy && <small className="muted">Đang tải lên…</small>}
      {error && <small className="field-error">{error}</small>}
    </div>
  );
}
