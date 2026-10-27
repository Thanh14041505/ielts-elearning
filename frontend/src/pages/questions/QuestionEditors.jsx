/**
 * Bộ soạn nội dung + đáp án cho từng dạng câu hỏi.
 * Mỗi editor nhận: content, answerKey, onContent(next), onAnswerKey(next), fe (lỗi theo field từ API 422).
 */
import { Button, Field } from '../../components/ui';

const nextLetter = (list) => String.fromCharCode(65 + list.length); // A, B, C...
const nextNumber = (list) => String(list.length + 1);

/** Danh sách dòng có thể thêm/xóa (lựa chọn, mục ghép nối...). */
function RowList({ rows, onChange, makeId, placeholder, renderExtra, min = 1 }) {
  const update = (i, text) => onChange(rows.map((r, j) => (j === i ? { ...r, text } : r)));
  const remove = (i) => onChange(rows.filter((_, j) => j !== i).map((r, j) => ({ ...r, id: makeId(rows.slice(0, j)) })));
  return (
    <div className="stack tight">
      {rows.map((r, i) => (
        <div key={i} className="option-row">
          <span className="option-id">{r.id}</span>
          <input value={r.text} placeholder={placeholder} onChange={(e) => update(i, e.target.value)} />
          {renderExtra?.(r)}
          <Button type="button" variant="ghost" disabled={rows.length <= min} onClick={() => remove(i)} title="Xóa">✕</Button>
        </div>
      ))}
      <div><Button type="button" variant="ghost" onClick={() => onChange([...rows, { id: makeId(rows), text: '' }])}>+ Thêm dòng</Button></div>
    </div>
  );
}

/** Ô nhập nhiều đáp án chấp nhận, cách nhau bằng dấu "|" (vd: 7.30 | 7:30 | half past seven). */
function AcceptedInput({ value = [], onChange, placeholder }) {
  return (
    <input value={value.join(' | ')} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value.split('|').map((s) => s.trim()).filter((s, i, a) => s || i === a.length - 1))}
      onBlur={() => onChange(value.filter(Boolean))} />
  );
}

function MultipleChoiceEditor({ content, answerKey, onContent, onAnswerKey, fe }) {
  const accepted = answerKey?.acceptedOptionIds || [];
  const toggle = (id) => {
    if (content.allowMultiple) onAnswerKey({ acceptedOptionIds: accepted.includes(id) ? accepted.filter((x) => x !== id) : [...accepted, id] });
    else onAnswerKey({ acceptedOptionIds: [id] });
  };
  return (
    <>
      <Field label="Câu hỏi" error={fe['content.prompt']}>
        <textarea rows={2} value={content.prompt} onChange={(e) => onContent({ ...content, prompt: e.target.value })} />
      </Field>
      <Field label="Các lựa chọn — tích vào đáp án đúng" error={fe['content.options'] || fe.answerKey}>
        <RowList rows={content.options} min={2} makeId={nextLetter} placeholder="Nội dung lựa chọn"
          onChange={(options) => {
            onContent({ ...content, options });
            onAnswerKey({ acceptedOptionIds: accepted.filter((id) => options.some((o) => o.id === id)) });
          }}
          renderExtra={(o) => (
            <label className="check">
              <input type={content.allowMultiple ? 'checkbox' : 'radio'} name="mc-correct" checked={accepted.includes(o.id)} onChange={() => toggle(o.id)} />
              Đúng
            </label>
          )} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={content.allowMultiple}
          onChange={(e) => {
            onContent({ ...content, allowMultiple: e.target.checked });
            if (!e.target.checked) onAnswerKey({ acceptedOptionIds: accepted.slice(0, 1) });
          }} />
        Cho phép chọn nhiều đáp án
      </label>
    </>
  );
}

function FillBlankEditor({ content, answerKey, onContent, onAnswerKey, fe }) {
  const ids = [...new Set([...String(content.prompt).matchAll(/\[(\d+)\]/g)].map((m) => m[1]))];
  const blanks = answerKey?.blanks || {};
  const setPrompt = (prompt) => {
    const found = [...new Set([...prompt.matchAll(/\[(\d+)\]/g)].map((m) => m[1]))];
    onContent({ ...content, prompt, blanks: found.map((id) => ({ id })) });
  };
  return (
    <>
      <Field label="Đề bài" hint="Đánh dấu chỗ trống bằng [1], [2]… ví dụ: The bus leaves at [1]." error={fe['content.prompt']}>
        <textarea rows={3} value={content.prompt} onChange={(e) => setPrompt(e.target.value)} />
      </Field>
      {ids.map((id) => (
        <Field key={id} label={`Đáp án chỗ trống [${id}]`} hint="Nhiều đáp án chấp nhận, cách nhau bằng dấu |" error={fe[`answerKey.blanks.${id}`]}>
          <AcceptedInput value={blanks[id]} placeholder="vd: 7.30 | 7:30 | half past seven"
            onChange={(v) => onAnswerKey({ ...answerKey, blanks: { ...blanks, [id]: v } })} />
        </Field>
      ))}
      <label className="check">
        <input type="checkbox" checked={!!answerKey?.caseSensitive} onChange={(e) => onAnswerKey({ ...answerKey, caseSensitive: e.target.checked })} />
        Phân biệt chữ hoa/thường
      </label>
    </>
  );
}

