'use strict';
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const { errors } = require('../utils/errors');
const { signAccessToken, generateRefreshToken, hashToken } = require('../utils/tokens');
const { toPublicUser } = require('../utils/userDto');
const { isInternalEmail, usernameId } = require('../utils/studentIdentity');

// Hai request refresh song song (vd mở 2 tab cùng lúc) có thể dùng cùng một token cũ.
// Trong khoảng ân hạn này, token cũ đã bị thu hồi chỉ bị từ chối chứ KHÔNG coi là bị đánh cắp.
const REUSE_GRACE_MS = 10_000;

function createAuthService({ userRepo, refreshTokenRepo, loginEventRepo, auditRepo, config, now = () => new Date() }) {
  const { auth } = config;

  // Hash giả để so sánh khi email không tồn tại: thời gian phản hồi giống trường hợp email có thật,
  // kẻ tấn công không dò được email nào đã đăng ký qua độ trễ.
  const dummyHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), auth.bcryptRounds);

  async function startSession(user, meta) {
    const accessToken = signAccessToken({ userId: user.userId, role: user.roleCode }, auth);
    const refresh = generateRefreshToken();
    const expiresAt = new Date(now().getTime() + auth.refreshTtlDays * 86_400_000);
    await refreshTokenRepo.create({ userId: user.userId, tokenHash: refresh.hash, expiresAt, ...meta });
    return { accessToken, expiresIn: auth.accessTtlSeconds, refreshToken: refresh.token, refreshExpiresAt: expiresAt };
  }

  return {
    /**
     * Đăng ký công khai: LUÔN tạo Student. Vai trò được gán cứng ở đây,
     * không có đường nào để client truyền role (validator còn từ chối field lạ).
     */
    async register({ email, password, fullName, phone }) {
      const passwordHash = await bcrypt.hash(password, auth.bcryptRounds);
      const user = await userRepo.createWithRole({ email, passwordHash, fullName, phone, roleCode: 'student' });
      return toPublicUser(user);
    },

    async login({ email, username, password }, meta = {}) {
      const identifier = username ?? email;
      const candidate = username
        ? await userRepo.findById(usernameId(username))
        : isInternalEmail(email) ? null : await userRepo.findByEmail(email);
      const user = username && candidate?.roleCode !== 'student' ? null : candidate;
      const passwordOk = await bcrypt.compare(password, user ? user.passwordHash : dummyHash);

      const fail = async (reason, userId) => {
        await loginEventRepo.record({ userId, emailAttempted: identifier, success: false, failureReason: reason, ...eventMeta(meta) });
      };

      if (!user || !passwordOk) {
        await fail(user ? 'bad_password' : username ? 'unknown_username' : 'unknown_email', user?.userId);
        // Cùng một thông báo cho "sai email" và "sai mật khẩu" để không lộ email nào tồn tại.
        throw errors.unauthenticated('Account or password is incorrect.');
      }
      // Chỉ báo "tài khoản bị khóa" SAU khi mật khẩu đúng, tránh lộ trạng thái tài khoản cho người lạ.
      if (user.status !== 'active') {
        await fail('account_not_active', user.userId);
        throw errors.forbidden('This account is locked or disabled.', 'ACCOUNT_LOCKED');
      }

      const session = await startSession(user, meta);
      await userRepo.touchLastLogin(user.userId, now());
      await loginEventRepo.record({ userId: user.userId, emailAttempted: identifier, success: true, ...eventMeta(meta) });
      return { session, user: toPublicUser(user) };
    },

    /**
     * Refresh có xoay vòng (rotation): mỗi lần dùng, token cũ bị thu hồi và cấp token mới.
     * Nếu một token ĐÃ thu hồi bị đem ra dùng lại (ngoài khoảng ân hạn) => nghi bị đánh cắp,
     * thu hồi toàn bộ phiên của user đó.
     */
    async refresh(rawToken, meta = {}) {
      if (!rawToken) throw errors.unauthenticated('Refresh token is missing.');
      const stored = await refreshTokenRepo.findByHash(hashToken(rawToken));
      if (!stored) throw errors.unauthenticated('Refresh token is invalid.');

      const t = now();
      if (stored.revokedAt) {
        if (t.getTime() - new Date(stored.revokedAt).getTime() > REUSE_GRACE_MS) {
          await refreshTokenRepo.revokeAllForUser(stored.userId, t);
        }
        throw errors.unauthenticated('Refresh token is invalid.');
      }
      if (new Date(stored.expiresAt) <= t) throw errors.unauthenticated('Refresh token has expired.');

      const user = await userRepo.findById(stored.userId);
      // Tài khoản bị khóa/lưu trữ không được nối dài phiên.
      if (!user || user.status !== 'active') {
        await refreshTokenRepo.revokeAllForUser(stored.userId, t);
        throw errors.unauthenticated('Session is no longer valid.');
      }

      const next = generateRefreshToken();
      const expiresAt = new Date(t.getTime() + auth.refreshTtlDays * 86_400_000);
      const rotated = await refreshTokenRepo.rotate({
        oldTokenId: stored.tokenId,
        revokedAt: t,
        next: { userId: user.userId, tokenHash: next.hash, expiresAt, ...meta },
      });
      if (rotated === null) throw errors.unauthenticated('Refresh token is invalid.'); // thua cuộc đua với request song song

      return {
        session: {
          accessToken: signAccessToken({ userId: user.userId, role: user.roleCode }, auth),
          expiresIn: auth.accessTtlSeconds,
          refreshToken: next.token,
          refreshExpiresAt: expiresAt,
        },
        user: toPublicUser(user),
      };
    },

    // Đăng xuất luôn thành công (idempotent): token không tồn tại cũng không báo lỗi.
    async logout(rawToken) {
      if (rawToken) await refreshTokenRepo.revokeByHash(hashToken(rawToken), now());
    },

    /**
     * Đổi mật khẩu của CHÍNH MÌNH (cần mật khẩu hiện tại).
     * - Thu hồi MỌI refresh token rồi cấp phiên mới cho thiết bị đang đổi: các thiết bị khác không gia hạn được phiên nữa,
     *   còn thiết bị này không bị văng ra. (Access token cũ ở thiết bị khác vẫn dùng được tối đa ACCESS_TOKEN_TTL_SECONDS vì là stateless.)
     * - Sai mật khẩu hiện tại trả 422 (không phải 401): FE tự refresh/đăng xuất khi gặp 401, mà ở đây người dùng vẫn đang đăng nhập hợp lệ.
     */
    async changePassword(userId, { currentPassword, newPassword }, meta = {}, requestId) {
      const user = await userRepo.findById(userId);
      if (!user || user.status !== 'active') throw errors.unauthenticated('Session is no longer valid.');

      const ok = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!ok) {
        throw errors.validation([{ in: 'body', field: 'currentPassword', message: 'Mật khẩu hiện tại không đúng' }]);
      }
      if (await bcrypt.compare(newPassword, user.passwordHash)) {
        throw errors.validation([{ in: 'body', field: 'newPassword', message: 'Mật khẩu mới phải khác mật khẩu hiện tại' }]);
      }

      await userRepo.updatePasswordHash(userId, await bcrypt.hash(newPassword, auth.bcryptRounds));
      await refreshTokenRepo.revokeAllForUser(userId, now());
      const session = await startSession(user, meta);
      // Audit KHÔNG ghi mật khẩu (cũ hay mới), chỉ ghi sự kiện.
      await auditRepo.record({ actorId: userId, action: 'user.change_password', entityType: 'user', entityId: userId, requestId });
      return { session, user: toPublicUser(user) };
    },

    async me(userId) {
      const user = await userRepo.findById(userId);
      if (!user || user.status !== 'active') throw errors.unauthenticated('Session is no longer valid.');
      return toPublicUser(user);
    },
  };
}

function eventMeta(meta) {
  return { ipAddress: meta.ipAddress, userAgent: meta.userAgent };
}

module.exports = { createAuthService };
