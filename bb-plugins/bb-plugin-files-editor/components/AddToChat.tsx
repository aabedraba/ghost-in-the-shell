import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useComposer } from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { appendQuote, type LineRange } from "@/lib/chat-quote";

/** A selection ready to quote, and where its button goes. */
export interface SelectionQuote {
  quote: string;
  /** Viewport coordinates of the first selected line; null puts the button in the corner. */
  rect: DOMRect | null;
}

/**
 * Appends a quote to the thread's draft, the way BB's own viewers do. Null
 * outside a thread: on the full page the composer of the route is the
 * new-thread draft, which is not the thread whose files are open.
 */
export function useAddToChat(): ((quote: string) => void) | null {
  const composer = useComposer();
  const add = useCallback(
    (quote: string) => {
      composer.replace((current) => ({
        text: appendQuote(current.text, quote),
        mentions: current.mentions,
      }));
      composer.focus();
    },
    [composer],
  );
  return composer.scope.kind === "thread" ? add : null;
}

/**
 * Tracks the selection inside `surface` and returns the quote to offer for it.
 * It offers nothing while the pointer is down, so the button does not chase a
 * drag, and it reads the selection again when the drag ends, on keyboard
 * selection, and on scroll.
 */
export function useSelectionQuote(
  surfaceRef: RefObject<HTMLElement | null>,
  read: ((surface: HTMLElement) => SelectionQuote | null) | null,
): [SelectionQuote | null, () => void] {
  const [current, setCurrent] = useState<SelectionQuote | null>(null);
  const readRef = useRef(read);
  readRef.current = read;

  useEffect(() => {
    const surface = surfaceRef.current;
    if (surface === null || read === null) {
      setCurrent(null);
      return;
    }
    let isPressed = false;
    let frame = 0;
    const refresh = () => {
      cancelAnimationFrame(frame);
      // The browser settles the selection after pointerup and keyup, so read
      // it on the next frame.
      frame = requestAnimationFrame(() => {
        setCurrent(readRef.current?.(surface) ?? null);
      });
    };
    const onPointerDown = (event: PointerEvent) => {
      // This native listener runs before React sees the event, so a press on
      // the button itself must not hide the button before its click.
      if (event.target instanceof Element && event.target.closest(`[${BUTTON_ATTRIBUTE}]`)) {
        return;
      }
      isPressed = true;
      setCurrent(null);
    };
    const onPointerUp = () => {
      isPressed = false;
      refresh();
    };
    const onSelectionChange = () => {
      if (!isPressed) refresh();
    };
    surface.addEventListener("pointerdown", onPointerDown);
    // On window, because a drag can end outside the surface.
    window.addEventListener("pointerup", onPointerUp);
    surface.addEventListener("keyup", refresh);
    surface.addEventListener("scroll", refresh, { capture: true, passive: true });
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      cancelAnimationFrame(frame);
      surface.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      surface.removeEventListener("keyup", refresh);
      surface.removeEventListener("scroll", refresh, { capture: true });
      document.removeEventListener("selectionchange", onSelectionChange);
    };
    // `read` changes with every keystroke in the editor; only its presence
    // decides whether to listen, and the ref gives the handlers the latest one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceRef, read === null]);

  const dismiss = useCallback(() => setCurrent(null), []);
  return [current, dismiss];
}

/**
 * The lines of a selection in BB's source viewer. The viewer draws each line
 * as a `[data-line]` element inside an open shadow root, so the plain
 * `getSelection()` range stops at the shadow host in Chrome and Safari.
 */
export function readSourceSelection(
  surface: HTMLElement,
): { range: LineRange; rect: DOMRect | null } | null {
  const roots = shadowRootsIn(surface);
  const range = selectedRange(roots);
  if (range === null || range.collapsed) return null;
  const isInside = (node: Node) =>
    surface.contains(node) || roots.some((root) => root.contains(node));
  if (!isInside(range.startContainer) || !isInside(range.endContainer)) return null;

  const startLine = lineElementAt(range.startContainer, range.startOffset, "start");
  const endLine = lineElementAt(range.endContainer, range.endOffset, "end");
  const start = lineNumberOf(startLine);
  let end = lineNumberOf(endLine);
  if (start === null || end === null || endLine === null) return null;
  // A drag that stops at the left edge of a line, or a triple click, ends the
  // range at the start of the next line, which takes no text from it.
  if (end > start && isAtLineStart(endLine, range.endContainer, range.endOffset)) {
    end -= 1;
  }
  return { range: { start, end }, rect: firstRect(range) };
}

/** Text selected in light DOM, such as the Markdown preview. */
export function readRenderedSelection(
  surface: HTMLElement,
): { text: string; rect: DOMRect | null } | null {
  const selection = window.getSelection();
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  if (!surface.contains(range.commonAncestorContainer)) return null;
  return { text: selection.toString(), rect: firstRect(range) };
}

export function AddToChatButton({
  selection,
  surfaceRef,
  onAdd,
}: {
  selection: SelectionQuote;
  surfaceRef: RefObject<HTMLElement | null>;
  onAdd: () => void;
}) {
  const position = buttonPosition(selection.rect, surfaceRef.current);
  return (
    <button
      type="button"
      {...{ [BUTTON_ATTRIBUTE]: "" }}
      // Keep the selection and the editor focus: a click on a button would
      // otherwise collapse the one and blur the other before onClick runs.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onAdd}
      style={position}
      className="absolute z-20 flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-md hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Icon name="MessageSquarePlus" aria-hidden className="size-3.5" />
      Add to chat
    </button>
  );
}

const BUTTON_ATTRIBUTE = "data-add-to-chat";
const BUTTON_HEIGHT = 28;
const BUTTON_WIDTH = 116;
const GAP = 4;

function buttonPosition(
  rect: DOMRect | null,
  surface: HTMLElement | null,
): React.CSSProperties {
  if (rect === null || surface === null) return { top: 8, right: 16 };
  const bounds = surface.getBoundingClientRect();
  const above = rect.top - bounds.top - BUTTON_HEIGHT - GAP;
  const top = above >= GAP ? above : rect.bottom - bounds.top + GAP;
  // A selection scrolled out of view keeps its button at the nearest edge.
  return {
    top: clamp(top, GAP, bounds.height - BUTTON_HEIGHT - GAP),
    left: clamp(rect.left - bounds.left, GAP, bounds.width - BUTTON_WIDTH - GAP),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function shadowRootsIn(surface: HTMLElement): ShadowRoot[] {
  const roots: ShadowRoot[] = [];
  surface.querySelectorAll("*").forEach((element) => {
    if (element.shadowRoot !== null) roots.push(element.shadowRoot);
  });
  return roots;
}

type ComposedRangesFn = (...args: unknown[]) => StaticRange[];
type LegacyShadowSelection = ShadowRoot & { getSelection?: () => Selection | null };

function selectedRange(roots: ShadowRoot[]): AbstractRange | null {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0) return null;
  const getComposedRanges = (
    selection as unknown as { getComposedRanges?: ComposedRangesFn }
  ).getComposedRanges;
  if (typeof getComposedRanges === "function") {
    try {
      return getComposedRanges.call(selection, { shadowRoots: roots })[0] ?? null;
    } catch {
      // Safari 17 takes the shadow roots as separate arguments, not an object.
      try {
        return getComposedRanges.call(selection, ...roots)[0] ?? null;
      } catch {
        // Fall through to the older ways below.
      }
    }
  }
  for (const root of roots) {
    const inner = (root as LegacyShadowSelection).getSelection?.();
    if (inner && inner.rangeCount > 0 && !inner.isCollapsed) return inner.getRangeAt(0);
  }
  return selection.getRangeAt(0);
}

function lineElementAt(
  container: Node,
  offset: number,
  edge: "start" | "end",
): Element | null {
  let node: Node | null = container;
  if (container.nodeType === Node.ELEMENT_NODE && container.childNodes.length > 0) {
    // An element boundary sits between children: the start takes the child
    // after it, and the end takes the child before it.
    const index =
      edge === "start"
        ? Math.min(offset, container.childNodes.length - 1)
        : Math.max(0, offset - 1);
    node = container.childNodes[index] ?? container;
  }
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest("[data-line]") ?? null;
}

function lineNumberOf(element: Element | null): number | null {
  const value = Number.parseInt(element?.getAttribute("data-line") ?? "", 10);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function isAtLineStart(line: Element, container: Node, offset: number): boolean {
  const before = document.createRange();
  try {
    before.setStart(line, 0);
    before.setEnd(container, offset);
  } catch {
    return false;
  }
  return before.toString().length === 0;
}

function firstRect(range: AbstractRange): DOMRect | null {
  const live = document.createRange();
  try {
    live.setStart(range.startContainer, range.startOffset);
    live.setEnd(range.endContainer, range.endOffset);
  } catch {
    return null;
  }
  const rect = live.getClientRects()[0];
  return rect === undefined ? null : rect;
}
