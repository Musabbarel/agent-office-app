// A small Markdown reader for documents written by agents, so untrusted text. It builds a tree of
// plain elements and strings; `toDom` turns that into nodes with textContent only. No HTML, no images.

export interface Element_ {
  tag: string;
  attrs?: Record<string, string>;
  children: Markdown[];
}
export type Markdown = Element_ | string;

const h = (tag: string, children: Markdown[], attrs?: Record<string, string>): Element_ =>
  attrs ? { tag, attrs, children } : { tag, children };

/** Deeper nesting stays plain text. */
const MAX_DEPTH = 8;
/** How far behind a `[` or `(` its partner is looked for. */
const REACH = 2000;

/** Only absolute web and mail addresses. */
export function safeHref(address: string): string | null {
  if (!/^(https?:\/\/|mailto:)/i.test(address)) return null;
  try {
    return new URL(address).href;
  } catch {
    return null;
  }
}

/** The index of the bracket that closes the one at `from`, or -1. */
function closing(text: string, from: number, open: string, close: string): number {
  let depth = 0;
  const end = Math.min(text.length, from + REACH);
  for (let i = from; i < end; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === open) depth++;
    else if (text[i] === close && --depth === 0) return i;
  }
  return -1;
}

const WORD = /[\p{L}\p{N}]/u;

