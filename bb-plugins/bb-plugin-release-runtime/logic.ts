export const WINDOW_MS = 400;

const ROOT = '[data-promptbox]';
const BUTTON = 'button[data-release-runtime]';
const POPUPS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]';

// A pending thread never started, and a stop on it cancels the start, not a runtime.
export function releasable(status: string | null | undefined): boolean {
  return status === 'idle' || status === 'error';
}

const visible = (node: Element) => node.getClientRects().length > 0;

export function releaseButton(root: Element | null): HTMLButtonElement | null {
  const button = root?.querySelector<HTMLButtonElement>(BUTTON);
  return button && !button.disabled && visible(button) ? button : null;
}

// The composer to release: the one that holds focus, or the only one on screen.
// Yields to menus, dialogs and editable fields outside the composer.
export function canRelease(root: Element | null): boolean {
  if (!root || !visible(root) || !releaseButton(root)) return false;
  const doc = root.ownerDocument;
  if ([...doc.querySelectorAll(POPUPS)].some(visible)) return false;
  const focused = doc.activeElement;
  if (focused?.closest('input, textarea, select, [contenteditable="true"]') && !root.contains(focused)) return false;
  if (focused && focused !== doc.body && focused.closest(ROOT) === root) return true;
  return [...doc.querySelectorAll(ROOT)].filter(visible).length === 1;
}

export function doubleEscape(
  win: Window,
  { canFire, fire, onArmed = () => {}, now = () => win.performance.now() }: {
    canFire: () => boolean;
    fire: () => void;
    onArmed?: (armed: boolean) => void;
    now?: () => number;
  },
): () => void {
  let last: number | null = null;
  let timer: number | undefined;
  const reset = () => {
    if (last === null) return;
    last = null;
    win.clearTimeout(timer);
    onArmed(false);
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return reset();
    if (event.repeat) return;
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !canFire()) return reset();
    const time = now();
    if (last === null || time - last > WINDOW_MS) {
      reset();
      last = time;
      onArmed(true);
      timer = win.setTimeout(reset, WINDOW_MS);
      return;
    }
    reset();
    event.preventDefault();
    fire();
  };
  // Capture: see the press before the editor turns Escape into a blur.
  win.addEventListener('keydown', key, true);
  win.addEventListener('blur', reset);
  return () => {
    reset();
    win.removeEventListener('keydown', key, true);
    win.removeEventListener('blur', reset);
  };
}

export const rootOf = (node: Element | null) => node?.closest(ROOT) ?? null;
