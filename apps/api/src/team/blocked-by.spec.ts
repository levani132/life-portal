import { closesLoop } from './blocked-by';

function board(links: Record<string, string>) {
  return async (id: string) => links[id];
}

describe('closesLoop (LP-219)', () => {
  it('refuses a task waiting for itself', async () => {
    expect(await closesLoop('a', 'a', board({}))).toBe(true);
  });

  it('refuses A waiting for B while B waits for A', async () => {
    expect(await closesLoop('a', 'b', board({ b: 'a' }))).toBe(true);
  });

  it('refuses a longer chain back to the task', async () => {
    expect(await closesLoop('a', 'b', board({ b: 'c', c: 'a' }))).toBe(true);
  });

  it('allows a chain that ends elsewhere', async () => {
    expect(await closesLoop('a', 'b', board({ b: 'c', c: 'd' }))).toBe(false);
  });

  it('stops on a loop that does not include the task', async () => {
    expect(await closesLoop('a', 'b', board({ b: 'c', c: 'b' }))).toBe(false);
  });
});
