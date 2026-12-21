'use strict';
/**
 * Đặc tả OpenAPI 3.0 cho các endpoint ĐÃ triển khai. Khi thêm endpoint mới, cập nhật file này
 * và docs/API_CONTRACT.md. Xem tại /api/v1/docs (Swagger UI) hoặc /api/v1/openapi.json.
 */
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema) => ({ 'application/json': { schema } });
const errResp = (description) => ({ description, content: json(ref('Error')) });
const authed = [{ bearerAuth: [] }];
const birthProfile = {
  dateOfBirth: { type: 'string', format: 'date', nullable: true, description: 'Ngày sinh YYYY-MM-DD của học viên' },
  placeOfBirth: { type: 'string', nullable: true, maxLength: 200, description: 'Nơi sinh của học viên' },
};
const username = { type: 'string', pattern: '^hv-[1-9][0-9]*$', maxLength: 19 };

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
          username: { ...username, nullable: true, readOnly: true, description: 'Tài khoản đăng nhập của học viên' },
          hasContactEmail: { type: 'boolean', description: 'False nếu email là định danh nội bộ' },
          ...birthProfile,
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
        description: 'Đăng ký bằng email liên hệ. Miền @accounts.invalid dành riêng cho import. Gửi field lạ (vd `roleCode`) bị từ chối 422.',
        requestBody: { required: true, content: json({ type: 'object', required: ['email', 'password', 'fullName'], properties: { email: { type: 'string' }, password: { type: 'string', minLength: 8, description: 'Tối đa 72 byte' }, fullName: { type: 'string' }, phone: { type: 'string' } } }) },
        responses: { 201: { description: 'Created', content: json({ type: 'object', properties: { data: ref('User') } }) }, 409: errResp('Email đã tồn tại'), 422: errResp('Validation'), 429: errResp('Rate limited') },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'], summary: 'Đăng nhập',
        description: 'Dùng email liên hệ hoặc username của Student và mật khẩu. Refresh token đặt trong cookie HttpOnly `refresh_token` (path `/api/v1/auth`). FE gọi với `credentials: "include"`.',
        requestBody: { required: true, content: json({
          oneOf: [
            { type: 'object', additionalProperties: false, required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } } },
            { type: 'object', additionalProperties: false, required: ['username', 'password'], properties: { username, password: { type: 'string' } } },
          ],
        }) },
        responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('Session') } }) }, 401: errResp('Sai tài khoản/mật khẩu'), 403: errResp('ACCOUNT_LOCKED'), 422: errResp('Định danh không hợp lệ'), 429: errResp('Rate limited') },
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
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Tìm theo email, họ tên hoặc username đầy đủ của học viên' },
        ],
        responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: { type: 'array', items: ref('User') }, pagination: ref('Pagination') } }) }, 401: errResp('Chưa đăng nhập'), 403: errResp('Không phải Admin') },
      },
      post: {
        tags: ['Users'], summary: 'Tạo người dùng với vai trò bất kỳ (Admin)', security: authed,
        description: 'Ngày và nơi sinh là tùy chọn, dành cho Student. Email thuộc miền nội bộ bị từ chối.',
        requestBody: { required: true, content: json({ type: 'object', required: ['email', 'password', 'fullName', 'roleCode'], properties: { email: { type: 'string' }, password: { type: 'string' }, fullName: { type: 'string' }, phone: { type: 'string' }, roleCode: { type: 'string', enum: ['admin', 'manager', 'teacher', 'student'] }, ...birthProfile } }) },
        responses: { 201: { description: 'Created', content: json({ type: 'object', properties: { data: ref('User') } }) }, 403: errResp('Không phải Admin'), 409: errResp('Email đã tồn tại'), 422: errResp('Validation') },
      },
    },
    '/users/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
      get: { tags: ['Users'], summary: 'Xem user (Admin hoặc chính chủ)', security: authed, responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('User') } }) }, 403: errResp('Forbidden'), 404: errResp('Not found') } },
      patch: {
        tags: ['Users'], summary: 'Cập nhật user', security: authed,
        description: 'Chính chủ sửa được `fullName` và `phone`. Admin sửa được ngày và nơi sinh của Student (null để xóa). Tài khoản nội bộ giữ nguyên email và role. Username chỉ đọc.',
        requestBody: { required: true, content: json({ type: 'object', properties: { fullName: { type: 'string' }, phone: { type: 'string', nullable: true }, email: { type: 'string' }, roleCode: { type: 'string' }, ...birthProfile } }) },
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
  Enrollment: { type: 'object', properties: { id: I, classId: I, status: { type: 'string', enum: ['active', 'withdrawn', 'completed'] }, enrolledAt: T, completedAt: { ...T, nullable: true }, student: { type: 'object', properties: { id: I, fullName: T, email: T, username, hasContactEmail: { type: 'boolean' } } } } },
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
        enrollmentId: I, student: { type: 'object', properties: { id: I, fullName: T, username } },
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
      description: 'Thẻ media của trình duyệt không gửi được header Authorization nên cần URL có token. Quyền được kiểm tra khi cấp VÀ khi dùng (khóa tài khoản / rút khỏi lớp thì URL đã cấp vô hiệu). FE ghép origin của API vào `url`. ' +
        '**Tệp trong bài làm (M9c):** audio của đề Listening: học viên đã có lượt làm của đề đó; **bài nộp Speaking** (`submission`): chính học viên đã tải, **giáo viên phụ trách lớp của đề**, Admin, Manager (học viên khác và giáo viên lớp khác: 403; gỡ giáo viên khỏi lớp thì hết quyền ngay); **tệp nhận xét** (`feedback`): người tải, giáo viên phụ trách lớp, Admin, Manager, và học viên của lượt đó **chỉ khi kết quả đã được công bố**.',
      responses: { 200: one('FileAccessUrl'), ...E } },
  },
  '/files/{fileId}/content': {
    parameters: [fileId],
    get: { tags: ['Files'], summary: 'Phát nội dung bằng token trên URL (KHÔNG cần Bearer)', description: 'Dùng URL lấy từ `access-url`. Hỗ trợ Range để tua. Token sai/hết hạn: 401.',
      parameters: [{ name: 'token', in: 'query', required: true, schema: T }], responses: { 200: { description: 'Nội dung tệp' }, 206: { description: 'Một phần (Range)' }, 401: errResp('Token không hợp lệ/hết hạn'), 403: errResp('Hết quyền'), 404: errResp('Không tìm thấy') } },
  },
});

