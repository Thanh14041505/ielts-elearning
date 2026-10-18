'use strict';
const bcrypt = require('bcryptjs');
const { errors } = require('../utils/errors');
const { toPublicUser } = require('../utils/userDto');
const { buildPagination } = require('../utils/pagination');

// Field chỉ Admin được đổi. Người dùng thường tự sửa hồ sơ chỉ được fullName và phone.
const ADMIN_ONLY_FIELDS = ['email', 'roleCode'];

function createUserService({ userRepo, refreshTokenRepo, auditRepo, config, now = () => new Date() }) {
  const isAdmin = (actor) => actor.role === 'admin';

  return {
    async list(query) {
      const { rows, total } = await userRepo.list(query);
      return { items: rows.map(toPublicUser), pagination: buildPagination(query, total) };
    },

    async create(actor, input, requestId) {
      const passwordHash = await bcrypt.hash(input.password, config.auth.bcryptRounds);
      const user = await userRepo.createWithRole({
        email: input.email, passwordHash, fullName: input.fullName, phone: input.phone, roleCode: input.roleCode,
      });
      await auditRepo.record({
        actorId: actor.userId, action: 'user.create', entityType: 'user', entityId: user.userId,
        details: { roleCode: input.roleCode }, requestId,
      });
      return toPublicUser(user);
    },

    /**
     * Quyền theo tài nguyên: Admin xem được mọi user; người khác chỉ xem chính mình.
     * Trả 403 (không phải 404) vì sự tồn tại của user id không phải bí mật đáng giấu ở mức này.
     */
    async getById(actor, userId) {
      if (!isAdmin(actor) && actor.userId !== userId) throw errors.forbidden();
      const user = await userRepo.findById(userId);
      if (!user) throw errors.notFound('User not found.');
      return toPublicUser(user);
    },

    async update(actor, userId, input, requestId) {
      const self = actor.userId === userId;
      if (!isAdmin(actor) && !self) throw errors.forbidden();
      // Chống leo thang đặc quyền: người thường gửi email/roleCode (dù là của chính mình) bị từ chối.
      if (!isAdmin(actor) && ADMIN_ONLY_FIELDS.some((f) => f in input)) {
        throw errors.forbidden('Only an administrator can change these fields.');
      }
      // Admin không tự đổi vai trò của chính mình (tránh tự hạ quyền làm hệ thống mất Admin cuối cùng).
      if (self && 'roleCode' in input) throw errors.forbidden('You cannot change your own role.');

      const existing = await userRepo.findById(userId);
      if (!existing) throw errors.notFound('User not found.');

      const updated = await userRepo.update(userId, input);
      if ('roleCode' in input && input.roleCode !== existing.roleCode) {
        await auditRepo.record({
          actorId: actor.userId, action: 'user.change_role', entityType: 'user', entityId: userId,
          details: { from: existing.roleCode, to: input.roleCode }, requestId,
        });
      }
      return toPublicUser(updated);
    },

    async setStatus(actor, userId, status, requestId) {
      // Admin không tự khóa chính mình, tránh tự đăng xuất vĩnh viễn khỏi hệ thống.
      if (actor.userId === userId) throw errors.forbidden('You cannot change your own account status.');
      const existing = await userRepo.findById(userId);
      if (!existing) throw errors.notFound('User not found.');

      const updated = await userRepo.update(userId, { status });
      // Khóa/lưu trữ thì thu hồi ngay mọi refresh token để phiên không thể gia hạn.
      if (status !== 'active') await refreshTokenRepo.revokeAllForUser(userId, now());
      await auditRepo.record({
        actorId: actor.userId, action: 'user.set_status', entityType: 'user', entityId: userId,
        details: { from: existing.status, to: status }, requestId,
      });
      return toPublicUser(updated);
    },
  };
}

module.exports = { createUserService };