function TfngEditor({ content, answerKey, onContent, onAnswerKey, fe }) {
  const labels = content.variant === 'YNNG' ? ['YES', 'NO', 'NOT GIVEN'] : ['TRUE', 'FALSE', 'NOT GIVEN'];
  return (
    <>
      <Field label="Kiểu">
        <select value={content.variant} onChange={(e) => onContent({ ...content, variant: e.target.value })}>
          <option value="TFNG">True / False / Not Given (thông tin)</option>
          <option value="YNNG">Yes / No / Not Given (quan điểm tác giả)</option>
        </select>
      </Field>
      <Field label="Nhận định" error={fe['content.statement']}>
        <textarea rows={2} value={content.statement} onChange={(e) => onContent({ ...content, statement: e.target.value })} />
      </Field>
      <Field label="Đáp án đúng" error={fe.answerKey}>
        <div className="row">
          {['TRUE', 'FALSE', 'NOT_GIVEN'].map((v, i) => (
            <label key={v} className="check pill">
              <input type="radio" name="tfng" checked={answerKey?.answer === v} onChange={() => onAnswerKey({ answer: v })} />
              {labels[i]}
            </label>
          ))}
        </div>
      </Field>
    </>
  );
}

function MatchingEditor({ content, answerKey, onContent, onAnswerKey, fe }) {
  const pairs = answerKey?.pairs || {};
  return (
    <>
      <Field label="Hướng dẫn" error={fe['content.prompt']}>
        <input value={content.prompt} onChange={(e) => onContent({ ...content, prompt: e.target.value })} placeholder="vd: Match each paragraph with the correct heading." />
      </Field>
      <div className="two-col">
        <Field label="Lựa chọn (A, B, C…)" error={fe['content.options']}>
          <RowList rows={content.options} min={2} makeId={nextLetter} placeholder="Lựa chọn"
            onChange={(options) => onContent({ ...content, options })} />
        </Field>
        <Field label="Mục cần ghép — chọn đáp án cho từng mục" error={fe['content.items'] || fe.answerKey}>
          <RowList rows={content.items} makeId={nextNumber} placeholder="Mục cần ghép"
            onChange={(items) => onContent({ ...content, items })}
            renderExtra={(it) => (
              <select className="narrow-select" value={pairs[it.id] || ''} onChange={(e) => onAnswerKey({ pairs: { ...pairs, [it.id]: e.target.value } })}>
                <option value="">→ ?</option>
                {content.options.map((o) => <option key={o.id} value={o.id}>→ {o.id}</option>)}
              </select>
            )} />
        </Field>
      </div>
    </>
  );
}

function ShortAnswerEditor({ content, answerKey, onContent, onAnswerKey, fe }) {
  return (
    <>
      <Field label="Câu hỏi" error={fe['content.prompt']}>
        <textarea rows={2} value={content.prompt} onChange={(e) => onContent({ ...content, prompt: e.target.value })} />
      </Field>
      <Field label="Số từ tối đa" hint='IELTS hay ghi "NO MORE THAN TWO WORDS"'>
        <input type="number" min={1} max={20} value={content.maxWords} onChange={(e) => onContent({ ...content, maxWords: Number(e.target.value) })} />
      </Field>
      <Field label="Đáp án chấp nhận" hint="Cách nhau bằng dấu |" error={fe.answerKey}>
        <AcceptedInput value={answerKey?.accepted} placeholder="vd: a radio | radio" onChange={(accepted) => onAnswerKey({ ...answerKey, accepted })} />
      </Field>
    </>
  );
}

