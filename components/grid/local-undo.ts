/**
 * Ctrl+Z first takes back typing that is not saved yet (a sheet row you are still on), then
 * saved changes (on the server). Sheets register here; components/undo-bar.tsx asks them first.
 */
type Handler = () => boolean;

const handlers = new Set<Handler>();
const pending = new Set<Promise<unknown>>();

/** A sheet's "take back my last unsaved edit" - returns true if it took something back. */
export function onLocalUndo(h: Handler): () => void {
  handlers.add(h);
  return () => {
    handlers.delete(h);
  };
}

export function tryLocalUndo(): boolean {
  for (const h of [...handlers].reverse()) if (h()) return true;
  return false;
}

/** Saves still on their way: undo waits for them, so it undoes the newest change. */
export function trackSave<T>(p: Promise<T>): Promise<T> {
  pending.add(p);
  p.finally(() => pending.delete(p)).catch(() => {});
  return p;
}

/** A row could not be saved after its page was closed: tell the user (shown by components/undo-bar.tsx). */
export const NOT_SAVED_EVENT = "ledgewise-not-saved";

export const savesSettled = () => Promise.allSettled([...pending]);