// ============================== Ngân hàng câu hỏi ==============================
Object.assign(spec.components.schemas, {
  Skill: { type: 'object', properties: { id: I, code: { type: 'string', enum: ['listening', 'reading', 'writing', 'speaking'] }, name: T, description: { ...T, nullable: true } } },
  Topic: { type: 'object', properties: { id: I, slug: T, name: T, description: { ...T, nullable: true } } },
  QuestionContent: {
    type: 'object', description: 'Phần HỌC VIÊN được thấy. Cấu trúc theo dạng câu hỏi; field lạ bị từ chối. Xem docs/QUESTION_BANK_DESIGN.md.',
    properties: {
      prompt: T, responseType: { type: 'string', enum: ['single_choice', 'text'] },
      options: { type: 'array', description: 'multiple_choice (2-8 lựa chọn), true_false_not_given (đúng 3: TRUE/FALSE/NOT GIVEN hoặc YES/NO/NOT GIVEN), multiple_select (3-10 lựa chọn, không bị trộn)', items: { type: 'object', properties: { value: T, text: T } } },
      maxWords: { ...I, description: 'fill_blank/short_answer: giới hạn số từ (1-10)' }, placeholder: T,
    },
  },
  QuestionAnswerKey: {
    type: 'object', description: 'Đáp án: CHỈ staff thấy, không bao giờ gửi cho học viên.',
    properties: { answers: { type: 'array', items: T, description: 'CHỈ multiple_select (thay cho answer/acceptedAnswers): đúng `content.selectCount` giá trị khác nhau, đều là `value` của một lựa chọn; thứ tự không quan trọng' }, answer: T, acceptedAnswers: { type: 'array', items: T, description: 'Phải gồm `answer`, không trùng nhau; với điền từ mỗi đáp án không vượt maxWords' }, maxWords: { ...I, description: 'Chỉ fill_blank/short_answer; phải bằng content.maxWords' }, gradingMethod: { type: 'string', enum: ['normalized_exact'] } },
  },
  Question: {
    type: 'object', description: 'Mặt nhìn của STAFF (có đáp án và giải thích).',
    properties: {
      id: I, externalId: { ...T, nullable: true }, skill: T, topicId: { ...I, nullable: true }, groupId: { ...I, nullable: true },
      groupPosition: { ...I, nullable: true }, position: { ...I, nullable: true, description: 'Cùng giá trị với groupPosition' },
      type: { type: 'string', enum: ['multiple_choice', 'true_false_not_given', 'fill_blank', 'matching', 'short_answer', 'essay', 'file_submission', 'multiple_select'] }, difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
      status: { type: 'string', enum: ['draft', 'published', 'archived'] }, points: { type: 'number' },
      content: ref('QuestionContent'), answerKey: ref('QuestionAnswerKey'), explanation: { ...T, nullable: true }, createdBy: { ...I, nullable: true }, createdAt: T, updatedAt: T,
    },
  },
  QuestionGroup: {
    type: 'object', description: 'Đoạn đọc / bài nghe / hướng dẫn dùng chung cho nhiều câu. `questions` chỉ có ở chi tiết nhóm.',
    properties: {
      id: I, externalId: { ...T, nullable: true }, skill: T, topicId: { ...I, nullable: true }, title: T, instructions: { ...T, nullable: true }, passageText: { ...T, nullable: true },
      audioFileId: { ...I, nullable: true }, status: { type: 'string', enum: ['draft', 'published', 'archived'] }, questionCount: I,
      questions: { type: 'array', items: ref('Question') }, createdBy: { ...I, nullable: true }, createdAt: T, updatedAt: T,
    },
  },
});
spec.tags.push({ name: 'Question bank' });
const groupId = idPath('groupId'); const questionId = idPath('questionId');
const QB = ['Question bank'];
const skillEnum = { type: 'string', enum: ['listening', 'reading', 'writing', 'speaking'] };
const qbQuery = [
  { name: 'skillCode', in: 'query', schema: skillEnum }, { name: 'topicId', in: 'query', schema: I },
  { name: 'status', in: 'query', schema: { type: 'string', enum: ['draft', 'published', 'archived'] }, description: 'Mặc định ẩn mục đã lưu trữ; lọc status=archived để xem' },
  { name: 'q', in: 'query', schema: T, description: 'Tìm trong đề bài / tiêu đề (không phân biệt hoa-thường)' },
];
const qbAccess = 'Quyền: Admin, Manager (chỉ đọc), Teacher. **Học viên bị chặn (403)** vì dữ liệu chứa đáp án. Teacher thấy mục đã publish của mọi người và mọi mục của chính mình; chỉ sửa được mục của mình (Admin sửa tất cả).';
Object.assign(spec.paths, {
  '/skills': { get: { tags: QB, summary: 'Danh sách 4 kỹ năng IELTS', security: authed, responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: { type: 'array', items: ref('Skill') } } }) }, ...E } } },
  '/topics': {
    get: { tags: QB, summary: 'Danh sách chủ đề', security: authed, responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: { type: 'array', items: ref('Topic') } } }) }, ...E } },
    post: { tags: QB, summary: 'Tạo chủ đề (Admin/Teacher)', security: authed, description: '`slug` tự sinh từ `name` (bỏ dấu tiếng Việt) nếu không gửi. Trùng tên hoặc slug => 409.',
      requestBody: body({ name: T, slug: T, description: T }, ['name']), responses: { 201: one('Topic', 'Created'), 409: errResp('Trùng'), ...E } },
  },
  '/question-groups': {
    get: { tags: QB, summary: 'Danh sách nhóm câu hỏi', description: qbAccess, security: authed, parameters: [...pageParams, ...qbQuery], responses: { 200: many('QuestionGroup'), ...E } },
    post: { tags: QB, summary: 'Tạo nhóm câu hỏi (Admin/Teacher)', security: authed,
      description: '`audioFileId` chỉ cho nhóm **listening**; tệp phải do chính mình tải lên (Admin: bất kỳ) với purpose `listening_audio`. Gắn xong tệp chuyển sang accessLevel `class`. **`questions` (tùy chọn, tối đa 60): tạo luôn các câu con trong MỘT transaction** (vị trí theo thứ tự mảng từ 1; kỹ năng theo nhóm; `status` mặc định theo nhóm; không có `skillCode`/`groupId`/`groupPosition`). Một câu sai => 422 với `details[].field` dạng `questions[i].content...` và KHÔNG tạo gì. Response kèm `questions`.',
      requestBody: body({ skillCode: skillEnum, title: T, instructions: T, passageText: T, topicId: I, audioFileId: I, status: { type: 'string', enum: ['draft', 'published', 'archived'] },
        questions: { type: 'array', maxItems: 60, items: { type: 'object', required: ['type', 'content'], properties: { type: T, difficulty: T, topicId: I, content: { type: 'object' }, answerKey: { type: 'object', nullable: true }, explanation: T, points: { type: 'number' }, status: T } } } }, ['skillCode', 'title']), responses: { 201: one('QuestionGroup', 'Created'), ...E } },
  },
  '/question-groups/{groupId}': {
    parameters: [groupId],
    get: { tags: QB, summary: 'Chi tiết nhóm kèm các câu hỏi (theo thứ tự, mặt nhìn staff)', description: qbAccess, security: authed, responses: { 200: one('QuestionGroup'), ...E } },
    patch: { tags: QB, summary: 'Sửa / lưu trữ nhóm (chủ nhóm hoặc Admin)', security: authed, description: '`skillCode` không đổi được. Lưu trữ bằng `status: "archived"` (không có DELETE để giữ lịch sử).',
      requestBody: body({ title: T, instructions: T, passageText: T, topicId: I, audioFileId: I, status: T }), responses: { 200: one('QuestionGroup'), ...E } },
  },
  '/question-groups/{groupId}/structure': {
    parameters: [groupId],
    put: { tags: QB, summary: 'Thay cả bộ câu con của nhóm trong một transaction (sửa cả bộ ghép nối)', security: authed,
      description: 'Chủ nhóm hoặc Admin. `questions` (1-60) theo thứ tự mong muốn (vị trí 1..n); mỗi phần tử là câu con đầy đủ như lúc tạo nhóm. **Có `questionId`** = giữ và cập nhật câu đó (không đổi được `type`; không gửi `points` thì giữ điểm cũ); **không có** = thêm câu mới; câu đang có mà không được liệt kê = **lưu trữ** (không xóa cứng). Lỗi theo đường dẫn `questions[i].…`, lỗi thì không đổi gì. 409: `QUESTION_GROUP_IN_PUBLISHED_ASSESSMENT` (có đề không còn là nháp đang dùng các câu của nhóm), `QUESTION_GROUP_IN_DRAFT_ASSESSMENT` (câu bị bỏ vẫn nằm trong đề nháp: gỡ khỏi đề nháp trước), `QUESTION_GROUP_CHANGED` (bộ câu vừa bị người khác đổi: tải lại).',
      requestBody: body({ questions: { type: 'array', minItems: 1, maxItems: 60, items: { type: 'object', description: 'Như phần tử `questions` của POST /question-groups, thêm `questionId` (tùy chọn).' } } }, ['questions']),
      responses: { 200: one('QuestionGroup'), 409: errResp('Xem mô tả'), ...E } },
  },
  '/questions': {
    get: { tags: QB, summary: 'Danh sách câu hỏi (lọc, tìm kiếm, phân trang)', description: qbAccess, security: authed,
      parameters: [...pageParams, ...qbQuery, { name: 'type', in: 'query', schema: T }, { name: 'difficulty', in: 'query', schema: { type: 'string', enum: ['easy', 'medium', 'hard'] } },
        { name: 'groupId', in: 'query', schema: I }, { name: 'mine', in: 'query', schema: { type: 'string', enum: ['true', 'false'] }, description: 'true: chỉ câu do tôi tạo' }],
      responses: { 200: many('Question'), ...E } },
    post: { tags: QB, summary: 'Tạo câu hỏi (Admin/Teacher)', security: authed,
      description: [
        'Hỗ trợ `multiple_choice`, `true_false_not_given`, `fill_blank`, `matching` (mỗi mục ghép là một câu, `content.options` là danh sách tiêu đề 2-20, không bị trộn) và `short_answer` (như fill_blank nhưng không có ô trống) và `multiple_select` (**chọn nhiều đáp án**, M9d: `content = { prompt, responseType: "multi_choice", options (3-10, không bị trộn), selectCount (N, 2-5, nhỏ hơn số lựa chọn) }`, `answerKey = { answers: [đúng N giá trị khác nhau], gradingMethod }`, `points` mặc định = N, mỗi đáp án đúng được points/N, không trừ điểm đáp án sai) cho kỹ năng **listening/reading**, và `essay` (Writing, chấm tay) cho kỹ năng **writing**: `content = { prompt, responseType: "long_text", minWords, maxWords? }`, **không có `answerKey`**, `points` mặc định 9, rubric 4 tiêu chí IELTS do server gắn (`rubric` trong response của staff). `file_submission` (Speaking, giáo viên chấm) cho kỹ năng **speaking**: `content = { prompt, responseType: "file", maxFiles (1-3, mặc định 1), allowedExtensions (mặc định mp3/wav/mp4/webm), maxDurationSeconds? (chỉ hiển thị) }`, **không có `answerKey`**, `points` mặc định 9, rubric 4 tiêu chí IELTS Speaking do server gắn.',
        '`content` và `answerKey` được kiểm tra theo dạng câu hỏi (đáp án phải thuộc lựa chọn, đáp án điền từ không vượt `maxWords`, field lạ bị từ chối).',
        'Gắn vào nhóm bằng `groupId` (cùng kỹ năng, chưa lưu trữ, bạn có quyền sửa nhóm). Không gửi `groupPosition` thì tự lấy vị trí kế tiếp; trùng vị trí => 409 `POSITION_TAKEN`. Mặc định `status` = draft.',
      ].join(' '),
      requestBody: body({ skillCode: skillEnum, type: T, difficulty: T, topicId: I, groupId: I, groupPosition: I, content: ref('QuestionContent'), answerKey: ref('QuestionAnswerKey'), explanation: T, points: { type: 'number', default: 1 }, status: T }, ['skillCode', 'type', 'content', 'answerKey']),
      responses: { 201: one('Question', 'Created'), 409: errResp('POSITION_TAKEN'), ...E } },
  },
  '/questions/{questionId}': {
    parameters: [questionId],
    get: { tags: QB, summary: 'Chi tiết câu hỏi (có đáp án)', description: qbAccess, security: authed, responses: { 200: one('Question'), ...E } },
    patch: { tags: QB, summary: 'Sửa / lưu trữ câu hỏi (người tạo hoặc Admin)', security: authed,
      description: '`skillCode` và `type` không đổi được. Gửi `content` và/hoặc `answerKey`: bản gộp với dữ liệu cũ được kiểm tra lại (đổi lựa chọn làm đáp án cũ không còn hợp lệ => 422). `groupId: null` để rời nhóm. Sửa câu đã nằm trong đề đã publish KHÔNG ảnh hưởng đề đó (đề dùng bản snapshot).',
      requestBody: body({ difficulty: T, topicId: I, groupId: I, groupPosition: I, content: ref('QuestionContent'), answerKey: ref('QuestionAnswerKey'), explanation: T, points: { type: 'number' }, status: T }), responses: { 200: one('Question'), 409: errResp('POSITION_TAKEN'), ...E } },
  },
});

