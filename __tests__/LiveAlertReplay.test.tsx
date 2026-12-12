import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { IncidentQueueScreen } from '../src/screens/IncidentQueueScreen';
import { alertFeed } from '../src/services/alertFeed';
import { incidentApi } from '../src/services/incidentApi';
import { resetDrafts } from '../src/state/incidentDrafts';
import type { LiveAlertEvent } from '../src/types/incident';

let addSpy: jest.SpyInstance;

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  incidentApi.reset();
  alertFeed.reset();
  resetDrafts();
  addSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((() => ({
    remove: jest.fn(),
  })) as never);
});

afterEach(async () => {
  await cleanup();
  addSpy.mockRestore();
  alertFeed.reset();
  incidentApi.reset();
  resetDrafts();
  jest.useRealTimers();
});

const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

async function mountAndSettle() {
  await render(<IncidentQueueScreen />);
  await wait(200);
}

// Live event reaches the UI via the feed, as in production.
async function emit(event: Partial<LiveAlertEvent> & { incidentId: string }) {
  await act(async () => {
    alertFeed.emit({ eventId: `e-${Math.random()}`, timestamp: Date.now(), ...event });
  });
  await wait(100);
}

// Simulates returning to the app (AppState 'active'), which refreshes the list.
async function backgroundThenActive() {
  const handlers = addSpy.mock.calls
    .filter(([t]) => t === 'change')
    .map(([, cb]) => cb as (s: string) => void);
  for (const state of ['background', 'active']) {
    await act(async () => {
      handlers.forEach((h) => h(state));
    });
  }
  await wait(1000);
}

const alertsOf = (id: string) => {
  const m = within(screen.getByTestId(`incident-row-${id}`)).getByText(/\d+ alerts/);
  return Number(String(m.props.children.join('')).match(/\d+/)![0]);
};

// Seed: INC-001 (payments) has 14 alerts, INC-002 (auth) has 6.
describe('live alerts survive later snapshots', () => {
  test('alert then search that still includes the incident keeps the count', async () => {
    await mountAndSettle();
    const before = alertsOf('INC-001');
    await emit({ incidentId: 'INC-001' });
    expect(alertsOf('INC-001')).toBe(before + 1);

    await fireEvent.changeText(screen.getByTestId('search-input'), 'payments');
    await wait(1000);

    expect(alertsOf('INC-001')).toBe(before + 1);
  });

  test('alert then returning to the app keeps the count', async () => {
    await mountAndSettle();
    const before = alertsOf('INC-001');
    await emit({ incidentId: 'INC-001' });

    await backgroundThenActive();

    expect(alertsOf('INC-001')).toBe(before + 1);
  });

  test('several alerts are applied exactly once after a refresh', async () => {
    await mountAndSettle();
    const before = alertsOf('INC-001');
    await emit({ incidentId: 'INC-001' }); // +1
    await emit({ incidentId: 'INC-001', deltaAlerts: 5 });
    await emit({ incidentId: 'INC-001' }); // +1

    await backgroundThenActive();

    expect(alertsOf('INC-001')).toBe(before + 7);
  });

  test('status and summary changes survive a refresh', async () => {
    await mountAndSettle();
    await emit({ incidentId: 'INC-001', status: 'RESOLVED', summary: 'Fixed by rollback.' });

    await backgroundThenActive();
    await fireEvent.changeText(screen.getByTestId('search-input'), 'payments');
    await wait(1000);

    expect(screen.getByTestId('status-badge-INC-001')).toHaveTextContent('RESOLVED');
    await fireEvent.press(screen.getByTestId('expand-button-INC-001'));
    expect(screen.getByTestId('incident-details-INC-001')).toHaveTextContent('Fixed by rollback.');
  });

  test('no double counting when the server snapshot already includes the alert', async () => {
    await mountAndSettle();
    const before = alertsOf('INC-001');
    const ts = Date.now();
    await emit({ incidentId: 'INC-001', timestamp: ts - 1000 });
    // Server caught up with the same alert and is newer than the event.
    incidentApi.patchServerIncident('INC-001', { alertCount: before + 1, updatedAt: ts + 1000 });

    await backgroundThenActive();

    expect(alertsOf('INC-001')).toBe(before + 1);
  });

  test("an alert for INC-001 does not change INC-002's count", async () => {
    await mountAndSettle();
    const other = alertsOf('INC-002');
    await emit({ incidentId: 'INC-001', deltaAlerts: 3 });

    await backgroundThenActive();

    expect(alertsOf('INC-002')).toBe(other);
  });
});
