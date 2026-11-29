/**
 * Ô trả lời của học viên theo từng dạng câu hỏi. Chỉ dùng `content` (không bao giờ có đáp án).
 * value/onChange theo định dạng `answer` mô tả trong src/api/mock/grading.js.
 */
import { countWords } from '../questions/questionTypes';
import { FillBlankText } from '../questions/QuestionEditors';

export function AnswerInput({ qid, type, content, value, onChange, disabled }) {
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

    case 'file_submission':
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
