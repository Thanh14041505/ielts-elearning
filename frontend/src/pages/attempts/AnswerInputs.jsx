/**
 * Ô trả lời của học viên theo từng dạng câu hỏi. Chỉ dùng `content` (không bao giờ có đáp án).
 * value/onChange theo định dạng `answer` mô tả trong src/api/mock/grading.js.
 */
import { countWords } from '../../api/mock/grading';

export function AnswerInput({ qid, type, content, value, onChange, disabled }) {
  const c = content || {};
  const v = value || {};
  const name = `q-${qid}`;

  switch (type) {
    case 'multiple_choice': {
      const selected = v.selected || [];
      const pick = (id) => {
        if (c.allowMultiple) onChange({ selected: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id] });
        else onChange({ selected: [id] });
      };
      return (
        <div className="stack tight">
          <p className="prewrap q-prompt">{c.prompt}</p>
          {c.allowMultiple && <small className="muted">Chọn tất cả đáp án đúng.</small>}
          {c.options?.map((o) => (
            <label key={o.id} className={`choice ${selected.includes(o.id) ? 'on' : ''}`}>
              <input type={c.allowMultiple ? 'checkbox' : 'radio'} name={name} disabled={disabled}
                checked={selected.includes(o.id)} onChange={() => pick(o.id)} />
              <strong>{o.id}.</strong> {o.text}
            </label>
          ))}
        </div>
      );
    }

    case 'fill_blank': {
      const blanks = v.blanks || {};
      return (
        <p className="prewrap q-prompt fill">
          {String(c.prompt || '').split(/(\[\d+\])/g).map((part, i) => {
            const m = part.match(/^\[(\d+)\]$/);
            if (!m) return <span key={i}>{part}</span>;
            return (
              <input key={i} className="blank" aria-label={`Chỗ trống ${m[1]}`} placeholder={m[1]} disabled={disabled}
                value={blanks[m[1]] || ''} onChange={(e) => onChange({ blanks: { ...blanks, [m[1]]: e.target.value } })} />
            );
          })}
        </p>
      );
    }

    case 'true_false_not_given': {
      const labels = c.variant === 'YNNG' ? ['YES', 'NO', 'NOT GIVEN'] : ['TRUE', 'FALSE', 'NOT GIVEN'];
      return (
        <div className="stack tight">
          <p className="prewrap q-prompt">{c.statement}</p>
          <div className="row">
            {['TRUE', 'FALSE', 'NOT_GIVEN'].map((val, i) => (
              <label key={val} className={`choice pill ${v.answer === val ? 'on' : ''}`}>
                <input type="radio" name={name} disabled={disabled} checked={v.answer === val} onChange={() => onChange({ answer: val })} />
                {labels[i]}
              </label>
            ))}
          </div>
        </div>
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
          {words > c.maxWords && <small className="field-error">Đang có {words} từ — vượt giới hạn {c.maxWords} từ, câu trả lời sẽ bị tính sai.</small>}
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
