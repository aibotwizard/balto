// Live data for a screen (decision D8): load it, then ask the API every 20 seconds while the
// screen is visible whether anything changed for the team, and load again when it did.
// When Balto cannot be reached, the last-known data stays on screen with its age.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, type Schemas } from './api';

export const POLL_EVERY_MS = 20_000;

export type Live<T> = {
  data: T | undefined;
  error: ApiError | undefined;
  loading: boolean;
  /** True when the last attempt to reach Balto failed and the data shown is the last known. */
  offline: boolean;
  loadedAt: Date | undefined;
  reload: () => Promise<void>;
};

export function useLive<T>(path: string): Live<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<ApiError>();
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [loadedAt, setLoadedAt] = useState<Date>();
  const version = useRef<number | null>(null);
  const current = useRef(path);

  const load = useCallback(async () => {
    try {
      const loaded = await api.get<T>(path);
      if (current.current !== path) return;
      setData(loaded);
      setError(undefined);
      setOffline(false);
      setLoadedAt(new Date());
    } catch (caught) {
      if (current.current !== path) return;
      const failure = caught instanceof ApiError ? caught : new ApiError(0, 'offline', 'Balto cannot be reached.');
      if (failure.status === 0) setOffline(true);
      else setError(failure);
    } finally {
      if (current.current === path) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    current.current = path;
    setData(undefined);
    setError(undefined);
    setLoading(true);
    void load();
  }, [path, load]);

  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== 'visible') return; // nothing is asked while the screen is hidden
      try {
        const changes = await api.get<Schemas['Changes']>(`/changes${version.current === null ? '' : `?since=${version.current}`}`);
        const first = version.current === null;
        version.current = changes.version;
        setOffline(false);
        if (changes.changed && !first) await load();
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 0) setOffline(true);
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), POLL_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check(); // at once when the screen comes back
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  return { data, error, loading, offline, loadedAt, reload: load };
}
