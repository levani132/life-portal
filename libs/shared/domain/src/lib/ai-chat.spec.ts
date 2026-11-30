import { chatWindow, cleanMemory } from './ai-chat';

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
