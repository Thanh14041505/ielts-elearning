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
const { createCourseController, createClassController, createLessonController, createMeController } = require('./controllers/learningControllers');
const { createAuthController } = require('./controllers/authController');
const { createUserController } = require('./controllers/userController');
const { createHealthController } = require('./controllers/healthController');

function buildControllers({ config, logger, repos, pool, now, version, storage }) {
  const authService = createAuthService({ ...pick(repos, ['userRepo', 'refreshTokenRepo', 'loginEventRepo']), config, now });
  const userService = createUserService({ ...pick(repos, ['userRepo', 'refreshTokenRepo', 'auditRepo']), config, now });
  const healthService = createHealthService({ pool, config, logger, version });

  // Nhóm học tập (M3). accessPolicy là nơi duy nhất quyết định quyền theo tài nguyên.
  const { userRepo, auditRepo, courseRepo, classRepo, enrollmentRepo, lessonRepo, progressRepo, fileRepo } = repos;
  const access = createAccessPolicy({ classRepo, enrollmentRepo });
  const courseService = createCourseService({ courseRepo, auditRepo, access, now });
  const classService = createClassService({ classRepo, courseRepo, userRepo, auditRepo, access });
  const enrollmentService = createEnrollmentService({ classRepo, enrollmentRepo, userRepo, auditRepo, access, now });
  const lessonService = createLessonService({ courseRepo, lessonRepo, fileRepo, auditRepo, access });
  const fileService = createFileService({ fileRepo, courseRepo, userRepo, auditRepo, access, storage, config, logger, now });
  const progressService = createProgressService({ courseRepo, lessonRepo, classRepo, enrollmentRepo, progressRepo, access, now });

  return {
    courseController: createCourseController({ courseService }),
    fileController: createFileController({ fileService, storage }),
    classController: createClassController({ classService, enrollmentService, progressService }),
    lessonController: createLessonController({ lessonService, progressService }),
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
