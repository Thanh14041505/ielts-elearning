import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { attemptsApi, USE_MOCK_ATTEMPTS } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, PageHeader, Spinner } from '../../components/ui';
import { ASSESSMENT_TYPES } from '../assessments/assessmentOptions';

const WINDOW_TEXT = { open: 'Đang mở', not_open: 'Chưa mở', closed: 'Đã đóng' };

export default function MyTestsPage() {
  const navigate = useNavigate();
  const list = useAsync(() => attemptsApi.available(), []);
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(null);

  const start = async (a) => {
    setError(null);
    setStarting(a.id);
    try {
      const att = await attemptsApi.start(a.id); // idempotent: đang làm dở thì trả lại lượt cũ
      navigate(`/attempts/${att.id}`);
    } catch (err) {
      setError(err);
    } finally {
      setStarting(null);
    }
  };

  return (
    <>
      <PageHeader title="Luyện tập & thi thử" subtitle="Các bài được giao cho lớp của bạn" />
      {USE_MOCK_ATTEMPTS && <Alert kind="info">Đang dùng <strong>dữ liệu giả</strong> cho đề và bài làm (backend chưa có API).</Alert>}
      <Alert error={error || list.error} />
      {list.loading ? <Spinner /> : !list.data?.length ? (
        <Card><EmptyState>Chưa có bài nào được giao cho lớp của bạn.</EmptyState></Card>
      ) : (
        <div className="grid wide">
          {list.data.map((a) => {
            const left = a.maxAttempts - a.attemptsUsed;
            return (
              <Card key={a.id}>
                <div className="stack tight">
                  <div className="row-between">
                    <span className="badge">{ASSESSMENT_TYPES[a.assessmentType]}</span>
                    <span className={`badge badge-${a.window === 'open' ? 'active' : a.window === 'closed' ? 'locked' : 'planned'}`}>{WINDOW_TEXT[a.window]}</span>
                  </div>
                  <h2>{a.title}</h2>
                  <small className="muted">
                    {a.questionCount} câu · {a.timeLimitMinutes ? `${a.timeLimitMinutes} phút` : 'không giới hạn thời gian'}
                    {a.closesAt && <> · hạn {formatDate(a.closesAt)}</>}
                    {a.window === 'not_open' && a.opensAt && <> · mở {formatDate(a.opensAt)}</>}
                  </small>
                  <small>Đã làm {a.attemptsUsed}/{a.maxAttempts} lượt</small>
                  <div className="row top-gap">
                    {a.inProgressAttemptId ? (
                      <Button onClick={() => navigate(`/attempts/${a.inProgressAttemptId}`)}>Làm tiếp</Button>
                    ) : a.window === 'open' && left > 0 ? (
                      <Button loading={starting === a.id} onClick={() => start(a)}>{a.attemptsUsed ? 'Làm lại' : 'Bắt đầu làm bài'}</Button>
                    ) : null}
                    {a.lastAttemptId && !a.inProgressAttemptId && (
                      <Link to={`/attempts/${a.lastAttemptId}/result`} className="btn btn-ghost">Xem kết quả</Link>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
