'use strict';
const { validateQuestionPayload } = require('./questionSchemas');

const DIFFICULTIES = ['easy', 'medium', 'hard'];
const SKILLS = ['listening', 'reading', 'writing', 'speaking'];

/**
 * Chuyển một câu từ định dạng demo (snake_case, prompt nằm ngoài content) sang định dạng nội bộ (camelCase,
 * prompt nằm trong content). question_order không lưu trong content (thứ tự là vị trí trong nhóm: group_position).
 */
function mapDemoQuestion(set, q) {
  const c = q.content ?? {};
  const a = q.answer ?? {};
  const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  return {
    externalId: q.id,
    groupPosition: q.order,
    type: q.type,
    difficulty: set.difficulty,
    content: strip({ prompt: q.prompt, responseType: c.response_type, options: c.options, maxWords: c.max_words, placeholder: c.placeholder }),
    answerKey: strip({ answer: a.answer, acceptedAnswers: a.accepted_answers, maxWords: a.max_words, gradingMethod: a.grading_method }),
    explanation: q.explanation ?? null,
    _declaredOrder: c.question_order,
  };
}

/**
 * Kiểm tra TOÀN BỘ dữ liệu demo trước khi ghi bất cứ thứ gì. Trả { sets, errors }.
 * Nếu có lỗi, người gọi không được ghi DB (tránh nhập dở dang).
 */
function planDemoImport(data) {
  const errors = [];
  const sets = [];
  const seenQuestionIds = new Set();
  const seenSetIds = new Set();

  if (!data || !Array.isArray(data.sets) || data.sets.length === 0) {
    return { sets, errors: [{ where: 'file', message: 'File must contain a non-empty "sets" array.' }] };
  }
  for (const [si, set] of data.sets.entries()) {
    const where = `sets[${si}] (${set.external_id ?? 'no external_id'})`;
    const err = (message, sub = '') => errors.push({ where: sub ? `${where} / ${sub}` : where, message });

    if (!set.external_id) err('external_id is required.');
    else if (seenSetIds.has(set.external_id)) err('Duplicate set external_id.');
    seenSetIds.add(set.external_id);
    const skill = String(set.skill ?? '').toLowerCase();
    if (!SKILLS.includes(skill)) err(`Unknown skill "${set.skill}".`);
    if (!DIFFICULTIES.includes(set.difficulty)) err(`Unknown difficulty "${set.difficulty}".`);
    if (!set.title) err('title is required.');
    if (!Array.isArray(set.questions) || set.questions.length === 0) { err('A set needs at least one question.'); continue; }

    const questions = [];
    const orders = new Set();
    for (const q of set.questions) {
      const qerr = (path, message) => errors.push({ where: `${where} / ${q.id ?? '?'}`, message: `${path}: ${message}` });
      if (!q.id) { qerr('id', 'is required.'); continue; }
      if (seenQuestionIds.has(q.id)) qerr('id', 'Duplicate question id across the file.');
      seenQuestionIds.add(q.id);
      if (!Number.isInteger(q.order) || q.order < 1) qerr('order', 'must be a positive integer.');
      else if (orders.has(q.order)) qerr('order', `Duplicate order ${q.order} in this set.`);
      orders.add(q.order);

      const mapped = mapDemoQuestion(set, q);
      if (mapped._declaredOrder !== undefined && mapped._declaredOrder !== q.order) qerr('content.question_order', 'does not match "order".');
      const result = validateQuestionPayload(mapped);
      if (!result.ok) { for (const i of result.issues) qerr(i.path, i.message); continue; }
      const { _declaredOrder, ...clean } = mapped; // eslint-disable-line no-unused-vars
      questions.push({ ...clean, content: result.content, answerKey: result.answerKey });
    }
    sets.push({
      skill,
      audioAsset: set.audio_asset ?? null,
      group: { externalId: set.external_id, title: set.title, instructions: set.instructions ?? null, passageText: set.stimulus_text ?? null },
      questions,
    });
  }
  return { sets, errors };
}

/**
 * Ghi vào DB (idempotent theo external_id). audioFor(audioAsset) -> fileId | null do người gọi cung cấp
 * (script nhập tệp audio qua file service). Chạy lại nhiều lần không tạo bản ghi trùng.
 */
async function runDemoImport(plan, { qbRepo, createdBy, audioFor, logger = console }) {
  const summary = { groups: 0, questionsCreated: 0, questionsUpdated: 0, audioAttached: 0, warnings: [] };
  for (const set of plan.sets) {
    const skillId = await qbRepo.findSkillIdByCode(set.skill);
    if (!skillId) throw new Error(`Skill "${set.skill}" not found in DB; run sql/03_seed_reference_data.sql first.`);

    let audioFileId;
    if (set.audioAsset) {
      const existing = await qbRepo.findGroupByExternalId(set.group.externalId);
      if (existing?.audioFileId) audioFileId = existing.audioFileId; // đã có audio từ lần chạy trước
      else {
        audioFileId = await audioFor(set.audioAsset);
        if (audioFileId) summary.audioAttached += 1;
        else summary.warnings.push(`Audio "${set.audioAsset}" for ${set.group.externalId} was not found; the group has no audio.`);
      }
    }
    const r = await qbRepo.saveGroupWithQuestions({ ...set.group, skillId, audioFileId: audioFileId ?? null, status: 'published', createdBy, questions: set.questions });
    summary.groups += 1; summary.questionsCreated += r.questionsCreated; summary.questionsUpdated += r.questionsUpdated;
    logger.info?.(`  ${set.group.externalId}: ${set.questions.length} câu (tạo ${r.questionsCreated}, cập nhật ${r.questionsUpdated})`);
  }
  return summary;
}

module.exports = { mapDemoQuestion, planDemoImport, runDemoImport };
