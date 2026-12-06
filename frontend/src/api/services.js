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

const data = (p) => p.then((json) => json?.data ?? null);

export const authApi = {
  login: (email, password) => data(api.post('/auth/login', { email, password }, { auth: false })),
  register: (payload) => data(api.post('/auth/register', payload, { auth: false })), // { email, password, fullName, phone? }
  logout: () => api.post('/auth/logout', undefined, { auth: false }),
  me: () => data(api.get('/auth/me')),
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
};

// ----- Ngân hàng câu hỏi -----
// Backend chưa có /questions -> mặc định dùng API giả (src/api/mock). Khi Thanh làm xong:
// đặt VITE_USE_MOCK_QUESTIONS=false trong frontend/.env là chuyển sang API thật.
export const USE_MOCK_QUESTIONS = import.meta.env.VITE_USE_MOCK_QUESTIONS !== 'false';

const realQuestionsApi = {
  list: (query) => api.get('/questions', query), // { page, pageSize, q, skill, topicId, difficulty, type, status }
  get: (id) => data(api.get(`/questions/${id}`)),
  create: (payload) => data(api.post('/questions', payload)),
  update: (id, payload) => data(api.patch(`/questions/${id}`, payload)),
  setStatus: (id, status) => data(api.patch(`/questions/${id}`, { status })),
  topics: () => data(api.get('/topics')),
  // FE đọc file + kiểm tra sơ bộ để xem trước; server kiểm tra lại và nhập (đề xuất, xem docs/FE_PROPOSAL_QUESTIONS.md).
  importRows: (rows, opts) => data(api.post('/questions/import', { rows, ...opts })),
};

export const questionsApi = USE_MOCK_QUESTIONS ? questionsMock : realQuestionsApi;

// ----- Đề thi / bài tập -----
export const USE_MOCK_ASSESSMENTS = import.meta.env.VITE_USE_MOCK_ASSESSMENTS !== 'false';

const realAssessmentsApi = {
  list: (query) => api.get('/assessments', query), // { page, pageSize, q, assessmentType, classId, status }
  get: (id) => data(api.get(`/assessments/${id}`)),
  create: (payload) => data(api.post('/assessments', payload)),
  update: (id, payload) => data(api.patch(`/assessments/${id}`, payload)),
  publish: (id) => data(api.post(`/assessments/${id}/publish`)),
  archive: (id) => data(api.patch(`/assessments/${id}`, { status: 'archived' })),
};

export const assessmentsApi = USE_MOCK_ASSESSMENTS ? assessmentsMock : realAssessmentsApi;

// ----- Làm bài (học viên) -----
export const USE_MOCK_ATTEMPTS = import.meta.env.VITE_USE_MOCK_ATTEMPTS !== 'false';

const realAttemptsApi = {
  available: () => data(api.get('/me/assessments')), // đề học viên được làm + tình trạng lượt của mình
  start: (assessmentId) => data(api.post(`/assessments/${assessmentId}/attempts`)),
  get: (attemptId) => data(api.get(`/attempts/${attemptId}`)),
  saveAnswer: (attemptId, assessmentQuestionId, answer) =>
    data(api.put(`/attempts/${attemptId}/answers/${assessmentQuestionId}`, { answer })),
  submit: (attemptId) => data(api.post(`/attempts/${attemptId}/submit`)),
  result: (attemptId) => data(api.get(`/attempts/${attemptId}/result`)),
  mine: () => data(api.get('/me/attempts')),
};

export const attemptsApi = USE_MOCK_ATTEMPTS ? attemptsMock : realAttemptsApi;

// ----- Chấm bài (giáo viên) -----
export const USE_MOCK_GRADING = import.meta.env.VITE_USE_MOCK_GRADING !== 'false';

const realGradingApi = {
  queue: (query) => data(api.get('/grading/queue', query)), // { status: pending|completed, assessmentId }
  get: (attemptId) => data(api.get(`/grading/attempts/${attemptId}`)),
  gradeAnswer: (attemptId, assessmentQuestionId, payload) =>
    data(api.patch(`/attempts/${attemptId}/answers/${assessmentQuestionId}/grade`, payload)), // { rubricScores, score, feedback }
  finish: (attemptId, payload) => data(api.post(`/grading/attempts/${attemptId}/finish`, payload)), // { overallFeedback, complete }
  assessmentResults: (assessmentId) => data(api.get(`/assessments/${assessmentId}/results`)),
};

export const gradingApi = USE_MOCK_GRADING ? gradingMock : realGradingApi;

// ----- Thống kê (Admin/Manager) -----
export const USE_MOCK_ANALYTICS = import.meta.env.VITE_USE_MOCK_ANALYTICS !== 'false';

const realAnalyticsApi = {
  overview: (query) => data(api.get('/analytics/overview', query)), // { courseId?, classId? } — hình dạng xem analyticsMock.js
};

export const analyticsApi = USE_MOCK_ANALYTICS ? analyticsMock : realAnalyticsApi;

// ----- Hỏi đáp trong lớp (API_CONTRACT mục 7) -----
export const USE_MOCK_DISCUSSIONS = import.meta.env.VITE_USE_MOCK_DISCUSSIONS !== 'false';

const realDiscussionsApi = {
  list: (query) => api.get('/discussions', query), // { classId, status, q, mine, page, pageSize }
  get: (threadId) => data(api.get(`/discussions/${threadId}`)),
  create: (classId, payload) => data(api.post(`/classes/${classId}/discussions`, payload)), // { title, body }
  reply: (threadId, payload) => data(api.post(`/discussions/${threadId}/replies`, payload)), // { body }
  setStatus: (threadId, status) => data(api.patch(`/discussions/${threadId}`, { status })),
  setReplyStatus: async (threadId, replyId, status) => {
    await api.patch(`/discussion-replies/${replyId}`, { status });
    return data(api.get(`/discussions/${threadId}`));
  },
};

export const discussionsApi = USE_MOCK_DISCUSSIONS ? discussionsMock : realDiscussionsApi;

// TODO (chờ backend): files (upload bài nói, tài liệu).
