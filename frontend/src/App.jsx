import { Route, Routes } from 'react-router-dom';
import { GuestOnly, RequireAuth } from './auth/RequireAuth';
import { AppLayout, AuthLayout } from './layouts/AppLayout';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import HomePage from './pages/HomePage';
import ProfilePage from './pages/ProfilePage';
import { ForbiddenPage, NotFoundPage } from './pages/MiscPages';
import UsersPage from './pages/admin/UsersPage';
import CoursesPage from './pages/courses/CoursesPage';
import CourseDetailPage from './pages/courses/CourseDetailPage';
import ClassesPage from './pages/classes/ClassesPage';
import ClassDetailPage from './pages/classes/ClassDetailPage';
import ClassAnalyticsPage from './pages/classes/ClassAnalyticsPage';
import LessonPage from './pages/lessons/LessonPage';
import MyProgressPage from './pages/student/MyProgressPage';
import QuestionsPage from './pages/questions/QuestionsPage';
import QuestionFormPage from './pages/questions/QuestionFormPage';
import QuestionImportPage from './pages/questions/QuestionImportPage';
import AssessmentsPage from './pages/assessments/AssessmentsPage';
import ExamTicketsPage from './pages/assessments/ExamTicketsPage';
import AssessmentBuilderPage from './pages/assessments/AssessmentBuilderPage';
import AnalyticsPage from './pages/analytics/AnalyticsPage';
import DiscussionsPage from './pages/discussions/DiscussionsPage';
import DiscussionThreadPage from './pages/discussions/DiscussionThreadPage';
import MyTestsPage from './pages/student/MyTestsPage';
import MyResultsPage from './pages/student/MyResultsPage';
import AttemptPage from './pages/attempts/AttemptPage';
import AttemptResultPage from './pages/attempts/AttemptResultPage';
import GradingQueuePage from './pages/grading/GradingQueuePage';
import GradingPage from './pages/grading/GradingPage';
import AssessmentResultsPage from './pages/grading/AssessmentResultsPage';

/**
 * Bản đồ route. `roles` ở RequireAuth chỉ để UX (ẩn trang không liên quan);
 * backend vẫn kiểm tra quyền ở mọi request.
 */
export default function App() {
  return (
    <Routes>
      <Route element={<GuestOnly />}>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>
      </Route>

      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="courses" element={<CoursesPage />} />
          <Route path="courses/:courseId" element={<CourseDetailPage />} />
          <Route path="classes" element={<ClassesPage />} />
          <Route path="classes/:classId" element={<ClassDetailPage />} />
          <Route path="lessons/:lessonId" element={<LessonPage />} />
          <Route path="discussions" element={<DiscussionsPage />} />
          <Route path="discussions/:threadId" element={<DiscussionThreadPage />} />

          <Route element={<RequireAuth roles={['admin']} />}>
            <Route path="users" element={<UsersPage />} />
          </Route>

          <Route element={<RequireAuth roles={['student']} />}>
            <Route path="my-progress" element={<MyProgressPage />} />
            <Route path="my-tests" element={<MyTestsPage />} />
            <Route path="my-results" element={<MyResultsPage />} />
            <Route path="attempts/:attemptId/result" element={<AttemptResultPage />} />
          </Route>

          {/* Manager được XEM ngân hàng câu hỏi và đề (PRD 4.2); trang tự khóa form khi không có quyền sửa. */}
          <Route element={<RequireAuth roles={['admin', 'teacher', 'manager']} />}>
            <Route path="questions" element={<QuestionsPage />} />
            <Route path="questions/:questionId" element={<QuestionFormPage />} />
            <Route path="assessments" element={<AssessmentsPage />} />
            <Route path="assessments/:assessmentId" element={<AssessmentBuilderPage />} />
            <Route path="assessments/:assessmentId/results" element={<AssessmentResultsPage />} />
            <Route path="grading" element={<GradingQueuePage />} />
            <Route path="grading/:attemptId" element={<GradingPage />} />
          </Route>
          <Route element={<RequireAuth roles={['admin', 'teacher']} />}>
            <Route path="questions/new" element={<QuestionFormPage />} />
            <Route path="questions/import" element={<QuestionImportPage />} />
            <Route path="assessments/new" element={<AssessmentBuilderPage />} />
          </Route>
          <Route element={<RequireAuth roles={['admin']} />}>
            <Route path="assessments/:assessmentId/exam-tickets" element={<ExamTicketsPage />} />
          </Route>
          <Route element={<RequireAuth roles={['admin', 'manager']} />}>
            <Route path="analytics" element={<AnalyticsPage />} />
          </Route>
          <Route element={<RequireAuth roles={['admin', 'manager', 'teacher']} />}>
            <Route path="classes/:classId/analytics" element={<ClassAnalyticsPage />} />
          </Route>
        </Route>
      </Route>

      {/* Màn làm bài: toàn màn hình, không có sidebar để học viên tập trung */}
      <Route element={<RequireAuth roles={['student']} />}>
        <Route path="/attempts/:attemptId" element={<AttemptPage />} />
      </Route>

      <Route path="/forbidden" element={<ForbiddenPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
