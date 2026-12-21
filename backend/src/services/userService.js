'use strict';
const bcrypt = require('bcryptjs');
const { errors } = require('../utils/errors');
const { toPublicUser } = require('../utils/userDto');
const { buildPagination } = require('../utils/pagination');
const { generateTemporaryPassword } = require('../utils/passwords');

// Field chỉ Admin được đổi. Người dùng thường tự sửa hồ sơ chỉ được fullName và phone.
const { isInternalEmail } = require('../utils/studentIdentity');
const PROFILE_FIELDS = ['dateOfBirth', 'placeOfBirth'];
const ADMIN_ONLY_FIELDS = ['email', 'roleCode', ...PROFILE_FIELDS];
const changesProfile = (input) => PROFILE_FIELDS.some((field) => field in input);

function createUserService({ userRepo, refreshTokenRepo, loginEventRepo, auditRepo, config, now = () => new Date() }) {
  const isAdmin = (actor) => actor.role === 'admin';

  return {
    async list(query) {
      const { rows, total } = await userRepo.list(query);
      return { items: rows.map(toPublicUser), pagination: buildPagination(query, total) };
    },

    async create(actor, input, requestId) {
      if (input.roleCode !== 'student' && changesProfile(input)) {
        throw errors.forbidden('Birth profile fields are only available for students.');
      }
      const passwordHash = await bcrypt.hash(input.password, config.auth.bcryptRounds);
      const user = await userRepo.createWithRole({
        email: input.email, passwordHash, fullName: input.fullName, phone: input.phone, roleCode: input.roleCode,
        dateOfBirth: input.dateOfBirth, placeOfBirth: input.placeOfBirth,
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

      if (isInternalEmail(existing.email) && ('email' in input || (input.roleCode && input.roleCode !== 'student'))) {
        throw errors.forbidden('An internal student account must keep its email and student role.');
      }
      if (changesProfile(input) && (existing.roleCode !== 'student' || (input.roleCode && input.roleCode !== 'student'))) {
        throw errors.forbidden('Birth profile fields are only available for students.');
      }

      const updated = await userRepo.update(userId, input);
      if ('roleCode' in input && input.roleCode !== existing.roleCode) {
        await auditRepo.record({
          actorId: actor.userId, action: 'user.change_role', entityType: 'user', entityId: userId,
          details: { from: existing.roleCode, to: input.roleCode }, requestId,
        });
      }
      return toPublicUser(updated);
    },

    /**
     * Admin đặt lại mật khẩu cho người khác: server sinh mật khẩu tạm, trả về MỘT lần duy nhất trong response
     * (DB chỉ giữ hash, không có cách xem lại). Thu hồi mọi phiên của người đó để người đang giữ mật khẩu cũ bị đăng xuất.
     * Không cho Admin dùng đường này cho chính mình: tự đổi phải qua POST /auth/change-password (cần mật khẩu hiện tại),
     * tránh một token Admin bị lộ biến thành quyền tự đặt mật khẩu mới mà không cần biết mật khẩu cũ.
     */
    async resetPassword(actor, userId, requestId) {
      if (actor.userId === userId) throw errors.forbidden('Use change-password to change your own password.');
      const existing = await userRepo.findById(userId);
      if (!existing) throw errors.notFound('User not found.');

      const temporaryPassword = generateTemporaryPassword();
      await userRepo.updatePasswordHash(userId, await bcrypt.hash(temporaryPassword, config.auth.bcryptRounds));
      await refreshTokenRepo.revokeAllForUser(userId, now());
      await auditRepo.record({
        actorId: actor.userId, action: 'user.reset_password', entityType: 'user', entityId: userId, requestId,
      });
      return { user: toPublicUser(existing), temporaryPassword };
    },

    /**
     * Nhật ký đăng nhập của một tài khoản (AUTH-05): chỉ Admin (route đã chặn), dùng để phát hiện dò mật khẩu/đăng nhập bất thường.
     * Chỉ trả những gì cần để điều tra (thời điểm, kết quả, lý do thất bại, IP, trình duyệt). Không có mật khẩu/token vì chưa bao giờ được ghi.
     */
    async listLoginEvents(userId, query) {
      if (!(await userRepo.findById(userId))) throw errors.notFound('User not found.');
      const { rows, total } = await loginEventRepo.listByUser({ userId, success: query.success, page: query.page, pageSize: query.pageSize });
      const items = rows.map((e) => ({
        id: e.eventId, success: e.success, failureReason: e.failureReason ?? null, ipAddress: e.ipAddress ?? null,
        userAgent: e.userAgent ?? null, createdAt: e.createdAt instanceof Date ? e.createdAt.toISOString() : e.createdAt,
      }));
      return { items, pagination: buildPagination(query, total) };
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
