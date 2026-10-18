'use strict';

/**
 * DTO công khai của user. ĐÂY là nơi duy nhất quyết định field nào được ra ngoài:
 * không có passwordHash, không có token. Mọi response chứa user phải đi qua hàm này.
 */
function toPublicUser(u) {
  return {
    id: u.userId,
    email: u.email,
    fullName: u.fullName,
    phone: u.phone ?? null,
    role: u.roleCode,
    status: u.status,
    lastLoginAt: u.lastLoginAt ?? null,
    createdAt: u.createdAt,
  };
}

module.exports = { toPublicUser };
