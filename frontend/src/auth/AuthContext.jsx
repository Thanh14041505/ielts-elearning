import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { refreshSession, setAccessToken, setSessionExpiredHandler } from '../api/client';
import { authApi } from '../api/services';
import { setMockActor } from '../api/mock/attemptsMock';
import { setActor } from '../api/real/actor';

const AuthContext = createContext(null);

/**
 * Giữ user đang đăng nhập. Access token chỉ ở bộ nhớ, nên khi tải lại trang
 * ta khôi phục phiên bằng POST /auth/refresh (cookie HttpOnly còn hạn thì thành công).
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSessionExpiredHandler(() => setUser(null));
    refreshSession()
      .then((session) => setUser(session.user))
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, []);

  // API giả (mock) cần biết ai đang đăng nhập; backend thật tự đọc từ token nên không cần dòng này.
  // Gán ngay khi render (không dùng useEffect) vì effect của trang con chạy TRƯỚC effect của provider.
  setMockActor(user);
  setActor(user);

  const login = useCallback(async (identifier, password) => {
    const session = await authApi.login(identifier, password);
    setAccessToken(session.accessToken);
    setUser(session.user);
    return session.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const reloadUser = useCallback(async () => {
    const me = await authApi.me();
    setUser(me);
    return me;
  }, []);

  const value = useMemo(() => ({ user, ready, login, logout, reloadUser }), [user, ready, login, logout, reloadUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải dùng bên trong <AuthProvider>');
  return ctx;
}