// ============================== Đề thi (Assessments) ==============================
const Num = { type: 'number' };
Object.assign(spec.components.schemas, {
  AssessmentItem: {
    type: 'object', description: 'Câu hỏi trong đề (mặt nhìn staff). Đề ĐÃ PUBLISH đọc từ SNAPSHOT (đóng băng lúc publish); đề NHÁP đọc từ câu hỏi hiện tại và có thêm `questionStatus`.',
    properties: {
      id: { ...I, description: 'assessmentQuestionId: dùng để xóa câu khỏi đề nháp' }, questionId: { ...I, nullable: true }, position: I, type: T, points: Num,
      content: ref('QuestionContent'), answerKey: ref('QuestionAnswerKey'), explanation: { ...T, nullable: true },
      group: { type: 'object', nullable: true, properties: { id: I, title: T, instructions: { ...T, nullable: true }, passageText: { ...T, nullable: true }, audioFileId: { ...I, nullable: true }, groupPosition: { ...I, nullable: true } } },
      questionStatus: { ...T, description: 'Chỉ có ở đề nháp. Phải là `published` mới publish được đề.' },
    },
  },
  AssessmentSection: {
    type: 'object',
    properties: { id: I, skill: T, title: T, instructions: { ...T, nullable: true }, position: I, timeLimitMinutes: { ...I, nullable: true }, questions: { type: 'array', items: ref('AssessmentItem') } },
  },
  Assessment: {
    type: 'object', description: 'Mặt nhìn của STAFF (có câu hỏi và đáp án). `sections`, `questionCount`, `totalPoints` chỉ có ở chi tiết.',
    properties: {
      id: I, classId: { ...I, nullable: true }, className: { ...T, nullable: true }, isPublicPractice: { type: 'boolean' }, title: T, description: { ...T, nullable: true },
      type: { type: 'string', enum: ['practice', 'assignment', 'mock_test'] }, instructions: { ...T, nullable: true }, timeLimitMinutes: { ...I, nullable: true },
      opensAt: { ...T, nullable: true }, closesAt: { ...T, nullable: true }, maxAttempts: I,
      releasePolicy: { type: 'string', enum: ['after_submit', 'after_grading', 'after_close', 'manual'] }, resultsReleased: { type: 'boolean' },
      randomizeQuestions: { type: 'boolean' }, shuffleOptions: { type: 'boolean' }, selectionCriteria: { type: 'array', nullable: true, items: { type: 'object' } },
      status: { type: 'string', enum: ['draft', 'published', 'archived'] }, publishedAt: { ...T, nullable: true },
      sections: { type: 'array', items: ref('AssessmentSection') }, questionCount: I, totalPoints: Num, createdBy: I, createdAt: T, updatedAt: T,
    },
  },
  AssessmentStudent: {
    type: 'object', description: 'Mặt nhìn của HỌC VIÊN: CHỈ thông tin đề. Không có câu hỏi, đoạn đọc, đáp án, giải thích. `availability` do server tính.',
    properties: {
      id: I, classId: { ...I, nullable: true }, className: { ...T, nullable: true }, isPublicPractice: { type: 'boolean' }, title: T, description: { ...T, nullable: true }, type: T,
      instructions: { ...T, nullable: true }, timeLimitMinutes: { ...I, nullable: true }, opensAt: { ...T, nullable: true }, closesAt: { ...T, nullable: true }, maxAttempts: I,
      releasePolicy: T, resultsReleased: { type: 'boolean' }, status: T, availability: { type: 'string', enum: ['not_open_yet', 'open', 'closed'] },
      sections: { type: 'array', items: { type: 'object', properties: { id: I, skill: T, title: T, instructions: { ...T, nullable: true }, position: I, timeLimitMinutes: { ...I, nullable: true }, questionCount: I } } },
      questionCount: { ...I, description: 'Có cả ở DANH SÁCH (không kèm `sections`) lẫn chi tiết.' }, totalPoints: { ...Num, description: 'Đề nháp: theo điểm hiện tại của câu; đã publish: điểm đóng băng. Có cả ở danh sách.' },
      sectionCount: { ...I, description: 'Chỉ ở DANH SÁCH (chi tiết đã có `sections`).' },
    },
  },
  SectionInput: { type: 'object', required: ['skillCode', 'title'], description: 'Một phần của đề kèm danh sách câu (dùng khi tạo đề trọn gói hoặc thay cấu trúc).',
    properties: { skillCode: { type: 'string', enum: ['listening', 'reading', 'writing', 'speaking'] }, title: T, instructions: T, timeLimitMinutes: I, questionIds: { type: 'array', maxItems: 100, items: I, description: 'Cùng kỹ năng với phần, không trùng trong toàn đề.' } } },
  AssessmentResults: { type: 'object', description: 'Bảng kết quả từng học viên của MỘT đề (cùng phép tính với thống kê lớp: lượt tốt nhất, lượt chờ chấm không có điểm).', properties: {
    generatedAt: T, assessment: { type: 'object', properties: { id: I, title: T, type: T, classId: I, className: T, closesAt: { ...T, nullable: true }, releasePolicy: T, resultsReleased: { type: 'boolean' } } },
    summary: { type: 'object', properties: { studentCount: I, attemptedStudents: I, gradedStudents: I, pendingGradingCount: I, averageBestPercentage: { type: 'number', nullable: true } } },
    students: { type: 'array', items: { type: 'object', properties: { id: I, fullName: T, email: T,
      state: { type: 'string', enum: ['graded', 'pending_grading', 'in_progress', 'not_started', 'no_score'] }, attemptCount: I, finishedCount: I, pendingGradingCount: I,
      pendingAttemptId: { ...I, nullable: true, description: 'Lượt chờ chấm cũ nhất (dẫn tới trang chấm); null nếu không có.' },
      best: { type: 'object', nullable: true, properties: { attemptId: I, attemptNo: I, rawScore: Num, maxScore: Num, percentage: { type: 'number', nullable: true }, gradingStatus: { type: 'string', enum: ['not_required', 'completed'] } } },
      lastSubmittedAt: { ...T, nullable: true } } } } } },
});
spec.tags.push({ name: 'Assessments' });
const aid = idPath('assessmentId'); const sid = idPath('sectionId');
const AS = ['Assessments'];
const accessNote = 'Quyền: Admin; giáo viên CHỈ với lớp mình được phân công dạy; Manager chỉ đọc; học viên không có quyền ghi.';
const draftNote = 'Chỉ đề **nháp**. Đề đã publish/lưu trữ trả 409 `ASSESSMENT_NOT_DRAFT` (muốn sửa cấu trúc: dùng `POST /assessments/{assessmentId}/duplicate`). Muốn thay cả cây phần/câu một lần: `PUT /assessments/{assessmentId}/structure`.';
Object.assign(spec.paths, {
  '/assessments': {
    get: { tags: AS, summary: 'Danh sách đề theo phạm vi quyền', security: authed,
      description: 'Admin/Manager: tất cả. Giáo viên: đề của lớp mình dạy + đề công khai đã publish. **Học viên: chỉ đề ĐÃ PUBLISH của lớp mình đang học hoặc đề công khai, dạng `AssessmentStudent` (không có câu hỏi).** Mặc định ẩn đề đã lưu trữ.',
      parameters: [...pageParams, { name: 'classId', in: 'query', schema: I }, { name: 'status', in: 'query', schema: { type: 'string', enum: ['draft', 'published', 'archived'] } }, { name: 'type', in: 'query', schema: T }, { name: 'q', in: 'query', schema: T, description: 'Tìm theo tên đề' }],
      responses: { 200: many('Assessment'), ...E } },
    post: { tags: AS, summary: 'Tạo đề (nháp)', security: authed,
      description: `${accessNote} Gửi \`classId\`, hoặc \`isPublicPractice: true\` (chỉ Admin, loại phải là \`practice\`, không kèm classId). Thời điểm theo ISO 8601 có múi giờ, server lưu UTC.`,
      requestBody: body({ sections: { type: 'array', maxItems: 10, items: ref('SectionInput'), description: 'Tùy chọn: tạo luôn cấu trúc trong MỘT transaction (câu sai kỹ năng/trùng/không thấy được => 422 và KHÔNG tạo đề).' }, classId: I, isPublicPractice: { type: 'boolean' }, title: T, description: T, type: { type: 'string', enum: ['practice', 'assignment', 'mock_test'] }, instructions: T, timeLimitMinutes: I, opensAt: { ...T, example: '2026-12-01T09:00:00+07:00' }, closesAt: T, maxAttempts: { ...I, default: 1 }, releasePolicy: { type: 'string', enum: ['after_submit', 'after_grading', 'after_close', 'manual'] }, randomizeQuestions: { type: 'boolean' }, shuffleOptions: { type: 'boolean' } }, ['title', 'type']),
      responses: { 201: one('Assessment', 'Created'), ...E } },
  },
  '/assessments/{assessmentId}': {
    parameters: [aid],
    get: { tags: AS, summary: 'Chi tiết đề (mặt nhìn tùy vai trò)', security: authed,
      description: 'Staff nhận `Assessment` có câu hỏi và đáp án (đề publish đọc từ snapshot). **Học viên nhận `AssessmentStudent`** (thông tin đề, số câu mỗi section, không có nội dung câu hỏi); đề nháp với học viên là 404.',
      responses: { 200: one('Assessment'), ...E } },
    patch: { tags: AS, summary: 'Sửa thông tin đề / lưu trữ', security: authed,
      description: `${accessNote} **Nháp:** sửa mọi trường. **Đã publish:** chỉ sửa tiêu đề, mô tả, hướng dẫn, \`opensAt\`/\`closesAt\`, \`releasePolicy\`, \`resultsReleased\`, \`maxAttempts\` (chỉ tăng) và \`status: "archived"\`; đổi \`type\`, \`timeLimitMinutes\`, \`randomizeQuestions\`, \`shuffleOptions\` trả 409 \`ASSESSMENT_PUBLISHED\`. **Đã lưu trữ:** 409 \`ASSESSMENT_ARCHIVED\`. \`status\` chỉ nhận \`archived\` (publish đi qua \`/publish\`).`,
      requestBody: body({ title: T, description: T, type: T, instructions: T, timeLimitMinutes: I, opensAt: T, closesAt: T, maxAttempts: I, releasePolicy: T, resultsReleased: { type: 'boolean' }, randomizeQuestions: { type: 'boolean' }, shuffleOptions: { type: 'boolean' }, status: { type: 'string', enum: ['archived'] } }),
      responses: { 200: one('Assessment'), 409: errResp('ASSESSMENT_PUBLISHED / ASSESSMENT_ARCHIVED'), ...E } },
  },
  '/assessments/{assessmentId}/structure': {
    parameters: [aid],
    put: { tags: AS, summary: 'Thay TOÀN BỘ cấu trúc (phần + câu) của đề nháp trong một transaction', security: authed, description: `${accessNote} ${draftNote} Hoặc được cây mới, hoặc giữ nguyên cây cũ (lỗi => 422). \`sections: []\` xóa sạch cấu trúc. id phần/câu của đề được tạo lại.`,
      requestBody: body({ sections: { type: 'array', maxItems: 10, items: ref('SectionInput') } }, ['sections']),
      responses: { 200: one('Assessment'), 409: errResp('ASSESSMENT_NOT_DRAFT'), ...E } },
  },
  '/assessments/{assessmentId}/exam-tickets': {
    parameters: [aid],
    get: {
      tags: AS, summary: 'Dữ liệu phiếu dự thi thử (chỉ Admin)', security: authed,
      parameters: pageParams,
      description: 'Đề mock_test đã công bố và gắn lớp. Chỉ lấy học viên có ghi danh active của lớp. Phản hồi riêng tư, dùng cho preview/in PDF từ trình duyệt.',
      responses: {
        200: { description: 'OK', content: json({ type: 'object', properties: {
          data: { type: 'object', properties: {
            assessment: { type: 'object', properties: {
              id: I, title: T, classId: I, className: T, timeLimitMinutes: { ...I, nullable: true },
              opensAt: { ...T, format: 'date-time', nullable: true }, closesAt: { ...T, format: 'date-time', nullable: true },
            } },
            students: { type: 'array', items: { type: 'object', properties: {
              id: I, fullName: T, username, reference: T, ...birthProfile,
            } } },
          } },
          pagination: ref('Pagination'),
        } }) },
        ...E,
      },
    },
  },
  '/assessments/{assessmentId}/results': {
    parameters: [aid],
    get: { tags: AS, summary: 'Bảng kết quả từng học viên của một đề', security: authed,
      description: 'Admin, Manager và **giáo viên của lớp** (học viên 403). Chỉ đề **đã publish của một lớp**: nháp/không tồn tại/đề công khai => 404, đề lưu trữ => 409 `ASSESSMENT_NOT_PUBLISHED`. Mỗi học viên còn ghi danh một dòng (kể cả `not_started`). Cùng phép tính với `GET /classes/{classId}/analytics`.',
      responses: { 200: one('AssessmentResults'), 409: errResp('ASSESSMENT_NOT_PUBLISHED'), ...E } },
  },
  '/assessments/{assessmentId}/sections': {
    parameters: [aid],
    post: { tags: AS, summary: 'Thêm section (kỹ năng) vào đề nháp', security: authed, description: `${accessNote} ${draftNote}`,
      requestBody: body({ skillCode: { type: 'string', enum: ['listening', 'reading', 'writing', 'speaking'] }, title: T, instructions: T, timeLimitMinutes: I }, ['skillCode', 'title']),
      responses: { 201: one('Assessment', 'Created'), 409: errResp('ASSESSMENT_NOT_DRAFT'), ...E } },
  },
  '/assessments/{assessmentId}/sections/order': {
    parameters: [aid],
    put: { tags: AS, summary: 'Sắp xếp lại thứ tự section của đề nháp', security: authed,
      description: `${accessNote} ${draftNote} \`sectionIds\` phải là HOÁN VỊ ĐÚNG và ĐỦ của mọi section hiện có (thiếu/thừa/trùng => 422 và thứ tự cũ giữ nguyên; thường do FE cầm danh sách cũ). Trả cả đề với \`position\` được đánh lại 1..n.`,
      requestBody: body({ sectionIds: { type: 'array', minItems: 1, maxItems: 200, items: I } }, ['sectionIds']),
      responses: { 200: one('Assessment'), 409: errResp('ASSESSMENT_NOT_DRAFT'), ...E } },
  },
  '/assessments/{assessmentId}/sections/{sectionId}/questions/order': {
    parameters: [aid, sid],
    put: { tags: AS, summary: 'Sắp xếp lại thứ tự câu trong một section của đề nháp', security: authed,
      description: `${accessNote} ${draftNote} \`assessmentQuestionIds\` (id của câu TRONG ĐỀ, không phải id câu gốc) phải là hoán vị đúng và đủ của các câu hiện có trong section này (sai => 422, thứ tự cũ giữ nguyên). Không ép câu cùng nhóm đứng liền nhau: FE nên kéo cả nhóm.`,
      requestBody: body({ assessmentQuestionIds: { type: 'array', minItems: 1, maxItems: 200, items: I } }, ['assessmentQuestionIds']),
      responses: { 200: one('Assessment'), 409: errResp('ASSESSMENT_NOT_DRAFT'), ...E } },
  },
  '/assessments/{assessmentId}/sections/{sectionId}': {
    parameters: [aid, sid],
    patch: { tags: AS, summary: 'Sửa section (đề nháp)', security: authed, description: draftNote, requestBody: body({ title: T, instructions: T, timeLimitMinutes: I }), responses: { 200: one('Assessment'), 409: errResp('ASSESSMENT_NOT_DRAFT'), ...E } },
    delete: { tags: AS, summary: 'Xóa section kèm các câu của nó (đề nháp)', security: authed, description: draftNote, responses: { 204: { description: 'No Content' }, 409: errResp('ASSESSMENT_NOT_DRAFT'), ...E } },
  },
  '/assessments/{assessmentId}/sections/{sectionId}/questions': {
    parameters: [aid, sid],
    post: { tags: AS, summary: 'Chọn câu hỏi thủ công vào section (đề nháp)', security: authed,
      description: `${draftNote} Câu phải cùng kỹ năng với section, chưa lưu trữ, bạn có quyền thấy (giáo viên: câu đã publish hoặc của chính mình), chưa có trong đề (409 \`QUESTION_ALREADY_ADDED\`). Câu nháp thêm được vào đề nháp nhưng phải \`published\` mới publish được đề. Vị trí tự động nối tiếp.`,
      requestBody: body({ questionIds: { type: 'array', items: I } }, ['questionIds']), responses: { 201: one('Assessment', 'Created'), 409: errResp('QUESTION_ALREADY_ADDED / ASSESSMENT_NOT_DRAFT'), ...E } },
  },
  '/assessments/{assessmentId}/questions/{assessmentQuestionId}': {
    parameters: [aid, idPath('assessmentQuestionId')],
    delete: { tags: AS, summary: 'Bỏ một câu khỏi đề nháp', security: authed, description: `${draftNote} \`assessmentQuestionId\` là \`id\` của item trong \`sections[].questions[]\`.`, responses: { 200: one('Assessment'), 409: errResp('ASSESSMENT_NOT_DRAFT'), ...E } },
  },
  '/assessments/{assessmentId}/generate': {
    parameters: [aid],
    post: { tags: AS, summary: 'Tạo đề TỰ ĐỘNG theo tiêu chí (đề nháp)', security: authed,
      description: [
        draftNote,
        'Chọn ngẫu nhiên trong các câu **đã publish** có cùng kỹ năng với `sectionId`, bỏ câu đã có trong đề.',
        '`by: "question"` (mặc định): lọc theo `topicId`, `difficulty`, `type`, `groupId`. `by: "group"`: chọn trọn nhóm (đoạn đọc/bài nghe) để câu không bị tách khỏi đoạn, chỉ nhận `topicId`.',
        '**Tái lập được:** gửi `seed` để cùng kết quả; không gửi thì server sinh và trả về `seed`. Tiêu chí và seed được ghi vào `selectionCriteria`.',
        'Không đủ ứng viên: 422 nêu rõ số còn lại.',
      ].join(' '),
      requestBody: body({ sectionId: I, by: { type: 'string', enum: ['question', 'group'] }, count: I, topicId: I, difficulty: T, type: T, groupId: I, seed: I }, ['sectionId', 'count']),
      responses: { 201: { description: 'Created', content: json({ type: 'object', properties: { data: { type: 'object', properties: { generated: { type: 'object', properties: { count: I, questionIds: { type: 'array', items: I }, seed: I } }, assessment: ref('Assessment') } } } }) }, ...E } },
  },
  '/assessments/{assessmentId}/publish': {
    parameters: [aid],
    post: { tags: AS, summary: 'Publish đề và tạo SNAPSHOT', security: authed,
      description: [
        accessNote,
        'Điều kiện: có ít nhất 1 section, mỗi section có câu, mọi câu đang `published` và đúng kỹ năng, `closesAt` (nếu có) chưa qua.',
        'Khi publish, **nội dung, đáp án, rubric, điểm, đoạn đọc/audio của nhóm được sao chép (đóng băng)** trong một transaction. Từ đó sửa hoặc lưu trữ câu hỏi/nhóm gốc **không làm đổi đề**; cấu trúc đề bị khóa.',
        'Lỗi: 422 liệt kê từng vấn đề; 409 `ASSESSMENT_NOT_DRAFT` nếu đã publish.',
      ].join(' '),
      responses: { 200: one('Assessment'), 409: errResp('ASSESSMENT_NOT_DRAFT'), 422: errResp('Chưa đủ điều kiện publish'), ...E } },
  },
  '/assessments/{assessmentId}/duplicate': {
    parameters: [aid],
    post: { tags: AS, summary: 'Nhân bản thành đề NHÁP mới', security: authed,
      description: `${accessNote} Cách duy nhất để chỉnh cấu trúc một đề đã publish mà vẫn giữ nguyên lịch sử đề cũ. Bản sao có cùng section/câu hỏi (theo câu hỏi hiện tại), bỏ mốc mở/đóng, tiêu đề thêm "(copy)".`,
      responses: { 201: one('Assessment', 'Created'), ...E } },
  },
});

