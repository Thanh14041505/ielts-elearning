'use strict';
const { asyncHandler } = require('../utils/asyncHandler');

// Controller chỉ ánh xạ HTTP <-> service; không chứa logic nghiệp vụ.
function createUserController({ userService }) {
  return {
    list: asyncHandler(async (req, res) => {
      const { items, pagination } = await userService.list(req.query);
      res.json({ data: items, pagination });
    }),
    create: asyncHandler(async (req, res) => {
      res.status(201).json({ data: await userService.create(req.auth, req.body, req.id) });
    }),
    getOne: asyncHandler(async (req, res) => {
      res.json({ data: await userService.getById(req.auth, req.params.id) });
    }),
    update: asyncHandler(async (req, res) => {
      res.json({ data: await userService.update(req.auth, req.params.id, req.body, req.id) });
    }),
    setStatus: asyncHandler(async (req, res) => {
      res.json({ data: await userService.setStatus(req.auth, req.params.id, req.body.status, req.id) });
    }),
  };
}

module.exports = { createUserController };
