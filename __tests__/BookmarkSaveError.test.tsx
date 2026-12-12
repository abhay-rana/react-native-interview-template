import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { IncidentQueueScreen } from '../src/screens/IncidentQueueScreen';
import { alertFeed } from '../src/services/alertFeed';
import { incidentApi } from '../src/services/incidentApi';
import { resetDrafts } from '../src/state/incidentDrafts';

const KEY = 'incident_queue:bookmarks';
// Grab the mock's own impls so tests can read/write storage around any spies.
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

async function press(id: string) {
  await fireEvent.press(screen.getByTestId(`bookmark-button-${id}`));
}

function isSaved(id: string) {
  return screen.getByTestId(`bookmark-button-${id}`).props.accessibilityState?.selected === true;
}

const errorEl = () => screen.queryByTestId('bookmark-save-error');

async function stored(): Promise<string[]> {
  const pending = realGet(KEY);
  await wait(10);
  const raw = await pending;
  return raw ? JSON.parse(raw) : [];
}

// Per-call setItem outcome: true = succeed (really writes), false = reject.
function setItemOutcomes(outcomes: boolean[]) {
  let call = 0;
  return jest.spyOn(AsyncStorage, 'setItem').mockImplementation((k: string, v: string) => {
    const ok = outcomes[call++] ?? true;
    return ok ? (realSet(k, v) as Promise<void>) : Promise.reject(new Error('disk full'));
  });
}

describe('bookmark save error', () => {
  test('no error on mount, none after a successful save', async () => {
    await mountAndSettle();
    expect(errorEl()).toBeNull();

    await press('INC-001');
    await wait(1000);

    expect(isSaved('INC-001')).toBe(true);
    expect(errorEl()).toBeNull();
  });

  test('failed save shows the alert but keeps the bookmark in the UI', async () => {
    await mountAndSettle();
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));

    await press('INC-001');
    await wait(1000);

    expect(errorEl()).toBeTruthy();
    expect(errorEl()!.props.accessibilityRole).toBe('alert');
    expect(isSaved('INC-001')).toBe(true);
    expect(screen.getByTestId('bookmarked-only-toggle')).toHaveTextContent('Saved (1)');
  });

  test('recovery: next successful save clears the error and stores the full list', async () => {
    await mountAndSettle();
    setItemOutcomes([false, true]);

    await press('INC-001');
    await wait(1000);
    expect(errorEl()).toBeTruthy();

    await press('INC-003');
    await wait(1000);

    expect(errorEl()).toBeNull();
    expect((await stored()).sort()).toEqual(['INC-001', 'INC-003']);
  });

  test('two rapid taps, only the first write rejects: no error, both stored', async () => {
    await mountAndSettle();
    setItemOutcomes([false, true]);

    await press('INC-001');
    await press('INC-003');
    await wait(2000);

    expect(errorEl()).toBeNull();
    expect((await stored()).sort()).toEqual(['INC-001', 'INC-003']);
  });

  test('two rapid taps, the last write rejects: error is shown', async () => {
    await mountAndSettle();
    setItemOutcomes([true, false]);

    await press('INC-001');
    await press('INC-003');
    await wait(2000);

    expect(errorEl()).toBeTruthy();
    expect(isSaved('INC-001')).toBe(true);
    expect(isSaved('INC-003')).toBe(true);
  });

  test('a failing initial read alone does not show the save error', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('read failed'));

    await mountAndSettle();
    await wait(1000);

    expect(errorEl()).toBeNull();
  });

  test('unmounting during a pending failing save logs no React errors', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await mountAndSettle();
    jest.spyOn(AsyncStorage, 'setItem').mockImplementation(
      () => new Promise<void>((_, rej) => setTimeout(() => rej(new Error('disk full')), 200)),
    );

    await press('INC-001');
    await cleanup(); // unmount while the write is still pending
    await wait(1000); // rejection lands after unmount

    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe('bookmark save error auto-hide (5s)', () => {
  const fail = () => jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));

  // Visible just before 5s, gone just after.
  test('hides itself 5000ms after the failed save', async () => {
    await mountAndSettle();
    fail();
    await press('INC-001');
    await wait(100); // save settles, error shown (t~0)
    expect(errorEl()).toBeTruthy();

    await wait(4800); // ~4900ms
    expect(errorEl()).toBeTruthy();

    await wait(300); // ~5200ms
    expect(errorEl()).toBeNull();
  });

  // A second failure while visible restarts the countdown.
  test('second failure while visible restarts the 5s countdown', async () => {
    await mountAndSettle();
    fail();
    await press('INC-001');
    await wait(50); // t~0
    expect(errorEl()).toBeTruthy();

    await wait(2950); // t~3000
    fail();
    await press('INC-003');
    await wait(50);

    await wait(2900); // t~6000: old timer would have fired
    expect(errorEl()).toBeTruthy();

    await wait(2100); // t~8100
    expect(errorEl()).toBeNull();
  });

  // Success clears at once; a later failure gets a full 5s.
  test('successful save clears immediately; later failure shows for a full 5s', async () => {
    await mountAndSettle();
    setItemOutcomes([false, true, false]);
    await press('INC-001');
    await wait(50);
    expect(errorEl()).toBeTruthy();

    await press('INC-003'); // succeeds; cleared well before the 5s timer
    await wait(1000);
    expect(errorEl()).toBeNull();

    await press('INC-004');
    await wait(50);
    expect(errorEl()).toBeTruthy();
    await wait(4800);
    expect(errorEl()).toBeTruthy();
    await wait(300);
    expect(errorEl()).toBeNull();
  });

  // After auto-hide, a new failure shows it again.
  test('shows again on a new failure after auto-hiding', async () => {
    await mountAndSettle();
    fail();
    await press('INC-001');
    await wait(5500);
    expect(errorEl()).toBeNull();

    fail();
    await press('INC-003');
    await wait(50);
    expect(errorEl()).toBeTruthy();
  });

  // Unmount with timer pending: no React warnings after it would have fired.
  test('unmounting with the hide timer pending logs no console errors/warnings', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await mountAndSettle();
    fail();
    await press('INC-001');
    await wait(100);
    expect(errorEl()).toBeTruthy();

    await cleanup();
    await wait(6000);

    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