// ---------------------------------------------------------------------------------------------
// M7: Làm bài có thời gian (chỉ HỌC VIÊN). Không có điểm/đáp án ở đây (M8).
// ---------------------------------------------------------------------------------------------
Object.assign(spec.components.schemas, {
  AttemptSummary: {
    type: 'object', description: 'Tóm tắt một lượt làm bài. Mọi mốc thời gian do SERVER quyết định; FE chỉ dùng `remainingSeconds` để hiển thị đếm ngược.',
    properties: {
      id: I, assessmentId: I, attemptNo: I, status: { type: 'string', enum: ['in_progress', 'submitted', 'auto_submitted', 'graded'] },
      startedAt: T, deadlineAt: { ...T, nullable: true, description: 'null = không giới hạn thời gian' }, submittedAt: { ...T, nullable: true },
      timeSpentSeconds: { ...I, nullable: true }, serverTime: { ...T, description: 'Giờ server lúc trả response (ISO 8601 UTC)' },
      remainingSeconds: { ...I, nullable: true, description: 'Giây còn lại do server tính. null = không giới hạn; 0 = hết giờ hoặc đã chốt' },
    },
  },
  AttemptQuestion: {
    type: 'object', description: 'Câu hỏi trong lượt làm bài (danh sách trắng field, KHÔNG có đáp án/giải thích). `id` là id câu TRONG ĐỀ, dùng cho autosave.',
    properties: {
      id: I, number: { ...I, description: 'Số thứ tự hiển thị (1..N) theo đúng thứ tự đã trộn; FE dùng số này thay vì tự đánh số. Câu multiple_select chiếm N số liên tiếp: `number` là số đầu' }, numberEnd: { ...I, description: 'Chỉ có ở multiple_select: số hiển thị cuối (number + selectCount - 1); hiển thị "Questions 5-6". Câu kế tiếp đánh số từ numberEnd + 1' },
      type: { type: 'string', enum: ['multiple_choice', 'true_false_not_given', 'fill_blank', 'matching', 'short_answer', 'essay', 'file_submission', 'multiple_select'] }, points: Num, groupId: { ...I, nullable: true, description: 'Trỏ tới `sections[].groups[].id`' },
      content: { type: 'object', properties: { selectCount: { ...I, description: 'multiple_select: số đáp án phải chọn (N, 2-5); học viên chọn TỐI ĐA N, chọn ít hơn vẫn được điểm một phần' }, prompt: T, responseType: T, options: { type: 'array', items: { type: 'object', properties: { value: T, text: T } } }, maxWords: I, minWords: { ...I, description: 'essay: gợi ý viết ít nhất N từ (không chặn nộp)' }, maxFiles: { ...I, description: 'file_submission: số tệp tối đa (mặc định 1, tối đa 3)' }, allowedExtensions: { type: 'array', items: T, description: 'file_submission: loại tệp được nộp (mp3, wav, mp4, webm)' }, maxDurationSeconds: { ...I, description: 'file_submission: thời lượng gợi ý (chỉ hiển thị, server không đo)' }, placeholder: T } },
      files: { type: 'array', description: 'Chỉ câu file_submission: các tệp học viên đã nộp ([] nếu chưa có). `answer` luôn null với dạng này.', items: ref('AttachedFile') },
      answer: { oneOf: [T, { type: 'array', items: T }], nullable: true, description: 'Câu trả lời đã lưu của chính học viên; null nếu chưa trả lời. multiple_select: MẢNG giá trị theo thứ tự lựa chọn của câu' }, savedAt: { ...T, nullable: true },
    },
  },
  AttachedFile: { type: 'object', description: 'Tệp đính kèm (thông tin hiển thị). Nội dung tải qua POST /files/{id}/access-url (có kiểm tra quyền).', properties: { fileId: I, name: T, extension: T, mimeType: T, sizeBytes: I } },
  AttemptFilesSaved: { type: 'object', properties: { assessmentQuestionId: I, files: { type: 'array', items: ref('AttachedFile') }, status: { type: 'string', enum: ['in_progress'] }, serverTime: T, remainingSeconds: { ...I, nullable: true } } },
  AttemptGroup: { type: 'object', properties: { id: I, title: { ...T, nullable: true }, instructions: { ...T, nullable: true }, passageText: { ...T, nullable: true }, audioFileId: { ...I, nullable: true, description: 'Xin URL phát qua POST /files/{id}/access-url' }, hasAudio: { type: 'boolean' } } },
  Attempt: {
    type: 'object', description: 'Lượt làm bài đầy đủ cho HỌC VIÊN: tóm tắt + đề (đã trộn nếu bật) + câu trả lời đã lưu.',
    allOf: [ref('AttemptSummary'), { type: 'object', properties: {
      assessment: { type: 'object', properties: { id: I, title: T, type: T, instructions: { ...T, nullable: true }, timeLimitMinutes: { ...I, nullable: true } } },
      sections: { type: 'array', items: { type: 'object', properties: { id: I, skill: T, title: T, instructions: { ...T, nullable: true }, position: I, timeLimitMinutes: { ...I, nullable: true }, groups: { type: 'array', items: ref('AttemptGroup') }, questions: { type: 'array', items: ref('AttemptQuestion') } } } },
    } }],
  },
  AttemptSaved: { type: 'object', properties: { wordCount: { ...I, description: 'Chỉ có khi câu là essay: số từ do server đếm' }, assessmentQuestionId: I, answer: { ...T, nullable: true }, savedAt: T, status: { type: 'string', enum: ['in_progress'] }, serverTime: T, remainingSeconds: { ...I, nullable: true } } },
});
spec.tags.push({ name: 'Attempts' });
const attemptId = idPath('attemptId'); const ATT = ['Attempts'];
const attemptErrors = { 401: errResp('Chưa đăng nhập'), 403: errResp('Không phải học viên / không đúng lớp'), 404: errResp('Không tìm thấy (lượt của người khác cũng trả 404)') };
Object.assign(spec.paths, {
  '/assessments/{assessmentId}/attempts': {
    parameters: [aid],
    post: { tags: ATT, summary: 'Bắt đầu làm bài (idempotent)', security: authed,
      description: 'Chỉ **học viên** (lớp đang ghi danh, hoặc đề luyện tập công khai). **201** khi tạo lượt mới; **200** khi trả lại lượt đang làm dở (gọi lại/tải lại trang là an toàn). ' +
        'Server tính `deadlineAt = min(bắt đầu + thời lượng, closesAt)`; thời lượng = `timeLimitMinutes` của đề, nếu không có thì tổng thời lượng các section (khi section nào cũng có), không có nữa thì chỉ theo `closesAt`, trống cả hai thì không giới hạn. ' +
        'Câu hỏi lấy từ SNAPSHOT, **không có đáp án**. Thứ tự trộn cố định theo seed của lượt. ' +
        'Lỗi: 404 đề nháp/lưu trữ/không tồn tại; 403 không đúng lớp hoặc không phải học viên; 409 `ASSESSMENT_NOT_OPEN` / `ASSESSMENT_CLOSED` / `ATTEMPT_LIMIT_REACHED`.',
      responses: { 201: one('Attempt', 'Lượt mới'), 200: one('Attempt', 'Lượt đang làm dở được trả lại'), 409: errResp('ASSESSMENT_NOT_OPEN | ASSESSMENT_CLOSED | ATTEMPT_LIMIT_REACHED'), ...attemptErrors } },
  },
  '/attempts/{attemptId}': {
    parameters: [attemptId],
    get: { tags: ATT, summary: 'Tiếp tục làm bài / xem lại lượt của mình', security: authed,
      description: 'Trả câu hỏi (đúng thứ tự đã trộn), câu trả lời đã lưu và thời gian còn lại do server tính. Nếu lượt đã quá hạn (quá `deadlineAt` + thời gian ân hạn) thì request này **chốt lượt** thành `auto_submitted` rồi mới trả. Không có đáp án/điểm (thuộc M8).',
      responses: { 200: one('Attempt'), ...attemptErrors } },
  },
  '/attempts/{attemptId}/answers/{assessmentQuestionId}': {
    parameters: [attemptId, idPath('assessmentQuestionId')],
    put: { tags: ATT, summary: 'Autosave một câu trả lời (upsert, an toàn khi retry)', security: authed,
      description: '`answer`: giá trị lựa chọn (multiple_choice, true_false_not_given, matching: phải đúng một `value` của câu, phân biệt hoa/thường) hoặc nội dung gõ (fill_blank, short_answer, tối đa 300 ký tự, cắt khoảng trắng hai đầu); `null` để bỏ chọn/xóa. ' +
        'Nhận được tới `deadlineAt` + ân hạn (mặc định 5 giây, `ATTEMPT_AUTOSAVE_GRACE_SECONDS`). Quá mức đó, hoặc lượt đã nộp: **409 `ATTEMPT_CLOSED`** (lượt quá hạn được chốt ngay). ' +
        '**FE nên gửi tuần tự theo từng câu** (đợi response của lần trước), vì hai request song song cho cùng một câu có thể đến không đúng thứ tự.',
      requestBody: body({ answer: { oneOf: [T, { type: 'array', items: T, maxItems: 10 }], nullable: true, description: 'Chuỗi (câu một đáp án / điền từ / essay), hoặc MẢNG giá trị lựa chọn cho multiple_select (tối đa N phần tử, không trùng, thứ tự tùy ý: server lưu theo thứ tự lựa chọn của câu; [] hoặc null = xóa). Gửi sai kiểu hoặc chọn quá N: 422 field `answer`.' } }, ['answer']),
      responses: { 200: one('AttemptSaved'), 409: errResp('ATTEMPT_CLOSED'), ...attemptErrors } },
  },
  '/attempts/{attemptId}/submit': {
    parameters: [attemptId],
    post: { tags: ATT, summary: 'Nộp bài (idempotent)', security: authed,
      description: 'Nộp lần hai trả đúng kết quả lần đầu. Trong hạn (hoặc trễ trong thời gian ân hạn) => `submitted`, `submittedAt` không bao giờ vượt `deadlineAt`. Quá hạn + ân hạn => `auto_submitted` với `submittedAt = deadlineAt`. ' +
        'Response chưa có điểm (chấm điểm là M8). FE nên gửi nốt các autosave còn chờ TRƯỚC khi nộp.',
      responses: { 200: one('AttemptSummary'), ...attemptErrors } },
  },
});

