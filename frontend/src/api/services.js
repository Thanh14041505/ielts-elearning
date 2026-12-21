/**
 * Các hàm gọi API theo module, bám đúng docs/API_CONTRACT.md và Swagger (/api/v1/docs).
 * Khi backend đổi route/field: sửa TẠI ĐÂY, không sửa rải rác trong page.
 *
 * Quy ước trả về:
 *  - endpoint đơn lẻ  -> trả `data`
 *  - endpoint danh sách có phân trang -> trả `{ data, pagination }`
 */
import { api } from './client';
import { questionsMock } from './mock/questionsMock';
import { assessmentsMock } from './mock/assessmentsMock';
import { attemptsMock } from './mock/attemptsMock';
import { gradingMock } from './mock/gradingMock';
import { analyticsMock } from './mock/analyticsMock';
import { discussionsMock } from './mock/discussionsMock';
import { questionsReal } from './real/questionsReal';
import { assessmentsReal } from './real/assessmentsReal';
import { attemptsReal } from './real/attemptsReal';
import { gradingReal } from './real/gradingReal';
import { analyticsReal } from './real/analyticsReal';
import { discussionsReal } from './real/discussionsReal';

const data = (p) => p.then((json) => json?.data ?? null);

export const authApi = {
  login: (identifier, password) => {
    const value = identifier.trim();
    const login = value.includes('@') ? { email: value } : { username: value };
    return data(api.post('/auth/login', { ...login, password }, { auth: false }));
  },
  register: (payload) => data(api.post('/auth/register', payload, { auth: false })), // { email, password, fullName, phone? }
  logout: () => api.post('/auth/logout', undefined, { auth: false }),
  me: () => data(api.get('/auth/me')),
  // Đổi mật khẩu: BE thu hồi mọi phiên cũ và trả phiên MỚI (accessToken + user) như khi đăng nhập; FE phải dùng token mới.
  changePassword: (currentPassword, newPassword) => data(api.post('/auth/change-password', { currentPassword, newPassword })),
};

export const usersApi = {
  list: (query) => api.get('/users', query), // { page, pageSize, roleCode, status, q }
  get: (id) => data(api.get(`/users/${id}`)),
  create: (payload) => data(api.post('/users', payload)), // { email, password, fullName, phone?, roleCode }
  update: (id, payload) => data(api.patch(`/users/${id}`, payload)),
  setStatus: (id, status) => data(api.patch(`/users/${id}/status`, { status })),
};

export const coursesApi = {
  list: (query) => api.get('/courses', query), // { page, pageSize, status, q }
  get: (courseId) => data(api.get(`/courses/${courseId}`)),
  create: (payload) => data(api.post('/courses', payload)), // { code, title, description?, levelLabel?, status }
  update: (courseId, payload) => data(api.patch(`/courses/${courseId}`, payload)),
  lessons: (courseId) => data(api.get(`/courses/${courseId}/lessons`)), // mảng, không phân trang, không có content
  createLesson: (courseId, payload) => data(api.post(`/courses/${courseId}/lessons`, payload)),
};

export const classesApi = {
  list: (query) => api.get('/classes', query), // { page, pageSize, status, courseId, q }
  get: (classId) => data(api.get(`/classes/${classId}`)),
  create: (payload) => data(api.post('/classes', payload)),
  update: (classId, payload) => data(api.patch(`/classes/${classId}`, payload)),
  assignTeacher: (classId, teacherId) => data(api.post(`/classes/${classId}/teachers`, { teacherId })),
  removeTeacher: (classId, teacherId) => api.del(`/classes/${classId}/teachers/${teacherId}`),
  enrollments: (classId, query) => api.get(`/classes/${classId}/enrollments`, query),
  enroll: (classId, studentId) => data(api.post(`/classes/${classId}/enrollments`, { studentId })),
  setEnrollmentStatus: (classId, enrollmentId, status) =>
    data(api.patch(`/classes/${classId}/enrollments/${enrollmentId}`, { status })),
  progress: (classId) => data(api.get(`/classes/${classId}/progress`)),
  analytics: (classId) => data(api.get(`/classes/${classId}/analytics`)), // Admin/Manager/giáo viên của lớp
};

export const lessonsApi = {
  get: (lessonId) => data(api.get(`/lessons/${lessonId}`)), // có content + resources
  update: (lessonId, payload) => data(api.patch(`/lessons/${lessonId}`, payload)),
  addResource: (lessonId, payload) => data(api.post(`/lessons/${lessonId}/resources`, payload)), // { type, title, externalUrl }
  deleteResource: (lessonId, resourceId) => api.del(`/lessons/${lessonId}/resources/${resourceId}`),
  updateProgress: (lessonId, payload) => data(api.put(`/lessons/${lessonId}/progress`, payload)), // { status, classId? }
};

