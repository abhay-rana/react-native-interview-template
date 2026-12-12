import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';

export const BOOKMARKS_STORAGE_KEY = 'incident_queue:bookmarks';

// How long the "couldn't save" message stays on screen.
const SAVE_ERROR_VISIBLE_MS = 5000;

function applyBookmark(list: string[], id: string, add: boolean): string[] {
  const has = list.includes(id);
  if (add) {
    return has ? list : [...list, id];
  }
  return has ? list.filter((existing) => existing !== id) : list;
}

function parseBookmarks(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

// The in-memory list is the source of truth and every write goes through ONE
// serialized queue, so rapid taps can neither read stale data nor overwrite each
// other. Taps made before the initial load finishes are replayed on top of it.
export function useBookmarks() {
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);
  const [saveFailed, setSaveFailed] = useState(false);
  const mountedRef = useRef(true);
  const hideErrorTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(hideErrorTimer.current);
    };
  }, []);

  const reportSave = useCallback((failed: boolean) => {
    if (!mountedRef.current) {
      return;
    }
    clearTimeout(hideErrorTimer.current);
    setSaveFailed(failed);
    if (failed) {
      hideErrorTimer.current = setTimeout(() => setSaveFailed(false), SAVE_ERROR_VISIBLE_MS);
    }
  }, []);
  const bookmarksRef = useRef<string[]>([]);
  const hydratedRef = useRef(false);
  const earlyToggles = useRef<Array<[string, boolean]>>([]);
  const [hydrationGate] = useState(() => {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { opened, open };
  });
  const persistChain = useRef<Promise<void>>(hydrationGate.opened);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(BOOKMARKS_STORAGE_KEY)
      .then(parseBookmarks, () => [] as string[])
      .then((stored) => {
        if (cancelled) {
          return;
        }
        let merged = stored;
        for (const [id, add] of earlyToggles.current) {
          merged = applyBookmark(merged, id, add);
        }
        earlyToggles.current = [];
        hydratedRef.current = true;
        bookmarksRef.current = merged;
        setBookmarkedIds(merged);
        hydrationGate.open();
      });
    return () => {
      cancelled = true;
    };
  }, [hydrationGate]);

  const toggleBookmark = useCallback((id: string) => {
    const add = !bookmarksRef.current.includes(id);
    const next = applyBookmark(bookmarksRef.current, id, add);
    bookmarksRef.current = next;
    if (!hydratedRef.current) {
      earlyToggles.current.push([id, add]);
    }
    setBookmarkedIds(next);

    persistChain.current = persistChain.current
      .then(() => AsyncStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(bookmarksRef.current)))
      .then(
        () => reportSave(false),
        () => reportSave(true),
      );
    return persistChain.current;
  }, [reportSave]);

  return { bookmarkedIds, toggleBookmark, saveFailed };
}
