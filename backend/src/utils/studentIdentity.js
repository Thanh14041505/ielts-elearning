'use strict';
const INTERNAL_EMAIL_DOMAIN = '@accounts.invalid';

const isInternalEmail = (email) => email.trim().toLowerCase().endsWith(INTERNAL_EMAIL_DOMAIN);
const studentEmail = (code) => `student.${code.toLowerCase()}${INTERNAL_EMAIL_DOMAIN}`;
const studentUsername = (id) => Number.isSafeInteger(id) && id > 0 ? `hv-${id}` : null;

function usernameId(value) {
  if (!/^hv-[1-9][0-9]*$/.test(value)) return null;
  const id = Number(value.slice(3));
  return Number.isSafeInteger(id) ? id : null;
}

module.exports = { isInternalEmail, studentEmail, studentUsername, usernameId };
