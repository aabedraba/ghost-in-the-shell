import { useCallback, useEffect, useRef, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { buildGitMarks, type GitMark } from "@/lib/git-status";

const NO_MARKS: ReadonlyMap<string, GitMark> = new Map();

// bb runs `git status` on the thread's machine for each call, and a busy agent
// asks for a refresh every second.
const MIN_INTERVAL_MS = 2000;

/**
 * The git mark of each changed path in an environment, for the tree. A project
 * checkout without an environment gets no marks, because bb reports git status
 * per environment.
 */
export function useGitMarks(environmentId: string | null): {
  marks: ReadonlyMap<string, GitMark>;
  refresh: () => void;
} {
  const sdk = useSdk();
  const [marks, setMarks] = useState<ReadonlyMap<string, GitMark>>(NO_MARKS);
  const environmentRef = useRef(environmentId);
  environmentRef.current = environmentId;
  const control = useRef<{
    disposed: boolean;
    running: boolean;
    queued: boolean;
    startedAt: number;
    timer: ReturnType<typeof setTimeout> | undefined;
  }>({ disposed: false, running: false, queued: false, startedAt: 0, timer: undefined });

  const refresh = useCallback(() => {
    const state = control.current;
    state.queued = true;
    if (state.disposed || state.running || state.timer !== undefined) return;
    const wait = state.startedAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) {
      state.timer = setTimeout(() => {
        state.timer = undefined;
        refresh();
      }, wait);
      return;
    }

    state.queued = false;
    const target = environmentRef.current;
    if (target === null) return;
    state.running = true;
    state.startedAt = Date.now();
    void sdk.environments
      .status({ environmentId: target })
      .then((result) => {
        if (environmentRef.current !== target) return;
        setMarks(
          result.outcome === "available"
            ? buildGitMarks(result.workspace.workingTree.files)
            : NO_MARKS,
        );
      })
      // The tree keeps the marks it has, and the next activity tries again.
      .catch(() => undefined)
      .finally(() => {
        state.running = false;
        if (state.queued) refresh();
      });
  }, [sdk]);

  // Before the effect below, so that a remount in StrictMode clears `disposed`
  // before the first refresh.
  useEffect(() => {
    const state = control.current;
    state.disposed = false;
    return () => {
      state.disposed = true;
      clearTimeout(state.timer);
      state.timer = undefined;
    };
  }, []);

  useEffect(() => {
    setMarks(NO_MARKS);
    control.current.startedAt = 0;
    refresh();
  }, [environmentId, refresh]);

  return { marks, refresh };
}
