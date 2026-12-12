import type { Incident, LiveAlertEvent } from '../types/incident';

// Live alerts only touch the in-memory list; the API's next snapshot knows nothing
// about them. We remember each incident's live changes and re-apply them on top of
// every fresh snapshot, so a search or a return to the app can't roll them back.
export interface LiveUpdate {
  extraAlerts: number;
  status?: Incident['status'];
  summary?: string;
  updatedAt: number;
}

export type LiveUpdates = Record<string, LiveUpdate>;

export function recordLiveUpdate(updates: LiveUpdates, event: LiveAlertEvent): void {
  const previous = updates[event.incidentId];
  updates[event.incidentId] = {
    extraAlerts: (previous?.extraAlerts ?? 0) + (event.deltaAlerts ?? 1),
    status: event.status ?? previous?.status,
    summary: event.summary ?? previous?.summary,
    updatedAt: event.timestamp,
  };
}

export function applyLiveUpdates(results: Incident[], updates: LiveUpdates): Incident[] {
  return results.map((item) => {
    const update = updates[item.id];
    if (!update) {
      return item;
    }
    if (item.updatedAt >= update.updatedAt) {
      // The snapshot is newer than our last alert, so it already includes the alerts.
      // Forget them, so they are never counted twice.
      delete updates[item.id];
      return item;
    }
    return {
      ...item,
      alertCount: item.alertCount + update.extraAlerts,
      status: update.status ?? item.status,
      summary: update.summary ?? item.summary,
      updatedAt: update.updatedAt,
    };
  });
}
