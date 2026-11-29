/**
 * Bộ soạn nội dung + đáp án cho từng dạng câu hỏi.
 * Mỗi editor nhận: content, answerKey, onContent(next), onAnswerKey(next), fe (lỗi theo field từ API 422).
 */
import { Button, Field } from '../../components/ui';
import { BLANK_RE, TFNG_SETS, choiceKey, tfngOptions, tfngVariant } from './questionTypes';

const nextLetter = (list) => String.fromCharCode(65 + list.length); // A, B, C...
const nextNumber = (list) => String(list.length + 1);

/** Danh sách dòng có thể thêm/xóa (lựa chọn, mục ghép nối...). */
function RowList({ rows, onChange, makeId, placeholder, renderExtra, min = 1 }) {
  const update = (i, text) => onChange(rows.map((r, j) => (j === i ? { ...r, text } : r)));
  // Xóa một dòng thì đánh lại chữ cái/số; báo kèm vị trí đã xóa để nơi gọi dời đáp án theo.
  const remove = (i) => onChange(rows.filter((_, j) => j !== i).map((r, j) => ({ ...r, id: makeId(rows.slice(0, j)) })), i);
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

/**
 * Trắc nghiệm MỘT đáp án — cấu trúc như backend:
 * content { prompt, responseType: 'single_choice', options: [{ value: 'A', text }] }, answerKey { answer, acceptedAnswers, gradingMethod }.
 * Trong RowList, `id` chỉ dùng để hiển thị chữ cái; khi lưu đổi thành `value`.
 */
function MultipleChoiceEditor({ content, answerKey, onContent, onAnswerKey, fe }) {
  const answer = answerKey?.answer || '';
  const rows = content.options.map((o) => ({ id: o.value, text: o.text }));
  return (
    <>
      <Field label="Câu hỏi" error={fe['content.prompt']}>
        <textarea rows={2} value={content.prompt} onChange={(e) => onContent({ ...content, prompt: e.target.value })} />
      </Field>
      <Field label="Các lựa chọn — chọn đáp án đúng" hint="Tối đa 8 lựa chọn" error={fe['content.options'] || fe['answerKey.answer'] || fe['answerKey.acceptedAnswers']}>
        <RowList rows={rows} min={2} makeId={nextLetter} placeholder="Nội dung lựa chọn"
          onChange={(next, removedAt) => {
            if (next.length > 8) return;
            onContent({ ...content, options: next.map((r) => ({ value: r.id, text: r.text })) });
            // Xóa một lựa chọn làm chữ cái phía sau dồn lên: dời đáp án theo, hoặc bỏ chọn nếu xóa đúng đáp án.
            if (removedAt !== undefined && answer) {
              const at = rows.findIndex((r) => r.id === answer);
              if (at === removedAt) onAnswerKey(choiceKey());
              else if (at > removedAt) onAnswerKey(choiceKey(next[at - 1].id));
            }
          }}
          renderExtra={(o) => (
            <label className="check">
              <input type="radio" name="mc-correct" checked={answer === o.id} onChange={() => onAnswerKey(choiceKey(o.id))} />
              Đúng
            </label>
          )} />
      </Field>
      <small className="muted">Dạng "chọn 2 đáp án" chưa hỗ trợ (backend hiện chỉ có một đáp án đúng).</small>
    </>
  );
}

/** Ô số từ tối đa dùng chung cho điền từ / trả lời ngắn: đổi ở đề thì đổi luôn ở đáp án (backend bắt hai số bằng nhau). */
function MaxWordsField({ content, answerKey, onContent, onAnswerKey, fe }) {
  return (
    <Field label="Số từ tối đa" hint='IELTS hay ghi "NO MORE THAN TWO WORDS". Từ 1 đến 10.' error={fe['content.maxWords'] || fe['answerKey.maxWords']}>
      <input type="number" min={1} max={10} value={content.maxWords}
        onChange={(e) => {
          const maxWords = Number(e.target.value);
          onContent({ ...content, maxWords });
          onAnswerKey({ ...answerKey, maxWords });
        }} />
    </Field>
  );
}

/** Đáp án chính + các cách viết khác được chấp nhận. Lưu thành { answer, acceptedAnswers: [answer, ...khác] }. */
function TextAnswerFields({ answerKey, onAnswerKey, fe, placeholder }) {
  const answer = answerKey?.answer || '';
  const others = (answerKey?.acceptedAnswers || []).filter((x) => x !== answer);
  const update = (nextAnswer, nextOthers) => onAnswerKey({
    ...answerKey, answer: nextAnswer, acceptedAnswers: [nextAnswer, ...nextOthers].filter((x, i) => i === 0 || x),
  });
  return (
    <div className="two-col">
      <Field label="Đáp án đúng" error={fe['answerKey.answer']}>
        <input value={answer} placeholder={placeholder} onChange={(e) => update(e.target.value, others)} />
      </Field>
      <Field label="Cách viết khác cũng chấp nhận" hint="Cách nhau bằng dấu |. Không phân biệt hoa/thường." error={fe['answerKey.acceptedAnswers']}>
        <AcceptedInput value={others} placeholder="vd: 7:30 | half past seven" onChange={(v) => update(answer, v)} />
      </Field>
    </div>
  );
}

function FillBlankEditor({ content, answerKey, onContent, onAnswerKey, fe }) {
  return (
    <>
      <Field label="Đề bài" hint="Mỗi câu một chỗ trống, đánh dấu bằng ______ (ít nhất 3 dấu gạch dưới). Ví dụ: The project began in ______." error={fe['content.prompt']}>
        <textarea rows={3} value={content.prompt} onChange={(e) => onContent({ ...content, prompt: e.target.value })} />
      </Field>
      {content.prompt && !BLANK_RE.test(content.prompt) && <small className="muted">Chưa có ______ trong đề: ô trả lời sẽ hiện bên dưới câu.</small>}
      <div className="two-col">
        <MaxWordsField content={content} answerKey={answerKey} onContent={onContent} onAnswerKey={onAnswerKey} fe={fe} />
        <Field label="Gợi ý trong ô trống (không bắt buộc)" hint="vd: Enter a year">
          <input value={content.placeholder || ''} maxLength={200}
            onChange={(e) => {
              const { placeholder, ...rest } = content; // eslint-disable-line no-unused-vars
              onContent(e.target.value ? { ...rest, placeholder: e.target.value } : rest);
            }} />
        </Field>
      </div>
      <TextAnswerFields answerKey={answerKey} onAnswerKey={onAnswerKey} fe={fe} placeholder="vd: 2019" />
    </>
  );
}

function TfngEditor({ content, answerKey, onContent, onAnswerKey, fe }) {
  const variant = tfngVariant(content);
  return (
    <>
      <Field label="Kiểu">
        <select value={variant} onChange={(e) => { onContent({ ...content, options: tfngOptions(e.target.value) }); onAnswerKey(choiceKey()); }}>
          <option value="TFNG">True / False / Not Given (thông tin)</option>
          <option value="YNNG">Yes / No / Not Given (quan điểm tác giả)</option>
        </select>
      </Field>
      <Field label="Nhận định" error={fe['content.prompt']}>
        <textarea rows={2} value={content.prompt} onChange={(e) => onContent({ ...content, prompt: e.target.value })} />
      </Field>
      <Field label="Đáp án đúng" error={fe['answerKey.answer'] || fe['content.options']}>
        <div className="row">
          {TFNG_SETS[variant].map((v) => (
            <label key={v} className="check pill">
              <input type="radio" name="tfng" checked={answerKey?.answer === v} onChange={() => onAnswerKey(choiceKey(v))} />
              {v}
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
      <MaxWordsField content={content} answerKey={answerKey} onContent={onContent} onAnswerKey={onAnswerKey} fe={fe} />
      <TextAnswerFields answerKey={answerKey} onAnswerKey={onAnswerKey} fe={fe} placeholder="vd: a radio" />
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
/**
 * Đề điền từ: thay chỗ ______ đầu tiên bằng ô nhập; đề không có ______ thì đặt ô nhập bên dưới.
 * Dùng chung cho xem trước và trang làm bài.
 */
export function FillBlankText({ prompt, input, maxWords }) {
  const m = String(prompt).match(BLANK_RE);
  return (
    <div className="stack tight">
      {m ? (
        <p className="prewrap q-prompt fill">
          {prompt.slice(0, m.index)}{input}{prompt.slice(m.index + m[0].length)}
        </p>
      ) : (
        <><p className="prewrap q-prompt">{prompt}</p>{input}</>
      )}
      {maxWords && <small className="muted">Không quá {maxWords} từ</small>}
    </div>
  );
}

export function QuestionPreview({ type, content }) {
  const c = content || {};
  switch (type) {
    case 'multiple_choice':
    case 'true_false_not_given':
      return (
        <div className="stack tight">
          <p className="prewrap">{c.prompt || '…'}</p>
          <div className={type === 'true_false_not_given' ? 'row' : 'stack tight'}>
            {c.options?.map((o) => (
              <label key={o.value} className={`check${type === 'true_false_not_given' ? ' pill' : ''}`}>
                <input type="radio" name="pv" disabled />
                {type === 'multiple_choice' ? <><strong>{o.value}.</strong> {o.text}</> : o.text}
              </label>
            ))}
          </div>
        </div>
      );
    case 'fill_blank':
      return <FillBlankText prompt={c.prompt || '…'} input={<input className="blank" disabled placeholder={c.placeholder || ''} />} maxWords={c.maxWords} />;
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
