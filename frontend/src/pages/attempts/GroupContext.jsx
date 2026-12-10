import { useEffect, useState } from 'react';
import { api } from '../../api/client';

const API_ORIGIN = new URL(import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1').origin;

/**
 * Đoạn đọc (passageText) và bài nghe (audio) của nhóm câu hỏi mà câu hiện tại thuộc về (dữ liệu từ backend thật:
 * `section.groups[]` ghép với `question.groupId`). Bản mock không có nhóm nên component này không hiện gì khi không có groupId.
 * Audio: xin URL ký có hạn qua POST /files/:id/access-url (không lưu lâu dài; hết hạn thì tải lại trang/xin lại).
 */
export function GroupContext({ section, groupId }) {
  const group = groupId ? section.groups?.find((g) => g.id === groupId) : null;
  const [audioUrl, setAudioUrl] = useState(null);
  const [audioError, setAudioError] = useState(false);

  useEffect(() => {
    setAudioUrl(null);
    setAudioError(false);
    if (!group?.audioFileId) return undefined;
    let alive = true;
    api.post(`/files/${group.audioFileId}/access-url`)
      .then((res) => { if (alive) setAudioUrl(API_ORIGIN + res.data.url); })
      .catch(() => { if (alive) setAudioError(true); });
    return () => { alive = false; };
  }, [group?.id, group?.audioFileId]);

  if (!group) return null;
  return (
    <div className="section-intro">
      {group.title && <strong>{group.title}</strong>}
      {group.instructions && <p className="prewrap">{group.instructions}</p>}
      {group.audioFileId && (audioUrl
        ? <audio controls src={audioUrl} preload="metadata" />
        : <small className="muted">{audioError ? 'Không tải được audio, hãy tải lại trang.' : 'Đang tải audio…'}</small>)}
      {group.passageText && <p className="prewrap">{group.passageText}</p>}
    </div>
  );
}
