import { Link } from 'react-router-dom';
import { meApi } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Card, EmptyState, PageHeader, ProgressBar, Spinner } from '../../components/ui';

export default function MyProgressPage() {
  const { data, error, loading } = useAsync(() => meApi.progress(), []);
  return (
    <>
      <PageHeader title="Tiến độ học tập" subtitle="Tổng hợp theo từng lớp bạn đang học" />
      <Card>
        <Alert error={error} />
        {loading ? <Spinner /> : !data?.length ? <EmptyState>Bạn chưa được ghi danh vào lớp nào.</EmptyState> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Lớp</th><th>Khóa học</th><th>Bài hoàn thành</th><th style={{ width: '30%' }}>Tiến độ</th><th>Hoạt động gần nhất</th></tr></thead>
              <tbody>
                {data.map((s) => (
                  <tr key={s.enrollmentId}>
                    <td><Link to={`/classes/${s.classId}`}>{s.className}</Link></td>
                    <td>{s.courseTitle}</td>
                    <td>{s.completedLessons}/{s.totalLessons}</td>
                    <td><ProgressBar percent={s.percent} /> <small>{s.percent}%</small></td>
                    <td>{formatDate(s.lastActivityAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
