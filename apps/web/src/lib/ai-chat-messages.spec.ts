import { withMessageReplaced, withServerMessages } from './ai-chat-messages';

type Row = { id: string; status: string };

it('takes the server copy of every message it holds, so a used card shows as used (LP-321)', () => {
  const cached: Row[] = [{ id: 'old', status: 'x' }, { id: 'a', status: 'proposed' }];
  expect(withServerMessages(cached, [{ id: 'a', status: 'logged' }])).toEqual([{ id: 'old', status: 'x' }, { id: 'a', status: 'logged' }]);
});

it('seeds from the server, and adds messages new to the screen at the end', () => {
  expect(withServerMessages(null, [{ id: 'a', status: 'p' }])).toEqual([{ id: 'a', status: 'p' }]);
  expect(withServerMessages([{ id: 'a', status: 'p' }], [{ id: 'a', status: 'p' }, { id: 'b', status: 'p' }]).map((row) => row.id)).toEqual(['a', 'b']);
});

it('replaces one message by id and leaves the rest (LP-321: the cached read too)', () => {
  const list: Row[] = [{ id: 'a', status: 'proposed' }, { id: 'b', status: 'proposed' }];
  expect(withMessageReplaced(list, { id: 'b', status: 'logged' })).toEqual([{ id: 'a', status: 'proposed' }, { id: 'b', status: 'logged' }]);
  expect(withMessageReplaced(list, { id: 'z', status: 'logged' })).toEqual(list);
});
