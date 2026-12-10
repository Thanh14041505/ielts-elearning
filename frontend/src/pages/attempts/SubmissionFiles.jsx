import { useEffect, useState } from 'react';
import { api } from '../../api/client';

const API_ORIGIN = new URL(import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1').origin;
const VIDEO = ['mp4', 'webm'];
const AUDIO = ['mp3', 'wav', 'm4a', 'ogg', 'aac'];

/**
 * Nghe/xem lại tệp bài nộp Speaking (giáo viên ở trang chấm, học viên khi làm bài).
 * Tệp riêng tư nên phải xin URL ký có hạn (POST /files/:id/access-url); không lưu URL lâu dài.
 * Chỉ có `fileId` khi chạy với backend thật; bản mock không có nên không hiện trình phát.
 */
export function SubmissionFiles({ files = [], onRemove, disabled }) {
  return (
    <div className="stack tight">
      {files.map((f) => (
        <div key={f.fileId ?? f.name} className="row">
          <span className="grow">{f.name} <small className="muted">({Math.round((f.size || 0) / 1024)} KB)</small></span>
          {onRemove && f.fileId && <button type="button" className="link-btn" disabled={disabled} onClick={() => onRemove(f)}>Gỡ</button>}
          {f.fileId && <Player file={f} />}
        </div>
      ))}
    </div>
  );
}

function Player({ file }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    api.post(`/files/${file.fileId}/access-url`)
      .then((res) => { if (alive) setUrl(API_ORIGIN + res.data.url); })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [file.fileId]);
  if (error) return <small className="field-error">Không mở được tệp.</small>;
  if (!url) return <small className="muted">Đang tải…</small>;
  const ext = String(file.name).split('.').pop().toLowerCase();
  if (VIDEO.includes(ext)) return <video controls src={url} preload="metadata" style={{ maxWidth: 280 }} />;
  if (AUDIO.includes(ext)) return <audio controls src={url} preload="metadata" />;
  // Tài liệu (pdf, docx...): URL ký có hạn nên mở ở tab mới để tải.
  return <a href={url} target="_blank" rel="noreferrer" download={file.name}>Tải về</a>;
}
