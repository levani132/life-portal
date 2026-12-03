jest.mock('swr', () => ({ mutate: jest.fn(() => Promise.resolve()) }));
import { mutate } from 'swr';
import { oldestDeviceCopy, onDeviceCopies, serverAnswered, setFromDevice } from './device-copies';

describe('LP-171: the offline bar clears once the server answers', () => {
  it('clears every device copy, tells the bar and refetches those screens, at most every 30 s', () => {
    const listener = jest.fn();
    const stop = onDeviceCopies(listener);
    setFromDevice('/posts/feed', 1000);
    setFromDevice('/social/me', 2000);
    expect(oldestDeviceCopy()).toBe(1000);
    listener.mockClear();

    serverAnswered();
    expect(oldestDeviceCopy()).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(1);
    const match = (mutate as jest.Mock).mock.calls[0][0] as (key: unknown) => boolean;
    expect(match('/posts/feed')).toBe(true);
    expect(match('/social/me')).toBe(true);
    expect(match('/training')).toBe(false);

    // The same read failing again right away: the bar shows it, the next answer clears it, but
    // it is not fetched again within 30 s.
    (mutate as jest.Mock).mockClear();
    setFromDevice('/posts/feed', 1000);
    serverAnswered();
    expect(oldestDeviceCopy()).toBeUndefined();
    expect(mutate).not.toHaveBeenCalled();

    // Nothing from the device: an answer does nothing.
    serverAnswered();
    expect(mutate).not.toHaveBeenCalled();
    stop();
  });
});
