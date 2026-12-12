import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { IncidentQueueScreen } from '../src/screens/IncidentQueueScreen';
import { alertFeed } from '../src/services/alertFeed';
import { incidentApi } from '../src/services/incidentApi';

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  incidentApi.reset();
  alertFeed.reset();
});

afterEach(async () => {
  await cleanup();
  alertFeed.reset();
  incidentApi.reset();
  jest.useRealTimers();
});

async function mountAndSettle() {
  await render(<IncidentQueueScreen />);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(200);
  });
}

async function type(text: string) {
  await fireEvent.changeText(screen.getByTestId('search-input'), text);
}

async function wait(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

// Seed data: 'auth' -> INC-002, INC-003; 'payment' -> INC-001, INC-004;
// 'search' -> INC-005.
describe('search results always match the search box', () => {
  test('slow earlier query does not overwrite a faster later query', async () => {
    incidentApi.setLatencyResolver((q) => (q === 'auth' ? 500 : 50));
    await mountAndSettle();

    await type('auth');
    await type('payment');
    await wait(1000); // both requests have finished

    expect(screen.getByTestId('incident-row-INC-001')).toBeOnTheScreen();
    expect(screen.getByTestId('incident-row-INC-004')).toBeOnTheScreen();
    expect(screen.queryByTestId('incident-row-INC-002')).toBeNull();
    expect(screen.queryByTestId('incident-row-INC-003')).toBeNull();
  });

  test('three rapid keystrokes where the middle one is slow', async () => {
    incidentApi.setLatencyResolver((q) => (q === 'search' ? 600 : 50));
    await mountAndSettle();

    await type('auth');
    await type('search');
    await type('payment');
    await wait(1500);

    expect(screen.getByTestId('incident-row-INC-001')).toBeOnTheScreen();
    expect(screen.queryByTestId('incident-row-INC-005')).toBeNull();
    expect(screen.queryByTestId('incident-row-INC-002')).toBeNull();
  });

  test('in-order searches still update the list', async () => {
    incidentApi.setLatencyResolver(() => 50);
    await mountAndSettle();

    await type('auth');
    await wait(200);
    expect(screen.getByTestId('incident-row-INC-002')).toBeOnTheScreen();
    expect(screen.queryByTestId('incident-row-INC-001')).toBeNull();

    await type('payment');
    await wait(200);
    expect(screen.getByTestId('incident-row-INC-001')).toBeOnTheScreen();
    expect(screen.queryByTestId('incident-row-INC-002')).toBeNull();
  });
});
