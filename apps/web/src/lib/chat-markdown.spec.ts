import { parseInline, parseMarkdown } from './chat-markdown';

describe('chat markdown (LP-198)', () => {
  it('reads bold, italic and code, and leaves unclosed marks as typed', () => {
    expect(parseInline('Eat **150 g** of *lean* `chicken`')).toEqual([
      { kind: 'text', text: 'Eat ' },
      { kind: 'bold', text: '150 g' },
      { kind: 'text', text: ' of ' },
      { kind: 'italic', text: 'lean' },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'chicken' },
    ]);
    expect(parseInline('3 * 4 = 12, a**b')).toEqual([{ kind: 'text', text: '3 * 4 = 12, a**b' }]);
    expect(parseInline('snake_case_name')).toEqual([{ kind: 'text', text: 'snake_case_name' }]);
  });

  it('splits paragraphs, lists, headings, rules and tables', () => {
    const blocks = parseMarkdown('## Plan\nLine one\nline two\n\n- oats\n- eggs\n\n1. Push\n2. Pull\n---\n| Food | kcal |\n|---|--:|\n| Oats | 304 |\n| Eggs | 140 |');
    expect(blocks.map((block) => block.kind)).toEqual(['heading', 'paragraph', 'list', 'list', 'rule', 'table']);
    expect(blocks[1]).toMatchObject({ kind: 'paragraph', lines: [[{ text: 'Line one' }], [{ text: 'line two' }]] });
    expect(blocks[2]).toMatchObject({ ordered: false, items: [[{ text: 'oats' }], [{ text: 'eggs' }]] });
    expect(blocks[3]).toMatchObject({ ordered: true, start: 1, items: [[{ text: 'Push' }], [{ text: 'Pull' }]] });
    expect(blocks[5]).toMatchObject({ kind: 'table', head: [[{ text: 'Food' }], [{ text: 'kcal' }]], rows: [[[{ text: 'Oats' }], [{ text: '304' }]], [[{ text: 'Eggs' }], [{ text: '140' }]]] });
  });

  it('keeps a pipe in a sentence as text', () => {
    expect(parseMarkdown('Protein | carbs is not a table')).toEqual([{ kind: 'paragraph', lines: [[{ kind: 'text', text: 'Protein | carbs is not a table' }]] }]);
  });
});
