import { coachMention, coachRoleLine, chatWindow, cleanMemory } from './ai-chat';

const m = (role: 'user' | 'assistant', text: string) => ({ role, text });

describe('the AI chat window (LP-54)', () => {
  it('keeps the newest messages within the budget, oldest first, starting with the person', () => {
    const history = [m('user', 'a'.repeat(50)), m('assistant', 'b'.repeat(50)), m('user', 'c'.repeat(30)), m('assistant', 'd'.repeat(30)), m('user', 'e'.repeat(10))];
    expect(chatWindow(history, 80, 10).map((each) => each.text[0])).toEqual(['c', 'd', 'e']);
    // A window that would start with the AI's answer drops it.
    expect(chatWindow(history, 45, 10).map((each) => each.text[0])).toEqual(['e']);
    expect(chatWindow(history, 10_000, 2).map((each) => each.text[0])).toEqual(['e']);
  });

  it('always keeps the newest message, even a long one', () => {
    expect(chatWindow([m('user', 'x'.repeat(500))], 100, 10)).toHaveLength(1);
  });

  it('tidies a remembered fact', () => {
    expect(cleanMemory('  Vegetarian,\n  no fish ', 200)).toBe('Vegetarian, no fish');
    expect(cleanMemory('ok', 200)).toBeUndefined();
    expect(cleanMemory(42, 200)).toBeUndefined();
    expect(cleanMemory('a'.repeat(300), 200)).toHaveLength(200);
  });
});

describe('the two coaches (spec 058)', () => {
  it('reads @head and @assistant at the start of a message only', () => {
    expect(coachMention('@head how was my week?')).toEqual({ coach: 'head', text: 'how was my week?' });
    expect(coachMention('  @Assistant, log my oats')).toEqual({ coach: 'assistant', text: 'log my oats' });
    expect(coachMention('@head-coach: plan please')).toEqual({ coach: 'head', text: 'plan please' });
    expect(coachMention('@head')).toEqual({ coach: 'head', text: '' });
    expect(coachMention('@headache today')).toEqual({ text: '@headache today' });
    expect(coachMention('ask @head later')).toEqual({ text: 'ask @head later' });
  });

  it('tells each coach its role, and the assistant when the head coach is back', () => {
    expect(coachRoleLine('head')).toContain('You are the Head coach');
    expect(coachRoleLine('assistant')).toContain('picked you');
    const resting = coachRoleLine('assistant', { until: '2027-01-01' }, 'head');
    expect(resting).toContain('resting until 2027-01-01');
    expect(resting).toContain('They asked for the Head coach');
    for (const line of [coachRoleLine('head'), resting]) expect(line).not.toMatch(/claude|gpt|sonnet|haiku|token|cost/i);
  });
});
