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

it('in a browser, putting the camera away stops it at once (owner, 2026-12-07)', async () => {
  const { track, stream } = fakeStream();
  const getUserMedia = jest.fn().mockResolvedValue(stream);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  await acquireCamera('environment');
  releaseCamera();
  expect(track.stop).toHaveBeenCalled();
  // The next open asks for the camera again.
  const again = fakeStream();
  getUserMedia.mockResolvedValue(again.stream);
  await acquireCamera('environment');
  expect(getUserMedia).toHaveBeenCalledTimes(2);
});

it('in the app, putting the camera away stops it at once (LP-131)', async () => {
  asNative(true);
  const { track, stream } = fakeStream();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: jest.fn().mockResolvedValue(stream) } });
  await acquireCamera('user');
  releaseCamera();
  expect(track.stop).toHaveBeenCalled();
});