// ---------------------------------------------------------------------------------------------
// M8: Tự chấm và kết quả (chỉ HỌC VIÊN). Kết quả được công bố theo releasePolicy.
// ---------------------------------------------------------------------------------------------
Object.assign(spec.components.schemas, {
  AttemptScore: { type: 'object', description: 'Điểm thô và tỉ lệ đúng theo điểm. KHÔNG quy đổi band IELTS. Khi còn câu chờ giáo viên chấm (`complete=false`) thì `rawScore` mới là điểm TẠM THỜI (tự chấm + phần đã chấm) và `percentage=null`.', properties: { rawScore: Num, maxScore: Num, percentage: { ...Num, nullable: true, description: 'Làm tròn 1 chữ số; null nếu tổng điểm = 0 hoặc chưa chấm xong' }, complete: { type: 'boolean', description: 'false = còn câu chờ giáo viên chấm' }, pendingCount: { ...I, description: 'Số câu chấm tay đang chờ chấm' }, correctCount: I, answeredCount: I, totalQuestions: I } },
  AttemptResult: {
    type: 'object',
    description: 'Kết quả của một lượt. **`released: false`** (chưa đến thời điểm công bố): CHỈ có các field trạng thái (`id, assessmentId, attemptNo, status, startedAt, submittedAt, timeSpentSeconds, released, releasePolicy, releaseReason, releasesAt`), không có điểm/đáp án/giải thích. **`released: true`**: có thêm `score`, `assessment`, `sections`.',
    properties: {
      id: I, assessmentId: I, attemptNo: I, status: { type: 'string', enum: ['in_progress', 'submitted', 'auto_submitted', 'graded'] }, startedAt: T, submittedAt: { ...T, nullable: true }, timeSpentSeconds: { ...I, nullable: true },
      released: { type: 'boolean' }, overallFeedback: { ...T, nullable: true, description: 'Chỉ khi `released: true`: nhận xét chung của giáo viên cho cả lượt.' }, releasePolicy: { type: 'string', enum: ['after_submit', 'after_grading', 'after_close', 'manual'] },
      releaseReason: { type: 'string', description: 'Chưa công bố: not_submitted | not_graded | waiting_for_grading | waiting_for_close | no_close_time | waiting_for_teacher | unknown_policy. Đã công bố: after_submit | after_grading | after_close | released_by_teacher' },
      releasesAt: { ...T, nullable: true, description: 'Chỉ có khi `after_close` và chưa tới giờ: bằng `closesAt` của đề' },
      score: ref('AttemptScore'), assessment: { type: 'object', properties: { id: I, title: T, type: T } },
      sections: { type: 'array', items: { type: 'object', properties: {
        id: I, skill: T, title: T, position: I, score: { type: 'object', properties: { rawScore: Num, maxScore: Num } }, groups: { type: 'array', items: ref('AttemptGroup') },
        questions: { type: 'array', items: { allOf: [ref('AttemptQuestion'), { type: 'object', properties: {
          isCorrect: { type: 'boolean', nullable: true, description: 'null với câu chấm tay (essay). multiple_select: true chỉ khi đạt TRỌN điểm; điểm một phần có score > 0 nhưng isCorrect = false' }, correctAnswers: { type: 'array', items: T, description: 'Chỉ multiple_select (thay cho correctAnswer): các giá trị đúng' }, selectedCorrectCount: { ...I, description: 'Chỉ multiple_select: số đáp án đúng học viên đã chọn' }, score: { ...Num, nullable: true, description: 'null khi câu chấm tay đang chờ chấm' }, maxScore: Num, gradingStatus: { type: 'string', enum: ['not_required', 'pending', 'graded'], description: 'Chỉ có ở câu chấm tay' }, wordCount: { ...I, description: 'Chỉ essay' }, files: { type: 'array', items: ref('AttachedFile'), description: 'Chỉ file_submission: tệp học viên đã nộp' }, feedbackFiles: { type: 'array', items: ref('AttachedFile'), description: 'Tệp nhận xét của giáo viên (chỉ có khi kết quả đã công bố)' }, rubricScores: { type: 'array', description: 'Điểm từng tiêu chí (chỉ khi đã chấm)', items: { type: 'object', properties: { key: T, label: T, score: Num, maxScore: Num } } }, feedback: { ...T, nullable: true, description: 'Nhận xét của giáo viên (chỉ khi đã chấm và kết quả đã công bố)' }, gradedAt: { ...T, nullable: true }, correctAnswer: { ...T, nullable: true, description: 'Không có ở câu chấm tay' }, acceptedAnswers: { type: 'array', items: T, description: 'Chỉ có ở dạng gõ chữ (fill_blank, short_answer)' }, explanation: { ...T, nullable: true } } }] } },
      } } },
    },
  },
  AttemptListItem: {
    type: 'object', properties: {
      id: I, attemptNo: I, status: { type: 'string', enum: ['in_progress', 'submitted', 'auto_submitted', 'graded'] }, assessment: { type: 'object', properties: { id: I, title: T, type: T } },
      startedAt: T, submittedAt: { ...T, nullable: true }, timeSpentSeconds: { ...I, nullable: true }, released: { type: 'boolean' }, releaseReason: T, releasesAt: { ...T, nullable: true },
      score: { type: 'object', nullable: true, description: 'null nếu chưa công bố kết quả', properties: { rawScore: Num, maxScore: Num, percentage: { ...Num, nullable: true, description: 'null khi chưa chấm xong' }, complete: { type: 'boolean' } } },
    },
  },
});
Object.assign(spec.paths, {
  '/attempts/{attemptId}/result': {
    parameters: [attemptId],
    get: { tags: ATT, summary: 'Kết quả một lượt (theo chính sách công bố)', security: authed,
      description: 'Chỉ chủ lượt (học viên). Luôn trả **200** với `released` cho biết đã công bố chưa. Chưa công bố: chỉ trạng thái. Đã công bố: điểm thô + tỉ lệ đúng (không quy đổi band), từng câu kèm đáp án của học viên, đúng/sai, điểm, đáp án đúng, giải thích; thứ tự và `number` giống lúc làm bài. ' +
        'Quy tắc công bố: `after_submit` = ngay khi lượt được chốt; `after_grading` = khi chấm xong (lượt chỉ có câu tự chấm thì xong ngay); `after_close` = từ đúng `closesAt` (đề không có `closesAt` thì không bao giờ tự mở); `manual` = khi `resultsReleased=true`. `resultsReleased=true` công bố sớm cho mọi chính sách. Lượt đang làm không bao giờ được công bố. ' +
        'Chạm vào lượt quá hạn sẽ chốt và chấm nó trước. Kết quả bất biến: sửa/lưu trữ câu hỏi gốc không đổi điểm hay đáp án.',
      responses: { 200: one('AttemptResult'), ...attemptErrors } },
  },
  '/me/attempts': {
    get: { tags: ATT, summary: 'Lịch sử lượt làm của chính mình (mới nhất trước)', security: authed,
      description: 'Chỉ học viên. Lọc `assessmentId` tùy chọn. `score` chỉ có ở lượt đã được công bố kết quả (khác thì `null`). Lượt quá hạn chưa ai chạm tới có thể còn hiển thị `in_progress` cho tới khi được mở lại hoặc lệnh quét chạy.',
      parameters: [...pageParams, { name: 'assessmentId', in: 'query', schema: { type: 'integer' } }],
      responses: { 200: many('AttemptListItem'), 401: errResp('Chưa đăng nhập'), 403: errResp('Không phải học viên'), 422: errResp('Validation') } },
  },
});

