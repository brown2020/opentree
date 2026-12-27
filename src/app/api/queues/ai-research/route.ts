import { handleCallback, send } from '@vercel/queue';
import { z } from 'zod';
import { RESEARCH_TOPIC, workOnRun } from '@/lib/server/researcher/worker';

export const runtime = 'nodejs';
export const maxDuration = 300;

const message = z.object({ runId: z.string().min(8).max(80) });

/**
 * One slice of research per message (vercel.json connects this route to the
 * queue). A slice that has more to do queues the next one. If the server dies
 * midway, the queue delivers the message again and the run picks up there.
 */
export const POST = handleCallback(
  async (payload: unknown, { deliveryCount }) => {
    const parsed = message.safeParse(payload);
    if (!parsed.success) return;
    const { runId } = parsed.data;
    const result = await workOnRun(runId);
    if (result === 'more') await send(RESEARCH_TOPIC, { runId });
    // Delivered again while the lease of the worker that died has not run out yet.
    if (result === 'busy' && deliveryCount > 1) throw new Error('This run is still held by another worker');
  },
  { retry: (_error, { deliveryCount }) => (deliveryCount >= 8 ? { acknowledge: true } : { afterSeconds: 60 }) },
);
