import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui';

// Thứ tự ưu tiên: Chrome/Firefox ghi webm (opus); Safari ghi mp4 (aac). Chỉ dùng định dạng backend cho phép cho câu hỏi này.
const CANDIDATES = [['audio/webm;codecs=opus', 'webm'], ['audio/webm', 'webm'], ['audio/mp4', 'mp4']];
const HARD_LIMIT_SECONDS = 600; // chặn ghi quá dài (tệp quá lớn sẽ bị backend từ chối)

/** Định dạng ghi âm dùng được trên trình duyệt này và được câu hỏi cho phép; null nếu không có (ẩn nút ghi âm, vẫn chọn tệp được). */
export function pickRecordingFormat(allowedExts = []) {
  if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === 'undefined') return null;
  const hit = CANDIDATES.find(([mime, ext]) => allowedExts.includes(ext) && window.MediaRecorder.isTypeSupported(mime));
  return hit ? { mime: hit[0], ext: hit[1] } : null;
}

const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/**
 * Ghi âm trực tiếp bằng micro cho câu Speaking: Ghi → Dừng → nghe lại → "Dùng bản ghi này" (tải lên) hoặc "Ghi lại".
 * Không tải gì lên cho tới khi người dùng xác nhận. Tự dừng khi hết thời lượng gợi ý (`maxSeconds`).
 * Luôn tắt micro (stop track) khi dừng hoặc rời trang để đèn micro của trình duyệt không bị treo.
 */
export function VoiceRecorder({ format, maxSeconds, disabled, onRecorded }) {
  const [phase, setPhase] = useState('idle'); // idle | recording | review
  const [seconds, setSeconds] = useState(0);
  const [take, setTake] = useState(null); // { blob, url }
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const rec = useRef({ recorder: null, stream: null, chunks: [], timer: null });
  const limit = Math.min(maxSeconds || HARD_LIMIT_SECONDS, HARD_LIMIT_SECONDS);

  const release = () => {
    clearInterval(rec.current.timer);
    rec.current.stream?.getTracks().forEach((t) => t.stop());
    rec.current.stream = null;
  };
  useEffect(() => () => { release(); if (take?.url) URL.revokeObjectURL(take.url); }, [take]);

  const stop = () => {
    if (rec.current.recorder?.state === 'recording') rec.current.recorder.stop();
  };

  const start = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new window.MediaRecorder(stream, { mimeType: format.mime });
      rec.current = { recorder, stream, chunks: [], timer: null };
      recorder.ondataavailable = (e) => { if (e.data.size) rec.current.chunks.push(e.data); };
      recorder.onstop = () => {
        release();
        const blob = new Blob(rec.current.chunks, { type: format.mime.split(';')[0] });
        setTake({ blob, url: URL.createObjectURL(blob) });
        setPhase('review');
      };
      recorder.start();
      setSeconds(0);
      setPhase('recording');
      rec.current.timer = setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= limit) stop();
          return s + 1;
        });
      }, 1000);
    } catch (err) {
      release();
      setError(err?.name === 'NotAllowedError' ? 'Chưa được cấp quyền dùng micro. Hãy cho phép micro cho trang này hoặc chọn tệp có sẵn.' : 'Không mở được micro. Hãy chọn tệp có sẵn.');
    }
  };

  const discard = () => { if (take?.url) URL.revokeObjectURL(take.url); setTake(null); setPhase('idle'); setSeconds(0); };

  const use = async () => {
    setSending(true);
    setError('');
    try {
      await onRecorded(new File([take.blob], `speaking-${Date.now()}.${format.ext}`, { type: take.blob.type }));
      discard();
    } catch (err) {
      setError(err.message || 'Không tải được bản ghi.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="stack tight">
      {phase === 'idle' && <div><Button type="button" variant="ghost" disabled={disabled} onClick={start}>🎙 Ghi âm trực tiếp</Button></div>}
      {phase === 'recording' && (
        <div className="row">
          <strong className="field-error">● Đang ghi {mmss(seconds)}{maxSeconds ? ` / ${mmss(limit)}` : ''}</strong>
          <Button type="button" onClick={stop}>Dừng</Button>
        </div>
      )}
      {phase === 'review' && take && (
        <div className="stack tight">
          <audio controls src={take.url} />
          <div className="row">
            <Button type="button" loading={sending} onClick={use}>Dùng bản ghi này</Button>
            <Button type="button" variant="ghost" disabled={sending} onClick={discard}>Ghi lại</Button>
          </div>
        </div>
      )}
      {error && <small className="field-error">{error}</small>}
    </div>
  );
}
