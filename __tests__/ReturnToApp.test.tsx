import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { IncidentQueueScreen } from '../src/screens/IncidentQueueScreen';
import { alertFeed } from '../src/services/alertFeed';
import { incidentApi } from '../src/services/incidentApi';
import { resetDrafts } from '../src/state/incidentDrafts';

let addSpy: jest.SpyInstance;
let removeFns: jest.Mock[];

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  incidentApi.reset();
  alertFeed.reset();
  resetDrafts();
  removeFns = [];
  addSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((() => {
    const remove = jest.fn();
    removeFns.push(remove);
    return { remove };
  }) as never);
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
  const utils = await render(<IncidentQueueScreen />);
  await wait(200);
  return utils;
}

async function backgroundThenActive() {
  const handlers = addSpy.mock.calls
    .filter(([type]) => type === 'change')
    .map(([, cb]) => cb as (s: string) => void);
  for (const state of ['background', 'active']) {
    await act(async () => {
      handlers.forEach((h) => h(state));
    });
  }
  await wait(1000);
}

const type = (text: string) => fireEvent.changeText(screen.getByTestId('search-input'), text);

function expectPaymentsP1Only() {
  expect(screen.getByTestId('incident-row-INC-001')).toBeOnTheScreen();
  expect(screen.getByTestId('incident-row-INC-004')).toBeOnTheScreen();
  expect(screen.queryByTestId('incident-row-INC-003')).toBeNull();
  expect(screen.queryByTestId('incident-row-INC-002')).toBeNull();
  expect(screen.getByTestId('search-input').props.value).toBe('payments');
}

describe('returning to the app keeps the current view', () => {
  test('search + severity filter survive background -> active', async () => {
    await mountAndSettle();
    await type('payments');
    await wait(1000);
    await fireEvent.press(screen.getByTestId('severity-filter-P1'));
    await wait(1000);
    expectPaymentsP1Only();

    await backgroundThenActive();

    expectPaymentsP1Only();
  });

  test('uses the current query, not one captured at first render', async () => {
    await mountAndSettle();
    await type('auth');
    await wait(1000);
    await type('payments');
    await wait(1000);
    await fireEvent.press(screen.getByTestId('severity-filter-P1'));
    await wait(1000);

    await backgroundThenActive();
    await backgroundThenActive();

    expectPaymentsP1Only();
  });
});

describe('listener hygiene across background/foreground', () => {
  test('exactly one feed subscription after repeated cycles; cleaned up on unmount', async () => {
    const { unmount } = await mountAndSettle();
    expect(alertFeed.getListenerCount()).toBe(1);

    for (let i = 0; i < 3; i++) await backgroundThenActive();
    expect(alertFeed.getListenerCount()).toBe(1);

    const before = Number(screen.getByTestId('live-alert-count').props.children);
    await act(async () => {
      alertFeed.emit({ eventId: 'e1', incidentId: 'INC-001', timestamp: Date.now() } as never);
    });
    await wait(500);
    expect(Number(screen.getByTestId('live-alert-count').props.children)).toBe(before + 1);

    await unmount();
    expect(alertFeed.getListenerCount()).toBe(0);
    expect(addSpy).toHaveBeenCalled();
    expect(removeFns.length).toBeGreaterThan(0);
    removeFns.forEach((r) => expect(r).toHaveBeenCalled());
  });
});
