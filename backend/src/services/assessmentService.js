'use strict';
const crypto = require('node:crypto');
const { errors } = require('../utils/errors');
const { iso } = require('../utils/dto');
const { studentUsername } = require('../utils/studentIdentity');
const { buildPagination } = require('../utils/pagination');
const { toStaffAssessment, toStudentAssessment } = require('../modules/assessment/serializers');

// Bộ sinh số giả ngẫu nhiên có hạt giống (mulberry32): cùng seed + cùng tập ứng viên => cùng kết quả chọn,
// nên giáo viên tái lập được một lần tạo đề tự động và test kiểm chứng được.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(arr, rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const PUBLISH_PROBLEM_TEXT = {
  question_missing: 'the question no longer exists',
  question_draft: 'the question is still a draft; publish it first',
  question_archived: 'the question is archived',
  skill_mismatch: 'the question skill does not match the section skill',
};

/**
 * Quy tắc quyền của đề thi (PRD v1.1 mục 3, ASSESS-06):
 *  - Admin: toàn quyền, kể cả đề luyện tập công khai (không thuộc lớp nào).
 *  - Giáo viên: tạo/sửa đề CHỈ cho lớp mình được phân công dạy; đề công khai chỉ xem được khi đã publish.
 *  - Manager: chỉ xem (kể cả đáp án, để giám sát).
 *  - Học viên: chỉ xem THÔNG TIN đề đã publish của lớp mình đang học (hoặc đề công khai); không bao giờ thấy câu hỏi/đáp án qua API này.
 */
