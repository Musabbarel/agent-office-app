// Which project files count as documents (docs/extras.md 14). Pure and light: hooks load it.

export const DOCUMENT_FILE = /\.(md|pdf)$/i;
/** Folders never searched or listed, besides hidden ones and whatever git ignores. */
export const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'coverage', 'vendor', 'venv', '__pycache__']);

/** Whether a project-relative path (with `/`) may be listed. */
export function isDocumentPath(path: string): boolean {
  if (!path || path.length > 500 || !DOCUMENT_FILE.test(path) || /[\\\p{Cc}]/u.test(path)) return false;
  const parts = path.split('/');
  if (parts.some((part) => !part || part.startsWith('.'))) return false;
  if (parts.slice(0, -1).some((part) => IGNORED_DIRS.has(part))) return false;
  return parts.at(-1)!.toLowerCase() !== 'logbook.md';
}
