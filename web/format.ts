const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Turns a model id into a readable name; unknown ids are returned unchanged. */
export function modelName(id: string): string {
  let m = /^claude-(opus|sonnet|haiku|fable)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  if (m) return `${cap(m[1]!)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`;
  m = /^claude-(\d)(?:-(\d))?-(opus|sonnet|haiku)(?:-\d{8})?$/.exec(id);
  if (m) return `${cap(m[3]!)} ${m[1]}${m[2] ? `.${m[2]}` : ''}`;
  m = /^gpt-(\d+(?:\.\d+)?)((?:-[a-z]+)*)$/.exec(id);
  if (m) return `GPT-${m[1]}${m[2]!.split('-').map(cap).join(' ')}`;
  m = /^gemini-(\d+(?:\.\d+)?)((?:-[a-z]+)*)$/.exec(id);
  if (m) return `Gemini ${m[1]}${m[2]!.split('-').map(cap).join(' ')}`;
  return id;
}

export function relativeTime(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  return `${Math.floor(seconds / 3600)} h ago`;
}
