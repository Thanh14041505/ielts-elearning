'use strict';
const { errors } = require('../utils/errors');
const { buildPagination } = require('../utils/pagination');
const { validateQuestionPayload } = require('../modules/questionBank/questionSchemas');
const { toStaffQuestion, toStaffGroup } = require('../modules/questionBank/serializers');

// Các dạng chấm tự động được (Listening/Reading). Writing/Speaking có dạng riêng (essay, file_submission) chưa hỗ trợ.
const { allowedSkillsFor, isManualType, isMultiSelectType } = require('../modules/questionBank/questionTypes');

const toPublicTopic = (t) => ({ id: t.topicId, slug: t.slug, name: t.name, description: t.description ?? null });
const slugify = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/**
 * Quy tắc quyền của ngân hàng câu hỏi (PRD v1.1 mục 3):
 *  - Admin: toàn quyền. Manager: chỉ XEM (kể cả đáp án, để giám sát). Teacher: tạo mới; chỉ SỬA/lưu trữ mục do MÌNH tạo.
 *  - Teacher xem được mục đã publish của mọi người và mọi mục của chính mình (nháp, lưu trữ).
 *  - Học viên không có đường vào ngân hàng này (đáp án là dữ liệu nội bộ); route đã chặn, đề thi cho học viên đi qua serializer riêng.
 * Quyền xem ở danh sách được lọc ngay trong SQL (scope), quyền theo từng mục kiểm tra ở đây.
 */
