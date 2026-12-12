import { create } from 'zustand';

// Per-incident row UI state, keyed by incident id. FlashList recycles row
// components, so this must not live in the row's own useState: the recycled
// component would show the previous incident's note / open panel.
export interface IncidentDraft {
  expanded: boolean;
  note: string;
}

export const EMPTY_DRAFT: IncidentDraft = { expanded: false, note: '' };

interface DraftStore {
  drafts: Record<string, IncidentDraft>;
  patch: (id: string, change: Partial<IncidentDraft>) => void;
}

export const useDraftStore = create<DraftStore>((set) => ({
  drafts: {},
  patch: (id, change) =>
    set((state) => ({
      drafts: { ...state.drafts, [id]: { ...(state.drafts[id] ?? EMPTY_DRAFT), ...change } },
    })),
}));

export function resetDrafts(): void {
  useDraftStore.setState({ drafts: {} });
}