// ---------------------------------------------------------------------------------------------
// M9b: Chấm tay (Writing/essay): hàng đợi, xem bài, chấm theo rubric. Quyền: Admin + giáo viên của lớp chấm; Manager chỉ xem.
// ---------------------------------------------------------------------------------------------
Object.assign(spec.components.schemas, {
  Rubric: { type: 'object', description: 'Rubric của câu (lấy từ snapshot của đề), thang 0-9 bước 0,5. Writing (essay): task_response, coherence_cohesion, lexical_resource, grammatical_range_accuracy. Speaking (file_submission): fluency_coherence, lexical_resource, grammatical_range_accuracy, pronunciation.', properties: { version: I, scale: { type: 'object', properties: { min: Num, max: Num, step: Num } }, criteria: { type: 'array', items: { type: 'object', properties: { key: T, label: T } } } } },
  GradingQuestion: { type: 'object', properties: { assessmentQuestionId: I, type: T, prompt: T, minWords: { ...I, nullable: true }, maxWords: { ...I, nullable: true }, maxScore: Num } },
  GradingQueueItem: {
    type: 'object', description: 'Một bài chờ chấm (hoặc đã chấm). Không chứa toàn văn bài viết (xem GET /answers/{answerId}).',
    properties: { answerId: I, attemptId: I, attemptNo: I, submittedAt: T, gradingStatus: { type: 'string', enum: ['pending', 'graded'] }, score: { ...Num, nullable: true }, gradedAt: { ...T, nullable: true },
      student: { type: 'object', properties: { id: I, fullName: T } }, assessment: { type: 'object', properties: { id: I, title: T } }, class: { type: 'object', nullable: true, description: 'null với đề luyện tập công khai', properties: { id: I, name: T } },
      question: ref('GradingQuestion'), attempt: { type: 'object', description: 'Tiến độ chấm của CẢ LƯỢT chứa câu này.', properties: { gradingStatus: { type: 'string', enum: ['pending', 'partial', 'completed'] }, manualCount: I, gradedCount: I } }, wordCount: { ...I, description: 'Chỉ essay' }, fileCount: { ...I, description: 'Chỉ file_submission: số tệp đã nộp' } },
  },
  GradingAnswer: {
    type: 'object', description: 'Bài để chấm: văn bản học viên viết, số từ, rubric và kết quả chấm hiện tại.',
    properties: { answerId: I, attemptId: I, attemptNo: I, attemptStatus: T, submittedAt: T, student: { type: 'object', properties: { id: I, fullName: T } }, assessment: { type: 'object', properties: { id: I, title: T } }, class: { type: 'object', nullable: true, properties: { id: I, name: T } },
      question: { allOf: [ref('GradingQuestion'), { type: 'object', properties: { explanation: { ...T, nullable: true }, rubric: ref('Rubric') } }] },
      answer: { type: 'object', properties: { text: { ...T, nullable: true, description: 'essay: văn bản; file_submission: null' }, wordCount: I, savedAt: T, files: { type: 'array', items: ref('AttachedFile'), description: 'file_submission: các tệp ghi âm/video học viên nộp' } } },
      grading: { type: 'object', properties: { feedbackFiles: { type: 'array', items: ref('AttachedFile'), description: 'Tệp nhận xét giáo viên đã đính kèm' }, status: { type: 'string', enum: ['not_required', 'pending', 'graded'] }, rubricScores: { type: 'object', nullable: true, additionalProperties: Num }, score: { ...Num, nullable: true }, feedback: { ...T, nullable: true }, gradedBy: { type: 'object', nullable: true, properties: { id: I, fullName: T } }, gradedAt: { ...T, nullable: true } } },
      attemptScores: { type: 'object', description: '[FE] Điểm của CẢ LƯỢT để trang chấm hiện điểm tự chấm riêng: `objectiveScore` (phần tự chấm), `teacherScore` (phần giáo viên đã chấm tới lúc này), `totalScore` (cộng dồn hai phần; là điểm cuối khi lượt đã `graded`), `maxScore`. Chỉ để đọc, giá trị chưa có là null.',
        properties: { objectiveScore: { type: 'number', nullable: true }, teacherScore: { type: 'number', nullable: true }, totalScore: { type: 'number', nullable: true }, maxScore: { type: 'number', nullable: true } } },
      attemptOverallFeedback: { ...T, nullable: true, description: 'Nhận xét chung của giáo viên cho CẢ LƯỢT (sửa bằng PUT /grading/attempts/{attemptId}/overall-feedback).' },
      canGrade: { type: 'boolean', description: 'false với Manager (chỉ được xem)' } },
  },
  GradeRequest: { type: 'object', required: ['rubricScores'], additionalProperties: false, properties: {
    rubricScores: { type: 'object', description: 'ĐÚNG các tiêu chí của rubric của câu đó: essay = task_response, coherence_cohesion, lexical_resource, grammatical_range_accuracy; file_submission = fluency_coherence, lexical_resource, grammatical_range_accuracy, pronunciation. Mỗi điểm 0-9, bước 0,5.', additionalProperties: Num,
      example: { task_response: 7, coherence_cohesion: 6.5, lexical_resource: 6.5, grammatical_range_accuracy: 7 } },
    feedback: { ...T, maxLength: 5000, description: 'Nhận xét cho học viên (tùy chọn). Chỉ hiện cho học viên khi kết quả được công bố.' } } },
});
spec.tags.push({ name: 'Grading' });
const GR = ['Grading']; const answerId = idPath('answerId');
const gradingErrors = { 401: errResp('Chưa đăng nhập'), 403: errResp('Không có quyền (học viên; Manager khi chấm; giáo viên không phụ trách lớp)'), 404: errResp('Không tìm thấy (id không tồn tại hoặc câu không phải dạng chấm tay)') };
Object.assign(spec.paths, {
  '/grading/queue': {
    get: { tags: GR, summary: 'Hàng đợi chấm (bài chờ chấm, cũ nhất trước)', security: authed,
      description: 'Admin/Manager thấy tất cả; **giáo viên chỉ thấy bài thuộc lớp mình được phân công** (đề luyện tập công khai không có lớp nên chỉ Admin/Manager thấy). Chỉ lượt ĐÃ CHỐT mới có bài; essay bỏ trống không vào hàng đợi (0 điểm ngay). Mặc định `status=pending`; `status=graded` để xem lại bài đã chấm.',
      parameters: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'graded'], default: 'pending' } }, { name: 'classId', in: 'query', schema: { type: 'integer' } }, { name: 'assessmentId', in: 'query', schema: { type: 'integer' } }],
      responses: { 200: many('GradingQueueItem'), 401: errResp('Chưa đăng nhập'), 403: errResp('Học viên'), 422: errResp('Validation') } },
  },
  '/answers/{answerId}': {
    parameters: [answerId],
    get: { tags: GR, summary: 'Xem một bài để chấm', security: authed,
      description: 'Admin, Manager (chỉ xem, `canGrade=false`), giáo viên của lớp. Giáo viên lớp khác: 403. Câu không phải dạng chấm tay: 404.',
      responses: { 200: one('GradingAnswer'), ...gradingErrors } },
  },
  '/grading/attempts/{attemptId}/overall-feedback': {
    parameters: [idPath('attemptId')],
    put: { tags: GR, summary: 'Đặt/xóa nhận xét chung cho cả lượt', security: authed,
      description: 'Admin và **giáo viên của lớp** (Manager/học viên 403). Chỉ lượt **đã nộp** (409 `ATTEMPT_NOT_SUBMITTED`). Tối đa 2000 ký tự; `null` hoặc rỗng = xóa. Không đổi điểm hay trạng thái chấm. Học viên chỉ thấy khi kết quả đã công bố (`overallFeedback` trong `GET /attempts/{id}/result`).',
      requestBody: body({ overallFeedback: { ...T, nullable: true, maxLength: 2000 } }, ['overallFeedback']),
      responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: { type: 'object', properties: { attemptId: I, overallFeedback: { ...T, nullable: true } } } } }) }, 409: errResp('ATTEMPT_NOT_SUBMITTED'), ...gradingErrors } },
  },
  '/answers/{answerId}/grade': {
    parameters: [answerId],
    patch: { tags: GR, summary: 'Chấm (hoặc chấm lại) một câu theo rubric', security: authed,
      description: 'Chỉ **Admin** và **giáo viên của lớp**; Manager 403. Điểm câu = trung bình các tiêu chí / 9 × `points` của câu (2 chữ số thập phân, **không** làm tròn kiểu band). ' +
        'Trong cùng transaction, điểm của cả lượt được tính lại (`total = tự chấm + giáo viên`); khi mọi câu chấm tay đã chấm xong thì lượt chuyển `graded` và chính sách công bố `after_grading` mới mở kết quả. ' +
        'Được chấm lại bất kỳ lúc nào (ghi audit điểm trước/sau, không ghi nội dung bài viết hay nhận xét; nếu kết quả đã công bố thì điểm học viên thấy đổi theo). ' +
        'Lỗi: 422 điểm theo tiêu chí sai (thiếu/thừa tiêu chí, ngoài 0-9, sai bước 0,5); 409 `ATTEMPT_NOT_SUBMITTED` (lượt chưa nộp) hoặc `NOT_GRADABLE` (học viên bỏ trống câu này).',
      requestBody: { required: true, content: { 'application/json': { schema: ref('GradeRequest') } } },
      responses: { 200: one('GradingAnswer'), 409: errResp('ATTEMPT_NOT_SUBMITTED | NOT_GRADABLE | RUBRIC_MISSING'), 422: errResp('Điểm theo tiêu chí không hợp lệ'), ...gradingErrors } },
  },
});

// ---------------------------------------------------------------------------------------------
// M9c: Speaking (file_submission): nộp tệp ghi âm/video, tệp nhận xét của giáo viên.
// ---------------------------------------------------------------------------------------------
const fileOpParams = [attemptId, idPath('assessmentQuestionId'), idPath('fileId')];
Object.assign(spec.paths, {
  '/attempts/{attemptId}/answers/{assessmentQuestionId}/files/{fileId}': {
    parameters: fileOpParams,
    put: { tags: ATT, summary: 'Gắn tệp ghi âm/video vào câu file_submission (idempotent)', security: authed,
      description: 'Học viên tải tệp bằng `POST /files` (`purpose=submission`) rồi gắn vào câu bằng `fileId`. Điều kiện: tệp **của chính học viên**, đã tải xong, đúng loại cho phép của câu (`allowedExtensions` trong snapshot), số tệp tối đa `maxFiles` (mặc định 1), mỗi tệp chỉ gắn vào MỘT câu, lượt còn mở (cùng ân hạn như autosave). ' +
        'Tệp của người khác/không tồn tại: 404 (không lộ tồn tại). Câu không phải file_submission hoặc sai loại tệp: 422. Lỗi 409: `FILE_LIMIT_REACHED`, `FILE_ALREADY_USED`, `ATTEMPT_CLOSED`. Câu file_submission **không nhận văn bản** qua autosave (422).',
      responses: { 200: one('AttemptFilesSaved'), 409: errResp('FILE_LIMIT_REACHED | FILE_ALREADY_USED | ATTEMPT_CLOSED'), 422: errResp('Sai loại tệp / câu không nhận tệp'), ...attemptErrors } },
    delete: { tags: ATT, summary: 'Gỡ tệp khỏi câu file_submission (idempotent)', security: authed,
      description: 'Gỡ tệp đã gắn (gỡ tệp không có ở đó vẫn 200). Chỉ khi lượt còn mở; sau khi nộp: 409 `ATTEMPT_CLOSED`. Tệp đã gắn vào bài nộp không xóa được bằng `DELETE /files/{id}` (409 `FILE_IN_USE`) cho tới khi gỡ.',
      responses: { 200: one('AttemptFilesSaved'), 409: errResp('ATTEMPT_CLOSED'), 422: errResp('Câu không nhận tệp'), ...attemptErrors } },
  },
  '/answers/{answerId}/feedback-files/{fileId}': {
    parameters: [answerId, idPath('fileId')],
    put: { tags: GR, summary: 'Đính kèm tệp nhận xét của giáo viên vào một câu trả lời (idempotent)', security: authed,
      description: 'Chỉ **Admin** và **giáo viên của lớp** (Manager 403). Tệp phải tải bằng `POST /files` với `purpose=feedback` (giáo viên chỉ dùng tệp của chính mình; Admin dùng được tệp của giáo viên). Tối đa **3 tệp/câu** (409 `FEEDBACK_FILE_LIMIT`). Chỉ gắn được vào câu của lượt **đã nộp** (409 `ATTEMPT_NOT_SUBMITTED`). Học viên chỉ tải được tệp này khi kết quả đã công bố.',
      responses: { 200: one('GradingAnswer'), 409: errResp('FEEDBACK_FILE_LIMIT | ATTEMPT_NOT_SUBMITTED'), 422: errResp('Tệp không đúng mục đích feedback'), ...gradingErrors } },
    delete: { tags: GR, summary: 'Gỡ tệp nhận xét khỏi một câu trả lời', security: authed,
      description: 'Admin và giáo viên của lớp (Manager 403). Idempotent.', responses: { 200: one('GradingAnswer'), ...gradingErrors } },
  },
});

// ---------------------------------------------------------------------------------------------
// M10: Thống kê. Chỉ đọc. Chỉ điểm thô và %, KHÔNG quy đổi band. Chỉ tính lượt ĐÃ CHẤM XONG (not_required|completed).
// ---------------------------------------------------------------------------------------------
const AN = ['Analytics'];
spec.tags.push({ name: 'Analytics' });
const Pct = { type: 'number', nullable: true, description: 'Phần trăm (1 chữ số thập phân); `null` khi chưa có dữ liệu.' };
Object.assign(spec.components.schemas, {
  SkillStat: { type: 'object', description: 'Gộp theo ĐIỂM: tổng điểm / tổng điểm tối đa của kỹ năng (không phải trung bình cộng các %).', properties: { skillCode: { type: 'string', enum: ['listening', 'reading', 'writing', 'speaking'] }, percentage: Pct, rawScore: Num, maxScore: Num, attemptCount: I } },
  AnalyticsOverview: { type: 'object', properties: {
    generatedAt: T, users: { type: 'object', properties: { total: I, byRole: { type: 'object', properties: { admin: I, manager: I, teacher: I, student: I } } } },
    activeClasses: I, recentSubmissions: { type: 'object', properties: { days: I, count: I } },
    dailySubmissions: { type: 'object', description: 'Lượt đã chốt theo ngày UTC, đủ `days` ngày gần nhất (ngày cuối = hôm nay), ngày trống = 0. TOÀN HỆ THỐNG.', properties: { days: I, series: { type: 'array', items: { type: 'object', properties: { date: { ...T, example: '2026-12-08' }, count: I } } } } },
    pendingGradingCount: I, skills: { type: 'array', items: ref('SkillStat') } } },
  ClassAnalytics: { type: 'object', properties: {
    generatedAt: T, class: { type: 'object', properties: { id: I, code: T, name: T, status: T } }, studentCount: I,
    gradedAssessmentCount: { ...I, description: 'Số cặp (học viên, đề) đã có lượt tính được.' }, pendingGradingCount: I, submittedAttempts: { ...I, description: 'Số LƯỢT đã chốt của các đề đã publish thuộc lớp (khác attemptedStudents là số học viên).' }, averageBestPercentage: Pct, skills: { type: 'array', items: ref('SkillStat') },
    scoreDistribution: { type: 'array', description: 'Phân bố % của các lượt TỐT NHẤT (mỗi học viên × đề một phần tử); luôn đủ 4 khoảng.', items: { type: 'object', properties: { label: { ...T, example: '50-64%' }, min: Num, max: Num, count: I } } },
    assessments: { type: 'array', items: { type: 'object', properties: { id: I, title: T, type: T, closesAt: T, studentCount: I, attemptedStudents: I, submittedAttempts: I, gradedStudents: I, pendingGradingCount: I, averageBestPercentage: Pct } } },
    students: { type: 'array', items: { type: 'object', properties: { id: I, fullName: T, email: T, username, hasContactEmail: { type: 'boolean' }, gradedAssessments: I, averageBestPercentage: Pct, pendingGradingCount: I, lastSubmittedAt: T } } },
    assignments: { type: 'array', items: { type: 'object', properties: { id: I, title: T, closesAt: T, counts: { type: 'object', properties: { submitted: I, inProgress: I, notStarted: I, overdue: I } },
      students: { type: 'array', items: { type: 'object', properties: { id: I, fullName: T, state: { type: 'string', enum: ['submitted', 'in_progress', 'not_started', 'overdue'] } } } } } } } } },
  StudentDashboard: { type: 'object', properties: {
    generatedAt: T, averageBestPercentage: Pct, countedAssessmentCount: I,
    awaitingResultCount: { ...I, description: 'Lượt đã nộp nhưng chưa được tính (chờ công bố hoặc chờ giáo viên chấm). Chỉ là số lượng, không kèm điểm.' },
    skills: { type: 'array', items: ref('SkillStat') },
    assessments: { type: 'array', items: { type: 'object', properties: { id: I, title: T, type: T,
      best: { type: 'object', properties: { attemptNo: I, rawScore: Num, maxScore: Num, percentage: Pct } }, latest: { type: 'object', properties: { attemptNo: I, percentage: Pct, submittedAt: T } },
      countedAttempts: I, submittedAttempts: I } } },
    assignments: { type: 'array', items: { type: 'object', properties: { id: I, title: T, className: T, closesAt: T, state: { type: 'string', enum: ['submitted', 'in_progress', 'not_started', 'overdue'] }, bestPercentage: Pct } } } } },
});
Object.assign(spec.paths, {
  '/analytics/overview': {
    get: { tags: AN, summary: 'Tổng quan toàn hệ thống (Admin/Manager)', security: authed,
      description: 'Số người dùng đang hoạt động theo vai trò, số lớp `active`, số lượt nộp trong 30 ngày gần nhất, số lượt chờ chấm, % theo kỹ năng trên MỌI lượt đã chấm xong.',
      responses: { 200: one('AnalyticsOverview'), 401: errResp('Chưa đăng nhập'), 403: errResp('Không phải Admin/Manager') } },
  },
  '/classes/{classId}/analytics': {
    parameters: [classId],
    get: { tags: AN, summary: 'Thống kê một lớp (Admin/Manager; giáo viên của lớp)', security: authed,
      description: 'Mỗi học viên mỗi đề lấy lượt TỐT NHẤT theo % (hòa thì lượt mới hơn). Lượt còn câu chờ chấm không vào trung bình. Học viên đã rút khỏi lớp và đề không còn `published` không xuất hiện. `assignments` = tình trạng nộp các đề loại `assignment` (hạn = `closesAt`).',
      responses: { 200: one('ClassAnalytics'), ...E } },
  },
  '/me/dashboard': {
    get: { tags: AN, summary: 'Dashboard của chính học viên (Student)', security: authed,
      description: 'Chỉ dùng lượt ĐÃ CÔNG BỐ và đã chấm xong (cùng quy tắc `GET /attempts/:id/result`), nên không bao giờ lộ điểm sớm hơn trang kết quả.',
      responses: { 200: one('StudentDashboard'), 401: errResp('Chưa đăng nhập'), 403: errResp('Không phải học viên') } },
  },
});

