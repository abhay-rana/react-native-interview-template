import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { incidentApi } from '../services/incidentApi';
import type { Incident } from '../types/incident';

// Pending/error state is kept apart from the incident data, so a search refresh or a
// live alert replacing `incidents` can never wipe an in-flight acknowledge.
export function useAcknowledge(
  incidents: Incident[],
  setIncidents: Dispatch<SetStateAction<Incident[]>>,
) {
  const [ackPending, setAckPending] = useState<Record<string, true>>({});
  const [ackErrors, setAckErrors] = useState<Record<string, string>>({});
  const inFlight = useRef(new Set<string>());
  const confirmed = useRef(new Set<string>());
  const incidentsRef = useRef(incidents);
  incidentsRef.current = incidents;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const acknowledge = useCallback(
    async (id: string) => {
      const current = incidentsRef.current.find((item) => item.id === id);
      if (!current || current.status !== 'OPEN' || inFlight.current.has(id)) {
        return; // unknown, not open any more, or already being acknowledged
      }
      inFlight.current.add(id);
      setAckErrors(({ [id]: _cleared, ...rest }) => rest);
      setAckPending((pending) => ({ ...pending, [id]: true }));
      try {
        const updated = await incidentApi.acknowledgeIncident(id);
        confirmed.current.add(id);
        if (mountedRef.current) {
          // Only OPEN -> ACK: never overwrite a newer status (e.g. a live alert resolved it).
          setIncidents((list) =>
            list.map((item) =>
              item.id === id && item.status === 'OPEN'
                ? { ...item, status: 'ACK', updatedAt: updated.updatedAt }
                : item,
            ),
          );
        }
      } catch (error) {
        if (mountedRef.current) {
          const message =
            error instanceof Error ? error.message : 'Unable to acknowledge. Please retry.';
          setAckErrors((errors) => ({ ...errors, [id]: message }));
        }
      } finally {
        inFlight.current.delete(id);
        if (mountedRef.current) {
          setAckPending(({ [id]: _done, ...rest }) => rest);
        }
      }
    },
    [setIncidents],
  );

  // A late/stale search snapshot must not undo an acknowledgement we already confirmed.
  const withConfirmedAcks = useCallback(
    (results: Incident[]) =>
      results.map((item) =>
        item.status === 'OPEN' && confirmed.current.has(item.id)
          ? { ...item, status: 'ACK' as const }
          : item,
      ),
    [],
  );

  return { ackPending, ackErrors, acknowledge, withConfirmedAcks };
}
