import { useEffect, useRef, useState, type RefObject } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import type { GitMark } from "@/lib/git-status";
import { NO_LINE_CHANGES, parseLineChanges, type LineChanges } from "@/lib/line-changes";

/**
 * The changed lines of one file against HEAD, from bb's uncommitted patch. An
 * untracked file has no lines, the same as in VS Code, because git has no
 * earlier version to compare it with.
 */
export function useLineChanges({
  environmentId,
  path,
  gitMark,
  sha256,
}: {
  environmentId: string | null;
  path: string;
  gitMark: GitMark | null;
  /** The hash of the text on screen, so that a reload fetches the patch again. */
  sha256: string | null;
}): LineChanges {
  const sdk = useSdk();
  // Tagged with its path: while a new patch for the same file loads, the old
  // bars stay, which avoids a flash on each agent edit. Another file's bars
  // never show.
  const [loaded, setLoaded] = useState<{ path: string; changes: LineChanges } | null>(null);
  const hasLines =
    environmentId !== null && gitMark !== null && gitMark.tone !== "untracked";
  // The label holds the line counts, so a change on disk or a new commit gives
  // a new key even when the hash of the text is the same.
  const key = hasLines ? `${environmentId}\u0000${path}\u0000${sha256}\u0000${gitMark.label}` : null;

  useEffect(() => {
    if (key === null || environmentId === null) {
      setLoaded(null);
      return;
    }
    const controller = new AbortController();
    void sdk.environments
      .diffPatch({
        environmentId,
        target: { type: "uncommitted" },
        paths: [path],
        signal: controller.signal,
      })
      .then((result) => {
        if (controller.signal.aborted || result.outcome !== "available") return;
        const patch = result.patches.find((entry) => entry.path === path)?.patch;
        setLoaded({
          path,
          changes: patch === undefined ? NO_LINE_CHANGES : parseLineChanges(patch),
        });
      })
      // No bars is the honest view when the patch cannot be read.
      .catch(() => undefined);
    return () => controller.abort();
    // `key` holds every input that decides the patch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, sdk]);

  return key !== null && loaded?.path === path ? loaded.changes : NO_LINE_CHANGES;
}

/**
 * Adds `css` to every shadow root under `host`, and keeps it there while the
 * viewer under `host` mounts new elements. BB's source viewer draws its lines
 * inside a shadow root, which a stylesheet outside it cannot reach.
 */
export function useShadowStyleSheet(
  hostRef: RefObject<HTMLElement | null>,
  css: string,
  enabled: boolean,
): void {
  const sheetRef = useRef<CSSStyleSheet | null>(null);
  sheetRef.current ??= new CSSStyleSheet();

  useEffect(() => {
    sheetRef.current?.replaceSync(css);
  }, [css]);

  useEffect(() => {
    const host = hostRef.current;
    const sheet = sheetRef.current;
    if (!enabled || host === null || sheet === null) return;

    const roots = new Set<ShadowRoot>();
    const attach = () => {
      host.querySelectorAll("*").forEach((element) => {
        const root = element.shadowRoot;
        if (root === null || root.adoptedStyleSheets.includes(sheet)) return;
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        roots.add(root);
      });
    };
    attach();
    const observer = new MutationObserver(attach);
    observer.observe(host, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const root of roots) {
        root.adoptedStyleSheets = root.adoptedStyleSheets.filter((entry) => entry !== sheet);
      }
    };
  }, [enabled, hostRef]);
}