// ---------------------------------------------------------------------------------------------
// M11: Thảo luận lớp. Văn bản thuần (FE phải escape), không đính kèm tệp. Không xóa cứng: "xóa" = chuyển sang hidden.
// ---------------------------------------------------------------------------------------------
const DS = ['Discussions'];
spec.tags.push({ name: 'Discussions' });
const Author = { type: 'object', description: 'Không có email.', properties: { id: I, fullName: T, role: { type: 'string', enum: ['admin', 'manager', 'teacher', 'student'] } } };
Object.assign(spec.components.schemas, {
  ThreadItem: { type: 'object', properties: { id: I, classId: I, title: T, preview: { ...T, description: '200 ký tự đầu của nội dung (cắt theo ký tự, không chẻ đôi emoji).' }, status: { type: 'string', enum: ['open', 'closed', 'hidden'] },
    author: Author, replyCount: { ...I, description: 'Chỉ đếm trả lời đang hiển thị.' }, lastActivityAt: T, createdAt: T, updatedAt: T } },
  ThreadPermissions: { type: 'object', description: 'Cờ để FE ẩn/hiện nút. CHỈ để tiện giao diện: server luôn kiểm quyền lại.', properties: { canReply: { type: 'boolean' }, canEdit: { type: 'boolean' }, canDelete: { type: 'boolean' }, canModerate: { type: 'boolean' } } },
  ThreadDetail: { type: 'object', properties: { id: I, classId: I, title: T, body: T, status: { type: 'string', enum: ['open', 'closed', 'hidden'] }, author: Author,
    replyCount: I, lastActivityAt: T, createdAt: T, updatedAt: T, permissions: ref('ThreadPermissions') } },
  DiscussionReply: { type: 'object', properties: { id: I, threadId: I, body: T, status: { type: 'string', enum: ['visible', 'hidden'] }, author: Author, createdAt: T, canDelete: { type: 'boolean' } } },
  ThreadWithReplies: { allOf: [ref('ThreadDetail'), { type: 'object', properties: { replies: { type: 'array', items: ref('DiscussionReply') } } }] },
});
const threadId = idPath('threadId'); const replyId = idPath('replyId');
const discErr = { 401: errResp('Chưa đăng nhập'), 403: errResp('Không đủ quyền'), 404: errResp('Không tìm thấy / không xem được'), 409: errResp('THREAD_NOT_OPEN | CLASS_ARCHIVED'), 422: errResp('Validation') };
Object.assign(spec.paths, {
  '/classes/{classId}/discussions': {
    parameters: [classId],
    get: { tags: DS, summary: 'Danh sách bài thảo luận của lớp (hoạt động mới nhất trước)', security: authed,
      description: 'Ai xem được lớp thì đọc được (Admin, Manager, giáo viên của lớp, học viên đang ghi danh). Học viên không thấy bài `hidden` (lọc `status=hidden` trả rỗng); Admin/Manager/giáo viên của lớp thấy cả bài ẩn.',
      parameters: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'closed', 'hidden'] } },
        { name: 'q', in: 'query', schema: { type: 'string', maxLength: 100 }, description: '[FE] Từ khóa tìm trong tiêu đề và nội dung (không phân biệt hoa/thường; `%` và `_` là chữ thường). Toàn khoảng trắng = không lọc.' },
        { name: 'mine', in: 'query', schema: { type: 'string', enum: ['true', 'false'] }, description: '[FE] `true` = chỉ bài do chính người gọi đăng. Tổng số/phân trang tính trên kết quả đã lọc.' }], responses: { 200: many('ThreadItem'), 401: errResp('Chưa đăng nhập'), 403: errResp('Không xem được lớp'), 404: errResp('Lớp không tồn tại'), 422: errResp('Validation') } },
    post: { tags: DS, summary: 'Đăng bài mới (Admin, giáo viên của lớp, học viên ghi danh; Manager 403)', security: authed,
      description: 'Văn bản thuần: tiêu đề 1-200, nội dung 1-5000 ký tự (sau khi cắt khoảng trắng hai đầu). Không nhận tệp đính kèm và field lạ (422). Lớp `archived`: 409 `CLASS_ARCHIVED`.',
      requestBody: { required: true, content: json({ type: 'object', required: ['title', 'body'], properties: { title: T, body: T } }) }, responses: { 201: one('ThreadDetail', 'Đã tạo'), ...discErr } },
  },
  '/discussions/{threadId}': {
    parameters: [threadId],
    get: { tags: DS, summary: 'Chi tiết bài + trả lời (cũ nhất trước; phân trang theo trả lời)', security: authed,
      description: 'Người không xem được lớp, và học viên với bài `hidden`: **404** (không lộ sự tồn tại). Học viên không thấy trả lời `hidden`.',
      parameters: pageParams, responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('ThreadWithReplies'), pagination: ref('Pagination') } }) }, 401: errResp('Chưa đăng nhập'), 404: errResp('Không tìm thấy / không xem được'), 422: errResp('Validation') } },
    patch: { tags: DS, summary: 'Sửa nội dung (CHỈ tác giả) hoặc kiểm duyệt trạng thái (Admin + giáo viên của lớp)', security: authed,
      description: '`title`/`body`: chỉ **tác giả** và chỉ khi bài `open` (409 `THREAD_NOT_OPEN`); Admin/giáo viên cũng không sửa lời người khác. `status` (`open|closed|hidden`): chỉ **moderator** (Admin + giáo viên của lớp); học viên 403. Một request lẫn quyền sai bị từ chối nguyên khối (không ghi gì).',
      requestBody: { required: true, content: json({ type: 'object', properties: { title: T, body: T, status: { type: 'string', enum: ['open', 'closed', 'hidden'] } } }) }, responses: { 200: one('ThreadDetail'), ...discErr } },
    delete: { tags: DS, summary: 'Xóa mềm bài (tác giả hoặc moderator) → chuyển sang `hidden`', security: authed,
      description: 'Không xóa cứng. Tác giả không tự khôi phục được (chỉ moderator đổi `status` về `open`). Manager 403.', responses: { 204: { description: 'No Content' }, ...discErr } },
  },
  '/discussions/{threadId}/replies': {
    parameters: [threadId],
    post: { tags: DS, summary: 'Trả lời một bài (Admin, giáo viên của lớp, học viên ghi danh; Manager 403)', security: authed,
      description: 'Nội dung 1-3000 ký tự. Bài không còn `open` (đóng/ẩn): 409 `THREAD_NOT_OPEN` (kiểm tra nguyên tử ở DB, không có khoảng hở đua với việc đóng bài).',
      requestBody: { required: true, content: json({ type: 'object', required: ['body'], properties: { body: T } }) }, responses: { 201: one('DiscussionReply', 'Đã tạo'), ...discErr } },
  },
  '/discussions/{threadId}/replies/{replyId}': {
    parameters: [threadId, replyId],
    patch: { tags: DS, summary: 'Ẩn/hiện một trả lời (moderator: Admin + giáo viên của lớp)', security: authed,
      requestBody: { required: true, content: json({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['visible', 'hidden'] } } }) }, responses: { 200: one('DiscussionReply'), ...discErr } },
    delete: { tags: DS, summary: 'Xóa mềm một trả lời (tác giả hoặc moderator)', security: authed,
      description: 'Với học viên, trả lời đã ẩn là 404. Trả lời thuộc bài khác trong URL: 404.', responses: { 204: { description: 'No Content' }, ...discErr } },
  },
});

