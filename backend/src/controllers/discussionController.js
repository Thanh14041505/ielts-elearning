'use strict';
const { asyncHandler: h } = require('../utils/asyncHandler');

// Controller chỉ ánh xạ HTTP; mọi quy tắc nằm ở discussionService.
function createDiscussionController({ discussionService: s }) {
  return {
    list: h(async (req, res) => { const { items, pagination } = await s.list(req.auth, req.params.classId, req.query); res.json({ data: items, pagination }); }),
    create: h(async (req, res) => res.status(201).json({ data: await s.create(req.auth, req.params.classId, req.body, req.id) })),
    get: h(async (req, res) => { const { data, pagination } = await s.get(req.auth, req.params.threadId, req.query); res.json({ data, pagination }); }),
    update: h(async (req, res) => res.json({ data: await s.update(req.auth, req.params.threadId, req.body, req.id) })),
    remove: h(async (req, res) => { await s.remove(req.auth, req.params.threadId, req.id); res.status(204).end(); }),
    reply: h(async (req, res) => res.status(201).json({ data: await s.addReply(req.auth, req.params.threadId, req.body, req.id) })),
    replyUpdate: h(async (req, res) => res.json({ data: await s.setReplyStatus(req.auth, req.params.threadId, req.params.replyId, req.body.status, req.id) })),
    replyRemove: h(async (req, res) => { await s.removeReply(req.auth, req.params.threadId, req.params.replyId, req.id); res.status(204).end(); }),
  };
}

module.exports = { createDiscussionController };
