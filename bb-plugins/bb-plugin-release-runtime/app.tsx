import { useEffect, useRef, useState } from 'react';
import { definePluginApp, experimental_Icon as Icon, useComposer, useSdk } from '@get-bb/plugin-sdk/app';
import { toast } from 'sonner';
import { canRelease, doubleEscape, releasable, releaseButton, rootOf } from './logic';

// The native composer icon button recipe, so that the action matches the mic button.
const BUTTON_CLASS =
  'inline-flex items-center justify-center rounded-md size-8 p-0 transition-all max-md:pointer-coarse:size-10 ' +
  'text-subtle-foreground/75 hover:bg-accent hover:text-muted-foreground disabled:pointer-events-none disabled:opacity-50';

function ReleaseRuntime() {
  const composer = useComposer();
  const sdk = useSdk();
  const ref = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [released, setReleased] = useState(false);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const threadId = composer.scope.kind === 'thread' ? composer.scope.threadId : null;
  const running = composer.isRunning || composer.isSubmitting;

  // bb exposes no "runtime loaded" flag. A new run loads the runtime again,
  // so the released mark lasts until the next run.
  useEffect(() => {
    if (running) setReleased(false);
  }, [running]);

  // The composer knows only that no turn runs; pending, idle and error look the same to it.
  useEffect(() => {
    if (!threadId || running) {
      setStatus(null);
      return;
    }
    const controller = new AbortController();
    const refresh = () =>
      sdk.threads.get({ threadId, signal: controller.signal }).then(
        thread => !controller.signal.aborted && setStatus(thread.status),
        () => !controller.signal.aborted && setStatus(null),
      );
    void refresh();
    const timer = window.setInterval(refresh, 10_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [threadId, running]);

  const release = useRef(async () => {});
  release.current = async () => {
    if (!threadId || busy) return;
    setBusy(true);
    try {
      // Read the status again, because a stop on a thread that started a turn
      // since the last poll interrupts that turn.
      const thread = await sdk.threads.get({ threadId });
      setStatus(thread.status);
      if (!releasable(thread.status)) return;
      await sdk.threads.stop({ threadId });
      setReleased(true);
      toast.success('Agent runtime released');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not release the agent runtime');
    } finally {
      setBusy(false);
    }
  };

  const shown = threadId !== null && !running && releasable(status);

  useEffect(() => {
    if (!shown) return;
    const root = () => rootOf(ref.current);
    return doubleEscape(window, {
      canFire: () => canRelease(root()),
      fire: () => releaseButton(root())?.click(),
      onArmed: setArmed,
    });
  }, [shown]);

  if (!shown) return null;
  const label = released ? 'Agent runtime released' : 'Release the agent runtime (Esc Esc)';
  return (
    <button
      ref={ref}
      type="button"
      data-release-runtime=""
      className={BUTTON_CLASS}
      title={label}
      aria-label={label}
      disabled={busy || released}
      onClick={() => void release.current()}
    >
      {armed ? (
        <span aria-hidden="true" style={{ fontSize: 11, fontWeight: 500, lineHeight: '16px' }}>
          Esc
        </span>
      ) : (
        <Icon name={released ? 'PowerOff' : 'Power'} fallback="Square" className="size-4" aria-hidden />
      )}
    </button>
  );
}

export default definePluginApp(app => {
  app.composer.customize({
    id: 'release-runtime',
    scopes: ['thread'],
    actions: [{ id: 'release-runtime', component: ReleaseRuntime }],
  });
});
