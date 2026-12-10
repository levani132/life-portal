import { cardState, entryRefs } from './ai-chat';

// LP-322: the coach read "proposed" as "maybe logged" and hedged instead of swapping the entry.
describe('how earlier cards read to the coach', () => {
  it('says plainly whether a card saved anything', () => {
    expect(cardState('proposed')).toBe('not tapped (yet): nothing is saved from it');
    expect(cardState('dismissed')).toBe('the person tapped Not now: nothing was saved');
  });

  it('names the entries a logged card made, as get_day does', () => {
    expect(entryRefs(['a1', 'b2'])).toBe(' as entry:a1, entry:b2');
    expect(entryRefs(undefined)).toBe('');
    expect(entryRefs([])).toBe('');
  });
});
