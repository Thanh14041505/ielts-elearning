'use strict';
/**
 * Composition root: nơi DUY NHẤT nối repository -> service -> controller.
 * Test truyền repositories giả; server thật truyền repositories MySQL (xem server.js).
 */
const { createAuthService } = require('./services/authService');
const { createUserService } = require('./services/userService');
const { createHealthService } = require('./services/healthService');
const { createAccessPolicy } = require('./services/accessPolicy');
const { createCourseService } = require('./services/courseService');
const { createClassService } = require('./services/classService');
const { createEnrollmentService } = require('./services/enrollmentService');
const { createLessonService } = require('./services/lessonService');
const { createProgressService } = require('./services/progressService');
const { createFileService } = require('./services/fileService');
const { createFileController } = require('./controllers/fileController');
const { createQuestionBankService } = require('./services/questionBankService');
const { createQuestionBankController } = require('./controllers/questionBankController');
const { createAssessmentService } = require('./services/assessmentService');
const { createAssessmentController } = require('./controllers/assessmentController');
const { createAttemptService } = require('./services/attemptService');
const { createAttemptController } = require('./controllers/attemptController');
const { createGradingService } = require('./services/gradingService');
const { createGradingController } = require('./controllers/gradingController');
const { createCourseController, createClassController, createLessonController, createMeController } = require('./controllers/learningControllers');
const { createAnalyticsService } = require('./services/analyticsService');
const { createAnalyticsController } = require('./controllers/analyticsController');
const { createDiscussionService } = require('./services/discussionService');
const { createDiscussionController } = require('./controllers/discussionController');
const { createImportExportService } = require('./services/importExportService');
const { createImportExportController } = require('./controllers/importExportController');
const { createAuthController } = require('./controllers/authController');
const { createUserController } = require('./controllers/userController');
const { createHealthController } = require('./controllers/healthController');

function buildControllers({ config, logger, repos, pool, now, version, storage }) {
  const authService = createAuthService({ ...pick(repos, ['userRepo', 'refreshTokenRepo', 'loginEventRepo', 'auditRepo']), config, now });
  const userService = createUserService({ ...pick(repos, ['userRepo', 'refreshTokenRepo', 'loginEventRepo', 'auditRepo']), config, now });
  const healthService = createHealthService({ pool, config, logger, version });

  // Nhóm học tập (M3). accessPolicy là nơi duy nhất quyết định quyền theo tài nguyên.
  const { userRepo, auditRepo, courseRepo, classRepo, enrollmentRepo, lessonRepo, progressRepo, fileRepo, qbRepo, assessmentRepo, attemptRepo, gradingRepo, analyticsRepo, discussionRepo, importJobRepo, studentImportRepo } = repos;
  const access = createAccessPolicy({ classRepo, enrollmentRepo });
  const courseService = createCourseService({ courseRepo, auditRepo, access, now });
  const classService = createClassService({ classRepo, courseRepo, userRepo, auditRepo, access });
  const enrollmentService = createEnrollmentService({ classRepo, enrollmentRepo, userRepo, auditRepo, access, now });
  const lessonService = createLessonService({ courseRepo, lessonRepo, fileRepo, auditRepo, access });
  // analyticsService dùng chung cho thống kê (M10) và xuất kết quả lớp ra Excel (M12).
  const analyticsService = createAnalyticsService({ analyticsRepo, classRepo, assessmentRepo, access, now });
  const fileService = createFileService({ fileRepo, courseRepo, userRepo, attemptRepo, gradingRepo, auditRepo, access, storage, config, logger, now });
  const progressService = createProgressService({ courseRepo, lessonRepo, classRepo, enrollmentRepo, progressRepo, access, now });

  return {
    courseController: createCourseController({ courseService }),
    fileController: createFileController({ fileService, storage }),
    assessmentController: createAssessmentController({ assessmentService: createAssessmentService({ assessmentRepo, qbRepo, classRepo, enrollmentRepo, auditRepo, now }) }),
    attemptController: createAttemptController({
      attemptService: createAttemptService({ assessmentRepo, attemptRepo, classRepo, enrollmentRepo, auditRepo, fileRepo, graceSeconds: config.attempt.autosaveGraceSeconds, now }),
    }),
    gradingController: createGradingController({ gradingService: createGradingService({ gradingRepo, classRepo, auditRepo, fileRepo, now }) }),
    questionBankController: createQuestionBankController({ questionBankService: createQuestionBankService({ qbRepo, fileRepo, auditRepo }) }),
    classController: createClassController({ classService, enrollmentService, progressService }),
    lessonController: createLessonController({ lessonService, progressService }),
    analyticsController: createAnalyticsController({ analyticsService }),
    importExportController: createImportExportController({
      importExportService: createImportExportService({ importJobRepo, studentImportRepo, qbRepo, fileRepo, storage, auditRepo, analyticsService, bcryptRounds: config.auth.bcryptRounds, now }),
    }),
    discussionController: createDiscussionController({ discussionService: createDiscussionService({ discussionRepo, classRepo, access, auditRepo, now }) }),
    meController: createMeController({ progressService }),
    authController: createAuthController({ authService, config }),
    userController: createUserController({ userService }),
    healthController: createHealthController({ healthService }),
  };
}

function pick(obj, keys) {
  return Object.fromEntries(keys.map((k) => [k, obj[k]]));
}

module.exports = { buildControllers };