// ---------------------------------------------------------------------------------------------
// M12: Import/Export Excel. Tệp import đi qua POST /files (purpose = "import") rồi tham chiếu bằng fileId.
// ---------------------------------------------------------------------------------------------
const IO = ['Import/Export'];
spec.tags.push({ name: 'Import/Export' });
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const xlsxResp = (description) => ({ description, headers: { 'Content-Disposition': { schema: T, description: 'attachment; filename="..." (tên do hệ thống đặt)' } }, content: { [XLSX]: { schema: { type: 'string', format: 'binary' } } } });
Object.assign(spec.components.schemas, {
  ImportError: { type: 'object', properties: { sheet: { ...T, nullable: true }, row: { ...I, nullable: true, description: 'Số dòng THẬT trong Excel (dòng 1 = tiêu đề, dữ liệu từ dòng 2).' }, field: { ...T, nullable: true, description: 'Tên cột.' }, message: T } },
  ImportSummary: { type: 'object', properties: { groupsCreated: I, groupsUpdated: I, questionsCreated: I, questionsUpdated: I } },
  ImportJob: { type: 'object', properties: {
    id: I, type: { type: 'string', enum: ['questions', 'students'] }, status: { type: 'string', enum: ['completed', 'failed'] }, fileId: I,
    totalRows: { ...I, description: 'Số dòng dữ liệu không trống (Questions + Groups).' }, successRows: I, errorCount: { ...I, description: 'Tổng số lỗi (báo cáo chỉ chứa tối đa 200 lỗi đầu).' },
    summary: { type: 'object', nullable: true, description: 'Các bộ đếm theo job_type: questions hoặc students' }, errors: { type: 'array', items: ref('ImportError') }, createdBy: I, createdAt: T } },
  ImportDryRun: { type: 'object', properties: { dryRun: { type: 'boolean' }, valid: { type: 'boolean' }, totalRows: I, errorCount: I, errors: { type: 'array', items: ref('ImportError') }, summary: { ...ref('ImportSummary'), nullable: true } } },
});
const studentCounts = { type: 'object', properties: {
  usersCreated: I, usersExisting: I, enrollmentsCreated: I, enrollmentsSkipped: I,
} };
const studentImportAccount = { type: 'object', properties: {
  row: I, email: T, fullName: T, classCode: { ...T, nullable: true }, userId: I, username, hasContactEmail: { type: 'boolean' },
  ...birthProfile, sourceOrdinal: { ...T, nullable: true }, familyMiddleName: { ...T, nullable: true }, givenName: T,
  studentCode: { ...T, nullable: true }, created: { type: 'boolean' },
  enrollment: { ...T, enum: ['created', 'reactivated', 'already_enrolled', null], nullable: true },
  temporaryPassword: { ...T, nullable: true, description: 'Chỉ có trên response tạo tài khoản mới' },
} };
const studentResultXlsx = xlsxResp('Tệp kết quả, riêng tư, chỉ trả lúc import');
studentResultXlsx.headers['X-Import-Job-Id'] = { schema: I, description: 'Có khi response là XLSX' };
studentResultXlsx.headers['Cache-Control'] = { schema: T, example: 'private, no-store' };
const jobId = idPath('jobId');
Object.assign(spec.paths, {
  '/users/import/template': {
    get: { tags: IO, summary: 'Tải mẫu Excel học viên (chỉ Admin)', security: authed,
      parameters: [{ name: 'format', in: 'query', schema: { type: 'string', enum: ['legacy', 'input'], default: 'legacy' } }],
      description: 'Mẫu legacy dùng sheet Students. Mẫu input dùng sheet INPUT và tiêu đề tiếng Việt.',
      responses: { 200: xlsxResp('Tệp mẫu .xlsx'), ...E },
    },
  },
  '/users/import': {
    post: { tags: IO, summary: 'Nhập học viên và ghi danh (chỉ Admin)', security: authed,
      description: 'Upload .xlsx (tối đa 5 MB) qua POST /files với purpose=import. Chọn một sheet Students hoặc INPUT, tối đa 500 dòng. INPUT cần email liên hệ hoặc mã học viên ổn định. dryRun chỉ kiểm tra. Commit giao dịch cả lô, mật khẩu tạm chỉ trả cho tài khoản mới.',
      requestBody: body({ fileId: I, dryRun: { type: 'boolean', default: false },
        responseFormat: { type: 'string', enum: ['json', 'xlsx'], default: 'json' } }, ['fileId']),
      responses: {
        200: { description: 'Kết quả kiểm tra', content: json({ type: 'object', properties: {
          data: { type: 'object', properties: {
            ...spec.components.schemas.ImportDryRun.properties, summary: { ...studentCounts, nullable: true },
          } },
        } }) },
        201: { ...studentResultXlsx, content: {
          ...studentResultXlsx.content,
          ...json({ type: 'object', properties: {
            data: { type: 'object', properties: {
              ...spec.components.schemas.ImportJob.properties, summary: studentCounts, accounts: { type: 'array', items: studentImportAccount },
            } },
          } }),
        } },
        ...E, 409: errResp('IMPORT_CONFLICT'), 422: errResp('IMPORT_FAILED / VALIDATION_ERROR'),
      },
    },
  },
  '/questions/import': {
    post: { tags: IO, summary: 'Import câu hỏi từ Excel (Admin, giáo viên)', security: authed,
      description: 'Bước 1: tải tệp `.xlsx` lên bằng `POST /files` (purpose = `import`). Bước 2: gọi API này với `fileId`. Sheet `Questions` bắt buộc (tối đa 2000 dòng), sheet `Groups` tùy chọn (tối đa 500). 6 dạng tự chấm (gồm `multiple_select`: cột `answer` ghi các nhãn đúng ngăn cách bằng `|`, vd `B|D`; `points` bỏ trống = số đáp án đúng); essay/file_submission nhập tay. '
        + 'Cả tệp được kiểm tra TRƯỚC khi ghi và ghi trong MỘT transaction: có một lỗi thì không lưu gì (422 `IMPORT_FAILED`, `details[]` = `{sheet,row,field,message}`, tối đa 200 lỗi, đã ghi job `failed`). '
        + 'Import lại cùng `externalId` thì CẬP NHẬT (không tạo trùng; chỉ chủ sở hữu/Admin; kỹ năng và dạng không đổi). Cập nhật không đổi `status`. Công thức Excel không được thực thi. `dryRun: true`: kiểm tra đầy đủ, không ghi, không tạo job, trả 200 `ImportDryRun`. Tệp tối đa 5 MB; tệp có nội dung giải nén quá lớn ("zip bomb") bị từ chối (422).',
      requestBody: { required: true, content: json({ type: 'object', required: ['fileId'], properties: { fileId: I, status: { type: 'string', enum: ['draft', 'published'], default: 'published', description: 'Trạng thái của câu/nhóm MỚI tạo.' }, dryRun: { type: 'boolean', default: false } } }) },
      responses: { 200: one('ImportDryRun', 'dryRun'), 201: one('ImportJob', 'Đã import (job completed)'), 401: errResp('Chưa đăng nhập'), 403: errResp('Không phải Admin/giáo viên'), 404: errResp('Tệp không tồn tại hoặc không phải của bạn'), 409: errResp('IMPORT_CONFLICT (import khác đang đổi cùng mục: thử lại)'), 413: errResp('FILE_TOO_LARGE (> 5 MB)'), 422: errResp('IMPORT_FAILED / VALIDATION_ERROR') } },
  },
  '/questions/import/template': {
    get: { tags: IO, summary: 'Tải tệp Excel mẫu để import câu hỏi (Admin, giáo viên)', security: authed,
      description: 'Có sheet `Questions` (5 dòng ví dụ, mỗi dạng một dòng), `Groups`, `Hướng dẫn` (mô tả từng cột). Tệp mẫu import nguyên trạng không lỗi: nhớ xóa/đổi dòng ví dụ (mã `EXAMPLE-...`).',
      responses: { 200: xlsxResp('Tệp .xlsx'), 401: errResp('Chưa đăng nhập'), 403: errResp('Không đủ quyền') } },
  },
  '/questions/export': {
    get: { tags: IO, summary: 'Xuất ngân hàng câu hỏi ra Excel (Admin, Manager, giáo viên) — CÓ ĐÁP ÁN', security: authed,
      description: 'Cùng phạm vi nhìn thấy với danh sách: giáo viên chỉ có mục đã publish của mọi người + của mình. Sheet `Questions` + `Groups` import lại được; câu essay/file_submission ở sheet `Manual` (chỉ để xem). Ô văn bản bắt đầu bằng `= + - @` được thêm dấu `\'` (chống chèn công thức). Tối đa 5000 câu (422 `EXPORT_TOO_LARGE`: thêm bộ lọc).',
      parameters: [
        { name: 'skillCode', in: 'query', schema: { type: 'string', enum: ['listening', 'reading', 'writing', 'speaking'] } },
        { name: 'type', in: 'query', schema: { type: 'string' } }, { name: 'difficulty', in: 'query', schema: { type: 'string', enum: ['easy', 'medium', 'hard'] } },
        { name: 'topicId', in: 'query', schema: { type: 'integer' } }, { name: 'groupId', in: 'query', schema: { type: 'integer' } },
        { name: 'status', in: 'query', schema: { type: 'string', enum: ['draft', 'published', 'archived'] }, description: 'Mặc định: không gồm `archived`.' },
        { name: 'mine', in: 'query', schema: { type: 'boolean' } }],
      responses: { 200: xlsxResp('Tệp .xlsx'), 401: errResp('Chưa đăng nhập'), 403: errResp('Học viên'), 422: errResp('Bộ lọc sai / EXPORT_TOO_LARGE') } },
  },
  '/imports': {
    get: { tags: IO, summary: 'Lịch sử import (Admin: tất cả; giáo viên: của mình)', security: authed,
      parameters: [...pageParams, { name: 'type', in: 'query', schema: { type: 'string', enum: ['questions', 'students'] } }],
      responses: { 200: many('ImportJob'), 401: errResp('Chưa đăng nhập'), 403: errResp('Không đủ quyền'), 422: errResp('Validation') } },
  },
  '/imports/{jobId}': {
    parameters: [jobId],
    get: { tags: IO, summary: 'Chi tiết một lần import kèm báo cáo lỗi', security: authed,
      description: 'Job của người khác: 404 (trừ Admin).', responses: { 200: one('ImportJob'), 401: errResp('Chưa đăng nhập'), 403: errResp('Không đủ quyền'), 404: errResp('Không tìm thấy'), 422: errResp('Validation') } },
  },
  '/classes/{classId}/results/export': {
    parameters: [classId],
    get: { tags: IO, summary: 'Xuất kết quả lớp ra Excel (Admin, Manager, giáo viên của lớp)', security: authed,
      description: 'Sheet `Tổng hợp` (mỗi học viên) và `Chi tiết` (mỗi học viên × đề đang published: lượt TỐT NHẤT, điểm thô, tối đa, %, số lượt, trạng thái). Điểm thô và %, KHÔNG band; lượt chờ chấm không có điểm. Cùng quyền và quy tắc tính với thống kê lớp.',
      responses: { 200: xlsxResp('Tệp .xlsx'), ...E } },
  },
});

// ============================== AUTH-06: đổi / đặt lại mật khẩu ==============================
Object.assign(spec.paths, {
  '/auth/change-password': {
    post: {
      tags: ['Auth'], summary: 'Đổi mật khẩu của chính mình', security: authed,
      description: 'Cần mật khẩu hiện tại. Thành công: thu hồi MỌI refresh token cũ rồi cấp phiên mới cho thiết bị đang đổi ' +
        '(cookie `refresh_token` được đặt lại, body giống đăng nhập). Thiết bị khác không gia hạn được phiên; access token cũ của chúng ' +
        'vẫn dùng được tối đa 15 phút (token stateless). Sai mật khẩu hiện tại trả **422** (field `currentPassword`), KHÔNG phải 401, ' +
        'để FE không nhầm với phiên hết hạn. **[FE]** sau khi gọi, thay access token đang giữ bằng token trong response.',
      requestBody: { required: true, content: json({ type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', minLength: 8, description: '>= 8 ký tự, tối đa 72 byte, phải khác mật khẩu hiện tại' } } }) },
      responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: ref('Session') } }) }, 401: errResp('Chưa đăng nhập'), 422: errResp('Sai mật khẩu hiện tại / mật khẩu mới yếu hoặc trùng mật khẩu cũ'), 429: errResp('Quá nhiều lần thử') },
    },
  },
  '/users/{id}/login-events': {
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
    get: {
      tags: ['Users'], summary: 'Nhật ký đăng nhập của một tài khoản (Admin) — AUTH-05', security: authed,
      description: 'Mới nhất trước. Gồm cả lần đăng nhập thất bại gắn với tài khoản (sai mật khẩu, tài khoản bị khóa). Lần dùng email KHÔNG tồn tại không gắn với tài khoản nào nên không xuất hiện ở đây. Không bao giờ có mật khẩu/token.',
      parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }, { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } }, { name: 'success', in: 'query', schema: { type: 'boolean' } }],
      responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, success: { type: 'boolean' }, failureReason: { type: 'string', nullable: true, enum: ['bad_password', 'account_not_active', null] }, ipAddress: { type: 'string', nullable: true }, userAgent: { type: 'string', nullable: true }, createdAt: { type: 'string', format: 'date-time' } } } }, pagination: ref('Pagination') } }) }, 401: errResp('Chưa đăng nhập'), 403: errResp('Không phải Admin'), 404: errResp('Không tìm thấy user'), 422: errResp('Tham số sai') },
    },
  },
  '/users/{id}/reset-password': {
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
    post: {
      tags: ['Users'], summary: 'Admin đặt lại mật khẩu cho người dùng khác', security: authed,
      description: 'Không có body. Server sinh mật khẩu tạm (14 ký tự) và trả về **MỘT lần duy nhất** trong `data.temporaryPassword` ' +
        '(DB chỉ giữ hash). Thu hồi mọi phiên của người đó. Response có `Cache-Control: no-store`. Admin không dùng được cho chính mình (403, dùng change-password). ' +
        '**[FE]** hiển thị mật khẩu tạm đúng một lần kèm nút sao chép, và nhắc người dùng đổi ngay sau khi đăng nhập.',
      responses: { 200: { description: 'OK', content: json({ type: 'object', properties: { data: { type: 'object', properties: { user: ref('User'), temporaryPassword: { type: 'string' } } } } }) }, 401: errResp('Chưa đăng nhập'), 403: errResp('Không phải Admin / đặt cho chính mình'), 404: errResp('Không tìm thấy user'), 422: errResp('Body không rỗng') },
    },
  },
});

module.exports = { spec };
