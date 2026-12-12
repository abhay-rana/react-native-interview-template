import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native';
import { IncidentQueueScreen } from '../src/screens/IncidentQueueScreen';
import { alertFeed } from '../src/services/alertFeed';
import { incidentApi } from '../src/services/incidentApi';
import { resetDrafts } from '../src/state/incidentDrafts';

// Seed: INC-001..004 OPEN, INC-005 ACK, INC-010 RESOLVED.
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
  jest.useRealTimers();
});

async function wait(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function mountAndSettle() {
  const view = await render(<IncidentQueueScreen />);
  await wait(200);
  return view;
}

const badge = (id: string) => screen.getByTestId(`status-badge-${id}`);
const btn = (id: string) => screen.getByTestId(`ack-button-${id}`);
const press = (id: string) => fireEvent.press(btn(id));
const noBtn = (id: string) => expect(screen.queryByTestId(`ack-button-${id}`)).toBeNull();
const noErr = (id: string) => expect(screen.queryByTestId(`ack-error-${id}`)).toBeNull();
const type = (t: string) => fireEvent.changeText(screen.getByTestId('search-input'), t);

describe('acknowledge incident', () => {
  test('1. button only on OPEN rows', async () => {
    await mountAndSettle();
    for (const id of ['INC-001', 'INC-002', 'INC-003']) {
      expect(btn(id)).toBeOnTheScreen();
    }
    expect(screen.getByTestId('incident-row-INC-005')).toBeOnTheScreen();
    noBtn('INC-005');
    expect(screen.getByTestId('incident-row-INC-010')).toBeOnTheScreen();
    noBtn('INC-010');
  });

  test('2. success: optimistic ACK, disabled while pending, button gone after', async () => {
    const spy = jest.spyOn(incidentApi, 'acknowledgeIncident');
    await mountAndSettle();
    await press('INC-001');
    expect(badge('INC-001')).toHaveTextContent('ACK');
    expect(btn('INC-001').props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true }),
    );
    expect(screen.getByText('Acknowledging…')).toBeOnTheScreen();
    await wait(60);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    await wait(100);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    noBtn('INC-001');
    noErr('INC-001');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('INC-001');
  });

  test('3. failure rolls back, shows error, retry succeeds', async () => {
    incidentApi.failNextAck(1);
    await mountAndSettle();
    await press('INC-001');
    expect(badge('INC-001')).toHaveTextContent('ACK');
    await wait(200);
    expect(badge('INC-001')).toHaveTextContent('OPEN');
    expect(screen.getByTestId('ack-error-INC-001')).toHaveTextContent(/Unable to acknowledge/);
    expect(screen.getByText('Retry acknowledge')).toBeOnTheScreen();
    expect(btn('INC-001').props.accessibilityState.disabled).toBeFalsy();

    await press('INC-001');
    await wait(200);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    noErr('INC-001');
    noBtn('INC-001');
  });

  test('4. double tap calls the API once', async () => {
    const spy = jest.spyOn(incidentApi, 'acknowledgeIncident');
    await mountAndSettle();
    await press('INC-001');
    await press('INC-001');
    await act(async () => {
      await Promise.resolve();
    });
    await press('INC-001');
    await wait(300);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(badge('INC-001')).toHaveTextContent('ACK');
  });

  test('5. concurrent acks: only the failed row rolls back, with its own error', async () => {
    incidentApi.failNextAck(1);
    await mountAndSettle();
    await press('INC-001');
    await press('INC-003');
    await wait(300);
    expect(badge('INC-001')).toHaveTextContent('OPEN');
    expect(screen.getByTestId('ack-error-INC-001')).toHaveTextContent(
      /Unable to acknowledge INC-001/,
    );
    expect(badge('INC-003')).toHaveTextContent('ACK');
    noBtn('INC-003');
    noErr('INC-003');
  });

  test('6. RESOLVED live alert mid-flight is not downgraded to ACK', async () => {
    await mountAndSettle();
    await press('INC-001');
    await wait(30);
    await act(async () => {
      alertFeed.emit({ eventId: 'e1', incidentId: 'INC-001', status: 'RESOLVED', timestamp: Date.now() });
    });
    await wait(300);
    expect(badge('INC-001')).toHaveTextContent('RESOLVED');
    noBtn('INC-001');
  });

  test('7. failing ack with unrelated alert mid-flight keeps the alert update', async () => {
    incidentApi.failNextAck(1);
    await mountAndSettle();
    await fireEvent.press(screen.getByTestId('expand-button-INC-001'));
    await press('INC-001');
    await wait(30);
    await act(async () => {
      alertFeed.emit({
        eventId: 'e2',
        incidentId: 'INC-001',
        deltaAlerts: 1,
        summary: 'Fresh summary from live feed',
        timestamp: Date.now(),
      });
    });
    await wait(300);
    expect(badge('INC-001')).toHaveTextContent('OPEN');
    expect(screen.getByTestId('ack-error-INC-001')).toHaveTextContent(/Unable to acknowledge/);
    expect(screen.getByText('Fresh summary from live feed')).toBeOnTheScreen();
    expect(within(screen.getByTestId('incident-row-INC-001')).getByText('15 alerts')).toBeOnTheScreen();
  });

  test('8. search refresh mid-flight keeps optimistic ACK, ends ACK', async () => {
    await mountAndSettle();
    await press('INC-001');
    await type('payment');
    await wait(60);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    await type('');
    await wait(60);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    await wait(300);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    noBtn('INC-001');
  });

  test('9. stale search snapshot after confirmed ack does not revert', async () => {
    await mountAndSettle();
    // Slow search is issued (and snapshots the server) before the ack completes.
    incidentApi.setLatencyResolver((q) => (q === 'payment' ? 400 : 45));
    await press('INC-001');
    await type('payment');
    await wait(150); // ack confirmed, search still pending
    expect(badge('INC-001')).toHaveTextContent('ACK');
    await wait(500);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    noBtn('INC-001');
  });

  test('9b. lagging replica returning OPEN after a confirmed ack does not revert the row', async () => {
    await mountAndSettle();
    await press('INC-001');
    await wait(200);
    incidentApi.setIncidentStatusForTest('INC-001', 'OPEN'); // stale replica
    await type('payment');
    await wait(200);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    noBtn('INC-001');
  });

  test('4b. press handler invoked twice in one tick still calls the API once', async () => {
    const spy = jest.spyOn(incidentApi, 'acknowledgeIncident');
    await mountAndSettle();
    const onPress = btn('INC-001').props.onClick ?? btn('INC-001').props.onPress;
    await act(async () => {
      onPress({ nativeEvent: {}, stopPropagation() {}, persist() {} });
      onPress({ nativeEvent: {}, stopPropagation() {}, persist() {} });
    });
    await wait(300);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test('10. unmount while pending is silent', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    incidentApi.failNextAck(1);
    const view = await mountAndSettle();
    await press('INC-001');
    await view.unmount();
    await wait(500);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test('10b. unmount while pending success is silent', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const view = await mountAndSettle();
    await press('INC-001');
    await view.unmount();
    await wait(500);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test('11. works under P1 filter and survives filter switching', async () => {
    await mountAndSettle();
    await fireEvent.press(screen.getByTestId('severity-filter-P1'));
    await wait(200);
    await press('INC-001');
    expect(badge('INC-001')).toHaveTextContent('ACK');
    await wait(200);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    await fireEvent.press(screen.getByTestId('severity-filter-ALL'));
    await wait(200);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    await fireEvent.press(screen.getByTestId('severity-filter-P1'));
    await wait(200);
    expect(badge('INC-001')).toHaveTextContent('ACK');
    noBtn('INC-001');
  });

  test('12. other rows are untouched', async () => {
    await mountAndSettle();
    await press('INC-001');
    await wait(300);
    expect(badge('INC-002')).toHaveTextContent('OPEN');
    expect(badge('INC-003')).toHaveTextContent('OPEN');
    expect(badge('INC-005')).toHaveTextContent('ACK');
    expect(btn('INC-002')).toBeOnTheScreen();
  });
});
