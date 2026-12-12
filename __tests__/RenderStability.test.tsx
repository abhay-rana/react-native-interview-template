import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native';
import { IncidentQueueScreen } from '../src/screens/IncidentQueueScreen';
import { resetDrafts } from '../src/state/incidentDrafts';
import { alertFeed } from '../src/services/alertFeed';
import { incidentApi } from '../src/services/incidentApi';

// Implementation-neutral render counting: every render of a row creates a React
// element whose props.testID is `incident-row-<id>` (the row's root View), so we
// count those element creations via the JSX runtime, whatever hooks the row uses.
const counts: Record<string, number> = {};
const spies: jest.SpyInstance[] = [];

function track(mod: any, fn: string) {
  const orig = mod[fn];
  spies.push(
    jest.spyOn(mod, fn).mockImplementation((type: any, props: any, ...rest: any[]) => {
      const id = props?.testID;
      if (typeof id === 'string' && id.startsWith('incident-row-')) {
        counts[id] = (counts[id] ?? 0) + 1;
      }
      return orig(type, props, ...rest);
    }),
  );
}

function resetCounts() {
  for (const k of Object.keys(counts)) delete counts[k];
}

function rowCount(id: string) {
  return counts[`incident-row-${id}`] ?? 0;
}

function othersTotal(id: string) {
  return Object.entries(counts)
    .filter(([k]) => k !== `incident-row-${id}`)
    .reduce((n, [, v]) => n + v, 0);
}

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  incidentApi.reset();
  alertFeed.reset();
  resetDrafts();
  resetCounts();
  track(require('react/jsx-dev-runtime'), 'jsxDEV');
  track(require('react/jsx-runtime'), 'jsx');
  track(require('react/jsx-runtime'), 'jsxs');
});

afterEach(async () => {
  spies.splice(0).forEach((s) => s.mockRestore());
  await cleanup();
  alertFeed.reset();
  incidentApi.reset();
  resetDrafts();
  jest.useRealTimers();
});

async function mountAndSettle() {
  await render(<IncidentQueueScreen />);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(500);
  });
  // sanity: the counter works and the whole list (60 rows) rendered
  expect(Object.keys(counts).length).toBe(60);
  resetCounts();
}

async function wait(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

function alertsIn(id: string) {
  const el = within(screen.getByTestId(`incident-row-${id}`)).getByText(/^\d+ alerts$/);
  return parseInt(String(el.props.children).match(/\d+/)![0], 10);
}

describe('render stability (60 rows)', () => {
  test('idle: no row re-renders while nothing changes', async () => {
    await mountAndSettle();
    await wait(3000);
    const total = Object.values(counts).reduce((n, v) => n + v, 0);
    expect(total).toBe(0);
  });

  test('saving one incident re-renders only that row', async () => {
    await mountAndSettle();
    await fireEvent.press(screen.getByTestId('bookmark-button-INC-001'));
    await wait(300);

    expect(rowCount('INC-001')).toBeGreaterThanOrEqual(1);
    expect(othersTotal('INC-001')).toBe(0);
    expect(within(screen.getByTestId('incident-row-INC-001')).getByText('Saved')).toBeOnTheScreen();
  });

  test('a live alert re-renders only the targeted row', async () => {
    await mountAndSettle();
    const before = alertsIn('INC-003');
    await act(async () => {
      alertFeed.emit({ eventId: 'e1', incidentId: 'INC-003', timestamp: Date.now() });
    });
    await wait(100);

    expect(rowCount('INC-003')).toBeGreaterThanOrEqual(1);
    expect(othersTotal('INC-003')).toBe(0);
    expect(alertsIn('INC-003')).toBe(before + 1);
  });

  test('a search/refresh that returns unchanged data does not re-render any row', async () => {
    await render(<IncidentQueueScreen />);
    await wait(500); // includes the first search result (same 60 incidents, new objects)
    const total = Object.values(counts).reduce((n, v) => n + v, 0);
    expect(total).toBe(60); // each row rendered exactly once
  });
});
