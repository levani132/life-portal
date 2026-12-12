import { flushStorageEvents, markReloaded, noteStorageEvent, readCounts, RELOAD_GAP_MS, reloadedRecently, reloadIsSafe } from './storage-health';

function store() {
  const rows = new Map<string, string>();
  return {
    rows,
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => void rows.set(key, value),
    removeItem: (key: string) => void rows.delete(key),
  };
}

describe('storage health (LP-359)', () => {
  it('keeps only known events with whole positive counts', () => {
    expect(readCounts('{"stall":2,"direct":0,"bogus":4,"reload":1.5,"stuckAfterReload":900}')).toEqual({ stall: 2, stuckAfterReload: 50 });
    expect(readCounts('not json')).toEqual({});
    expect(readCounts(null)).toEqual({});
  });

  it('counts events and forgets what the server took, keeping what came in meanwhile', async () => {
    const s = store();
    noteStorageEvent('stall', s);
    noteStorageEvent('stall', s);
    noteStorageEvent('direct', s);
    const sent: unknown[] = [];
    await flushStorageEvents(async (counts) => {
      sent.push(counts);
      noteStorageEvent('stall', s);
    }, s);
    expect(sent).toEqual([{ stall: 2, direct: 1 }]);
    expect(readCounts(s.getItem('lp.storage-events'))).toEqual({ stall: 1 });
  });

  it('keeps the counts when sending fails, and sends nothing when there are none', async () => {
    const s = store();
    let calls = 0;
    await flushStorageEvents(async () => void calls++, s);
    expect(calls).toBe(0);
    noteStorageEvent('reload', s);
    await flushStorageEvents(() => Promise.reject(new Error('offline')), s);
    expect(readCounts(s.getItem('lp.storage-events'))).toEqual({ reload: 1 });
  });

  it('allows one reload in five minutes', () => {
    const s = store();
    expect(reloadedRecently(1_000_000, s)).toBe(false);
    markReloaded(1_000_000, s);
    expect(reloadedRecently(1_000_000 + RELOAD_GAP_MS - 1, s)).toBe(true);
    expect(reloadedRecently(1_000_000 + RELOAD_GAP_MS, s)).toBe(false);
  });

  describe('reloadIsSafe', () => {
    afterEach(() => (document.body.innerHTML = ''));

    it('reloads a page where nothing is being made or typed', () => {
      document.body.innerHTML = '<main><input type="text" value=""><textarea></textarea><button>Log</button></main>';
      expect(reloadIsSafe(document, '/nutrition')).toBe(true);
    });

    it('waits while a dialog is open, a field has focus, a box has text, or a post or photo is being made', () => {
      document.body.innerHTML = '<div role="dialog"></div>';
      expect(reloadIsSafe(document, '/')).toBe(false);

      document.body.innerHTML = '<textarea></textarea>';
      (document.querySelector('textarea') as HTMLTextAreaElement).value = 'half a message';
      expect(reloadIsSafe(document, '/messages/abc')).toBe(false);

      document.body.innerHTML = '<input type="search">';
      (document.querySelector('input') as HTMLInputElement).focus();
      expect(reloadIsSafe(document, '/')).toBe(false);

      document.body.innerHTML = '';
      expect(reloadIsSafe(document, '/new')).toBe(false);
      expect(reloadIsSafe(document, '/log')).toBe(false);
      expect(reloadIsSafe(document, '/login')).toBe(true);
    });
  });
});
