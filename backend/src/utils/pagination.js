'use strict';
const { z } = require('zod');

// Schema dùng chung cho query ?page=&pageSize= ; giới hạn pageSize để tránh tải cả bảng trong một request.
const paginationQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

function toOffset({ page, pageSize }) {
  return (page - 1) * pageSize;
}

function buildPagination({ page, pageSize }, totalItems) {
  return { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

module.exports = { paginationQuery, toOffset, buildPagination };
