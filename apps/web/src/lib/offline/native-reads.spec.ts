import { ApiError, NetworkError } from '../api';
import { getWithOfflineCopy } from './reads';
import { oldestDeviceCopy } from './device-copies';

const store = new Map<string, unknown>();
const cache = {
  put: jest.fn(async (key: string, value: unknown) => void store.set(key, value)),
  get: jest.fn(async (key: string) => store.get(key)),
  getEntry: jest.fn(async (key: string) => (store.has(key) ? { value: store.get(key), savedAt: 1_000 } : undefined)),
  remove: jest.fn(async (key: string) => void store.delete(key)),
};
const get = jest.fn();
let platform: 'ios' | null = 'ios';

jest.mock('../api', () => {
  const actual = jest.requireActual('../api');
  return { ...actual, api: { get: (path: string) => get(path) } };
});
jest.mock('./runtime', () => ({ waitForOfflineCache: async () => cache }));
jest.mock('../native', () => ({ nativePlatform: () => platform }));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
beforeEach(() => {
  store.clear();
  platform = 'ios';
});

describe('LP-137: in the app, what was seen opens offline', () => {
  it('keeps another person’s post and answers with it, saying when it was fetched', async () => {
    get.mockResolvedValueOnce({ id: 'p1', isOwner: false, text: 'Theirs' });
    await getWithOfflineCopy('/posts/p1');
    await flush();
    expect(store.get('social:read:/posts/p1')).toMatchObject({ text: 'Theirs' });
    get.mockRejectedValueOnce(new NetworkError());
    await expect(getWithOfflineCopy('/posts/p1')).resolves.toMatchObject({ text: 'Theirs' });
    expect(oldestDeviceCopy()).toBe(1_000);
  });

  it('never keeps money, and never hides a refusal behind a copy', async () => {
    get.mockResolvedValueOnce({ remaining: 100 });
    await getWithOfflineCopy('/loans');
    await flush();
    expect(store.size).toBe(0);
    store.set('social:read:/posts/p2', { id: 'p2' });
    get.mockRejectedValueOnce(new ApiError('Gone', 404));
    await expect(getWithOfflineCopy('/posts/p2')).rejects.toBeInstanceOf(ApiError);
  });

  it('keeps the website to its narrower list', async () => {
    platform = null;
    get.mockResolvedValueOnce({ id: 'p3', isOwner: false });
    await getWithOfflineCopy('/posts/p3');
    await flush();
    expect(store.size).toBe(0);
  });
});