function RubricEditor({ rubric, onRubric, fe }) {
  const criteria = rubric?.criteria || [];
  const set = (i, patch) => onRubric({ criteria: criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  return (
    <Field label="Rubric chấm (giáo viên chấm tay)" error={fe.rubric}>
      <div className="stack tight">
        {criteria.map((c, i) => (
          <div key={i} className="option-row">
            <input value={c.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Tiêu chí" />
            <input type="number" className="narrow-select" min={1} value={c.maxScore} onChange={(e) => set(i, { maxScore: Number(e.target.value) })} title="Điểm tối đa" />
            <Button type="button" variant="ghost" onClick={() => onRubric({ criteria: criteria.filter((_, j) => j !== i) })}>✕</Button>
          </div>
        ))}
        <div><Button type="button" variant="ghost" onClick={() => onRubric({ criteria: [...criteria, { name: '', maxScore: 9 }] })}>+ Thêm tiêu chí</Button></div>
      </div>
    </Field>
  );
}

function EssayEditor({ content, onContent, rubric, onRubric, fe, isFile }) {
  return (
    <>
      <Field label="Đề bài" error={fe['content.prompt']}>
        <textarea rows={4} value={content.prompt} onChange={(e) => onContent({ ...content, prompt: e.target.value })} />
      </Field>
      {isFile ? (
        <Field label="Định dạng tệp cho phép" hint="Cách nhau bằng dấu phẩy">
          <input value={content.allowedTypes.join(', ')}
            onChange={(e) => onContent({ ...content, allowedTypes: e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) })} />
        </Field>
      ) : (
        <Field label="Số từ tối thiểu" hint="Task 1: 150 · Task 2: 250">
          <input type="number" min={0} value={content.minWords} onChange={(e) => onContent({ ...content, minWords: Number(e.target.value) })} />
        </Field>
      )}
      <RubricEditor rubric={rubric} onRubric={onRubric} fe={fe} />
    </>
  );
}

export function QuestionEditor({ type, ...props }) {
  switch (type) {
    case 'multiple_choice': return <MultipleChoiceEditor {...props} />;
    case 'fill_blank': return <FillBlankEditor {...props} />;
    case 'true_false_not_given': return <TfngEditor {...props} />;
    case 'matching': return <MatchingEditor {...props} />;
    case 'short_answer': return <ShortAnswerEditor {...props} />;
    case 'essay': return <EssayEditor {...props} />;
    case 'file_submission': return <EssayEditor {...props} isFile />;
    default: return null;
  }
}

/**
 * Xem trước những gì HỌC VIÊN sẽ thấy: chỉ dùng `content`, tuyệt đối không dùng answerKey.
 * Component này sau sẽ tái sử dụng ở trang làm bài thi.
 */
export function QuestionPreview({ type, content }) {
  const c = content || {};
  switch (type) {
    case 'multiple_choice':
      return (
        <div className="stack tight">
          <p className="prewrap">{c.prompt || '…'}</p>
          {c.options?.map((o) => (
            <label key={o.id} className="check"><input type={c.allowMultiple ? 'checkbox' : 'radio'} name="pv" disabled /> <strong>{o.id}.</strong> {o.text}</label>
          ))}
        </div>
      );
    case 'fill_blank':
      return (
        <p className="prewrap">
          {String(c.prompt || '…').split(/(\[\d+\])/g).map((part, i) => (/^\[\d+\]$/.test(part)
            ? <input key={i} className="blank" disabled placeholder={part.slice(1, -1)} />
            : <span key={i}>{part}</span>))}
        </p>
      );
    case 'true_false_not_given': {
      const labels = c.variant === 'YNNG' ? ['YES', 'NO', 'NOT GIVEN'] : ['TRUE', 'FALSE', 'NOT GIVEN'];
      return (
        <div className="stack tight">
          <p className="prewrap">{c.statement || '…'}</p>
          <div className="row">{labels.map((l) => <label key={l} className="check pill"><input type="radio" disabled /> {l}</label>)}</div>
        </div>
      );
    }
    case 'matching':
      return (
        <div className="stack tight">
          <p>{c.prompt}</p>
          <div className="two-col">
            <ol className="plain">{c.items?.map((it) => <li key={it.id}><strong>{it.id}.</strong> {it.text} <select disabled><option>—</option></select></li>)}</ol>
            <ul className="plain">{c.options?.map((o) => <li key={o.id}><strong>{o.id}</strong> {o.text}</li>)}</ul>
          </div>
        </div>
      );
    case 'short_answer':
      return (
        <div className="stack tight">
          <p className="prewrap">{c.prompt || '…'}</p>
          <small className="muted">Không quá {c.maxWords} từ</small>
          <input disabled placeholder="Câu trả lời" />
        </div>
      );
    case 'essay':
      return (
        <div className="stack tight">
          <p className="prewrap">{c.prompt || '…'}</p>
          <small className="muted">Viết ít nhất {c.minWords} từ</small>
          <textarea rows={4} disabled placeholder="Bài viết của học viên" />
        </div>
      );
    case 'file_submission':
      return (
        <div className="stack tight">
          <p className="prewrap">{c.prompt || '…'}</p>
          <small className="muted">Nộp tệp: {c.allowedTypes?.join(', ')}</small>
          <input type="file" disabled />
        </div>
      );
    default:
      return null;
  }
}
