import { acquireCamera, releaseCamera } from './camera-stream';

function fakeStream() {
  const track = { readyState: 'live', enabled: true, stop: jest.fn(function (this: { readyState: string }) { this.readyState = 'ended'; }) };
  return { track, stream: { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream };
}

const asNative = (on: boolean) => {
  (window as unknown as { Capacitor?: unknown }).Capacitor = on ? { isNativePlatform: () => true, getPlatform: () => 'ios' } : undefined;
};

afterEach(() => {
  asNative(false);
  jest.useRealTimers();
});

it('in a browser, putting the camera away only pauses it (iOS would ask again)', async () => {
  jest.useFakeTimers();
  const { track, stream } = fakeStream();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: jest.fn().mockResolvedValue(stream) } });
  await acquireCamera('environment');
  releaseCamera();
  expect(track.enabled).toBe(false);
  expect(track.stop).not.toHaveBeenCalled();
  jest.advanceTimersByTime(10 * 60 * 1000);
  expect(track.stop).toHaveBeenCalled();
});

it('in the app, putting the camera away stops it at once (LP-131)', async () => {
  asNative(true);
  const { track, stream } = fakeStream();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: jest.fn().mockResolvedValue(stream) } });
  await acquireCamera('user');
  releaseCamera();
  expect(track.stop).toHaveBeenCalled();
});
