'use strict';
/**
 * Đặc tả OpenAPI 3.0 cho các endpoint ĐÃ triển khai. Khi thêm endpoint mới, cập nhật file này
 * và docs/API_CONTRACT.md. Xem tại /api/v1/docs (Swagger UI) hoặc /api/v1/openapi.json.
 */
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema) => ({ 'application/json': { schema } });
const errResp = (description) => ({ description, content: json(ref('Error')) });
const authed = [{ bearerAuth: [] }];

const spec = {
  openapi: '3.0.3',
  info: {
    title: 'IELTS E-learning API',
    version: '0.1.0',
    description:
      'REST JSON API. Thành công: `{ data }` hoặc `{ data, pagination }`. Lỗi: `{ error: { code, message, details }, requestId }`. ' +
      'Lỗi validate trả 422; JSON sai cú pháp trả 400.',
  },
  servers: [{ url: '/api/v1' }],
  tags: [{ name: 'Health' }, { name: 'Auth' }, { name: 'Users' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string' },
              details: { type: 'array', items: { type: 'object', properties: { in: { type: 'string' }, field: { type: 'string' }, message: { type: 'string' } } } },
            },
          },
          requestId: { type: 'string' },
        },
      },
      Pagination: {
        type: 'object',
        properties: { page: { type: 'integer' }, pageSize: { type: 'integer' }, totalItems: { type: 'integer' }, totalPages: { type: 'integer' } },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, email: { type: 'string', format: 'email' }, fullName: { type: 'string' },
          phone: { type: 'string', nullable: true }, role: { type: 'string', enum: ['admin', 'manager', 'teacher', 'student'] },
          status: { type: 'string', enum: ['active', 'locked', 'archived'] },
          lastLoginAt: { type: 'string', format: 'date-time', nullable: true }, createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Session: {
        type: 'object',
        properties: {
          tokenType: { type: 'string', example: 'Bearer' }, accessToken: { type: 'string' },
          expiresIn: { type: 'integer', description: 'Số giây access token còn hiệu lực' }, user: ref('User'),
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['Health'], summary: 'Kiểm tra sức khỏe dịch vụ (công khai)',
        description: 'Kiểm tra kết nối MySQL (`SELECT 1`) và thư mục upload ghi được. 200 nếu mọi check "ok", 503 nếu có check "fail". Không trả chi tiết lỗi.',
        responses: { 200: { description: 'OK' }, 503: { description: 'Degraded' } },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Auth'], summary: 'Đăng ký học viên (chỉ tạo Student)',
        description: 'Không nhận role. Gửi field lạ (vd `roleCode`) bị từ chối 422.',
        requestBody: { required: true, content: json({ type: 'object', required: ['email', 'password', 'fullName'], properties: { email: { type: 'string' }, password: { type: 'string', minLength: 8, description: 'Tối đa 72 byte' }, fullName: { type: 'string' }, phone: { type: 'string' } } }) },
        responses: { 201: { description: 'Created', content: json({ type: 'object', properties: { data: ref('User') } }) }, 409: errResp('Email đã tồn tại'), 422: errResp('Validation'), 429: errResp('Rate limited') },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'], summary: 'Đăng nhập',
        description: 'Trả access token trong body; refresh token được đặt trong cookie HttpOnly `refresh_token` (path `/api/v1/auth`). FE gọi với `credentials: "include"`.',
        requestBody: { required: true, content: json({ type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } }) },
        responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('Session') } }) }, 401: errResp('Sai email/mật khẩu'), 403: errResp('ACCOUNT_LOCKED'), 429: errResp('Rate limited') },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'], summary: 'Làm mới access token (xoay vòng refresh token)',
        description: 'Đọc refresh token từ cookie. Token cũ bị thu hồi, cookie mới được đặt.',
        responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('Session') } }) }, 401: errResp('Refresh token không hợp lệ/hết hạn') },
      },
    },
    '/auth/logout': {
      post: { tags: ['Auth'], summary: 'Đăng xuất (thu hồi refresh token, xóa cookie)', responses: { 204: { description: 'No Content' } } },
    },
    '/auth/me': {
      get: { tags: ['Auth'], summary: 'Thông tin tài khoản hiện tại', security: authed, responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('User') } }) }, 401: errResp('Chưa đăng nhập') } },
    },
    '/users': {
      get: {
        tags: ['Users'], summary: 'Danh sách người dùng (Admin)', security: authed,
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
          { name: 'roleCode', in: 'query', schema: { type: 'string', enum: ['admin', 'manager', 'teacher', 'student'] } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'locked', 'archived'] } },
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Tìm theo email/họ tên' },
        ],
        responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: { type: 'array', items: ref('User') }, pagination: ref('Pagination') } }) }, 401: errResp('Chưa đăng nhập'), 403: errResp('Không phải Admin') },
      },
      post: {
        tags: ['Users'], summary: 'Tạo người dùng với vai trò bất kỳ (Admin)', security: authed,
        requestBody: { required: true, content: json({ type: 'object', required: ['email', 'password', 'fullName', 'roleCode'], properties: { email: { type: 'string' }, password: { type: 'string' }, fullName: { type: 'string' }, phone: { type: 'string' }, roleCode: { type: 'string', enum: ['admin', 'manager', 'teacher', 'student'] } } }) },
        responses: { 201: { description: 'Created', content: json({ type: 'object', properties: { data: ref('User') } }) }, 403: errResp('Không phải Admin'), 409: errResp('Email đã tồn tại'), 422: errResp('Validation') },
      },
    },
    '/users/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
      get: { tags: ['Users'], summary: 'Xem user (Admin hoặc chính chủ)', security: authed, responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('User') } }) }, 403: errResp('Forbidden'), 404: errResp('Not found') } },
      patch: {
        tags: ['Users'], summary: 'Cập nhật user', security: authed,
        description: 'Chính chủ chỉ được sửa `fullName`, `phone`. `email`, `roleCode` chỉ Admin (và Admin không tự đổi role của mình).',
        requestBody: { required: true, content: json({ type: 'object', properties: { fullName: { type: 'string' }, phone: { type: 'string', nullable: true }, email: { type: 'string' }, roleCode: { type: 'string' } } }) },
        responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('User') } }) }, 403: errResp('Forbidden'), 404: errResp('Not found'), 409: errResp('Email trùng'), 422: errResp('Validation') },
      },
    },
    '/users/{id}/status': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
      patch: {
        tags: ['Users'], summary: 'Khóa/mở khóa/lưu trữ tài khoản (Admin)', security: authed,
        description: 'Khóa hoặc lưu trữ sẽ thu hồi mọi refresh token của user. Không thể tự đổi trạng thái của chính mình.',
        requestBody: { required: true, content: json({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['active', 'locked', 'archived'] } } }) },
        responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('User') } }) }, 403: errResp('Forbidden'), 404: errResp('Not found') },
      },
    },
  },
};

