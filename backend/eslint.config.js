'use strict';
/**
 * ESLint (cấu hình phẳng, ESLint 9). Mục tiêu: bắt LỖI THẬT (biến không khai báo, biến/tham số thừa, lỗi so sánh, return trong finally...),
 * không áp phong cách (dấu cách, nháy đơn/kép): dự án đã có phong cách riêng và `npm run check` vẫn kiểm tra cú pháp.
 * Chạy: npm run lint
 */
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/**', 'storage/**', 'coverage/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      // Tham số/biến bắt đầu bằng _ là cố ý không dùng; tham số cuối không dùng thì bỏ qua (kiểu Express (req, res, next)).
      'no-unused-vars': ['error', { args: 'after-used', ignoreRestSiblings: true, argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
];
