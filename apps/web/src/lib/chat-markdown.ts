/**
 * LP-198: the small part of Markdown the AI coach writes, parsed into blocks for `ChatMarkdown`.
 * No HTML is ever produced from the text: the component builds React elements from these, so
 * whatever the model writes is shown as text. Links are kept as plain text on purpose.
 */
export type Inline = { kind: 'text' | 'bold' | 'italic' | 'code'; text: string };
export type Block =
  | { kind: 'paragraph'; lines: Inline[][] }
  | { kind: 'heading'; text: Inline[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Inline[][] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'rule' };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** `**bold**`, `*italic*` / `_italic_` and `` `code` ``; anything unclosed stays as typed. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const pattern = /\*\*(.+?)\*\*|__(.+?)__|`([^`]+)`|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])|(?<![\w_])_(?!\s)(.+?)(?<!\s)_(?![\w_])/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push({ kind: 'text', text: text.slice(last, at) });
    if (match[1] ?? match[2]) out.push({ kind: 'bold', text: (match[1] ?? match[2])! });
    else if (match[3]) out.push({ kind: 'code', text: match[3] });
    else out.push({ kind: 'italic', text: (match[4] ?? match[5])! });
    last = at + match[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => parseInline(cell.trim()));

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at];
    if (!line.trim()) {
      at++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ kind: 'rule' });
      at++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', text: parseInline(heading[1].replace(/\s*#+\s*$/, '')) });
      at++;
      continue;
    }
    if (TABLE_ROW.test(line) && at + 1 < lines.length && TABLE_SEPARATOR.test(lines[at + 1])) {
      const head = cells(line);
      const rows: Inline[][][] = [];
      at += 2;
      while (at < lines.length && TABLE_ROW.test(lines[at])) rows.push(cells(lines[at++]));
      blocks.push({ kind: 'table', head, rows });
      continue;
    }
    const bullet = BULLET.exec(line);
    const number = NUMBER.exec(line);
    if (bullet || number) {
      const ordered = !bullet;
      const items: Inline[][] = [];
      const start = number ? Number(number[1]) : 1;
      while (at < lines.length) {
        const item = ordered ? NUMBER.exec(lines[at]) : BULLET.exec(lines[at]);
        if (item) {
          items.push(parseInline(ordered ? item[2] : item[1]));
          at++;
        } else if (lines[at].trim() && /^\s{2,}\S/.test(lines[at]) && items.length) {
          // A wrapped or nested line joins the item above it.
          items[items.length - 1].push({ kind: 'text', text: ` ${lines[at].trim()}` });
          at++;
        } else break;
      }
      blocks.push({ kind: 'list', ordered, start, items });
      continue;
    }
    const paragraph: Inline[][] = [];
    while (
      at < lines.length &&
      lines[at].trim() &&
      !RULE.test(lines[at]) &&
      !HEADING.test(lines[at]) &&
      !BULLET.test(lines[at]) &&
      !NUMBER.test(lines[at]) &&
      !(TABLE_ROW.test(lines[at]) && at + 1 < lines.length && TABLE_SEPARATOR.test(lines[at + 1]))
    )
      paragraph.push(parseInline(lines[at++]));
    blocks.push({ kind: 'paragraph', lines: paragraph });
  }
  return blocks;
}
