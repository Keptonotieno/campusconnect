import crypto from 'crypto';
import { sqliteStorage } from './sqlite';
import { publishPostToMetaGraph, MetaApiError } from './metaService';

const MAX_RETRIES = 3;
const BACKOFF_SECONDS = [60, 300, 900];

let schedulerHandle: NodeJS.Timeout | null = null;
let tickInFlight = false;

export async function processScheduledPostsTick(publicBaseUrl?: string): Promise<{
  claimed: number;
  published: number;
  rescheduled: number;
  failed: number;
}> {
  if (tickInFlight) {
    return { claimed: 0, published: 0, rescheduled: 0, failed: 0 };
  }
  tickInFlight = true;

  let claimed = 0;
  let published = 0;
  let rescheduled = 0;
  let failed = 0;

  try {
    const duePosts = sqliteStorage.claimDueScheduledPosts(new Date().toISOString(), 10);
    claimed = duePosts.length;

    for (const post of duePosts) {
      try {
        await publishPostToMetaGraph(post.id, publicBaseUrl);
        published++;

        if (post.ownerUid) {
          sqliteStorage.insertNotification({
            id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
            recipientUid: post.ownerUid,
            accountId: post.accountId,
            type: 'POST_PUBLISHED',
            title: `Scheduled post published to @${post.accountUsername}`,
            message: post.caption.slice(0, 100) || 'Post published successfully.',
            relatedId: post.id,
            link: '/app/dashboard',
            read: false,
            createdAt: new Date().toISOString()
          });
        }

        sqliteStorage.insertAuditLog({
          id: `log_${crypto.randomBytes(6).toString('hex')}`,
          timestamp: new Date().toISOString(),
          actorUid: post.ownerUid || 'scheduler',
          actorRole: 'Admin',
          action: 'SCHEDULED_POST_PUBLISHED',
          targetType: 'INSTAGRAM_POST',
          targetId: post.id,
          details: `Scheduler published scheduled post ${post.id} to @${post.accountUsername}`
        });
      } catch (err: any) {
        const isTransient = err instanceof MetaApiError ? err.isTransient : false;
        const currentRetries = post.retryCount || 0;

        if (isTransient && currentRetries < MAX_RETRIES) {
          const delaySec = BACKOFF_SECONDS[currentRetries] || 900;
          const nextRetryAt = new Date(Date.now() + delaySec * 1000).toISOString();
          sqliteStorage.upsertInstagramPost({
            ...post,
            status: 'SCHEDULED',
            retryCount: currentRetries + 1,
            nextRetryAt,
            failureReason: `Transient error (retry ${currentRetries + 1}/${MAX_RETRIES}): ${err?.message || 'Unknown error'}`
          });
          rescheduled++;
        } else {
          const reason = err?.message || 'Publishing failed';
          sqliteStorage.upsertInstagramPost({
            ...post,
            status: 'FAILED',
            retryCount: currentRetries,
            nextRetryAt: undefined,
            failureReason: reason
          });
          failed++;

          if (post.ownerUid) {
            sqliteStorage.insertNotification({
              id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
              recipientUid: post.ownerUid,
              accountId: post.accountId,
              type: 'PUBLISH_FAILED',
              title: `Scheduled post failed for @${post.accountUsername}`,
              message: reason.slice(0, 180),
              relatedId: post.id,
              link: '/app/dashboard',
              read: false,
              createdAt: new Date().toISOString()
            });
          }

          sqliteStorage.insertAuditLog({
            id: `log_${crypto.randomBytes(6).toString('hex')}`,
            timestamp: new Date().toISOString(),
            actorUid: post.ownerUid || 'scheduler',
            actorRole: 'Admin',
            action: 'SCHEDULED_POST_FAILED',
            targetType: 'INSTAGRAM_POST',
            targetId: post.id,
            details: `Scheduler failed to publish post ${post.id} to @${post.accountUsername}: ${reason}`
          });
        }
      }
    }
  } finally {
    tickInFlight = false;
  }

  return { claimed, published, rescheduled, failed };
}

export function startPostScheduler(intervalMs = 15000): void {
  if (schedulerHandle) return;
  if (process.env.DISABLE_BACKGROUND_SCHEDULER === '1') return;

  schedulerHandle = setInterval(() => {
    void processScheduledPostsTick().catch(err => {
      console.error('[Scheduler] Background post tick failed:', err);
    });
  }, intervalMs);
  if (typeof schedulerHandle.unref === 'function') {
    schedulerHandle.unref();
  }
}

export function stopPostScheduler(): void {
  if (schedulerHandle) {
    clearInterval(schedulerHandle);
    schedulerHandle = null;
  }
}
