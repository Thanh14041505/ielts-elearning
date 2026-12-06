import { useCallback, useEffect, useState } from 'react';

/**
 * Tải dữ liệu khi component mở và mỗi khi `deps` đổi.
 * Trả về { data, error, loading, refreshing, reload }.
 *  - loading: đang tải LẦN ĐẦU (chưa có dữ liệu) -> hiện spinner.
 *  - refreshing: đang tải lại nhưng vẫn giữ dữ liệu cũ trên màn hình (không nháy trang, không mất form).
 */
export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);

  const reload = useCallback(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    run()
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((error) => alive && setState({ data: null, error, loading: false }));
    return () => {
      alive = false;
    };
  }, [run]);

  useEffect(() => reload(), [reload]);
  return { data: state.data, error: state.error, loading: state.loading && state.data === null, refreshing: state.loading, reload };
}
