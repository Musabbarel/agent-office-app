// The reader over the office (docs/extras.md 14): one document, read-only.
import { demoFetch } from './connection.ts';
import type { OfficeDocument } from '../src/shared/protocol.ts';
import { relativeTime } from './format.ts';
import { parseMarkdown, toDom } from './markdown.ts';
import { byId, el, setHidden, setText } from './ui.ts';

export interface Reader {
  readonly open: boolean;
  show(project: string, document: OfficeDocument, author: string): void;
  /** Call on every snapshot: offers "Reload" when the file behind the open document changed. */
  update(project: string, documents: readonly OfficeDocument[]): void;
}

/** `read` is told which version of the file is on screen. */
export function setupReader(read: (project: string, document: OfficeDocument) => void): Reader {
  const panel = byId<HTMLDialogElement>('reader');
  const body = byId('reader-body');
  const reload = byId<HTMLButtonElement>('reader-reload');
  let project = '';
  let current: OfficeDocument | null = null;
  let latest: OfficeDocument | null = null;
  let author = '';
  let back: Element | null = null;
  let asked = 0;

  const note = (text: string): void => body.replaceChildren(el('p', 'empty', text));

  const describe = (): void => {
    if (!current) return;
    setText(byId('reader-title'), current.title);
    setText(byId('reader-path'), current.path);
    setText(byId('reader-meta'), [author, `changed ${relativeTime(current.changed_at)}`].filter(Boolean).join(' · '));
  };

  const load = async (document_: OfficeDocument): Promise<void> => {
    const token = ++asked;
    current = latest = document_;
    setHidden(reload, true);
    describe();
    const from = project;
    const url = `/api/document/${encodeURIComponent(from)}?id=${encodeURIComponent(document_.id)}`;
    body.classList.toggle('pdf', document_.kind === 'pdf');
    note('Loading…');
    try {
      // A PDF goes into the browser's own viewer; asking for the head first tells why it cannot.
      const response = await (import.meta.env.DEMO ? demoFetch! : fetch)(url, { method: document_.kind === 'pdf' ? 'HEAD' : 'GET' });
      if (token !== asked) return;
      if (!response.ok) {
        note(response.status === 413 ? 'This file is too large to show here.' : 'This document is not there any more.');
        return;
      }
      if (document_.kind === 'pdf') {
        const frame = el('iframe');
        frame.title = document_.title;
        // The server reads `id` only; the version makes the browser fetch the changed file.
        frame.src = `${url}&v=${encodeURIComponent(document_.changed_at)}`;
        body.replaceChildren(frame);
      } else {
        const text = await response.text();
        if (token !== asked) return;
        const article = el('article', 'markdown');
        article.append(...toDom(parseMarkdown(text)));
        body.replaceChildren(article);
        body.scrollTop = 0;
      }
      read(from, document_);
    } catch {
      if (token === asked) note('The document could not be loaded.');
    }
  };

  reload.onclick = () => {
    if (latest) void load(latest);
    body.focus();
  };
  byId('reader-close').onclick = () => panel.close();
  // A click on the dimmed office around the panel closes it too.
  panel.onclick = (e) => {
    if (e.target === panel) panel.close();
  };
  panel.addEventListener('close', () => {
    asked++;
    current = latest = null;
    body.replaceChildren();
    if (back instanceof HTMLElement && back.isConnected) back.focus();
  });

  return {
    get open() {
      return panel.open;
    },
    show(from, document_, by) {
      project = from;
      author = by;
      if (!panel.open) {
        back = document.activeElement;
        panel.showModal();
      }
      void load(document_);
    },
    update(from, documents) {
      if (!current || from !== project) return;
      const found = documents.find((d) => d.id === current!.id);
      if (found) latest = found;
      setHidden(reload, !found || found.changed_at <= current.changed_at);
      describe();
    },
  };
}
