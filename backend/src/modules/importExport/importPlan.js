'use strict';
/**
 * Quyết định "ghi gì" cho một lần import ngân hàng câu hỏi (M12). Hàm THUẦN: nhận dữ liệu đã phân tích (questionExcel)
 * và hiện trạng DB của các mã liên quan (do repository đọc và KHÓA trong transaction), trả về danh sách thao tác + lỗi theo dòng.
 *
 * Vì sao tách khỏi repository: repository chỉ lo khóa/đọc/ghi SQL; mọi QUY TẮC (ai được cập nhật cái gì, cái gì không đổi được,
 * vị trí câu trong nhóm) nằm ở MỘT nơi này, nên bản MySQL và bản giả lập trong test cho cùng quyết định.
 *
 * Quy tắc (đồng bộ với API tạo/sửa thủ công, xem questionBankService):
 *  - Mã đã có trong hệ thống => CẬP NHẬT (import lại không tạo trùng). Chỉ chủ sở hữu hoặc Admin được cập nhật.
 *  - skillCode và type của câu KHÔNG đổi sau khi tạo (PRD mục 11); kỹ năng của nhóm cũng không đổi.
 *  - Câu chỉ vào được nhóm do mình sở hữu (hoặc Admin), cùng kỹ năng, chưa lưu trữ.
 *  - Thứ tự trong nhóm = thứ tự dòng trong tệp: nhóm mới bắt đầu từ 1; nhóm đã có thì nối tiếp sau vị trí lớn nhất hiện tại;
 *    câu đã có và vẫn ở nhóm cũ giữ nguyên vị trí.
 *  - Cập nhật KHÔNG đổi `status` (không tự xuất bản lại câu đã lưu trữ); câu/nhóm mới nhận `status` của lần import.
 */
function decideImport({ actor, status, groups, questions, existingGroups, existingQuestions, maxPositions }) {
  const errors = [];
  const canEdit = (createdBy) => actor.isAdmin || createdBy === actor.userId;
  const E = (ref, field, message) => errors.push({ sheet: ref.sheet, row: ref.row, field, message });

  const groupOps = []; const questionOps = [];
  const counts = { groupsCreated: 0, groupsUpdated: 0, questionsCreated: 0, questionsUpdated: 0 };
  // Trạng thái từng nhóm sẽ tham gia: { skillCode, groupId|null (null = sẽ tạo mới), next (vị trí kế tiếp), invalid }.
  const state = new Map();
  const startPos = (groupId) => (groupId ? (maxPositions.get(groupId) ?? 0) + 1 : 1);

  for (const g of groups) {
    const ex = existingGroups.get(g.externalId);
    if (!ex) {
      groupOps.push({ kind: 'insert', ref: g.ref, externalId: g.externalId, skillCode: g.skillCode, title: g.title, instructions: g.instructions, passageText: g.passageText, topicId: g.topicId, status });
      state.set(g.externalId, { skillCode: g.skillCode, groupId: null, next: 1 });
      counts.groupsCreated += 1; continue;
    }
    let bad = false;
    if (!canEdit(ex.createdBy)) { E(g.ref, 'externalId', `Group "${g.externalId}" already exists and belongs to another user.`); bad = true; }
    else if (ex.skillCode !== g.skillCode) { E(g.ref, 'skillCode', `Group "${g.externalId}" is a ${ex.skillCode} group; its skill cannot change.`); bad = true; }
    else if (ex.status === 'archived') { E(g.ref, 'externalId', `Group "${g.externalId}" is archived; restore it before importing into it.`); bad = true; }
    state.set(g.externalId, { skillCode: ex.skillCode, groupId: ex.groupId, next: startPos(ex.groupId), invalid: bad });
    if (!bad) {
      groupOps.push({ kind: 'update', ref: g.ref, groupId: ex.groupId, externalId: g.externalId, title: g.title, instructions: g.instructions, passageText: g.passageText, topicId: g.topicId });
      counts.groupsUpdated += 1;
    }
  }

  for (const q of questions) {
    let invalid = false;
    let gs = null;
    if (q.groupExternalId) {
      gs = state.get(q.groupExternalId);
      if (!gs) {
        // Nhóm không nằm trong tệp: phải là nhóm ĐÃ CÓ trong hệ thống (tìm theo mã) và mình được phép thêm câu vào.
        const ex = existingGroups.get(q.groupExternalId);
        if (!ex) { E(q.ref, 'groupExternalId', `Group "${q.groupExternalId}" is not in the Groups sheet and does not exist in the system.`); invalid = true; }
        else if (!canEdit(ex.createdBy)) { E(q.ref, 'groupExternalId', `Group "${q.groupExternalId}" belongs to another user; you cannot add questions to it.`); invalid = true; }
        else if (ex.status === 'archived') { E(q.ref, 'groupExternalId', `Group "${q.groupExternalId}" is archived.`); invalid = true; }
        else { gs = { skillCode: ex.skillCode, groupId: ex.groupId, next: startPos(ex.groupId) }; state.set(q.groupExternalId, gs); }
      }
      if (gs && !gs.invalid && gs.skillCode !== q.skillCode) { E(q.ref, 'groupExternalId', `Group "${q.groupExternalId}" is a ${gs.skillCode} group but the question skill is ${q.skillCode}.`); invalid = true; }
      if (gs?.invalid) invalid = true; // lỗi đã được báo ở dòng của nhóm; không báo lặp
    }

    const ex = existingQuestions.get(q.externalId);
    if (ex) {
      if (!canEdit(ex.createdBy)) { E(q.ref, 'externalId', `Question "${q.externalId}" already exists and belongs to another user.`); invalid = true; }
      else if (ex.skillCode !== q.skillCode) { E(q.ref, 'skillCode', `Question "${q.externalId}" is a ${ex.skillCode} question; its skill cannot change.`); invalid = true; }
      else if (ex.type !== q.type) { E(q.ref, 'type', `Question "${q.externalId}" has type ${ex.type}; its type cannot change.`); invalid = true; }
    }
    if (invalid) continue;

    // Vị trí trong nhóm.
    let groupPosition = null;
    if (gs) {
      if (ex && ex.groupId && gs.groupId === ex.groupId) groupPosition = ex.groupPosition; // vẫn ở nhóm cũ: giữ vị trí
      else { groupPosition = gs.next; gs.next += 1; }
    }
    const base = { ref: q.ref, externalId: q.externalId, difficulty: q.difficulty, topicId: q.topicId, groupKey: q.groupExternalId, groupPosition, content: q.content, answerKey: q.answerKey, explanation: q.explanation, points: q.points };
    if (ex) { questionOps.push({ kind: 'update', questionId: ex.questionId, ...base }); counts.questionsUpdated += 1; }
    else { questionOps.push({ kind: 'insert', skillCode: q.skillCode, type: q.type, status, ...base }); counts.questionsCreated += 1; }
  }
  // Sắp lỗi theo vị trí trong tệp (sheet rồi dòng) để người dùng sửa từ trên xuống.
  errors.sort((a, b) => String(a.sheet).localeCompare(String(b.sheet)) || (a.row ?? 0) - (b.row ?? 0));
  return { errors, groupOps, questionOps, counts };
}

module.exports = { decideImport };
