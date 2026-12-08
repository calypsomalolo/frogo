import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * One dialog for every "you have unsaved work" moment in Frog OS.
 *
 * Screens never decide on their own what happens to typed-but-unsaved input.
 * They register a check here; Back, Close and Exit ask this module first, and
 * the crew picks: Save & Exit, Discard Changes, or Continue Editing.
 *
 * The guard does not save anything by itself. It asks the screen to save
 * through the `onSave` it was given, so a screen keeps owning its own
 * persistence, offline queue and photo upload rules.
 */

export type GuardChoice = 'save' | 'discard' | 'cancel';

/** A screen's own save path. Returns true when the work is now safe to leave. */
export type GuardSaveHandler = () => Promise<boolean> | boolean;

type Pending = {
  resolve: (choice: GuardChoice) => void;
  onSave?: GuardSaveHandler;
};

let pending: Pending | null = null;
const listeners = new Set<(open: boolean) => void>();

function notify(open: boolean) {
  listeners.forEach(listener => listener(open));
}

/**
 * Ask the crew what to do with unsaved work.
 * Resolves 'save', 'discard' or 'cancel'. Nothing is destroyed without a choice.
 *
 * `onSave` is the screen's own persistence path (its store write, its offline
 * queue, its photo upload). When it reports failure the dialog stays open with
 * an error, so Save & Exit can never silently lose the work.
 */
export function confirmUnsavedChanges(onSave?: GuardSaveHandler): Promise<GuardChoice> {
  if (pending) {
    // A second Back while the dialog is open means "keep me here".
    return Promise.resolve('cancel');
  }
  return new Promise<GuardChoice>(resolve => {
    pending = {
      onSave,
      resolve: choice => {
        pending = null;
        notify(false);
        resolve(choice);
      },
    };
    notify(true);
  });
}

/** True when a screen has registered changes it has not persisted yet. */
export function hasUnsavedWork(dirty: boolean, onSave?: GuardSaveHandler) {
  return dirty ? confirmUnsavedChanges(onSave) : Promise.resolve<GuardChoice>('save');
}

export function isUnsavedDialogOpen() {
  return pending !== null;
}

export function UnsavedChangesDialog({
  title = 'Save this work before leaving?',
  message = 'You have changes that are not saved yet.',
  saveLabel = 'Save & Exit',
  discardLabel = 'Discard Changes',
  cancelLabel = 'Continue Editing',
}: {
  title?: string;
  message?: string;
  saveLabel?: string;
  discardLabel?: string;
  cancelLabel?: string;
}) {
  const [open, setOpen] = useState(pending !== null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    listeners.add(setOpen);
    return () => {
      listeners.delete(setOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setSaving(false);
      setSaveFailed(false);
      return undefined;
    }
    const timer = window.setTimeout(() => cancelRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  const choose = useCallback(async (choice: GuardChoice) => {
    if (!pending) return;
    if (choice !== 'save') {
      pending.resolve(choice);
      return;
    }
    const job = pending.onSave;
    if (!job) {
      // No save path registered: keep the crew here rather than pretend.
      pending.resolve('cancel');
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    let ok = false;
    try {
      ok = await job();
    } catch {
      ok = false;
    }
    setSaving(false);
    if (!ok) {
      setSaveFailed(true);
      return;
    }
    pending.resolve('save');
  }, []);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/60 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-title"
      aria-describedby="unsaved-message"
      onClick={event => {
        if (event.target === event.currentTarget) choose('cancel');
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"
        style={{ marginBottom: 'max(env(safe-area-inset-bottom, 0px), 0px)' }}
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <AlertTriangle size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="unsaved-title" className="text-[17px] font-extrabold text-gray-900">
              {title}
            </h2>
            <p id="unsaved-message" className="mt-1 text-[13px] font-medium leading-5 text-gray-600">
              {saveFailed
                ? 'That did not save. Check your connection and try again, or keep editing.'
                : message}
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => void choose('save')}
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[#12294A] px-4 text-[15px] font-extrabold text-white transition-colors hover:bg-[#0d1f39] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A] disabled:opacity-70"
          >
            {saving ? 'Saving…' : saveFailed ? 'Try saving again' : saveLabel}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void choose('discard')}
            className="flex min-h-12 w-full items-center justify-center rounded-xl border-2 border-red-200 bg-white px-4 text-[15px] font-extrabold text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-70"
          >
            {discardLabel}
          </button>
          <button
            ref={cancelRef}
            type="button"
            onClick={() => void choose('cancel')}
            className="flex min-h-12 w-full items-center justify-center rounded-xl border border-gray-300 bg-white px-4 text-[15px] font-extrabold text-gray-800 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
