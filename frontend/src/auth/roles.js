/** Nhãn hiển thị và menu theo vai trò. Ẩn menu chỉ là UX — quyền thật do backend kiểm tra. */
export const ROLE_LABELS = {
  admin: 'Quản trị viên',
  manager: 'Cán bộ quản lý',
  teacher: 'Giáo viên',
  student: 'Học viên',
};

// soon: true = module backend chưa có API, trang hiện placeholder.
export const MENU = {
  admin: [
    { to: '/', label: 'Tổng quan', end: true },
    { to: '/users', label: 'Người dùng' },
    { to: '/courses', label: 'Khóa học' },
    { to: '/classes', label: 'Lớp học' },
    { to: '/questions', label: 'Ngân hàng câu hỏi' },
    { to: '/assessments', label: 'Đề thi / bài tập' },
    { to: '/grading', label: 'Chấm bài' },
    { to: '/analytics', label: 'Thống kê', soon: true },
  ],
  manager: [
    { to: '/', label: 'Tổng quan', end: true },
    { to: '/courses', label: 'Khóa học' },
    { to: '/classes', label: 'Lớp học' },
    { to: '/questions', label: 'Ngân hàng câu hỏi' },
    { to: '/assessments', label: 'Đề thi / bài tập' },
    { to: '/grading', label: 'Theo dõi chấm bài' },
    { to: '/analytics', label: 'Thống kê', soon: true },
  ],
  teacher: [
    { to: '/', label: 'Tổng quan', end: true },
    { to: '/courses', label: 'Khóa học' },
    { to: '/classes', label: 'Lớp phụ trách' },
    { to: '/questions', label: 'Ngân hàng câu hỏi' },
    { to: '/assessments', label: 'Đề thi / bài tập' },
    { to: '/grading', label: 'Chấm bài' },
  ],
  student: [
    { to: '/', label: 'Tổng quan', end: true },
    { to: '/classes', label: 'Lớp của tôi' },
    { to: '/courses', label: 'Khóa học' },
    { to: '/my-progress', label: 'Tiến độ học tập' },
    { to: '/my-tests', label: 'Luyện tập & thi thử' },
    { to: '/my-results', label: 'Lịch sử kết quả' },
  ],
};
