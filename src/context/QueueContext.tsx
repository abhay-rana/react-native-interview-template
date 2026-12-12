import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { useAcknowledge } from '../hooks/useAcknowledge';
import { BOOKMARKS_STORAGE_KEY, useBookmarks } from '../hooks/useBookmarks';
import { alertFeed } from '../services/alertFeed';
import { incidentApi } from '../services/incidentApi';
import { applyLiveUpdates, recordLiveUpdate, type LiveUpdates } from '../state/liveUpdates';
import { mergeIncidents } from '../state/mergeIncidents';
import type { Incident, LiveAlertEvent, SeverityFilter } from '../types/incident';

export { BOOKMARKS_STORAGE_KEY };

interface QueueContextValue {
  incidents: Incident[];
  bookmarkedIds: string[];
  query: string;
  setQuery: (next: string) => void;
  severity: SeverityFilter;
  setSeverity: (next: SeverityFilter) => void;
  bookmarkedOnly: boolean;
  setBookmarkedOnly: (next: boolean) => void;
  isLoading: boolean;
  liveAlertCount: number;
  lastSyncedAt: number;
  toggleBookmark: (id: string) => Promise<void>;
  bookmarkSaveFailed: boolean;
  refresh: () => void;
  ackPending: Record<string, true>;
  ackErrors: Record<string, string>;
  acknowledge: (id: string) => Promise<void>;
}

const QueueContext = createContext<QueueContextValue | null>(null);

export function QueueProvider({ children }: { children: ReactNode }) {
  const [incidents, setIncidents] = useState<Incident[]>(() => incidentApi.getSeedIncidents());
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState<SeverityFilter>('ALL');
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [liveAlertCount, setLiveAlertCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState(() => Date.now());

  const { bookmarkedIds, toggleBookmark, saveFailed: bookmarkSaveFailed } = useBookmarks();
  const { ackPending, ackErrors, acknowledge, withConfirmedAcks } = useAcknowledge(incidents, setIncidents);

  // --- Search: latest request wins -------------------------------------------------
  // Starting a search aborts the previous one, so a slow older response can never
  // overwrite the results of a newer query.
  const searchAbort = useRef<AbortController | null>(null);
  const liveUpdates = useRef<LiveUpdates>({});

  const loadIncidents = useCallback((text: string) => {
    searchAbort.current?.abort();
    const controller = new AbortController();
    searchAbort.current = controller;
    setIsLoading(true);
    incidentApi.searchIncidents(text, { signal: controller.signal }).then(
      (results) => {
        if (searchAbort.current !== controller) {
          return;
        }
        setIncidents((current) => mergeIncidents(current, withConfirmedAcks(applyLiveUpdates(results, liveUpdates.current))));
        setLastSyncedAt(Date.now());
        setIsLoading(false);
      },
      (error: Error) => {
        // A superseded/aborted request is ignored; the newer one owns isLoading.
        if (searchAbort.current === controller && error.name !== 'AbortError') {
          setIsLoading(false);
        }
      },
    );
  }, [withConfirmedAcks]);

  useEffect(() => {
    loadIncidents(query);
    return () => searchAbort.current?.abort();
  }, [query, loadIncidents]);

  // Long-lived listeners (AppState, alert feed) must read the CURRENT query, not the
  // one from the render they were registered in.
  const queryRef = useRef(query);
  queryRef.current = query;
  const refresh = useCallback(() => loadIncidents(queryRef.current), [loadIncidents]);

  // --- Live alerts + returning to the app -------------------------------------------
  const handleIncomingAlert = useCallback((event: LiveAlertEvent) => {
    recordLiveUpdate(liveUpdates.current, event);
    setLiveAlertCount((count) => count + 1);
    setIncidents((current) =>
      current.map((item) =>
        item.id === event.incidentId
          ? {
              ...item,
              alertCount: item.alertCount + (event.deltaAlerts ?? 1),
              status: event.status ?? item.status,
              summary: event.summary ?? item.summary,
              updatedAt: event.timestamp,
            }
          : item,
      ),
    );
  }, []);

  useEffect(() => {
    const unsubscribe = alertFeed.subscribe(handleIncomingAlert);
    alertFeed.start();

    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        alertFeed.start();
        refresh();
      } else {
        alertFeed.stop();
      }
    });

    return () => {
      appStateSubscription.remove();
      unsubscribe();
      alertFeed.stop();
    };
  }, [handleIncomingAlert, refresh]);

  const value = useMemo<QueueContextValue>(
    () => ({
      incidents,
      bookmarkedIds,
      query,
      setQuery,
      severity,
      setSeverity,
      bookmarkedOnly,
      setBookmarkedOnly,
      isLoading,
      liveAlertCount,
      lastSyncedAt,
      toggleBookmark,
      bookmarkSaveFailed,
      refresh,
      ackPending,
      ackErrors,
      acknowledge,
    }),
    [
      incidents,
      bookmarkedIds,
      query,
      severity,
      bookmarkedOnly,
      isLoading,
      liveAlertCount,
      lastSyncedAt,
      toggleBookmark,
      bookmarkSaveFailed,
      refresh,
      ackPending,
      ackErrors,
      acknowledge,
    ],
  );

  return <QueueContext.Provider value={value}>{children}</QueueContext.Provider>;
}

export function useQueue(): QueueContextValue {
  const ctx = useContext(QueueContext);
  if (!ctx) {
    throw new Error('useQueue must be used within a QueueProvider');
  }
  return ctx;
}
