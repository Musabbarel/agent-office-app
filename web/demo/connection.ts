import { catalogFromManifest } from '../../src/office/catalog.ts';
import { logPage } from '../../src/shared/logbook.ts';
import type { connect as connectSocket } from '../connection.ts';
import { BEAT_MS, createStory } from './story.ts';
import './demo.css';

let story: ReturnType<typeof createStory> | undefined;
const settings = { openWithT3: false, checkUpdates: false };

export const connect: typeof connectSocket = (onSnapshot, onOffice, onStatus) => {
  let current = '';

  const open = (project: string, replace = false): void => {
    const message = story?.office(project, replace);
    // The page opens a project during its snapshot render, just as it does over WebSocket.
    if (message) queueMicrotask(() => { if (current === project) onOffice(message); });
  };

  void fetch(`${import.meta.env.BASE_URL}assets/models/manifest.json`)
    .then((response) => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    })
    .then((manifest: unknown) => {
      story = createStory(Date.now(), catalogFromManifest(manifest));
      onStatus(true);
      onSnapshot(story.snapshot());
      setInterval(() => {
        story!.advance(Date.now());
        onSnapshot(story!.snapshot());
      }, BEAT_MS);
    })
    .catch(() => {
      const status = document.getElementById('demo-loading');
      if (status) status.textContent = 'The office assets could not load. Reload to try again.';
    });

  return {
    open(project) {
      if (current === project) return;
      current = project;
      open(project);
    },
    newOffice(project) {
      if (project === current) open(project, true);
    },
  };
};

export function fetchFromStory(
  data: ReturnType<typeof createStory> | undefined, input: RequestInfo | URL, init?: RequestInit,
): Response {
  // The page uses same-site API paths. A dummy origin lets URL parse those paths without a browser.
  const url = new URL(input instanceof Request ? input.url : input, 'https://demo.invalid');
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  if (url.pathname === '/api/settings') {
    if (method === 'PUT') {
      try {
        const patch = JSON.parse(String(init?.body)) as Partial<typeof settings>;
        for (const key of ['openWithT3', 'checkUpdates'] as const) {
          if (typeof patch[key] === 'boolean') settings[key] = patch[key];
        }
      } catch {
        return new Response(null, { status: 400 });
      }
    } else if (method !== 'GET') return new Response(null, { status: 405 });
    return Response.json(settings);
  }
  if (method !== 'GET' && method !== 'HEAD') return new Response(null, { status: 405 });
  const [, api, endpoint, rawProject] = url.pathname.split('/');
  const project = decodeURIComponent(rawProject ?? '');
  if (api !== 'api' || !data || !Object.hasOwn(data.history, project)) return new Response(null, { status: 404 });
  const query = url.searchParams;
  if (endpoint === 'history') {
    const from = Date.parse(query.get('since') ?? '');
    return Response.json(data.history[project]!.filter(({ t }) => !Number.isFinite(from) || Date.parse(t) >= from));
  }
  if (endpoint === 'logbook') {
    const limit = Math.trunc(Number(query.get('limit') ?? 20));
    return Response.json(logPage(data.diaries[project]!, {
      before: query.get('before') ?? undefined, q: query.get('q') ?? '', agent: query.get('agent') ?? '',
      limit: limit >= 1 ? Math.min(limit, 200) : 20,
    }));
  }
  if (endpoint === 'document') {
    const text = data.document(project, query.get('id'));
    if (text !== undefined) return new Response(method === 'HEAD' ? null : text);
  }
  return new Response(null, { status: 404 });
}

export const demoFetch: typeof fetch = async (input, init) => fetchFromStory(story, input, init);
