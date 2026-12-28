import { describe, expect, it } from 'vitest';
import { parseMarkdown, safeHref, type Markdown } from '../web/markdown.ts';

/** The tree as HTML-like text, only to make expectations short. */
const show = (nodes: Markdown[]): string => nodes.map((n) => typeof n === 'string'
  ? n
  : `<${n.tag}${Object.entries(n.attrs ?? {}).map(([k, v]) => ` ${k}="${v}"`).join('')}>${show(n.children)}</${n.tag}>`).join('');
const md = (text: string): string => show(parseMarkdown(text));
const tags = (nodes: Markdown[]): string[] => nodes.flatMap((n) => (typeof n === 'string' ? [] : [n.tag, ...tags(n.children)]));

describe('markdown', () => {
  it('reads blocks and inline marks', () => {
    expect(md('# Title #\n\nOne **bold** *it* `a*b` ~~no~~\ntwo\n\n---')).toBe(
      '<h1>Title</h1><p>One <strong>bold</strong> <em>it</em> <code>a*b</code> <del>no</del> two</p><hr></hr>');
    expect(md('```js\n<b> **x**\n```')).toBe('<pre><code><b> **x**</code></pre>');
    expect(md('> quoted\n> - item')).toBe('<blockquote><p>quoted</p><ul><li>item</li></ul></blockquote>');
    expect(md('| A | B |\n|---|:-:|\n| 1 | `x` \\| y |')).toBe(
      '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><code>x</code> | y</td></tr></tbody></table>');
    expect(md('snake_case_name and 2 * 3 * 4')).toBe('<p>snake_case_name and 2 * 3 * 4</p>');
  });

  it('reads nested and task lists', () => {
    expect(md('- [x] done\n- [ ] open\n  1. inner\n  2. next\n- last\n  goes on')).toBe(
      '<ul><li class="task"><input type="checkbox" disabled="" checked=""></input> done</li>'
      + '<li class="task"><input type="checkbox" disabled=""></input> open<ol><li>inner</li><li>next</li></ol></li>'
      + '<li>last goes on</li></ul>');
    expect(md('3. c\n4. d')).toBe('<ol start="3"><li>c</li><li>d</li></ol>');
  });

  it('keeps HTML as text and loads no image', () => {
    expect(md('<script>alert(1)</script> <img src=x onerror=alert(1)>')).toBe('<p><script>alert(1)</script> <img src=x onerror=alert(1)></p>');
    expect(tags(parseMarkdown('<script>x</script>'))).toEqual(['p']);
    expect(md('![cat](https://example.com/c.png)')).toBe('<p>cat</p>');
  });

  it('links only to the web and to mail', () => {
    expect(md('[a](https://example.com/x_(y) "t")')).toBe(
      '<p><a href="https://example.com/x_(y)" target="_blank" rel="noopener noreferrer">a</a></p>');
    expect(safeHref('mailto:a@b.co')).toBe('mailto:a@b.co');
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example', '/api/x', 'file:///etc/passwd']) {
      expect(tags(parseMarkdown(`[x](${bad})`))).toEqual(['p']);
    }
  });

  it('survives broken and hostile input', () => {
    expect(md('**open [link](')).toBe('<p>**open [link](</p>');
    expect(md('```\nnever closed')).toBe('<pre><code>never closed</code></pre>');
    for (const text of ['['.repeat(100_000), '*a '.repeat(50_000), `${'>'.repeat(5000)} deep`, '- '.repeat(3000),
      Array.from({ length: 300 }, (_, i) => `${' '.repeat(i * 2)}- x`).join('\n'), '**_'.repeat(5000), '\r\n|\n-|\n']) {
      expect(() => parseMarkdown(text)).not.toThrow();
    }
  }, 20_000);
});
