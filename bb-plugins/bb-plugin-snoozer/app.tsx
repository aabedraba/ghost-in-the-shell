import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { definePluginApp, experimental_THREAD_ACTION_GROUPS, useRealtime, useRpc } from '@get-bb/plugin-sdk/app';
import { toast } from 'sonner';
import type { rpcContract } from './contract';
import { CHANGED_CHANNEL, formatUntil, presetUntil, presets } from './logic';

const ICON = 'snoozer/snooze';

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function useSnoozes() {
  const rpc = useRpc<typeof rpcContract>();
  const rpcRef = useRef(rpc);
  rpcRef.current = rpc;
  const [snoozes, setSnoozes] = useState<ReadonlyMap<string, number>>(new Map());
  const refetch = useCallback(async () => {
    const { snoozes: rows } = await rpcRef.current.call('list', {});
    setSnoozes(new Map(rows.map(row => [row.threadId, row.until])));
  }, []);
  useEffect(() => {
    void refetch().catch(() => {});
  }, [refetch]);
  useRealtime(CHANGED_CHANNEL, () => void refetch().catch(() => {}));
  return useMemo(() => ({ rpc: rpcRef.current, snoozes, refetch }), [snoozes, refetch]);
}

type SnoozeData = ReturnType<typeof useSnoozes>;

async function wake(data: SnoozeData, threadId: string) {
  try {
    await data.rpc.call('wake', { threadId });
    await data.refetch();
  } catch (error) {
    toast.error(message(error, 'Could not unsnooze the thread'));
  }
}

async function snooze(data: SnoozeData, threadId: string, choice: string | undefined) {
  const until = choice === undefined ? null : presetUntil(choice, Date.now());
  if (until === null) return;
  try {
    await data.rpc.call('snooze', { threadId, until });
    await data.refetch();
    toast.success(`Snoozed until ${formatUntil(until, Date.now())}`, {
      action: { label: 'Undo', onClick: () => void wake(data, threadId) },
    });
  } catch (error) {
    toast.error(message(error, 'Could not snooze the thread'));
  }
}

export default definePluginApp(app => {
  app.slots.experimental_threadAction<SnoozeData>({
    id: 'snooze',
    title: 'Snooze',
    icon: ICON,
    group: experimental_THREAD_ACTION_GROUPS.state,
    // Sorts after bb's own entries in the group, so Snooze sits below Notifications.
    order: 1000,
    useData: useSnoozes,
    item: ({ thread, data }) => {
      if (thread.archivedAt !== null) return null;
      const until = data.snoozes.get(thread.id);
      if (until !== undefined) {
        return {
          label: 'Unsnooze',
          detail: `Snoozed until ${formatUntil(until, Date.now())}`,
          icon: ICON,
          run: () => wake(data, thread.id),
        };
      }
      return {
        label: 'Snooze',
        icon: ICON,
        choices: {
          heading: 'Snooze until',
          hint: 'The thread leaves the sidebar and comes back as unread.',
          items: presets(Date.now()).map(preset => ({ id: preset.id, label: preset.label })),
        },
        run: ({ value }) => snooze(data, thread.id, value),
      };
    },
  });
});