export const meApi = {
  progress: () => data(api.get('/me/progress')),
  classProgress: (classId) => data(api.get(`/me/classes/${classId}/progress`)),
  dashboard: () => data(api.get('/me/dashboard')), // điểm TB, theo kỹ năng, từng đề (lượt tốt nhất / gần nhất)
};

// ----- Ngân hàng câu hỏi -----
// Mặc định dùng API THẬT (adapter src/api/real). Đặt VITE_USE_MOCK_QUESTIONS=true trong frontend/.env để quay lại dữ liệu giả.
export const USE_MOCK_QUESTIONS = import.meta.env.VITE_USE_MOCK_QUESTIONS === 'true';

const realQuestionsApi = questionsReal; // adapter: src/api/real/questionsReal.js

// ----- Excel (nhập/xuất) của backend -----
// Nhập: tải tệp .xlsx lên (POST /files, purpose=import) rồi gọi API nhập với `fileId`; `dryRun` kiểm tra không ghi gì.
export const excelApi = {
  uploadImportFile: async (file) => {
    const form = new FormData();
    form.append('purpose', 'import'); // field text đặt TRƯỚC tệp
    form.append('file', file);
    return (await data(api.upload('/files', form))).id;
  },
  importQuestions: (fileId, { status = 'published', dryRun = false } = {}) => api.post('/questions/import', { fileId, status, dryRun }),
  importStudents: (fileId, { dryRun = false } = {}) => api.post('/users/import', { fileId, dryRun }),
  // Nhập học viên và nhận luôn tệp kết quả (CÓ mật khẩu tạm) để tải về: chỉ dùng khi thật sự ghi.
  importStudentsXlsx: (fileId) => api.downloadPost('/users/import', { fileId, dryRun: false, responseFormat: 'xlsx' }),
  questionTemplate: () => api.download('/questions/import/template'),
  studentTemplate: (format) => api.download('/users/import/template', { format }),
  exportQuestions: (query) => api.download('/questions/export', query),
  exportClassResults: (classId) => api.download(`/classes/${classId}/results/export`),
};

export const questionsApi = USE_MOCK_QUESTIONS ? questionsMock : realQuestionsApi;

// ----- Đề thi / bài tập -----
export const examTicketsApi = (assessmentId, query) => api.get(`/assessments/${assessmentId}/exam-tickets`, query);

export const USE_MOCK_ASSESSMENTS = import.meta.env.VITE_USE_MOCK_ASSESSMENTS === 'true';

const realAssessmentsApi = assessmentsReal; // adapter: src/api/real/assessmentsReal.js

export const assessmentsApi = USE_MOCK_ASSESSMENTS ? assessmentsMock : realAssessmentsApi;

// ----- Làm bài (học viên) -----
export const USE_MOCK_ATTEMPTS = import.meta.env.VITE_USE_MOCK_ATTEMPTS === 'true';

const realAttemptsApi = attemptsReal; // adapter: src/api/real/attemptsReal.js

export const attemptsApi = USE_MOCK_ATTEMPTS ? attemptsMock : realAttemptsApi;

// ----- Chấm bài (giáo viên) -----
export const USE_MOCK_GRADING = import.meta.env.VITE_USE_MOCK_GRADING === 'true';

const realGradingApi = gradingReal; // adapter: src/api/real/gradingReal.js

export const gradingApi = USE_MOCK_GRADING ? gradingMock : realGradingApi;

// ----- Thống kê (Admin/Manager) -----
export const USE_MOCK_ANALYTICS = import.meta.env.VITE_USE_MOCK_ANALYTICS === 'true';

const realAnalyticsApi = analyticsReal; // adapter: src/api/real/analyticsReal.js

export const analyticsApi = USE_MOCK_ANALYTICS ? analyticsMock : realAnalyticsApi;

// ----- Hỏi đáp trong lớp (API_CONTRACT mục 7) -----
export const USE_MOCK_DISCUSSIONS = import.meta.env.VITE_USE_MOCK_DISCUSSIONS === 'true';

const realDiscussionsApi = discussionsReal; // adapter: src/api/real/discussionsReal.js

export const discussionsApi = USE_MOCK_DISCUSSIONS ? discussionsMock : realDiscussionsApi;

// Cờ cho giao diện: BE chấm theo từng câu và TỰ chốt lượt khi chấm đủ, nên không có nút "Hoàn tất chấm" / điểm tổng của bản mock.
// (Nhận xét chung cho cả lượt thì CÓ ở cả hai chế độ.)
export const GRADING_HAS_COMPLETE = USE_MOCK_GRADING;

// TODO: files (upload bài nói Speaking, tài liệu) - BE đã có POST /files, FE chưa dùng (xem docs/FE_BE_INTEGRATION.md).
