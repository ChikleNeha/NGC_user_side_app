import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { useAuth } from '@/features/auth/auth-context';
import { complaintQueryKey, getComplaintDetail } from './complaints-api';

export const LOOKUP_WINDOW_MS = 60_000;
/** Automatic lookups are capped one below the backend's 30-per-minute limit. */
export const MAX_AUTO_LOOKUPS = 29;

export interface LookupWindow {
  /** Records every lookup that is actually sent, including the first load and manual refreshes. */
  record(now?: number): void;
  /** True while another automatic lookup stays under the rolling limit. */
  canAcquire(now?: number): boolean;
  reset(): void;
}

/** Rolling one-minute counter used to keep automatic detail lookups under 30 a minute. */
export function createLookupWindow(
  limit: number = MAX_AUTO_LOOKUPS,
  windowMs: number = LOOKUP_WINDOW_MS,
): LookupWindow {
  let times: number[] = [];

  function prune(now: number) {
    times = times.filter((at) => now - at < windowMs);
  }

  return {
    record(now = Date.now()) {
      prune(now);
      times.push(now);
    },
    canAcquire(now = Date.now()) {
      prune(now);
      return times.length < limit;
    },
    reset() {
      times = [];
    },
  };
}

/**
 * Complaint detail with fresh status:
 * - refetches when the tab becomes visible or gains focus;
 * - refetches every 60 s while the document is visible;
 * - all automatic lookups share a rolling 29-per-minute budget.
 */
export function useComplaintDetail(publicId: string | null, enabled: boolean) {
  const { withAuthRetry } = useAuth();
  const windowRef = useRef<LookupWindow | null>(null);
  const windowOwnerRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const fetchingRef = useRef(false);

  if (windowRef.current === null) windowRef.current = createLookupWindow();

  const lookupWindowFor = useCallback((id: string): LookupWindow => {
    const window = windowRef.current as LookupWindow;
    if (windowOwnerRef.current !== id) {
      window.reset();
      windowOwnerRef.current = id;
    }
    return window;
  }, []);

  const query = useQuery({
    queryKey: complaintQueryKey(publicId),
    queryFn: async () => {
      if (publicId === null) throw new Error('A complaint id is required.');
      lookupWindowFor(publicId).record();
      return withAuthRetry(() => getComplaintDetail(publicId));
    },
    enabled: enabled && publicId !== null,
    staleTime: 0,
    retry: false,
    // The listeners below own automatic refreshes so they can share the lookup budget.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
  });

  const { refetch, isFetching } = query;

  // Mirrored into a ref inside an effect so event listeners read fresh state
  // without re-registering, and never during render.
  useEffect(() => {
    fetchingRef.current = isFetching;
  }, [isFetching]);

  const autoRefetch = useCallback(() => {
    if (!enabled || publicId === null) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (fetchingRef.current || inFlightRef.current) return;
    const window = lookupWindowFor(publicId);
    if (!window.canAcquire()) return;

    inFlightRef.current = true;
    void refetch().finally(() => {
      inFlightRef.current = false;
    });
  }, [enabled, lookupWindowFor, publicId, refetch]);

  useEffect(() => {
    if (!enabled || publicId === null || typeof window === 'undefined') return;

    const timer = window.setInterval(autoRefetch, LOOKUP_WINDOW_MS);
    const onFocus = () => autoRefetch();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') autoRefetch();
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [autoRefetch, enabled, publicId]);

  return query;
}
