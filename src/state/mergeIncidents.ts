import type { Incident } from '../types/incident';

function sameIncident(a: Incident, b: Incident): boolean {
  return (
    a.title === b.title &&
    a.service === b.service &&
    a.severity === b.severity &&
    a.status === b.status &&
    a.alertCount === b.alertCount &&
    a.updatedAt === b.updatedAt &&
    a.summary === b.summary
  );
}

// Reuse the previous object for every incident whose content did not change, so
// memoized rows are not re-rendered by a refresh that returned identical data.
export function mergeIncidents(previous: Incident[], next: Incident[]): Incident[] {
  const byId = new Map(previous.map((item) => [item.id, item]));
  return next.map((item) => {
    const old = byId.get(item.id);
    return old && sameIncident(old, item) ? old : item;
  });
}