// ============================== M3: học tập ==============================
const idPath = (name) => ({ name, in: 'path', required: true, schema: { type: 'integer' } });
const pageParams = [
  { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
  { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
];
const body = (props, required = []) => ({ required: true, content: json({ type: 'object', required, properties: props }) });
const one = (schema, description = 'OK') => ({ description, content: json({ type: 'object', properties: { data: ref(schema) } }) });
const many = (schema) => ({ description: 'OK', content: json({ type: 'object', properties: { data: { type: 'array', items: ref(schema) }, pagination: ref('Pagination') } }) });
const E = { 401: errResp('Chưa đăng nhập'), 403: errResp('Không đủ quyền / ngoài phạm vi'), 404: errResp('Không tìm thấy'), 422: errResp('Validation') };
const T = { type: 'string' }; const I = { type: 'integer' }; const D = { type: 'string', format: 'date', example: '2026-09-01' };

Object.assign(spec.components.schemas, {
  Course: { type: 'object', properties: { id: I, code: T, title: T, description: { ...T, nullable: true }, levelLabel: { ...T, nullable: true }, status: { type: 'string', enum: ['draft', 'published', 'archived'] }, publishedAt: { ...T, nullable: true }, createdAt: T, updatedAt: T } },
  Class: { type: 'object', description: '`activeStudentCount` KHÔNG có với học viên; `teachers` chỉ có ở chi tiết.', properties: { id: I, courseId: I, courseTitle: T, code: T, name: T, description: { ...T, nullable: true }, scheduleText: { ...T, nullable: true }, startDate: { ...D, nullable: true }, endDate: { ...D, nullable: true }, capacity: { ...I, nullable: true }, status: { type: 'string', enum: ['planned', 'active', 'completed', 'archived'] }, activeStudentCount: I, teachers: { type: 'array', items: { type: 'object', properties: { id: I, fullName: T } } } } },
  Enrollment: { type: 'object', properties: { id: I, classId: I, status: { type: 'string', enum: ['active', 'withdrawn', 'completed'] }, enrolledAt: T, completedAt: { ...T, nullable: true }, student: { type: 'object', properties: { id: I, fullName: T, email: T } } } },
  Resource: { type: 'object', description: 'Link ngoài (`externalUrl`) HOẶC tệp (`fileId` + `file`). Muốn phát/tải tệp: POST /files/{fileId}/access-url.', properties: { id: I, lessonId: I, type: { type: 'string', enum: ['video', 'audio', 'document', 'link'] }, title: T, externalUrl: { ...T, nullable: true }, fileId: { ...I, nullable: true }, file: { type: 'object', nullable: true, properties: { id: I, originalName: T, mimeType: T, sizeBytes: I } }, position: I } },
  Lesson: { type: 'object', description: '`content` và `resources` chỉ có ở chi tiết bài học.', properties: { id: I, courseId: I, title: T, description: { ...T, nullable: true }, content: { ...T, nullable: true }, position: I, estimatedMinutes: { ...I, nullable: true }, status: { type: 'string', enum: ['draft', 'published', 'archived'] }, resources: { type: 'array', items: ref('Resource') } } },
  LessonProgress: { type: 'object', properties: { lessonId: I, classId: I, status: { type: 'string', enum: ['not_started', 'in_progress', 'completed'] }, lastPositionSeconds: I, startedAt: { ...T, nullable: true }, completedAt: { ...T, nullable: true } } },
  ProgressSummary: { type: 'object', properties: { enrollmentId: I, classId: I, className: T, courseId: I, courseTitle: T, totalLessons: I, completedLessons: I, percent: { type: 'number', example: 50 }, lastActivityAt: { ...T, nullable: true }, lessons: { type: 'array', description: 'Chỉ có ở /me/classes/{classId}/progress', items: { type: 'object', properties: { lessonId: I, title: T, position: I, status: T, lastPositionSeconds: I, completedAt: { ...T, nullable: true } } } } } },
});
Object.assign(spec.components.schemas, {
  TeacherList: { type: 'object', properties: { teachers: { type: 'array', items: { type: 'object', properties: { id: I, fullName: T } } } } },
  ClassProgress: {
    type: 'object',
    properties: {
      classId: I, studentCount: I, averagePercent: { type: 'number' },
      students: { type: 'array', items: { type: 'object', properties: {
        enrollmentId: I, student: { type: 'object', properties: { id: I, fullName: T } },
        totalLessons: I, completedLessons: I, percent: { type: 'number' }, lastActivityAt: { ...T, nullable: true },
      } } },
    },
  },
});
spec.tags.push({ name: 'Courses' }, { name: 'Classes' }, { name: 'Enrollments' }, { name: 'Lessons' }, { name: 'Progress' });

const courseId = idPath('courseId'); const classId = idPath('classId'); const lessonId = idPath('lessonId');
Object.assign(spec.paths, {
  '/courses': {
    get: { tags: ['Courses'], summary: 'Danh sách khóa học theo phạm vi quyền', security: authed,
      description: 'Admin/Manager: tất cả. Teacher: khóa học có lớp mình được phân công. Student: khóa học đã publish có lớp mình đang ghi danh.',
      parameters: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string', enum: ['draft', 'published', 'archived'] } }, { name: 'q', in: 'query', schema: T }], responses: { 200: many('Course'), ...E } },
    post: { tags: ['Courses'], summary: 'Tạo khóa học (Admin)', security: authed, description: '`code` được chuẩn hóa IN HOA. Mặc định `status` = draft.',
      requestBody: body({ code: T, title: T, description: T, levelLabel: T, status: { type: 'string', enum: ['draft', 'published', 'archived'] } }, ['code', 'title']), responses: { 201: one('Course', 'Created'), 409: errResp('Mã trùng'), ...E } },
  },
  '/courses/{courseId}': {
    parameters: [courseId],
    get: { tags: ['Courses'], summary: 'Chi tiết khóa học (theo phạm vi)', security: authed, responses: { 200: one('Course'), ...E } },
    patch: { tags: ['Courses'], summary: 'Sửa khóa học (Admin)', security: authed, requestBody: body({ title: T, description: T, levelLabel: T, status: T }), responses: { 200: one('Course'), ...E } },
  },
  '/courses/{courseId}/lessons': {
    parameters: [courseId],
    get: { tags: ['Lessons'], summary: 'Danh sách bài học (không phân trang, không kèm nội dung)', security: authed, description: 'Học viên chỉ thấy bài `published`; staff thấy cả bài nháp.', responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: { type: 'array', items: ref('Lesson') } } }) }, ...E } },
    post: { tags: ['Lessons'], summary: 'Tạo bài học (Admin hoặc giáo viên dạy khóa học này)', security: authed,
      requestBody: body({ title: T, description: T, content: { ...T, description: 'Văn bản thuần. FE phải sanitize nếu render HTML/Markdown.' }, position: I, estimatedMinutes: I, status: { type: 'string', enum: ['draft', 'published', 'archived'] } }, ['title']), responses: { 201: one('Lesson', 'Created'), ...E } },
  },
  '/lessons/{lessonId}': {
    parameters: [lessonId],
    get: { tags: ['Lessons'], summary: 'Chi tiết bài học kèm nội dung và tài nguyên', security: authed, description: 'Học viên truy cập bài chưa publish nhận 404.', responses: { 200: one('Lesson'), ...E } },
    patch: { tags: ['Lessons'], summary: 'Sửa bài học (Admin hoặc giáo viên dạy khóa học)', security: authed, requestBody: body({ title: T, description: T, content: T, position: I, estimatedMinutes: I, status: T }), responses: { 200: one('Lesson'), ...E } },
  },
  '/lessons/{lessonId}/resources': {
    parameters: [lessonId],
    post: { tags: ['Lessons'], summary: 'Thêm tài nguyên: link ngoài HOẶC tệp đã tải lên', security: authed,
      description: 'Gửi ĐÚNG MỘT trong `externalUrl` (chỉ http/https) hoặc `fileId`. Với `fileId`: chỉ gắn được tệp CỦA MÌNH (Admin: mọi tệp), tệp phải có purpose `lesson_resource`, và loại tệp phải khớp `type` (video: mp4/webm, audio: mp3/wav, document: pdf/office). Gắn xong tệp tự chuyển `accessLevel` sang `class` để học viên đã ghi danh tải được. Loại `link` không dùng `fileId`.',
      requestBody: body({ type: { type: 'string', enum: ['video', 'audio', 'document', 'link'] }, title: T, externalUrl: { ...T, example: 'https://youtu.be/abc' }, fileId: I }, ['type', 'title']), responses: { 201: one('Resource', 'Created'), ...E } },
  },
  '/lessons/{lessonId}/resources/{resourceId}': {
    parameters: [lessonId, idPath('resourceId')],
    delete: { tags: ['Lessons'], summary: 'Xóa tài nguyên', security: authed, responses: { 204: { description: 'No Content' }, ...E } },
  },
  '/lessons/{lessonId}/progress': {
    parameters: [lessonId],
    put: { tags: ['Progress'], summary: 'Học viên cập nhật tiến độ bài học', security: authed,
      description: '`completed` là trạng thái dính (không bị hạ xuống bởi request cũ). Server tự đặt mốc thời gian. Nếu học viên ghi danh nhiều lớp của cùng khóa học thì BẮT BUỘC gửi `classId`.',
      requestBody: body({ status: { type: 'string', enum: ['in_progress', 'completed'] }, lastPositionSeconds: I, classId: I }, ['status']), responses: { 200: one('LessonProgress'), ...E } },
  },
  '/classes': {
    get: { tags: ['Classes'], summary: 'Danh sách lớp theo phạm vi quyền', security: authed,
      parameters: [...pageParams, { name: 'status', in: 'query', schema: T }, { name: 'courseId', in: 'query', schema: I }, { name: 'q', in: 'query', schema: T }], responses: { 200: many('Class'), ...E } },
    post: { tags: ['Classes'], summary: 'Tạo lớp (Admin)', security: authed,
      requestBody: body({ courseId: I, code: T, name: T, description: T, scheduleText: T, startDate: D, endDate: D, capacity: I, status: { type: 'string', enum: ['planned', 'active', 'completed', 'archived'] } }, ['courseId', 'code', 'name']), responses: { 201: one('Class', 'Created'), 409: errResp('Mã trùng'), ...E } },
  },
  '/classes/{classId}': {
    parameters: [classId],
    get: { tags: ['Classes'], summary: 'Chi tiết lớp kèm giáo viên (theo phạm vi)', security: authed, responses: { 200: one('Class'), ...E } },
    patch: { tags: ['Classes'], summary: 'Sửa lớp (Admin)', security: authed, description: '`courseId` và `code` không đổi được. Không hạ `capacity` xuống dưới số học viên đang học (409 CLASS_CAPACITY_TOO_LOW).',
      requestBody: body({ name: T, description: T, scheduleText: T, startDate: D, endDate: D, capacity: I, status: T }), responses: { 200: one('Class'), 409: errResp('Conflict'), ...E } },
  },
  '/classes/{classId}/teachers': {
    parameters: [classId],
    post: { tags: ['Classes'], summary: 'Phân công giáo viên (Admin)', security: authed, description: 'Người được phân công phải là tài khoản Teacher đang hoạt động.',
      requestBody: body({ teacherId: I }, ['teacherId']), responses: { 201: one('TeacherList', 'Created'), 409: errResp('Đã được phân công'), ...E } },
  },
  '/classes/{classId}/teachers/{teacherId}': {
    parameters: [classId, idPath('teacherId')],
    delete: { tags: ['Classes'], summary: 'Gỡ giáo viên khỏi lớp (Admin)', security: authed, responses: { 204: { description: 'No Content' }, ...E } },
  },
  '/classes/{classId}/enrollments': {
    parameters: [classId],
    get: { tags: ['Enrollments'], summary: 'Danh sách học viên của lớp (Admin/Manager/giáo viên của lớp)', security: authed, description: 'Học viên KHÔNG gọi được (403).',
      parameters: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'withdrawn', 'completed'] } }], responses: { 200: many('Enrollment'), ...E } },
    post: { tags: ['Enrollments'], summary: 'Ghi danh học viên (Admin)', security: authed,
      description: 'Kiểm tra sĩ số an toàn khi đồng thời. Lỗi 409: `ALREADY_ENROLLED`, `CLASS_FULL`. Học viên từng rút được kích hoạt lại.',
      requestBody: body({ studentId: I }, ['studentId']), responses: { 201: one('Enrollment', 'Created'), 409: errResp('ALREADY_ENROLLED / CLASS_FULL'), ...E } },
  },
  '/classes/{classId}/enrollments/{enrollmentId}': {
    parameters: [classId, idPath('enrollmentId')],
    patch: { tags: ['Enrollments'], summary: 'Cho học viên rút lớp hoặc đánh dấu hoàn thành (Admin)', security: authed,
      requestBody: body({ status: { type: 'string', enum: ['withdrawn', 'completed'] } }, ['status']), responses: { 200: one('Enrollment'), ...E } },
  },
  '/classes/{classId}/progress': {
    parameters: [classId],
    get: { tags: ['Progress'], summary: 'Tiến độ cả lớp (Admin/Manager/giáo viên của lớp)', security: authed, responses: { 200: one('ClassProgress'), ...E } },
  },
  '/me/progress': {
    get: { tags: ['Progress'], summary: 'Tiến độ của chính học viên ở mọi lớp đang học (Student)', security: authed,
      responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: { type: 'array', items: ref('ProgressSummary') } } }) }, ...E } },
  },
  '/me/classes/{classId}/progress': {
    parameters: [classId],
    get: { tags: ['Progress'], summary: 'Tiến độ từng bài trong một lớp của chính học viên (Student)', security: authed, responses: { 200: one('ProgressSummary'), ...E } },
  },
});

