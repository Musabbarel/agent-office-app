import type { OfficeMessage, OpenMessage, ServerMessage, Snapshot } from '../src/shared/protocol.ts';

export function connect(
  onSnapshot: (s: Snapshot) => void, onOffice: (o: OfficeMessage) => void, onStatus: (online: boolean) => void,
): { open(project: string): void; newOffice(project: string): void } {
  let delay = 500;
  let socket: WebSocket | null = null;
  let project = '';
  /** Asks the server for the office of the project on screen. */
  const ask = (): void => {
    if (project && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'open', project } satisfies OpenMessage));
  };
  const open = () => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    socket = ws;
    ws.onopen = () => {
      delay = 500;
      onStatus(true);
      ask();
    };
    ws.onmessage = (event) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message?.type === 'snapshot') onSnapshot(message);
      else if (message?.type === 'office') onOffice(message);
    };
    ws.onclose = () => {
      onStatus(false);
      setTimeout(open, delay);
      delay = Math.min(delay * 2, 10_000);
    };
  };
  open();
  return {
    open(next) {
      if (next === project) return;
      project = next;
      ask();
    },
    newOffice(id) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'new-office', project: id }));
    },
  };
}

export const demoFetch: typeof fetch | undefined = undefined;
