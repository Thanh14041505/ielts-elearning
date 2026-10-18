'use strict';
const { errors } = require('./errors');

/**
 * Đổi lỗi MySQL "có thể lường trước" thành AppError an toàn để trả cho client.
 * Lỗi không nhận diện được sẽ được ném lại nguyên vẹn (errorHandler sẽ log và trả 500).
 */
function rethrowDbError(err, { duplicateMessage = 'The resource already exists.' } = {}) {
  if (err?.code === 'ER_DUP_ENTRY') throw errors.conflict(duplicateMessage);
  // 3819 = vi phạm CHECK constraint (vd end_date < start_date khi chỉ cập nhật một phía)
  if (err?.errno === 3819 || err?.code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
    throw errors.validation([{ in: 'body', field: '', message: 'Giá trị vi phạm ràng buộc dữ liệu (vd ngày kết thúc trước ngày bắt đầu).' }]);
  }
  // FK trỏ tới bản ghi không tồn tại
  if (err?.code === 'ER_NO_REFERENCED_ROW_2') {
    throw errors.validation([{ in: 'body', field: '', message: 'Bản ghi được tham chiếu không tồn tại.' }]);
  }
  throw err;
}

module.exports = { rethrowDbError };
