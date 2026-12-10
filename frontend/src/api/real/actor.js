/**
 * Người đang đăng nhập (AuthContext gán mỗi khi đổi phiên). Backend thật đọc người dùng từ token nên adapter chỉ cần
 * thông tin này cho vài việc hiển thị phía FE (ví dụ cờ "bài của tôi" trong Hỏi đáp).
 */
let actor = null;
export const setActor = (user) => { actor = user || null; };
export const getActor = () => actor;
