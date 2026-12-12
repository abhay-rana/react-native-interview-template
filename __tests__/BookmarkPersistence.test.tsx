import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { IncidentQueueScreen } from '../src/screens/IncidentQueueScreen';
import { alertFeed } from '../src/services/alertFeed';
import { incidentApi } from '../src/services/incidentApi';
import { resetDrafts } from '../src/state/incidentDrafts';

const KEY = 'incident_queue:bookmarks';
// Captured before any spying so the tests can read/write storage without the artificial delay.
// (the jest mock's functions are already jest.fn, so spyOn would re-point them: grab the impls.)
const realGet = (AsyncStorage.getItem as jest.Mock).getMockImplementation()!;
const realSet = (AsyncStorage.setItem as jest.Mock).getMockImplementation()!;

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  incidentApi.reset();
  alertFeed.reset();
  resetDrafts();
});

afterEach(async () => {
  await cleanup();
  jest.restoreAllMocks();
  alertFeed.reset();
  incidentApi.reset();
  resetDrafts();
  jest.useRealTimers();
});

async function wait(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function mountAndSettle() {
  await render(<IncidentQueueScreen />);
  await wait(500);
}

// Make storage slow (and racy: reads/writes take a while but are applied in order).
// getMs may be a number or a per-call function (call index -> delay), e.g. slow first load.
function slowStorage(getMs: number | ((call: number) => number), setMs: number) {
  let calls = 0;
  jest.spyOn(AsyncStorage, 'getItem').mockImplementation((k: string) => {
    const ms = typeof getMs === 'number' ? getMs : getMs(calls++);
    const snapshot = realGet(k); // value as of call time, delivered late (like a slow disk read)
    return new Promise((res) => setTimeout(() => res(snapshot), ms));
  });
  jest.spyOn(AsyncStorage, 'setItem').mockImplementation(
    (k: string, v: string) => new Promise<void>((res) => setTimeout(() => res(realSet(k, v)), setMs)),
  );
}

async function stored(): Promise<string[]> {
  const pending = realGet(KEY); // read around the slow spy
  await wait(10); // the storage mock resolves on (fake) timers
  const raw = await pending;
  return raw ? JSON.parse(raw) : [];
}

function isSaved(id: string) {
  const btn = screen.getByTestId(`bookmark-button-${id}`);
  return btn.props.accessibilityState?.selected === true;
}

// Back-to-back presses: awaiting fireEvent only flushes microtasks, no timers advance.
async function pressAll(ids: string[]) {
  for (const id of ids) {
    await fireEvent.press(screen.getByTestId(`bookmark-button-${id}`));
  }
}

const THREE = ['INC-001', 'INC-003', 'INC-004'];

describe('bookmarks persist', () => {
  test('rapid taps on three incidents all stick, in UI and storage', async () => {
    slowStorage(50, 50);
    await mountAndSettle();

    await pressAll(THREE);
    await wait(2000);

    for (const id of THREE) expect(isSaved(id)).toBe(true);
    expect(screen.getByTestId('bookmarked-only-toggle')).toHaveTextContent('Saved (3)');
    const ids = await stored();
    expect(ids).toEqual(expect.arrayContaining(THREE));
    expect(ids).toHaveLength(3);
  });

  test('bookmarks survive a relaunch', async () => {
    slowStorage(50, 50);
    await mountAndSettle();
    await pressAll(THREE);
    await wait(2000);
    await cleanup();

    await mountAndSettle();
    for (const id of THREE) expect(isSaved(id)).toBe(true);
    expect(screen.getByTestId('bookmarked-only-toggle')).toHaveTextContent('Saved (3)');
  });

  test('tapping Save before the initial load finishes loses neither bookmark', async () => {
    const seeding = realSet(KEY, JSON.stringify(['INC-002']));
    await wait(10);
    await seeding;
    slowStorage((call) => (call === 0 ? 300 : 10), 20); // initial load is the slow one

    await render(<IncidentQueueScreen />);
    await wait(100); // rows are up, stored bookmarks still loading
    await pressAll(['INC-001']);
    await wait(2000);

    expect(isSaved('INC-001')).toBe(true);
    expect(isSaved('INC-002')).toBe(true);
    expect(screen.getByTestId('bookmarked-only-toggle')).toHaveTextContent('Saved (2)');
    expect((await stored()).sort()).toEqual(['INC-001', 'INC-002']);
  });

  test('save then unsave rapidly ends unsaved', async () => {
    slowStorage(50, 50);
    await mountAndSettle();

    await pressAll(['INC-001', 'INC-001']);
    await pressAll(['INC-003']);
    await wait(2000);

    expect(isSaved('INC-001')).toBe(false);
    expect(isSaved('INC-003')).toBe(true);
    expect(screen.getByTestId('bookmarked-only-toggle')).toHaveTextContent('Saved (1)');
    expect(await stored()).toEqual(['INC-003']);
  });
});
