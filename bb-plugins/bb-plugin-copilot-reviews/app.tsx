import { useCallback, useEffect, useRef, useState } from 'react';
import { defineRpcContract } from '@get-bb/plugin-sdk';
import {
  definePluginApp,
  experimental_Icon as Icon,
  experimental_THREAD_INFO_ROW_GROUPS as ROW_GROUPS,
  experimental_ThreadContextCardRow as ThreadContextCardRow,
  experimental_useRpcKeyedQuery,
  experimental_useThreadContextKind,
  useRealtime,
  useRpc,
  type ExperimentalThreadContextCardProps,
  type ExperimentalThreadContextSegmentProps,
} from '@get-bb/plugin-sdk/app';
import { toast } from 'sonner';
import { z } from 'zod';
import { CHANGED_CHANNEL, type RequestRow, type rpcContract } from './contract';

// The part of the GitHub PR Status contract that the row reads.
const githubPrStatus = defineRpcContract({
  pullRequests: {
    input: z.object({ keys: z.array(z.string()) }),
    output: z.record(
      z.string(),
      z.discriminatedUnion('outcome', [
        z.object({
          outcome: z.literal('available'),
          pullRequest: z.object({ number: z.number(), state: z.enum(['draft', 'open', 'merged', 'closed']) }),
        }),
        z.object({ outcome: z.literal('absent') }),
        z.object({ outcome: z.literal('unavailable'), message: z.string() }),
      ]),
    ),
  },
});

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function useOpenPullRequest(environmentId: string | undefined): number | null {
  const { data } = experimental_useRpcKeyedQuery({
    pluginId: 'bb--github-pr-status',
    contract: githubPrStatus,
    method: 'pullRequests',
    keys: environmentId ? [environmentId] : [],
  });
  const found = environmentId ? data?.[environmentId] : undefined;
  if (found?.outcome !== 'available') return null;
  const { number, state } = found.pullRequest;
  return state === 'open' || state === 'draft' ? number : null;
}

function useRequest(threadId: string) {
  const rpc = useRpc<typeof rpcContract>();
  const rpcRef = useRef(rpc);
  rpcRef.current = rpc;
  const [request, setRequest] = useState<RequestRow | null>(null);
  const refetch = useCallback(async () => {
    const result = await rpcRef.current.call('status', { threadId });
    setRequest(result.request);
  }, [threadId]);
  useEffect(() => {
    void refetch().catch(() => {});
  }, [refetch]);
  useRealtime(CHANGED_CHANNEL, () => void refetch().catch(() => {}));
  return { rpc: rpcRef.current, request, setRequest };
}

function progress(request: RequestRow | null): { trailing?: string; title: string } {
  if (request === null) {
    return { title: 'Ask GitHub Copilot to review the pull request. This thread gets each review and answers it.' };
  }
  const { round, rounds } = request;
  if (request.phase === 'waiting') {
    return {
      trailing: `${round} of ${rounds}`,
      title: `Copilot has the request for review round ${round} of ${rounds}. This thread gets the review when Copilot answers.`,
    };
  }
  if (round < rounds) {
    return {
      trailing: `${round} of ${rounds} done`,
      title: `This thread got review round ${round} of ${rounds}. It asks for the next round after it pushes its fixes. Click to ask now.`,
    };
  }
  return {
    trailing: `${round} of ${rounds} done`,
    title: 'The review loop is done. Click to start a new loop.',
  };
}

const ASK_LABEL = 'Request Copilot reviews';
const WAITING_LABEL = 'Copilot review requested';
const STOP_LABEL = 'Stop the Copilot review loop';

function useCopilotReview(threadId: string, environmentId: string | undefined) {
  const pullRequest = useOpenPullRequest(environmentId);
  const { rpc, request, setRequest } = useRequest(threadId);
  const [busy, setBusy] = useState(false);

  const ask = async () => {
    setBusy(true);
    try {
      const result = await rpc.call('request', { threadId });
      setRequest(result.request);
      const { round, rounds, number } = result.request;
      toast.success(
        result.started
          ? `Asked Copilot for review round ${round} of ${rounds} of #${number}`
          : `Copilot already has the request for review round ${round} of ${rounds}`,
      );
    } catch (error) {
      toast.error(message(error, 'Could not ask Copilot for a review. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    try {
      await rpc.call('cancel', { threadId });
      setRequest(null);
      toast.success('Stopped the Copilot review loop');
    } catch (error) {
      toast.error(message(error, 'Could not stop the Copilot review loop. Try again.'));
    }
  };

  return {
    visible: pullRequest !== null,
    waiting: request?.phase === 'waiting',
    busy,
    ask: () => void ask(),
    stop: () => void stop(),
    ...progress(request),
  };
}

function StopButton({ onClick }: { onClick(): void }) {
  return (
    <button
      type="button"
      className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
      aria-label={STOP_LABEL}
      title={STOP_LABEL}
      onClick={onClick}
    >
      <Icon name="X" className="size-3.5" />
    </button>
  );
}

function CopilotReviewRow({ threadId, environment }: ExperimentalThreadContextCardProps) {
  const review = useCopilotReview(threadId, environment?.id);
  if (!review.visible) return null;
  if (review.waiting) {
    return (
      <ThreadContextCardRow
        icon="Bot"
        label={WAITING_LABEL}
        trailing={review.trailing}
        title={review.title}
        action={<StopButton onClick={review.stop} />}
      />
    );
  }
  return (
    <ThreadContextCardRow
      icon="Bot"
      label={review.busy ? 'Asking Copilot…' : ASK_LABEL}
      trailing={review.trailing}
      title={review.title}
      disabled={review.busy}
      onClick={review.ask}
    />
  );
}

function CopilotReviewSegment({ threadId, environment }: ExperimentalThreadContextSegmentProps) {
  const review = useCopilotReview(threadId, environment?.id);
  if (!review.visible) return null;
  const trailing = review.trailing ? <span className="tabular-nums opacity-70">{review.trailing}</span> : null;
  if (review.waiting) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={review.title}>
        <Icon name="Bot" className="size-3.5 shrink-0" />
        <span className="truncate">{WAITING_LABEL}</span>
        {trailing}
        <StopButton onClick={review.stop} />
      </span>
    );
  }
  return (
    <button
      type="button"
      className="inline-flex min-w-0 items-center gap-1.5 rounded text-xs text-muted-foreground hover:text-foreground disabled:opacity-60"
      title={review.title}
      disabled={review.busy}
      onClick={review.ask}
    >
      <Icon name="Bot" className="size-3.5 shrink-0" />
      <span className="truncate">{review.busy ? 'Asking Copilot…' : ASK_LABEL}</span>
      {trailing}
    </button>
  );
}

export default definePluginApp(app => {
  app.slots.experimental_threadContextCardRow({
    id: 'copilot-review',
    group: ROW_GROUPS.pullRequest,
    // Sorts after the pull request row of GitHub PR Status in the same group.
    order: 1000,
    component: CopilotReviewRow,
  });
  // A pane shows the card or the banner, not the two. The segment gives the
  // banner the same control, and hides while the pane shows the card.
  app.slots.experimental_threadContextSegment({
    id: 'copilot-review',
    title: 'Copilot review',
    // The group of the pull request segment of GitHub PR Status.
    group: '2_pullRequest',
    order: 1000,
    summary: CopilotReviewSegment,
    useVisible: ({ environment }) => {
      const kind = experimental_useThreadContextKind();
      return useOpenPullRequest(environment?.id) !== null && kind === 'banner';
    },
  });
});