function createQuestionBankService({ qbRepo, fileRepo, auditRepo }) {
  const scopeFor = (actor) => (actor.role === 'teacher' ? { type: 'shared', userId: actor.userId } : { type: 'all' });
  const canView = (actor, row) => actor.role !== 'teacher' || row.status === 'published' || row.createdBy === actor.userId;
  const assertCanView = (actor, row) => { if (!canView(actor, row)) throw errors.forbidden(); };
  const assertCanEdit = (actor, row) => {
    if (actor.role === 'admin' || (actor.role === 'teacher' && row.createdBy === actor.userId)) return;
    throw errors.forbidden('You can only modify items you created.');
  };
  const invalid = (field, message) => errors.validation([{ in: 'body', field, message }]);
  const audit = (actor, action, entityType, entityId, details, requestId) =>
    auditRepo.record({ actorId: actor.userId, action, entityType, entityId, details, requestId });

  async function skillIdOf(code) {
    const id = await qbRepo.findSkillIdByCode(code);
    if (!id) throw invalid('skillCode', `Unknown skill "${code}".`);
    return id;
  }
  async function assertTopic(topicId) {
    if (topicId != null && !(await qbRepo.findTopicById(topicId))) throw invalid('topicId', 'Topic does not exist.');
  }

  // Kiểm tra nội dung + đáp án theo schema của dạng câu hỏi (cấu trúc, đáp án nằm trong lựa chọn, giới hạn số từ...).
  function assertPayload(skillCode, type, content, answerKey) {
    const result = validateQuestionPayload({ type, content, answerKey });
    if (!result.ok) throw errors.validation(result.issues.map((i) => ({ in: 'body', field: i.path, message: i.message })));
    // Quy tắc kỹ năng theo dạng lấy từ nguồn duy nhất (questionTypes.allowedSkillsFor): dạng tự chấm chỉ cho Listening/Reading,
    // essay chỉ cho Writing. (M9c sẽ thêm file_submission chỉ cho Speaking.)
    if (!allowedSkillsFor(type).includes(skillCode)) {
      // Thông báo nói đúng kỹ năng được phép của dạng đó (essay: writing; file_submission: speaking; dạng tự chấm: listening hoặc reading).
      throw invalid('type', isManualType(type)
        ? `Type "${type}" is graded by a teacher and only valid for ${allowedSkillsFor(type).join(' or ')} questions.`
        : `Type "${type}" is auto-graded and only valid for ${allowedSkillsFor(type).join(' or ')} questions.`);
    }
    return result;
  }

  // Nhóm mà câu hỏi sẽ thuộc về: phải tồn tại, cùng kỹ năng, chưa lưu trữ, và người thêm phải có quyền sửa nhóm.
  async function resolveGroup(actor, groupId, skillCode) {
    const group = await qbRepo.findGroupDetail(groupId);
    if (!group) throw invalid('groupId', 'Group does not exist.');
    if (group.skillCode !== skillCode) throw invalid('groupId', `Group skill is "${group.skillCode}" but the question skill is "${skillCode}".`);
    if (group.status === 'archived') throw errors.conflict('Cannot add questions to an archived group.');
    assertCanEdit(actor, group);
    return group;
  }
  async function assertPositionFree(groupId, position, excludeQuestionId) {
    if (await qbRepo.positionTaken(groupId, position, excludeQuestionId)) {
      throw errors.conflict(`Position ${position} is already used by another question in this group.`, 'POSITION_TAKEN');
    }
  }

  // Audio của nhóm Listening: tệp phải do chính mình tải lên (Admin: bất kỳ), đúng mục đích, tồn tại.
  async function checkAudio(actor, audioFileId, skillCode) {
    if (skillCode !== 'listening') throw invalid('audioFileId', 'Audio can only be attached to listening groups.');
    const file = await fileRepo.findById(audioFileId);
    if (!file || file.status !== 'ready') throw invalid('audioFileId', 'File does not exist.');
    if (file.purpose !== 'listening_audio') throw invalid('audioFileId', 'Only files uploaded with purpose "listening_audio" can be attached.');
    if (actor.role !== 'admin' && file.uploadedBy !== actor.userId) throw errors.forbidden('You can only attach audio you uploaded.');
    return file;
  }
  // Tệp audio gắn vào nhóm thì nâng lên 'class' để sau này học viên đang làm bài nghe được (quyền thật do fileService kiểm tra).
  const promoteFile = (file) => (file && file.accessLevel === 'private' ? fileRepo.setAccessLevel(file.fileId, 'class') : undefined);

  return {
    async listSkills() { return (await qbRepo.listSkills()).map((s) => ({ id: s.skillId, code: s.code, name: s.name, description: s.description ?? null })); },
    async listTopics() { return (await qbRepo.listTopics()).map(toPublicTopic); },
    async createTopic(actor, input, requestId) {
      const slug = input.slug ?? slugify(input.name);
      if (!slug) throw invalid('name', 'Name must contain letters or digits.');
      const topic = await qbRepo.createTopic({ slug, name: input.name, description: input.description });
      await audit(actor, 'topic.create', 'topic', topic.topicId, { slug }, requestId);
      return toPublicTopic(topic);
    },

    // ---------------------------------- Nhóm câu hỏi ----------------------------------
    /**
     * Tạo nhóm; nếu có `questions` thì tạo luôn các câu con TRONG MỘT TRANSACTION (vị trí = thứ tự mảng, từ 1; kỹ năng theo nhóm).
     * Mọi câu được kiểm tra trước khi ghi, lỗi báo theo đường dẫn `questions[i].…` để form chỉ đúng chỗ sai.
     */
    async createGroup(actor, input, requestId) {
      const { questions = [], ...groupInput } = input;
      const skillId = await skillIdOf(groupInput.skillCode);
      await assertTopic(groupInput.topicId);
      const file = groupInput.audioFileId ? await checkAudio(actor, groupInput.audioFileId, groupInput.skillCode) : null;
      const children = [];
      for (const [i, q] of questions.entries()) {
        try {
          const payload = assertPayload(groupInput.skillCode, q.type, q.content, q.answerKey);
          await assertTopic(q.topicId);
          children.push({
            skillId, topicId: q.topicId ?? groupInput.topicId, groupPosition: i + 1, type: q.type, difficulty: q.difficulty,
            content: payload.content, answerKey: payload.answerKey, rubric: payload.rubric, explanation: q.explanation,
            points: q.points ?? (isManualType(q.type) ? 9 : isMultiSelectType(q.type) ? payload.content.selectCount : 1),
            status: q.status ?? groupInput.status, createdBy: actor.userId,
          });
        } catch (err) {
          if (Array.isArray(err.details) && err.details.length) err.details = err.details.map((d) => ({ ...d, field: `questions[${i}]${d.field ? `.${d.field}` : ''}` }));
          throw err;
        }
      }
      const base = { ...groupInput, skillId, createdBy: actor.userId };
      const group = children.length ? await qbRepo.createGroupWithQuestions(base, children) : await qbRepo.createGroup(base);
      await promoteFile(file);
      await audit(actor, 'question_group.create', 'question_group', group.groupId, { skill: groupInput.skillCode, status: groupInput.status, ...(children.length ? { questions: children.length } : {}) }, requestId);
      return toStaffGroup(group, children.length ? await qbRepo.listGroupQuestions(group.groupId) : undefined);
    },
    async listGroups(actor, query) {
      const { rows, total } = await qbRepo.listGroups({ ...query, scope: scopeFor(actor) });
      return { items: rows.map((g) => toStaffGroup(g)), pagination: buildPagination(query, total) };
    },
    async getGroup(actor, groupId) {
      const group = await qbRepo.findGroupDetail(groupId);
      if (!group) throw errors.notFound('Group not found.');
      assertCanView(actor, group);
      const questions = (await qbRepo.listGroupQuestions(groupId)).filter((q) => canView(actor, q));
      return toStaffGroup(group, questions);
    },
    async updateGroup(actor, groupId, input, requestId) {
      const existing = await qbRepo.findGroupDetail(groupId);
      if (!existing) throw errors.notFound('Group not found.');
      assertCanEdit(actor, existing);
      await assertTopic(input.topicId);
      const file = input.audioFileId ? await checkAudio(actor, input.audioFileId, existing.skillCode) : null;
      const updated = await qbRepo.updateGroup(groupId, input);
      await promoteFile(file);
      await audit(actor, 'question_group.update', 'question_group', groupId,
        { fields: Object.keys(input), ...(input.status ? { status: { from: existing.status, to: input.status } } : {}) }, requestId);
      return toStaffGroup(updated);
    },

    /**
     * Thay cả bộ câu con của nhóm trong MỘT transaction (soạn lại bộ ghép nối: thêm/bớt mục, đổi danh sách tiêu đề cho mọi mục).
     * Chặn (409) khi: có đề KHÔNG còn là nháp (đã xuất bản/lưu trữ) đang dùng các câu của nhóm; hoặc câu bị bỏ khỏi bộ vẫn nằm trong một đề
     * nháp (gỡ khỏi đề nháp trước, nếu không đề nháp sẽ không xuất bản được); hoặc bộ câu vừa bị người khác đổi (danh sách FE cầm đã cũ).
     * Câu được giữ lại (có questionId) giữ nguyên id nên đề nháp đang dùng chúng vẫn trỏ đúng và thấy nội dung mới.
     */
    async replaceGroupQuestions(actor, groupId, { questions }, requestId) {
      const group = await qbRepo.findGroupDetail(groupId);
      if (!group) throw errors.notFound('Group not found.');
      assertCanEdit(actor, group);
      if (group.status === 'archived') throw errors.conflict('Cannot change the questions of an archived group.');
      const existing = await qbRepo.listGroupQuestions(groupId);
      const byId = new Map(existing.map((q) => [q.questionId, q]));
      const skillId = await skillIdOf(group.skillCode);
      const seen = new Set();
      const items = [];
      for (const [i, q] of questions.entries()) {
        try {
          const ex = q.questionId ? byId.get(q.questionId) : null;
          if (q.questionId && !ex) throw invalid('questionId', 'Question does not belong to this group (or was archived).');
          if (q.questionId && seen.has(q.questionId)) throw invalid('questionId', 'Question is listed more than once.');
          if (ex && ex.type !== q.type) throw invalid('type', `Type of an existing question cannot change (it is "${ex.type}").`);
          if (q.questionId) seen.add(q.questionId);
          const payload = assertPayload(group.skillCode, q.type, q.content, q.answerKey);
          await assertTopic(q.topicId);
          items.push({
            questionId: q.questionId ?? null, skillId, topicId: q.topicId ?? ex?.topicId ?? group.topicId ?? null, groupPosition: i + 1, type: q.type, difficulty: q.difficulty,
            content: payload.content, answerKey: payload.answerKey, rubric: payload.rubric, explanation: q.explanation,
            // Điểm: không gửi thì câu cũ giữ điểm đang có (không âm thầm đặt lại điểm giáo viên đã chỉnh), câu mới theo mặc định của dạng.
            points: q.points ?? ex?.points ?? (isManualType(q.type) ? 9 : isMultiSelectType(q.type) ? payload.content.selectCount : 1),
            status: q.status ?? ex?.status ?? group.status, createdBy: actor.userId,
          });
        } catch (err) {
          if (Array.isArray(err.details) && err.details.length) err.details = err.details.map((d) => ({ ...d, field: `questions[${i}]${d.field ? `.${d.field}` : ''}` }));
          throw err;
        }
      }
      const res = await qbRepo.replaceGroupQuestions({ groupId, expectedIds: existing.map((q) => q.questionId), items });
      if (res.blocked === 'stale') throw errors.conflict('The questions of this group were changed by someone else. Reload the group and try again.', 'QUESTION_GROUP_CHANGED');
      if (res.blocked === 'published') throw errors.conflict(`These questions are used by assessments that are no longer drafts (#${res.assessmentIds.join(', #')}), so the group cannot be restructured. Create a new group instead.`, 'QUESTION_GROUP_IN_PUBLISHED_ASSESSMENT');
      if (res.blocked === 'draft') throw errors.conflict(`Questions that would be removed are still in draft assessments (#${res.assessmentIds.join(', #')}). Remove them from those drafts first.`, 'QUESTION_GROUP_IN_DRAFT_ASSESSMENT');
      await audit(actor, 'question_group.replace_questions', 'question_group', groupId,
        { kept: items.filter((x) => x.questionId).length, added: items.filter((x) => !x.questionId).length, archived: res.archivedIds.length }, requestId);
      return toStaffGroup(await qbRepo.findGroupDetail(groupId), await qbRepo.listGroupQuestions(groupId));
    },

    // ---------------------------------- Câu hỏi ----------------------------------
    async createQuestion(actor, input, requestId) {
      const skillId = await skillIdOf(input.skillCode);
      const payload = assertPayload(input.skillCode, input.type, input.content, input.answerKey);
      await assertTopic(input.topicId);

      let groupId = null; let groupPosition = null;
      if (input.groupId !== undefined) {
        await resolveGroup(actor, input.groupId, input.skillCode);
        groupId = input.groupId;
        groupPosition = input.groupPosition ?? (await qbRepo.nextGroupPosition(groupId));
        await assertPositionFree(groupId, groupPosition, 0);
      } else if (input.groupPosition !== undefined) {
        throw invalid('groupPosition', 'groupPosition requires groupId.');
      }
      const question = await qbRepo.createQuestion({
        skillId, topicId: input.topicId, groupId, groupPosition, type: input.type, difficulty: input.difficulty,
        content: payload.content, answerKey: payload.answerKey, rubric: payload.rubric, explanation: input.explanation,
        // Điểm mặc định theo dạng: tự chấm 1 điểm/câu; chọn nhiều đáp án = N điểm (mỗi đáp án đúng 1 điểm, như IELTS); essay 9 điểm (khớp thang 0-9 của rubric nên điểm câu = trung bình tiêu chí).
        points: input.points ?? (isManualType(input.type) ? 9 : isMultiSelectType(input.type) ? payload.content.selectCount : 1), status: input.status, createdBy: actor.userId,
      });
      // Audit không ghi nội dung/đáp án.
      await audit(actor, 'question.create', 'question', question.questionId, { type: input.type, skill: input.skillCode, status: input.status }, requestId);
      return toStaffQuestion(question);
    },

    async listQuestions(actor, query) {
      const { mine, ...filters } = query;
      const { rows, total } = await qbRepo.listQuestions({ ...filters, scope: scopeFor(actor), mineUserId: mine ? actor.userId : undefined });
      return { items: rows.map(toStaffQuestion), pagination: buildPagination(query, total) };
    },
    async getQuestion(actor, questionId) {
      const q = await qbRepo.findQuestionDetail(questionId);
      if (!q) throw errors.notFound('Question not found.');
      assertCanView(actor, q);
      return toStaffQuestion(q);
    },

    async updateQuestion(actor, questionId, input, requestId) {
      const existing = await qbRepo.findQuestionDetail(questionId);
      if (!existing) throw errors.notFound('Question not found.');
      assertCanEdit(actor, existing);
      const fields = { ...input };

      // Nội dung/đáp án được kiểm tra LẠI trên bản gộp (PATCH có thể chỉ gửi một trong hai).
      if (input.content !== undefined || input.answerKey !== undefined) {
        const payload = assertPayload(existing.skillCode, existing.type, input.content ?? existing.content, input.answerKey ?? existing.answerKey);
        fields.content = payload.content; fields.answerKey = payload.answerKey;
      }
      if (input.topicId !== undefined) await assertTopic(input.topicId);

      if (input.groupId === null) {
        fields.groupPosition = null; // rời khỏi nhóm thì không còn vị trí
      } else if (input.groupId !== undefined) {
        await resolveGroup(actor, input.groupId, existing.skillCode);
        const sameGroup = existing.groupId === input.groupId;
        fields.groupPosition = input.groupPosition ?? (sameGroup ? existing.groupPosition : await qbRepo.nextGroupPosition(input.groupId));
        await assertPositionFree(input.groupId, fields.groupPosition, questionId);
      } else if (input.groupPosition !== undefined) {
        if (existing.groupId === null) throw invalid('groupPosition', 'groupPosition requires the question to belong to a group.');
        await assertPositionFree(existing.groupId, input.groupPosition, questionId);
      }
      const updated = await qbRepo.updateQuestion(questionId, fields);
      await audit(actor, 'question.update', 'question', questionId,
        { fields: Object.keys(input), ...(input.status ? { status: { from: existing.status, to: input.status } } : {}) }, requestId);
      return toStaffQuestion(updated);
    },
  };
}

module.exports = { createQuestionBankService, slugify };
