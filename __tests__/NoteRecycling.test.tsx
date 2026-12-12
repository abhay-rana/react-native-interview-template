import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { IncidentQueueScreen } from '../src/screens/IncidentQueueScreen';
import { alertFeed } from '../src/services/alertFeed';
import { incidentApi } from '../src/services/incidentApi';
import { resetDrafts } from '../src/state/incidentDrafts';

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  incidentApi.reset();
  alertFeed.reset();
  resetDrafts();
});

afterEach(async () => {
  await cleanup();
  alertFeed.reset();
  incidentApi.reset();
  resetDrafts();
  jest.useRealTimers();
});

async function mountAndSettle() {
  await render(<IncidentQueueScreen />);
  await settle();
}

async function settle(ms = 500) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function filter(option: 'ALL' | 'P1' | 'P2' | 'P3') {
  await fireEvent.press(screen.getByTestId(`severity-filter-${option}`));
  await settle();
}

async function search(text: string) {
  await fireEvent.changeText(screen.getByTestId('search-input'), text);
  await settle();
}

async function writeNote(id: string, text: string) {
  await fireEvent.press(screen.getByTestId(`expand-button-${id}`));
  await fireEvent.changeText(screen.getByTestId(`note-input-${id}`), text);
}

function isExpanded(id: string) {
  return screen.getByTestId(`expand-button-${id}`).props.accessibilityState?.expanded === true;
}

// Seed: P1 = 001,003,004,009; P2 = 002,006,007,010; P3 = 005,008.
// 'auth' -> 002,003; 'payment' -> 001,004.
describe('row state follows the incident, not the recycled row component', () => {
  test('incident taking over a position is not expanded and has no foreign note', async () => {
    await mountAndSettle();
    await writeNote('INC-001', 'restart the webhook workers');

    await filter('P2'); // INC-002 now sits where INC-001 was

    expect(screen.getByTestId('incident-row-INC-002')).toBeOnTheScreen();
    expect(isExpanded('INC-002')).toBe(false);
    expect(screen.queryByTestId('note-input-INC-002')).toBeNull();
    expect(screen.queryByDisplayValue('restart the webhook workers')).toBeNull();
  });

  test('note and expanded state stay with the original incident after filtering away and back', async () => {
    await mountAndSettle();
    await writeNote('INC-001', 'restart the webhook workers');

    await filter('P2');
    await filter('ALL');

    expect(isExpanded('INC-001')).toBe(true);
    expect(screen.getByTestId('note-input-INC-001').props.value).toBe('restart the webhook workers');
  });

  test('two incidents keep independent notes across filter and search changes', async () => {
    await mountAndSettle();
    await writeNote('INC-001', 'note for payments');
    await writeNote('INC-002', 'note for auth');

    await filter('P2'); // INC-002 moves to the first position
    expect(screen.getByTestId('note-input-INC-002').props.value).toBe('note for auth');
    expect(screen.queryByDisplayValue('note for payments')).toBeNull();

    await filter('P1'); // INC-001 first, INC-003 takes INC-002's old slot
    expect(screen.getByTestId('note-input-INC-001').props.value).toBe('note for payments');
    expect(screen.queryByTestId('note-input-INC-003')).toBeNull();
    expect(screen.queryByDisplayValue('note for auth')).toBeNull();

    await filter('ALL');
    await search('auth'); // INC-002 first, INC-003 second
    expect(screen.getByTestId('note-input-INC-002').props.value).toBe('note for auth');
    expect(screen.queryByTestId('note-input-INC-003')).toBeNull();

    await search('');
    expect(screen.getByTestId('note-input-INC-001').props.value).toBe('note for payments');
    expect(screen.getByTestId('note-input-INC-002').props.value).toBe('note for auth');
  });

  test('an incident never expanded is never shown expanded after the list changes', async () => {
    await mountAndSettle();
    await writeNote('INC-001', 'only this one is open');

    await filter('P2');
    expect(isExpanded('INC-002')).toBe(false);
    expect(isExpanded('INC-006')).toBe(false);

    await filter('P3');
    expect(isExpanded('INC-005')).toBe(false);
    expect(screen.queryByTestId('note-input-INC-005')).toBeNull();

    await filter('ALL');
    await search('auth');
    expect(isExpanded('INC-002')).toBe(false);
    expect(isExpanded('INC-003')).toBe(false);
    expect(screen.queryByDisplayValue('only this one is open')).toBeNull();
  });
});

test('drafts do not outlive the screen that created them', async () => {
  const first = await render(<IncidentQueueScreen />);
  await settle();
  await writeNote('INC-001', 'left over from a previous mount');
  await first.unmount();

  await mountAndSettle();
  expect(isExpanded('INC-001')).toBe(false);
  expect(screen.queryByDisplayValue('left over from a previous mount')).toBeNull();
});
