# Architecture Notes

## Chosen shape

A modular monolith is the practical default for a two-person capstone project. Use one Express API and one MySQL database, but separate domain modules so the code does not become one large controller.

```text
React/Vite frontend
      │ REST JSON, /api/v1
      ▼
Express app
  ├── auth / RBAC middleware
  ├── controllers (HTTP mapping only)
  ├── services (business rules and transactions)
  ├── repositories (SQL and row mapping)
  ├── validators (HTTP + domain payload schemas)
  └── integrations (file storage, XLSX)
      ├──────── MySQL connection pool
      └──────── local/object file storage adapter
```

## Implementation decisions

- Keep authentication and authorization separate: authentication identifies the user; authorization checks role plus resource assignment.
- For tests, inject or isolate repositories so auto-grading and business rules can be unit tested without a live database, plus use integration tests for real MySQL constraints where possible.
- Make published assessments immutable by snapshotting question content, answer key and rubric in assessment-question records.
- Let backend own `started_at`, `deadline_at`, attempt status and final score. The browser countdown is a display mechanism only.
- Keep file metadata in MySQL, binary content in storage. Store a generated storage key, not an untrusted client path.
- Answer/rubric JSON can vary by question type, but validate it with per-type schemas and serialize separate public/staff representations.
- Track migrations or versioned SQL scripts in Git; document the intended MySQL version.

## Suggested module ownership

- `auth`: registration/login/refresh/logout, session tokens, login events.
- `users`: user profile, role management, account state.
- `learning`: courses, classes, teachers, enrollments, lessons, resources, progress.
- `question-bank`: skills, topics, question groups, question schemas/import-export.
- `assessment`: draft/publish/snapshots, attempts, autosave/deadline/submit.
- `grading`: objective grading, teacher grading queue, result visibility.
- `files`: upload/download/access checks/storage adapter.
- `analytics`: progress and completion summaries.
- `discussions`: class questions and replies.
- `audit`: sensitive administrative actions and import/export jobs.