function createAssessmentService({ assessmentRepo, qbRepo, classRepo, enrollmentRepo, auditRepo, now = () => new Date() }) {
  const audit = (actor, action, entityId, details, requestId) =>
    auditRepo.record({ actorId: actor.userId, action, entityType: 'assessment', entityId, details, requestId });
  const invalid = (field, message) => errors.validation([{ in: 'body', field, message }]);
  const notDraft = () => errors.conflict('This assessment is no longer a draft, so its structure cannot be changed. Duplicate it to create a new draft.', 'ASSESSMENT_NOT_DRAFT');

  async function load(assessmentId) {
    const a = await assessmentRepo.findById(assessmentId);
    if (!a) throw errors.notFound('Assessment not found.');
    return a;
  }
  const teachesClass = (actor, a) => a.classId != null && classRepo.isTeacherOfClass(actor.userId, a.classId);
  async function canManage(actor, a) {
    if (actor.role === 'admin') return true;
    return actor.role === 'teacher' && !a.isPublicPractice && teachesClass(actor, a);
  }
  async function assertCanManage(actor, a) { if (!(await canManage(actor, a))) throw errors.forbidden(); }
  async function assertCanViewStaff(actor, a) {
    if (actor.role === 'admin' || actor.role === 'manager') return;
    if (actor.role === 'teacher' && (await canManage(actor, a) || (a.isPublicPractice && a.status === 'published'))) return;
    throw errors.forbidden();
  }
  async function staffView(a) {
    const [sections, items] = await Promise.all([assessmentRepo.listSections(a.assessmentId), assessmentRepo.listItems(a.assessmentId)]);
    return toStaffAssessment(a, { sections, items });
  }
  async function studentView(actor, a, { withSections }) {
    if (a.status !== 'published') throw errors.notFound('Assessment not found.'); // nháp/lưu trữ: không tiết lộ là có tồn tại
    if (!a.isPublicPractice) {
      const cls = await classRepo.findById(a.classId);
      if (!cls || cls.status === 'archived' || !(await enrollmentRepo.hasViewingEnrollment(a.classId, actor.userId))) throw errors.forbidden();
    }
    if (!withSections) return toStudentAssessment(a, now());
    const [sections, items] = await Promise.all([assessmentRepo.listSections(a.assessmentId), assessmentRepo.listItems(a.assessmentId)]);
    return toStudentAssessment(a, now(), { sections, items });
  }

  /**
   * Kiểm tra và chuẩn bị cây phần/câu hỏi dùng chung cho "tạo đề trọn gói" và "thay cấu trúc": cùng quy tắc với addQuestions
   * (câu phải tồn tại và nhìn thấy được, chưa lưu trữ, cùng kỹ năng với phần) và thêm: không trùng câu trong toàn đề.
   * Toàn bộ lỗi được gom lại trả một lần để người dùng sửa một lượt.
   */
  async function prepareSections(actor, sections) {
    const prepared = [];
    const seen = new Set();
    const problems = [];
    for (const [i, s] of sections.entries()) {
      const skillId = await qbRepo.findSkillIdByCode(s.skillCode);
      if (!skillId) throw invalid(`sections[${i}].skillCode`, 'Unknown skill.');
      const ids = s.questionIds ?? [];
      const found = new Map(ids.length ? (await qbRepo.findQuestionsByIds(ids)).map((q) => [q.questionId, q]) : []);
      for (const id of ids) {
        const q = found.get(id);
        const visible = q && (actor.role !== 'teacher' || q.status === 'published' || q.createdBy === actor.userId);
        if (seen.has(id)) problems.push(`Question ${id} appears more than once in this assessment.`);
        else if (!visible) problems.push(`Question ${id} was not found or is not available to you.`);
        else if (q.status === 'archived') problems.push(`Question ${id} is archived.`);
        else if (q.skillCode !== s.skillCode) problems.push(`Question ${id} is a ${q.skillCode} question but section ${i + 1} is ${s.skillCode}.`);
        seen.add(id);
      }
      prepared.push({
        skillId, title: s.title, instructions: s.instructions, timeLimitMinutes: s.timeLimitMinutes,
        items: ids.map((id) => ({ questionId: id, type: found.get(id)?.type, points: found.get(id)?.points })),
      });
    }
    if (problems.length) throw errors.validation(problems.map((message) => ({ in: 'body', field: 'sections', message })));
    return prepared;
  }

  const scopeFor = (actor) => (actor.role === 'student' ? { type: 'student', userId: actor.userId } : actor.role === 'teacher' ? { type: 'teacher', userId: actor.userId } : { type: 'all' });

  return {
    async list(actor, query) {
      const { rows, total } = await assessmentRepo.list({ ...query, scope: scopeFor(actor) });
      const sums = await assessmentRepo.summaries(rows.map((a) => a.assessmentId)); // số phần/câu/điểm: 2 truy vấn gộp cho cả trang
      const items = rows.map((a) => (actor.role === 'student'
        ? toStudentAssessment(a, now(), { summary: sums.get(a.assessmentId) })
        : toStaffAssessment(a, { summary: sums.get(a.assessmentId) })));
      return { items, pagination: buildPagination(query, total) };
    },

    async get(actor, assessmentId) {
      const a = await load(assessmentId);
      if (actor.role === 'student') return studentView(actor, a, { withSections: true });
      await assertCanViewStaff(actor, a);
      return staffView(a);
    },

    async examTickets(actor, assessmentId, query) {
      if (actor.role !== 'admin') throw errors.forbidden();
      const a = await load(assessmentId);
      if (a.type !== 'mock_test' || a.status !== 'published' || a.isPublicPractice || !a.classId) {
        throw errors.notFound('Exam tickets are available for published class mock tests.');
      }
      const cls = await classRepo.findById(a.classId);
      const { rows, total } = await enrollmentRepo.listExamCandidates({ ...query, classId: a.classId });
      return {
        assessment: { id: a.assessmentId, title: a.title, classId: a.classId, className: cls.name,
          opensAt: iso(a.opensAt), closesAt: iso(a.closesAt), timeLimitMinutes: a.timeLimitMinutes ?? null },
        students: rows.map((u) => ({ ...u, username: studentUsername(u.id), reference: `IELTS-${a.assessmentId}-${u.id}` })),
        pagination: buildPagination(query, total),
      };
    },

    async create(actor, input, requestId) {
      if (input.isPublicPractice) {
        if (actor.role !== 'admin') throw errors.forbidden('Only an administrator can create public practice assessments.');
        if (input.type !== 'practice') throw invalid('type', 'Public practice assessments must have type "practice".');
      } else {
        const cls = await classRepo.findById(input.classId);
        if (!cls) throw invalid('classId', 'Class does not exist.');
        if (cls.status === 'archived') throw errors.conflict('Cannot create an assessment for an archived class.');
        if (actor.role !== 'admin' && !(await classRepo.isTeacherOfClass(actor.userId, input.classId))) throw errors.forbidden('You can only create assessments for classes you teach.');
      }
      // `sections` (tùy chọn): tạo đề kèm cấu trúc trong một transaction. Kiểm tra câu hỏi TRƯỚC khi ghi để lỗi không để lại đề dở.
      const { sections, ...meta } = input;
      const prepared = sections?.length ? await prepareSections(actor, sections) : null;
      const a = prepared
        ? await assessmentRepo.createWithStructure({ ...meta, createdBy: actor.userId }, prepared)
        : await assessmentRepo.create({ ...meta, createdBy: actor.userId });
      await audit(actor, 'assessment.create', a.assessmentId, { type: a.type, classId: a.classId, public: a.isPublicPractice, ...(prepared ? { sections: prepared.length } : {}) }, requestId);
      return staffView(a);
    },

    /**
     * Thay toàn bộ cấu trúc (phần + câu) của đề NHÁP trong một transaction: hoặc được cây mới, hoặc giữ nguyên cây cũ.
     * Khác với gọi lần lượt addSection/addQuestions: không có trạng thái dở dang và id phần/câu chỉ đổi khi cả cây hợp lệ.
     */
    async replaceStructure(actor, assessmentId, { sections }, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      if (a.status !== 'draft') throw notDraft();
      const prepared = await prepareSections(actor, sections);
      const res = await assessmentRepo.replaceStructure(assessmentId, prepared);
      if (res.notDraft) throw notDraft();
      await audit(actor, 'assessment.replace_structure', assessmentId, { sections: prepared.length, questions: prepared.reduce((n, s) => n + s.items.length, 0) }, requestId);
      return staffView(await load(assessmentId));
    },

    /**
     * Sửa thông tin đề.
     *  - Nháp: sửa được mọi trường.
     *  - Đã publish: chỉ sửa được những gì không làm đổi đề đang/đã được làm: tiêu đề, mô tả, hướng dẫn, thời gian mở/đóng,
     *    chính sách công bố kết quả, số lượt (chỉ TĂNG), và lưu trữ. KHÔNG đổi được loại đề, thời lượng làm bài, trộn câu/lựa chọn.
     *  - Đã lưu trữ: không sửa được gì.
     */
    async update(actor, assessmentId, input, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      if (a.status === 'archived') throw errors.conflict('Archived assessments cannot be modified.', 'ASSESSMENT_ARCHIVED');
      if (a.status === 'published') {
        const locked = ['type', 'timeLimitMinutes', 'randomizeQuestions', 'shuffleOptions'].filter((k) => k in input);
        if (locked.length) throw errors.conflict(`These fields cannot be changed after publishing: ${locked.join(', ')}.`, 'ASSESSMENT_PUBLISHED');
        if (input.maxAttempts !== undefined && input.maxAttempts < a.maxAttempts) throw errors.conflict('maxAttempts can only be increased after publishing.', 'ASSESSMENT_PUBLISHED');
      }
      if (a.isPublicPractice && input.type !== undefined && input.type !== 'practice') throw invalid('type', 'Public practice assessments must have type "practice".');
      // Khoảng thời gian được kiểm tra trên giá trị SAU khi gộp (PATCH có thể chỉ gửi một phía).
      const opens = 'opensAt' in input ? input.opensAt : a.opensAt;
      const closes = 'closesAt' in input ? input.closesAt : a.closesAt;
      if (opens && closes && new Date(closes) <= new Date(opens)) throw invalid('closesAt', 'closesAt must be after opensAt.');

      const updated = await assessmentRepo.update(assessmentId, input);
      await audit(actor, input.status === 'archived' ? 'assessment.archive' : 'assessment.update', assessmentId, { fields: Object.keys(input) }, requestId);
      return staffView(updated);
    },

    // ----------------------------- Section -----------------------------
    async addSection(actor, assessmentId, input, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      if (a.status !== 'draft') throw notDraft();
      const skillId = await qbRepo.findSkillIdByCode(input.skillCode);
      if (!skillId) throw invalid('skillCode', 'Unknown skill.');
      const res = await assessmentRepo.createSection({ assessmentId, skillId, title: input.title, instructions: input.instructions, timeLimitMinutes: input.timeLimitMinutes });
      if (res.notDraft) throw notDraft();
      await audit(actor, 'assessment.add_section', assessmentId, { skill: input.skillCode }, requestId);
      return staffView(await load(assessmentId));
    },
    async updateSection(actor, assessmentId, sectionId, input, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      const section = await assessmentRepo.findSection(sectionId);
      if (!section || section.assessmentId !== assessmentId) throw errors.notFound('Section not found.');
      if (a.status !== 'draft') throw notDraft();
      const res = await assessmentRepo.updateSection(assessmentId, sectionId, input);
      if (res.notDraft) throw notDraft();
      await audit(actor, 'assessment.update_section', assessmentId, { sectionId, fields: Object.keys(input) }, requestId);
      return staffView(await load(assessmentId));
    },
    async deleteSection(actor, assessmentId, sectionId, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      if (a.status !== 'draft') throw notDraft();
      const res = await assessmentRepo.deleteSection(assessmentId, sectionId);
      if (res.notDraft) throw notDraft();
      if (!res.result) throw errors.notFound('Section not found.');
      await audit(actor, 'assessment.delete_section', assessmentId, { sectionId }, requestId);
    },

    // Sắp xếp lại section của đề nháp. Chỉ đề `draft` (đề đã publish đã có snapshot và lượt làm bài, đổi thứ tự sẽ lệch với bài đã làm).
    async reorderSections(actor, assessmentId, { sectionIds }, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      if (a.status !== 'draft') throw notDraft();
      const res = await assessmentRepo.reorderSections(assessmentId, sectionIds);
      if (res.notDraft) throw notDraft();
      if (res.result === 'mismatch') throw invalid('sectionIds', 'sectionIds phải liệt kê đúng và đủ mọi section hiện có của đề, mỗi section một lần (danh sách có thể đã cũ: hãy tải lại đề).');
      await audit(actor, 'assessment.reorder_sections', assessmentId, { sectionIds }, requestId);
      return staffView(await load(assessmentId));
    },
    // Sắp xếp lại câu trong một section của đề nháp. Không ép câu cùng nhóm đứng liền nhau (FE nên kéo cả nhóm); lúc làm bài nếu đề bật
    // trộn thì BE vẫn tự gom câu cùng nhóm lại gần nhau.
    async reorderQuestions(actor, assessmentId, sectionId, { assessmentQuestionIds }, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      const section = await assessmentRepo.findSection(sectionId);
      if (!section || section.assessmentId !== assessmentId) throw errors.notFound('Section not found.');
      if (a.status !== 'draft') throw notDraft();
      const res = await assessmentRepo.reorderItems(assessmentId, sectionId, assessmentQuestionIds);
      if (res.notDraft) throw notDraft();
      if (res.result === 'mismatch') throw invalid('assessmentQuestionIds', 'assessmentQuestionIds phải liệt kê đúng và đủ mọi câu hiện có của section này, mỗi câu một lần (danh sách có thể đã cũ: hãy tải lại đề).');
      await audit(actor, 'assessment.reorder_questions', assessmentId, { sectionId, assessmentQuestionIds }, requestId);
      return staffView(await load(assessmentId));
    },

    // ----------------------------- Chọn câu thủ công -----------------------------
    async addQuestions(actor, assessmentId, sectionId, { questionIds }, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      const section = await assessmentRepo.findSection(sectionId);
      if (!section || section.assessmentId !== assessmentId) throw errors.notFound('Section not found.');
      if (a.status !== 'draft') throw notDraft();
      if (new Set(questionIds).size !== questionIds.length) throw invalid('questionIds', 'questionIds contains duplicates.');

      const found = new Map((await qbRepo.findQuestionsByIds(questionIds)).map((q) => [q.questionId, q]));
      const problems = [];
      for (const id of questionIds) {
        const q = found.get(id);
        // Câu không tồn tại và câu nháp của người khác cho CÙNG một thông báo, để không lộ sự tồn tại của câu nháp.
        const visible = q && (actor.role !== 'teacher' || q.status === 'published' || q.createdBy === actor.userId);
        if (!visible) problems.push(`Question ${id} was not found or is not available to you.`);
        else if (q.status === 'archived') problems.push(`Question ${id} is archived.`);
        else if (q.skillCode !== section.skillCode) problems.push(`Question ${id} is a ${q.skillCode} question but the section is ${section.skillCode}.`);
      }
      if (problems.length) throw errors.validation(problems.map((message) => ({ in: 'body', field: 'questionIds', message })));

      const existing = new Set(await assessmentRepo.questionIdsInAssessment(assessmentId));
      const dup = questionIds.filter((id) => existing.has(id));
      if (dup.length) throw errors.conflict(`Questions already in this assessment: ${dup.join(', ')}.`, 'QUESTION_ALREADY_ADDED');

      const res = await assessmentRepo.addQuestions({
        assessmentId, sectionId, items: questionIds.map((id) => ({ questionId: id, type: found.get(id).type, points: found.get(id).points })),
      });
      if (res.notDraft) throw notDraft();
      await audit(actor, 'assessment.add_questions', assessmentId, { sectionId, count: questionIds.length }, requestId);
      return staffView(await load(assessmentId));
    },
    async removeQuestion(actor, assessmentId, assessmentQuestionId, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      if (a.status !== 'draft') throw notDraft();
      const res = await assessmentRepo.removeItem(assessmentId, assessmentQuestionId);
      if (res.notDraft) throw notDraft();
      if (!res.result) throw errors.notFound('Question not found in this assessment.');
      await audit(actor, 'assessment.remove_question', assessmentId, { assessmentQuestionId }, requestId);
      return staffView(await load(assessmentId));
    },

    /**
     * Tạo đề TỰ ĐỘNG theo tiêu chí (ASSESS-03): chọn ngẫu nhiên trong các câu ĐÃ PUBLISH, bỏ câu đã có trong đề.
     * by="group" chọn cả nhóm (đoạn đọc/bài nghe) để câu không bị tách khỏi đoạn.
     * Kết quả tái lập được: seed (do client gửi hoặc server sinh) được ghi lại cùng tiêu chí trong selection_criteria_json.
     */
    async generate(actor, assessmentId, input, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      const section = await assessmentRepo.findSection(input.sectionId);
      if (!section || section.assessmentId !== assessmentId) throw invalid('sectionId', 'Section does not exist in this assessment.');
      if (a.status !== 'draft') throw notDraft();

      const exclude = await assessmentRepo.questionIdsInAssessment(assessmentId);
      const seed = input.seed ?? crypto.randomInt(0, 2147483647);
      const rand = seededRandom(seed);
      let chosenIds;
      if (input.by === 'group') {
        const groups = await qbRepo.listCandidateGroups({ skillCode: section.skillCode, topicId: input.topicId, excludeIds: exclude });
        if (groups.length < input.count) throw invalid('count', `Only ${groups.length} matching published group(s) are available (requested ${input.count}).`);
        const picked = shuffled(groups, rand).slice(0, input.count).sort((x, y) => x.groupId - y.groupId);
        chosenIds = picked.flatMap((g) => g.questionIds);
      } else {
        const cands = await qbRepo.listCandidateQuestions({
          skillCode: section.skillCode, topicId: input.topicId, difficulty: input.difficulty, type: input.type, groupId: input.groupId, excludeIds: exclude,
        });
        if (cands.length < input.count) throw invalid('count', `Only ${cands.length} matching published question(s) are available (requested ${input.count}).`);
        // Giữ các câu cùng nhóm đứng cạnh nhau theo thứ tự trong nhóm.
        chosenIds = shuffled(cands, rand).slice(0, input.count)
          .sort((x, y) => (x.groupId ?? 0) - (y.groupId ?? 0) || (x.groupPosition ?? 0) - (y.groupPosition ?? 0) || x.questionId - y.questionId)
          .map((c) => c.questionId);
      }
      const byId = new Map((await qbRepo.findQuestionsByIds(chosenIds)).map((q) => [q.questionId, q]));
      const res = await assessmentRepo.addQuestions({
        assessmentId, sectionId: section.sectionId, items: chosenIds.map((id) => ({ questionId: id, type: byId.get(id).type, points: byId.get(id).points })),
      });
      if (res.notDraft) throw notDraft();

      const entry = {
        sectionId: section.sectionId, by: input.by, count: input.count, seed, generatedAt: now().toISOString(),
        ...(input.topicId ? { topicId: input.topicId } : {}), ...(input.difficulty ? { difficulty: input.difficulty } : {}),
        ...(input.type ? { type: input.type } : {}), ...(input.groupId ? { groupId: input.groupId } : {}), addedQuestionIds: chosenIds,
      };
      const updated = await assessmentRepo.update(assessmentId, { selectionCriteria: [...(a.selectionCriteria ?? []), entry] });
      await audit(actor, 'assessment.generate', assessmentId, { sectionId: section.sectionId, by: input.by, count: chosenIds.length, seed }, requestId);
      return { generated: { count: chosenIds.length, questionIds: chosenIds, seed }, assessment: await staffView(updated) };
    },

    /**
     * Publish: kiểm tra đề đủ điều kiện rồi tạo SNAPSHOT (nội dung, đáp án, rubric, điểm, đoạn đọc/audio).
     * Việc kiểm tra câu hỏi nguồn và sao chép nằm trong một transaction có khóa ở repository.
     */
    async publish(actor, assessmentId, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      if (a.status !== 'draft') throw errors.conflict('Only a draft assessment can be published.', 'ASSESSMENT_NOT_DRAFT');

      const problems = [];
      const [sections, items] = await Promise.all([assessmentRepo.listSections(assessmentId), assessmentRepo.listItems(assessmentId)]);
      if (sections.length === 0) problems.push({ field: 'sections', message: 'Add at least one section.' });
      for (const s of sections) {
        if (!items.some((i) => i.sectionId === s.sectionId)) problems.push({ field: 'sections', message: `Section "${s.title}" has no questions.` });
      }
      if (a.closesAt && new Date(a.closesAt) <= now()) problems.push({ field: 'closesAt', message: 'closesAt is in the past; update it before publishing.' });
      if (a.classId) {
        const cls = await classRepo.findById(a.classId);
        if (!cls || cls.status === 'archived') throw errors.conflict('The class of this assessment is archived.');
      }
      if (problems.length) throw errors.validation(problems.map((p) => ({ in: 'body', ...p })));

      const result = await assessmentRepo.publish({ assessmentId, publishedAt: now() });
      if (!result.ok) {
        if (result.reason === 'not_draft') throw errors.conflict('Only a draft assessment can be published.', 'ASSESSMENT_NOT_DRAFT');
        throw errors.validation(result.problems.map((p) => ({ in: 'body', field: 'questions', message: `Question ${p.questionId}: ${PUBLISH_PROBLEM_TEXT[p.reason] ?? p.reason}.` })));
      }
      await audit(actor, 'assessment.publish', assessmentId, { sections: sections.length, questions: items.length }, requestId);
      return staffView(await load(assessmentId));
    },

    /** Nhân bản thành một đề NHÁP mới (cách duy nhất để "sửa" cấu trúc một đề đã publish, giữ nguyên lịch sử đề cũ). */
    async duplicate(actor, assessmentId, requestId) {
      const a = await load(assessmentId);
      await assertCanManage(actor, a);
      const [sections, items] = await Promise.all([assessmentRepo.listSections(assessmentId), assessmentRepo.listItems(assessmentId)]);
      const copy = await assessmentRepo.create({
        classId: a.classId, isPublicPractice: a.isPublicPractice, title: `${a.title} (copy)`.slice(0, 200), description: a.description, type: a.type,
        instructions: a.instructions, timeLimitMinutes: a.timeLimitMinutes, opensAt: null, closesAt: null, maxAttempts: a.maxAttempts,
        releasePolicy: a.releasePolicy, randomizeQuestions: a.randomizeQuestions, shuffleOptions: a.shuffleOptions, createdBy: actor.userId,
      });
      for (const s of sections) {
        const skillId = await qbRepo.findSkillIdByCode(s.skillCode);
        const created = await assessmentRepo.createSection({ assessmentId: copy.assessmentId, skillId, title: s.title, instructions: s.instructions, timeLimitMinutes: s.timeLimitMinutes });
        const mine = items.filter((i) => i.sectionId === s.sectionId && i.questionId != null);
        if (mine.length) {
          await assessmentRepo.addQuestions({ assessmentId: copy.assessmentId, sectionId: created.result, items: mine.map((i) => ({ questionId: i.questionId, type: i.type, points: i.points })) });
        }
      }
      await audit(actor, 'assessment.duplicate', copy.assessmentId, { sourceId: assessmentId }, requestId);
      return staffView(await load(copy.assessmentId));
    },
  };
}

module.exports = { createAssessmentService, seededRandom, shuffled };
