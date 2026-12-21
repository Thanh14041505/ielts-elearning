'use strict';
const { asyncHandler } = require('../utils/asyncHandler');

const COOKIE_NAME = 'refresh_token';
// Cookie chỉ gửi kèm các request tới /api/v1/auth => giảm bề mặt lộ token.
const COOKIE_PATH = '/api/v1/auth';

function createAuthController({ authService, config }) {
  const clientMeta = (req) => ({ ipAddress: req.ip, userAgent: (req.get('user-agent') || '').slice(0, 255) });

  // Refresh token đặt trong cookie HttpOnly: JavaScript phía trình duyệt (kể cả XSS) không đọc được.
  // SameSite (mặc định Lax) + CORS allowlist + body JSON (buộc preflight) là các lớp chống CSRF cho endpoint refresh.
  // Với COOKIE_SAMESITE=none (FE/BE khác domain) hai lớp còn lại vẫn chặn được request giả mạo từ trang lạ.
  const setRefreshCookie = (res, token, expiresAt) =>
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true, secure: config.auth.cookieSecure, sameSite: config.auth.cookieSameSite, path: COOKIE_PATH, expires: expiresAt,
    });
  const clearRefreshCookie = (res) =>
    res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: config.auth.cookieSecure, sameSite: config.auth.cookieSameSite, path: COOKIE_PATH });

  const sessionBody = ({ session, user }) => ({
    data: { tokenType: 'Bearer', accessToken: session.accessToken, expiresIn: session.expiresIn, user },
  });

  return {
    register: asyncHandler(async (req, res) => {
      const user = await authService.register(req.body);
      res.status(201).json({ data: user });
    }),

    login: asyncHandler(async (req, res) => {
      const result = await authService.login(req.body, clientMeta(req));
      setRefreshCookie(res, result.session.refreshToken, result.session.refreshExpiresAt);
      res.set('Cache-Control', 'private, no-store').json(sessionBody(result));
    }),

    refresh: asyncHandler(async (req, res) => {
      try {
        const result = await authService.refresh(req.cookies?.[COOKIE_NAME], clientMeta(req));
        setRefreshCookie(res, result.session.refreshToken, result.session.refreshExpiresAt);
        res.set('Cache-Control', 'private, no-store').json(sessionBody(result));
      } catch (err) {
        clearRefreshCookie(res); // token hỏng/hết hạn thì xóa cookie để FE chuyển về trang đăng nhập
        throw err;
      }
    }),

    logout: asyncHandler(async (req, res) => {
      await authService.logout(req.cookies?.[COOKIE_NAME]);
      clearRefreshCookie(res);
      res.status(204).end();
    }),

    changePassword: asyncHandler(async (req, res) => {
      const result = await authService.changePassword(req.auth.userId, req.body, clientMeta(req), req.id);
      // Phiên mới thay cho phiên cũ (đã bị thu hồi): đặt lại cookie refresh và trả access token mới như khi đăng nhập.
      setRefreshCookie(res, result.session.refreshToken, result.session.refreshExpiresAt);
      res.set('Cache-Control', 'private, no-store').json(sessionBody(result));
    }),

    me: asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'private, no-store').json({ data: await authService.me(req.auth.userId) });
    }),
  };
}

module.exports = { createAuthController };