// ============================== File service ==============================
Object.assign(spec.components.schemas, {
  File: { type: 'object', description: 'Không có đường dẫn lưu trữ nội bộ.', properties: { id: I, originalName: T, mimeType: T, extension: T, sizeBytes: I, purpose: { type: 'string', enum: ['lesson_resource', 'listening_audio', 'feedback', 'import', 'submission'] }, accessLevel: { type: 'string', enum: ['private', 'class', 'public'] }, uploadedBy: I, createdAt: T } },
  FileAccessUrl: { type: 'object', properties: { url: { ...T, example: '/api/v1/files/12/content?token=eyJ...' }, expiresInSeconds: I, expiresAt: T } },
});
spec.tags.push({ name: 'Files' });
const fileId = idPath('fileId');
Object.assign(spec.paths, {
  '/files': {
    post: { tags: ['Files'], summary: 'Tải tệp lên (multipart/form-data)', security: authed,
      description: [
        'Field `file` (đúng 1 tệp) + field text `purpose`. Server kiểm tra đuôi tệp, kích thước, và **nội dung thật (magic bytes)**: đổi tên .exe thành .pdf bị từ chối (415).',
        'Quyền theo mục đích: `lesson_resource`, `listening_audio`, `feedback`, `import` chỉ Admin/Teacher; `submission` chỉ Student. Manager không tải lên.',
        'Loại tệp theo mục đích: `listening_audio` chỉ mp3/wav; `import` chỉ xlsx; còn lại theo danh sách cho phép (`ALLOWED_FILE_TYPES`).',
        'Mặc định `accessLevel` = `private`. Tên tệp client chỉ dùng để hiển thị; tên lưu trên đĩa do hệ thống sinh.',
      ].join(' '),
      requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file', 'purpose'], properties: { file: { type: 'string', format: 'binary' }, purpose: { type: 'string', enum: ['lesson_resource', 'listening_audio', 'feedback', 'import', 'submission'] } } } } } },
      responses: { 201: one('File', 'Created'), 413: errResp('FILE_TOO_LARGE'), 415: errResp('FILE_TYPE_NOT_ALLOWED (sai đuôi / nội dung không khớp đuôi)'), 429: errResp('Rate limited'), ...E } },
    get: { tags: ['Files'], summary: 'Danh sách tệp của tôi (Admin: tất cả)', security: authed,
      parameters: [...pageParams, { name: 'purpose', in: 'query', schema: T }], responses: { 200: many('File'), ...E } },
  },
  '/files/{fileId}': {
    parameters: [fileId],
    get: { tags: ['Files'], summary: 'Thông tin tệp (theo quyền truy cập tệp)', security: authed, responses: { 200: one('File'), ...E } },
    delete: { tags: ['Files'], summary: 'Xóa tệp (chủ tệp hoặc Admin)', security: authed, description: 'Tệp đang được bài học/nhóm câu hỏi/bài nộp dùng thì 409 `FILE_IN_USE`.', responses: { 204: { description: 'No Content' }, 409: errResp('FILE_IN_USE'), ...E } },
  },
  '/files/{fileId}/download': {
    parameters: [fileId],
    get: { tags: ['Files'], summary: 'Tải nội dung tệp (cần header Bearer)', security: authed,
      description: 'Dùng với fetch/axios (rồi tạo blob). Hỗ trợ HTTP Range. Audio/video phát `inline`, tài liệu luôn `attachment`; `?download=1` ép tải xuống. Với thẻ <audio>/<video>/<a> hãy dùng `access-url`.',
      parameters: [{ name: 'download', in: 'query', schema: { type: 'string', enum: ['1'] } }], responses: { 200: { description: 'Nội dung tệp' }, 206: { description: 'Một phần (Range)' }, 416: { description: 'Range không hợp lệ' }, ...E } },
  },
  '/files/{fileId}/access-url': {
    parameters: [fileId],
    post: { tags: ['Files'], summary: 'Lấy URL có chữ ký, sống ngắn, để gán vào <audio>/<video>/<a>', security: authed,
      description: 'Thẻ media của trình duyệt không gửi được header Authorization nên cần URL có token. Quyền được kiểm tra khi cấp VÀ khi dùng (khóa tài khoản / rút khỏi lớp thì URL đã cấp vô hiệu). FE ghép origin của API vào `url`.',
      responses: { 200: one('FileAccessUrl'), ...E } },
  },
  '/files/{fileId}/content': {
    parameters: [fileId],
    get: { tags: ['Files'], summary: 'Phát nội dung bằng token trên URL (KHÔNG cần Bearer)', description: 'Dùng URL lấy từ `access-url`. Hỗ trợ Range để tua. Token sai/hết hạn: 401.',
      parameters: [{ name: 'token', in: 'query', required: true, schema: T }], responses: { 200: { description: 'Nội dung tệp' }, 206: { description: 'Một phần (Range)' }, 401: errResp('Token không hợp lệ/hết hạn'), 403: errResp('Hết quyền'), 404: errResp('Không tìm thấy') } },
  },
});

module.exports = { spec };
