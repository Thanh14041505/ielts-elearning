'use strict';
const { isInternalEmail, studentUsername } = require('./studentIdentity');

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
    username: u.roleCode === 'student' ? studentUsername(u.userId) : null,
    hasContactEmail: !isInternalEmail(u.email),
    dateOfBirth: u.roleCode === 'student' ? u.dateOfBirth ?? null : null,
    placeOfBirth: u.roleCode === 'student' ? u.placeOfBirth ?? null : null,
    role: u.roleCode,
    status: u.status,
    lastLoginAt: u.lastLoginAt ?? null,
    createdAt: u.createdAt,
  };
}

module.exports = { toPublicUser };