export function inline(text: string, depth = 0): Markdown[] {
  if (depth >= MAX_DEPTH) return text ? [text] : [];
  const out: Markdown[] = [];
  let plain = '';
  const flush = (): void => {
    if (plain) out.push(plain);
    plain = '';
  };
  /** The next place of each closer, so that a row of unclosed openers is not searched again and again. */
  const seen = new Map<string, number>();
  const find = (mark: string, from: number): number => {
    let at = seen.get(mark);
    if (at === undefined || (at !== -1 && at < from)) seen.set(mark, (at = text.indexOf(mark, from)));
    return at;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '\\' && /[!-/:-@[-`{-~]/.test(text[i + 1] ?? '')) {
      plain += text[++i];
      continue;
    }
    if (c === '\n') {
      if (/ {2}$/.test(plain)) {
        plain = plain.trimEnd();
        flush();
        out.push(h('br', []));
      } else plain += ' ';
      continue;
    }
    if (c === '`') {
      let ticks = 1;
      while (text[i + ticks] === '`') ticks++;
      const mark = '`'.repeat(ticks);
      const end = find(mark, i + ticks);
      if (end > 0) {
        flush();
        out.push(h('code', [text.slice(i + ticks, end)]));
        i = end + ticks - 1;
      } else {
        plain += mark;
        i += ticks - 1;
      }
      continue;
    }
    if (c === '[' || (c === '!' && text[i + 1] === '[')) {
      const image = c === '!';
      const start = image ? i + 1 : i;
      const label = closing(text, start, '[', ']');
      const target = label > 0 && text[label + 1] === '(' ? closing(text, label + 1, '(', ')') : -1;
      if (target > 0) {
        const address = text.slice(label + 2, target).trim().split(/\s/)[0]!.replace(/^<|>$/g, '');
        const words = text.slice(start + 1, label);
        const href = image ? null : safeHref(address);
        flush();
        // A picture is never loaded, and a link that is not allowed is only its words.
        if (href) out.push(h('a', inline(words, depth + 1), { href, target: '_blank', rel: 'noopener noreferrer' }));
        else out.push(...inline(words, depth + 1));
        i = target;
        continue;
      }
    }
    if (c === '*' || c === '_' || c === '~') {
      const double = text[i + 1] === c;
      const mark = double ? c + c : c;
      const after = text[i + mark.length] ?? '';
      // `snake_case` and `2 * 3` are not emphasis.
      const opens = after !== '' && !/\s/.test(after) && !(c === '_' && WORD.test(text[i - 1] ?? '')) && (c !== '~' || double);
      const end = opens ? find(mark, i + mark.length + 1) : -1;
      if (end > 0 && !/\s/.test(text[end - 1]!) && !(c === '_' && WORD.test(text[end + mark.length] ?? ''))) {
        flush();
        out.push(h(c === '~' ? 'del' : double ? 'strong' : 'em', inline(text.slice(i + mark.length, end), depth + 1)));
        i = end + mark.length - 1;
      } else {
        plain += mark;
        i += mark.length - 1;
      }
      continue;
    }
    plain += c;
  }
  flush();
  return out;
}

const FENCE = /^ {0,3}(```+|~~~+)/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*))?$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*))?$/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const cells = (line: string): string[] =>
  line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|'));

const indentOf = (line: string): number => line.length - line.trimStart().length;

/** Does a block other than a paragraph start here? */
const starts = (lines: string[], i: number): boolean => {
  const line = lines[i]!;
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line)
    || (line.includes('|') && DIVIDER.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('-'));
};

function blocks(lines: string[], depth: number): Markdown[] {
  if (depth >= MAX_DEPTH) return [h('p', [lines.join('\n')])];
  const out: Markdown[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = FENCE.exec(line);
    const heading = HEADING.exec(line);
    const item = ITEM.exec(line);
    if (!line.trim()) {
      i++;
    } else if (fence) {
      const mark = fence[1]!;
      const code: string[] = [];
      for (i++; i < lines.length; i++) {
        const end = FENCE.exec(lines[i]!);
        if (end && end[1]!.startsWith(mark) && lines[i]!.trim() === end[1]) break;
        code.push(lines[i]!);
      }
      i++;
      out.push(h('pre', [h('code', [code.join('\n')])]));
    } else if (heading) {
      out.push(h(`h${heading[1]!.length}`, inline((heading[2] ?? '').replace(/(^|\s+)#+\s*$/, ''))));
      i++;
    } else if (RULE.test(line)) {
      out.push(h('hr', []));
      i++;
    } else if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) quoted.push(lines[i++]!.replace(QUOTE, ''));
      out.push(h('blockquote', blocks(quoted, depth + 1)));
    } else if (item) {
      const ordered = /\d/.test(item[2]!);
      const base = item[1]!.length;
      const items: Markdown[] = [];
      while (i < lines.length) {
        const next = ITEM.exec(lines[i]!);
        if (!next || next[1]!.length > base + 1 || /\d/.test(next[2]!) !== ordered || RULE.test(lines[i]!)) break;
        let words = next[3] ?? '';
        const inner: string[] = [];
        for (i++; i < lines.length; i++) {
          const more = lines[i]!;
          if (!more.trim()) {
            // A blank line stays in the item only if something indented follows.
            if (!/^\s{2}/.test(lines[i + 1] ?? '')) break;
          } else if (indentOf(more) <= base + 1) break;
          inner.push(more);
        }
        const task = /^\[([ xX])\](?:\s+|$)/.exec(words);
        if (task) words = words.slice(task[0].length);
        const cut = Math.min(...inner.filter((l) => l.trim()).map(indentOf));
        const nested = inner.map((l) => l.slice(cut));
        // Lines that only continue the item's sentence belong to it.
        while (nested.length && nested[0]!.trim() && !starts(nested, 0)) words += `\n${nested.shift()!}`;
        const box = task ? [h('input', [], { type: 'checkbox', disabled: '', ...(task[1] === ' ' ? {} : { checked: '' }) }), ' '] : [];
        items.push(h('li', [...box, ...inline(words), ...blocks(nested, depth + 1)], task ? { class: 'task' } : undefined));
        while (i < lines.length && !lines[i]!.trim() && ITEM.test(lines[i + 1] ?? '')) i++;
      }
      const start = Number.parseInt(item[2]!, 10);
      out.push(h(ordered ? 'ol' : 'ul', items, ordered && start !== 1 ? { start: String(start) } : undefined));
    } else if (line.includes('|') && (lines[i + 1] ?? '').includes('-') && DIVIDER.test(lines[i + 1] ?? '')) {
      const head = cells(line);
      const row = (tag: string, values: string[]): Element_ => h('tr', head.map((_, at) => h(tag, inline(values[at] ?? ''))));
      const body: Markdown[] = [];
      for (i += 2; i < lines.length && lines[i]!.includes('|'); i++) body.push(row('td', cells(lines[i]!)));
      out.push(h('table', [h('thead', [row('th', head)]), h('tbody', body)]));
    } else {
      const words = [line.trimStart()];
      for (i++; i < lines.length && lines[i]!.trim() && !starts(lines, i); i++) words.push(lines[i]!.trimStart());
      out.push(h('p', inline(words.join('\n'))));
    }
  }
  return out;
}

export function parseMarkdown(text: string): Markdown[] {
  return blocks(text.replace(/\r\n?/g, '\n').replaceAll('\t', '    ').split('\n'), 0);
}

export function toDom(nodes: readonly Markdown[]): Node[] {
  return nodes.map((node) => {
    if (typeof node === 'string') return document.createTextNode(node);
    const element = document.createElement(node.tag);
    for (const [name, value] of Object.entries(node.attrs ?? {})) element.setAttribute(name, value);
    element.append(...toDom(node.children));
    return element;
  });
}
