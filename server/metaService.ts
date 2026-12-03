import crypto from 'crypto';
import { sqliteStorage } from './sqlite';
import { sha256Hex, signFileAccessToken, timingSafeEqualStr, validateSafeHttpUrl } from './security';
import {
  InstagramAccount,
  InstagramPost,
  Comment,
  Conversation,
  DirectMessage,
  InsightsSnapshotPoint
} from '../src/types';

export class MetaApiError extends Error {
  public readonly statusCode: number;
  public readonly isTransient: boolean;
  public readonly metaCode?: number;
  public readonly metaSubcode?: number;

  constructor(
    message: string,
    opts: { statusCode?: number; isTransient?: boolean; metaCode?: number; metaSubcode?: number } = {}
  ) {
    super(message);
    this.name = 'MetaApiError';
    this.statusCode = opts.statusCode ?? 502;
    this.isTransient = Boolean(opts.isTransient);
    this.metaCode = opts.metaCode;
    this.metaSubcode = opts.metaSubcode;
  }
}

export interface MetaConfigStatus {
  configured: boolean;
  appId: string;
  hasAppSecret: boolean;
  hasWebhookVerifyToken: boolean;
  graphApiVersion: string;
  requiredScopes: string[];
}

export const REQUIRED_META_SCOPES = [
  'instagram_basic',
  'instagram_content_publish',
  'instagram_manage_comments',
  'instagram_manage_insights',
  'instagram_manage_messages',
  'pages_show_list',
  'pages_read_engagement',
  'business_management'
];

function getGraphBaseUrl(): string {
  return (process.env.META_GRAPH_BASE_URL || 'https://graph.facebook.com').replace(/\/+$/, '');
}

function getOAuthBaseUrl(): string {
  return (process.env.META_OAUTH_BASE_URL || 'https://www.facebook.com').replace(/\/+$/, '');
}

export function getMetaRuntimeConfig(): MetaConfigStatus & { appSecret: string; webhookVerifyToken: string } {
  const row = sqliteStorage.getAllIntegrations().find(i => i.id === 'meta_instagram');
  const appId = (process.env.META_APP_ID || row?.keys?.appId || '').trim();
  const appSecret = (process.env.META_APP_SECRET || row?.keys?.appSecret || '').trim();
  const webhookVerifyToken = (process.env.META_WEBHOOK_VERIFY_TOKEN || row?.keys?.webhookVerifyToken || '').trim();
  const graphApiVersion = (process.env.META_GRAPH_API_VERSION || row?.keys?.graphApiVersion || 'v21.0').trim() || 'v21.0';

  return {
    configured: Boolean(appId && appSecret),
    appId,
    appSecret,
    hasAppSecret: Boolean(appSecret),
    webhookVerifyToken,
    hasWebhookVerifyToken: Boolean(webhookVerifyToken),
    graphApiVersion,
    requiredScopes: REQUIRED_META_SCOPES
  };
}

async function metaFetchJson<T = any>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 12000
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const data: any = await res.json().catch(() => ({}));

    if (!res.ok || data?.error) {
      const errObj = data?.error || {};
      const metaCode = typeof errObj.code === 'number' ? errObj.code : undefined;
      const metaSubcode = typeof errObj.error_subcode === 'number' ? errObj.error_subcode : undefined;
      const isTokenError = metaCode === 190 || res.status === 401;
      const isTransient = Boolean(
        errObj.is_transient ||
        res.status === 429 ||
        res.status >= 500 ||
        metaCode === 1 ||
        metaCode === 2 ||
        metaCode === 4 ||
        metaCode === 17
      );
      const msg =
        errObj.error_user_msg ||
        errObj.message ||
        `Meta Graph API returned HTTP ${res.status}`;
      throw new MetaApiError(msg, {
        statusCode: isTokenError ? 401 : res.status || 502,
        isTransient,
        metaCode,
        metaSubcode
      });
    }

    return data as T;
  } catch (err: any) {
    if (err instanceof MetaApiError) throw err;
    if (err?.name === 'AbortError') {
      throw new MetaApiError('Meta Graph API request timed out.', { statusCode: 504, isTransient: true });
    }
    throw new MetaApiError(err?.message || 'Network error communicating with Meta Graph API.', {
      statusCode: 502,
      isTransient: true
    });
  } finally {
    clearTimeout(timer);
  }
}

export function buildMetaOAuthUrl(params: {
  callbackUrl: string;
  stateToken: string;
  scopes?: string[];
}): string {
  const cfg = getMetaRuntimeConfig();
  if (!cfg.configured) {
    throw new MetaApiError(
      'Meta App credentials (META_APP_ID and META_APP_SECRET) are not configured on this server.',
      { statusCode: 503 }
    );
  }

  const scopes = (params.scopes && params.scopes.length > 0 ? params.scopes : REQUIRED_META_SCOPES).join(',');
  const qs = new URLSearchParams({
    client_id: cfg.appId,
    redirect_uri: params.callbackUrl,
    state: params.stateToken,
    response_type: 'code',
    scope: scopes,
    auth_type: 'rerequest'
  });

  return `${getOAuthBaseUrl()}/${encodeURIComponent(cfg.graphApiVersion)}/dialog/oauth?${qs.toString()}`;
}

export async function exchangeOAuthCodeForLongLivedToken(params: {
  code: string;
  callbackUrl: string;
}): Promise<{ accessToken: string; expiresInSeconds: number }> {
  const cfg = getMetaRuntimeConfig();
  if (!cfg.configured) {
    throw new MetaApiError(
      'Meta App credentials are not configured on this server.',
      { statusCode: 503 }
    );
  }

  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  const shortQs = new URLSearchParams({
    client_id: cfg.appId,
    client_secret: cfg.appSecret,
    redirect_uri: params.callbackUrl,
    code: params.code
  });

  const shortData = await metaFetchJson<{ access_token?: string; expires_in?: number }>(
    `${graph}/${ver}/oauth/access_token?${shortQs.toString()}`
  );

  if (!shortData.access_token) {
    throw new MetaApiError('Meta OAuth token exchange did not return an access token.', { statusCode: 502 });
  }

  const longQs = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: cfg.appId,
    client_secret: cfg.appSecret,
    fb_exchange_token: shortData.access_token
  });

  const longData = await metaFetchJson<{ access_token?: string; expires_in?: number }>(
    `${graph}/${ver}/oauth/access_token?${longQs.toString()}`
  );

  return {
    accessToken: longData.access_token || shortData.access_token,
    expiresInSeconds: Number(longData.expires_in || shortData.expires_in || 60 * 24 * 3600)
  };
}

export interface DiscoveredInstagramAccount {
  igUserId: string;
  pageId: string;
  pageName: string;
  username: string;
  displayName: string;
  profilePictureUrl: string;
  followersCount: number | null;
  followingCount: number | null;
  mediaCount: number | null;
  accountType: 'BUSINESS' | 'CREATOR';
  accessToken: string;
  permissions: string[];
}

export async function fetchInstagramBusinessAccounts(
  userAccessToken: string
): Promise<DiscoveredInstagramAccount[]> {
  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  const fields =
    'id,name,access_token,instagram_business_account{id,username,name,profile_picture_url,followers_count,follows_count,media_count}';
  const pagesRes = await metaFetchJson<{ data?: any[] }>(
    `${graph}/${ver}/me/accounts?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(userAccessToken)}`
  );

  let grantedPerms: string[] = [];
  try {
    const permsRes = await metaFetchJson<{ data?: { permission: string; status: string }[] }>(
      `${graph}/${ver}/me/permissions?access_token=${encodeURIComponent(userAccessToken)}`
    );
    grantedPerms = (permsRes.data || [])
      .filter(p => p.status === 'granted')
      .map(p => p.permission);
  } catch {
    grantedPerms = [];
  }

  const results: DiscoveredInstagramAccount[] = [];
  for (const page of pagesRes.data || []) {
    const ig = page?.instagram_business_account;
    if (!ig || !ig.id || !ig.username) continue;
    results.push({
      igUserId: String(ig.id),
      pageId: String(page.id),
      pageName: String(page.name || ig.name || ig.username),
      username: String(ig.username).replace(/^@/, ''),
      displayName: String(ig.name || page.name || ig.username),
      profilePictureUrl: String(ig.profile_picture_url || ''),
      followersCount: typeof ig.followers_count === 'number' ? ig.followers_count : null,
      followingCount: typeof ig.follows_count === 'number' ? ig.follows_count : null,
      mediaCount: typeof ig.media_count === 'number' ? ig.media_count : null,
      accountType: 'BUSINESS',
      accessToken: String(page.access_token || userAccessToken),
      permissions: grantedPerms
    });
  }

  return results;
}

function handleAccountTokenError(account: InstagramAccount, err: unknown): never {
  if (err instanceof MetaApiError && (err.statusCode === 401 || err.metaCode === 190)) {
    sqliteStorage.upsertInstagramAccount({
      ...account,
      status: 'EXPIRED',
      syncError: err.message
    });
  } else if (err instanceof Error) {
    sqliteStorage.upsertInstagramAccount({
      ...account,
      syncError: err.message
    });
  }
  throw err;
}

export async function checkAndRefreshAccountHealth(accountId: string): Promise<{
  account: InstagramAccount;
  tokenValid: boolean;
  refreshed: boolean;
  error?: string;
}> {
  const account = sqliteStorage.getInstagramAccountById(accountId);
  if (!account) {
    throw new MetaApiError('Instagram account not found.', { statusCode: 404 });
  }
  if (account.status === 'DISCONNECTED') {
    return { account, tokenValid: false, refreshed: false, error: 'Account is disconnected.' };
  }

  if (account.authMode === 'MANUAL') {
    const updated = sqliteStorage.upsertInstagramAccount({
      ...account,
      status: 'CONNECTED',
      lastSyncedAt: new Date().toISOString(),
      syncError: undefined
    });
    return { account: updated, tokenValid: true, refreshed: false };
  }

  const token = sqliteStorage.getInstagramAccountToken(accountId);
  if (!token) {
    const updated = sqliteStorage.upsertInstagramAccount({
      ...account,
      status: 'EXPIRED',
      syncError: 'No active Meta OAuth access token stored. Reauthorization required.'
    });
    return { account: updated, tokenValid: false, refreshed: false, error: updated.syncError };
  }

  if (!account.igUserId) {
    return {
      account,
      tokenValid: false,
      refreshed: false,
      error: 'Account lacks linked Instagram Professional User ID. Reconnect via Meta OAuth.'
    };
  }

  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  try {
    const profile = await metaFetchJson<any>(
      `${graph}/${ver}/${encodeURIComponent(account.igUserId)}?fields=id,username,name,profile_picture_url,followers_count,follows_count,media_count&access_token=${encodeURIComponent(token)}`
    );

    let grantedPerms = account.permissions || [];
    try {
      const perms = await metaFetchJson<{ data?: { permission: string; status: string }[] }>(
        `${graph}/${ver}/me/permissions?access_token=${encodeURIComponent(token)}`
      );
      if (Array.isArray(perms.data)) {
        grantedPerms = perms.data.filter(p => p.status === 'granted').map(p => p.permission);
      }
    } catch {
      // keep prior permissions if endpoint unavailable for page token
    }

    let nextToken = token;
    let nextExpiry = account.tokenExpiresAt;
    let refreshed = false;

    if (cfg.configured) {
      try {
        const longQs = new URLSearchParams({
          grant_type: 'fb_exchange_token',
          client_id: cfg.appId,
          client_secret: cfg.appSecret,
          fb_exchange_token: token
        });
        const ext = await metaFetchJson<{ access_token?: string; expires_in?: number }>(
          `${graph}/${ver}/oauth/access_token?${longQs.toString()}`
        );
        if (ext.access_token) {
          nextToken = ext.access_token;
          nextExpiry = new Date(Date.now() + Number(ext.expires_in || 60 * 24 * 3600) * 1000).toISOString();
          refreshed = true;
        }
      } catch {
        // Long-lived page tokens may not need exchange; profile fetch succeeded so token is valid
      }
    }

    const updated = sqliteStorage.upsertInstagramAccount(
      {
        ...account,
        username: String(profile.username || account.username).replace(/^@/, ''),
        displayName: String(profile.name || account.displayName),
        profilePictureUrl: String(profile.profile_picture_url || account.profilePictureUrl),
        followersCount: typeof profile.followers_count === 'number' ? profile.followers_count : account.followersCount,
        followingCount: typeof profile.follows_count === 'number' ? profile.follows_count : account.followingCount,
        mediaCount: typeof profile.media_count === 'number' ? profile.media_count : account.mediaCount,
        permissions: grantedPerms,
        status: 'CONNECTED',
        tokenExpiresAt: nextExpiry,
        lastSyncedAt: new Date().toISOString(),
        syncError: undefined
      },
      nextToken
    );

    return { account: updated, tokenValid: true, refreshed };
  } catch (err: any) {
    try {
      handleAccountTokenError(account, err);
    } catch (handledErr: any) {
      const updated = sqliteStorage.getInstagramAccountById(accountId) || account;
      return { account: updated, tokenValid: false, refreshed: false, error: handledErr.message };
    }
  }
}

function extractInternalFileId(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const match = rawUrl.match(/\/api\/files\/([a-zA-Z0-9_-]{8,80})(?:[?#]|$)/);
  return match ? match[1] : null;
}

function isVideoMedia(rawUrl: string): boolean {
  if (!rawUrl) return false;
  if (/\.mp4(\?|$)/i.test(rawUrl)) return true;
  const fid = extractInternalFileId(rawUrl);
  if (fid) {
    const rec = sqliteStorage.getUploadedFile(fid);
    if (rec?.mimeType === 'video/mp4' || rec?.ext === 'mp4') {
      return true;
    }
  }
  return false;
}

function buildPublicMediaUrl(rawUrl: string, publicBaseUrl?: string): string {
  if (!rawUrl) return rawUrl;
  let pathOrUrl = rawUrl.trim();
  const fid = pathOrUrl.startsWith('/api/files/') ? extractInternalFileId(pathOrUrl) : null;
  if (fid) {
    const rec = sqliteStorage.getUploadedFile(fid);
    if (rec && !rec.isPublic) {
      const signed = signFileAccessToken(fid, 1800);
      pathOrUrl = `/api/files/${fid}?exp=${signed.exp}&sig=${signed.sig}`;
    } else {
      pathOrUrl = `/api/files/${fid}`;
    }
  }
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = (publicBaseUrl || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (!base) {
    throw new MetaApiError(
      'Public HTTPS base URL (APP_URL) is required so Meta servers can fetch uploaded media files.',
      { statusCode: 400 }
    );
  }
  return `${base}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

export async function publishPostToMetaGraph(
  postId: string,
  publicBaseUrl?: string
): Promise<InstagramPost> {
  const post = sqliteStorage.getInstagramPostById(postId);
  if (!post) {
    throw new MetaApiError('Post not found.', { statusCode: 404 });
  }
  if (post.status === 'PUBLISHED' && post.igMediaId) {
    return post;
  }

  const account = sqliteStorage.getInstagramAccountById(post.accountId);
  if (!account) {
    throw new MetaApiError('Target Instagram account not found.', { statusCode: 404 });
  }
  if (account.status !== 'CONNECTED' && account.status !== 'EXPIRING_SOON') {
    throw new MetaApiError(`Cannot publish while account @${account.username} is ${account.status}.`, {
      statusCode: 400
    });
  }

  if (!post.mediaUrls || post.mediaUrls.length === 0) {
    throw new MetaApiError('At least one valid image or video URL is required to publish.', { statusCode: 400 });
  }

  if (account.authMode === 'MANUAL') {
    const nowIso = new Date().toISOString();
    const updatedPost = sqliteStorage.upsertInstagramPost({
      ...post,
      status: 'PUBLISHED',
      publishedAt: nowIso,
      nextRetryAt: undefined,
      failureReason: undefined
    });

    sqliteStorage.upsertInstagramAccount({
      ...account,
      mediaCount: typeof account.mediaCount === 'number' ? account.mediaCount + 1 : 1,
      lastSyncedAt: nowIso,
      syncError: undefined
    });

    return updatedPost;
  }

  const token = sqliteStorage.getInstagramAccountToken(account.id);
  if (!token || !account.igUserId) {
    throw new MetaApiError(
      `Account @${account.username} lacks an active Meta OAuth access token. Reauthorize the account first.`,
      { statusCode: 401 }
    );
  }

  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);
  const igUserId = encodeURIComponent(account.igUserId);
  const fullCaption = [post.caption.trim(), (post.hashtags || '').trim()].filter(Boolean).join('\n\n');

  try {
    let creationId = '';

    if (post.mediaType === 'CAROUSEL' && post.mediaUrls.length > 1) {
      const childIds: string[] = [];
      for (const media of post.mediaUrls) {
        const resolvedUrl = buildPublicMediaUrl(media, publicBaseUrl);
        const isVideo = isVideoMedia(media) || isVideoMedia(resolvedUrl);
        const childPayload: Record<string, string> = {
          is_carousel_item: 'true',
          access_token: token
        };
        if (isVideo) {
          childPayload.media_type = 'VIDEO';
          childPayload.video_url = resolvedUrl;
        } else {
          childPayload.image_url = resolvedUrl;
        }
        const childRes = await metaFetchJson<{ id?: string }>(
          `${graph}/${ver}/${igUserId}/media`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(childPayload)
          }
        );
        if (!childRes.id) {
          throw new MetaApiError('Meta failed to create carousel item container.', { statusCode: 502 });
        }
        childIds.push(childRes.id);
      }

      const carouselRes = await metaFetchJson<{ id?: string }>(
        `${graph}/${ver}/${igUserId}/media`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            media_type: 'CAROUSEL',
            children: childIds.join(','),
            caption: fullCaption,
            access_token: token
          })
        }
      );
      if (!carouselRes.id) {
        throw new MetaApiError('Meta failed to create carousel container.', { statusCode: 502 });
      }
      creationId = carouselRes.id;
    } else {
      const rawMedia = post.mediaUrls[0];
      const resolvedUrl = buildPublicMediaUrl(rawMedia, publicBaseUrl);
      const videoDetected = isVideoMedia(rawMedia) || isVideoMedia(resolvedUrl);
      const payload: Record<string, string> = {
        caption: fullCaption,
        access_token: token
      };
      if (post.mediaType === 'REELS' || post.mediaType === 'VIDEO') {
        payload.media_type = 'REELS';
        payload.video_url = resolvedUrl;
      } else if (post.mediaType === 'STORY') {
        payload.media_type = 'STORIES';
        if (videoDetected) {
          payload.video_url = resolvedUrl;
        } else {
          payload.image_url = resolvedUrl;
        }
      } else if (videoDetected) {
        payload.media_type = 'REELS';
        payload.video_url = resolvedUrl;
      } else {
        payload.image_url = resolvedUrl;
      }

      const containerRes = await metaFetchJson<{ id?: string }>(
        `${graph}/${ver}/${igUserId}/media`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );
      if (!containerRes.id) {
        throw new MetaApiError('Meta failed to create media container.', { statusCode: 502 });
      }
      creationId = containerRes.id;
    }

    // Check container status for video/carousel readiness
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const statusRes = await metaFetchJson<{ status_code?: string; status?: string }>(
          `${graph}/${ver}/${encodeURIComponent(creationId)}?fields=status_code,status&access_token=${encodeURIComponent(token)}`
        );
        const code = String(statusRes.status_code || '').toUpperCase();
        if (code === 'ERROR' || code === 'EXPIRED') {
          throw new MetaApiError(`Meta media processing failed (${statusRes.status || code}).`, {
            statusCode: 400,
            isTransient: false
          });
        }
        if (!code || code === 'FINISHED' || code === 'PUBLISHED') {
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 1500));
      } catch (pollErr: any) {
        if (pollErr instanceof MetaApiError && !pollErr.isTransient) throw pollErr;
        break;
      }
    }

    const pubRes = await metaFetchJson<{ id?: string }>(
      `${graph}/${ver}/${igUserId}/media_publish`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creation_id: creationId,
          access_token: token
        })
      }
    );

    if (!pubRes.id) {
      throw new MetaApiError('Instagram Graph API did not return a published media ID.', { statusCode: 502 });
    }

    let permalink: string | undefined;
    try {
      const mediaMeta = await metaFetchJson<{ id?: string; permalink?: string }>(
        `${graph}/${ver}/${encodeURIComponent(pubRes.id)}?fields=id,permalink&access_token=${encodeURIComponent(token)}`
      );
      permalink = mediaMeta.permalink;
    } catch {
      permalink = undefined;
    }

    const updatedPost = sqliteStorage.upsertInstagramPost({
      ...post,
      status: 'PUBLISHED',
      igMediaId: pubRes.id,
      igPermalink: permalink,
      publishedAt: new Date().toISOString(),
      nextRetryAt: undefined,
      failureReason: undefined
    });

    sqliteStorage.upsertInstagramAccount({
      ...account,
      mediaCount: typeof account.mediaCount === 'number' ? account.mediaCount + 1 : account.mediaCount,
      lastSyncedAt: new Date().toISOString(),
      syncError: undefined
    });

    return updatedPost;
  } catch (err: any) {
    if (err instanceof MetaApiError && (err.statusCode === 401 || err.metaCode === 190)) {
      sqliteStorage.upsertInstagramAccount({
        ...account,
        status: 'EXPIRED',
        syncError: err.message
      });
    }
    throw err;
  }
}

export async function syncCommentsFromMeta(accountId: string): Promise<Comment[]> {
  const account = sqliteStorage.getInstagramAccountById(accountId);
  if (!account) throw new MetaApiError('Instagram account not found.', { statusCode: 404 });

  if (account.authMode === 'MANUAL') {
    sqliteStorage.upsertInstagramAccount({
      ...account,
      lastSyncedAt: new Date().toISOString(),
      syncError: undefined
    });
    return sqliteStorage.getInstagramComments({ accountId: account.id });
  }

  const token = sqliteStorage.getInstagramAccountToken(accountId);
  if (!token || !account.igUserId) {
    throw new MetaApiError(`Account @${account.username} lacks an active Meta OAuth token.`, { statusCode: 401 });
  }

  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  try {
    const fields = 'id,caption,permalink,media_url,thumbnail_url,timestamp,comments{id,text,username,timestamp,hidden,replies{id,text,username,timestamp}}';
    const res = await metaFetchJson<{ data?: any[] }>(
      `${graph}/${ver}/${encodeURIComponent(account.igUserId)}/media?fields=${encodeURIComponent(fields)}&limit=25&access_token=${encodeURIComponent(token)}`
    );

    const synced: Comment[] = [];
    for (const media of res.data || []) {
      const thumb = String(media.thumbnail_url || media.media_url || '');
      const mediaComments = media?.comments?.data || [];
      for (const c of mediaComments) {
        const replies = (c?.replies?.data || []).map((r: any) => ({
          id: String(r.id),
          text: String(r.text || ''),
          timestamp: String(r.timestamp || new Date().toISOString()),
          authorUsername: String(r.username || account.username)
        }));
        const status: Comment['status'] = c.hidden
          ? 'HIDDEN'
          : replies.length > 0
            ? 'REPLIED'
            : 'UNREPLIED';

        const saved = sqliteStorage.upsertInstagramComment({
          id: `cmt_meta_${c.id}`,
          ownerUid: account.ownerUid || '',
          accountId: account.id,
          postId: String(media.id),
          igCommentId: String(c.id),
          igMediaId: String(media.id),
          postPermalink: media.permalink ? String(media.permalink) : undefined,
          postThumbnail: thumb,
          fromUsername: String(c.username || 'instagram_user'),
          text: String(c.text || ''),
          timestamp: String(c.timestamp || new Date().toISOString()),
          status,
          replies
        });
        synced.push(saved);
      }
    }

    sqliteStorage.upsertInstagramAccount({
      ...account,
      lastSyncedAt: new Date().toISOString(),
      syncError: undefined
    });

    return synced;
  } catch (err) {
    return handleAccountTokenError(account, err);
  }
}

export async function replyCommentOnMeta(commentId: string, replyText: string): Promise<Comment> {
  const comment = sqliteStorage.getInstagramCommentById(commentId);
  if (!comment) throw new MetaApiError('Comment not found.', { statusCode: 404 });

  const account = sqliteStorage.getInstagramAccountById(comment.accountId);
  if (!account) throw new MetaApiError('Instagram account not found.', { statusCode: 404 });

  if (account.authMode === 'MANUAL') {
    return sqliteStorage.upsertInstagramComment({
      ...comment,
      status: 'REPLIED',
      replies: [
        ...(comment.replies || []),
        {
          id: `reply_${crypto.randomBytes(6).toString('hex')}`,
          text: replyText,
          timestamp: new Date().toISOString(),
          authorUsername: account.username
        }
      ]
    });
  }

  const token = sqliteStorage.getInstagramAccountToken(account.id);
  if (!token || !comment.igCommentId) {
    throw new MetaApiError('Active Meta OAuth token and Graph comment ID are required to reply.', { statusCode: 401 });
  }

  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  try {
    const res = await metaFetchJson<{ id?: string }>(
      `${graph}/${ver}/${encodeURIComponent(comment.igCommentId)}/replies`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: replyText,
          access_token: token
        })
      }
    );
    if (!res.id) {
      throw new MetaApiError('Meta Graph API did not return a reply ID.', { statusCode: 502 });
    }

    const updated = sqliteStorage.upsertInstagramComment({
      ...comment,
      status: 'REPLIED',
      replies: [
        ...(comment.replies || []),
        {
          id: String(res.id),
          text: replyText,
          timestamp: new Date().toISOString(),
          authorUsername: account.username
        }
      ]
    });
    return updated;
  } catch (err) {
    return handleAccountTokenError(account, err);
  }
}

export async function hideCommentOnMeta(commentId: string, hide: boolean): Promise<Comment> {
  const comment = sqliteStorage.getInstagramCommentById(commentId);
  if (!comment) throw new MetaApiError('Comment not found.', { statusCode: 404 });

  const account = sqliteStorage.getInstagramAccountById(comment.accountId);
  if (!account) throw new MetaApiError('Instagram account not found.', { statusCode: 404 });

  if (account.authMode === 'MANUAL') {
    return sqliteStorage.upsertInstagramComment({
      ...comment,
      status: hide ? 'HIDDEN' : (comment.replies.length > 0 ? 'REPLIED' : 'UNREPLIED')
    });
  }

  const token = sqliteStorage.getInstagramAccountToken(account.id);
  if (!token || !comment.igCommentId) {
    throw new MetaApiError('Active Meta OAuth token and Graph comment ID are required.', { statusCode: 401 });
  }

  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  try {
    await metaFetchJson<{ success?: boolean }>(
      `${graph}/${ver}/${encodeURIComponent(comment.igCommentId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hide,
          access_token: token
        })
      }
    );

    return sqliteStorage.upsertInstagramComment({
      ...comment,
      status: hide ? 'HIDDEN' : (comment.replies.length > 0 ? 'REPLIED' : 'UNREPLIED')
    });
  } catch (err) {
    return handleAccountTokenError(account, err);
  }
}

export async function deleteCommentOnMeta(commentId: string): Promise<boolean> {
  const comment = sqliteStorage.getInstagramCommentById(commentId);
  if (!comment) throw new MetaApiError('Comment not found.', { statusCode: 404 });

  const account = sqliteStorage.getInstagramAccountById(comment.accountId);
  if (!account) throw new MetaApiError('Instagram account not found.', { statusCode: 404 });

  if (account.authMode === 'MANUAL') {
    return sqliteStorage.deleteInstagramComment(comment.id);
  }

  const token = sqliteStorage.getInstagramAccountToken(account.id);
  if (!token || !comment.igCommentId) {
    throw new MetaApiError('Active Meta OAuth token and Graph comment ID are required to delete.', { statusCode: 401 });
  }

  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  try {
    await metaFetchJson<{ success?: boolean }>(
      `${graph}/${ver}/${encodeURIComponent(comment.igCommentId)}?access_token=${encodeURIComponent(token)}`,
      { method: 'DELETE' }
    );
    return sqliteStorage.deleteInstagramComment(comment.id);
  } catch (err) {
    return handleAccountTokenError(account, err);
  }
}

export async function syncConversationsFromMeta(accountId: string): Promise<Conversation[]> {
  const account = sqliteStorage.getInstagramAccountById(accountId);
  if (!account) throw new MetaApiError('Instagram account not found.', { statusCode: 404 });

  if (account.authMode === 'MANUAL') {
    sqliteStorage.upsertInstagramAccount({
      ...account,
      lastSyncedAt: new Date().toISOString(),
      syncError: undefined
    });
    return sqliteStorage.getInstagramConversations({ accountId: account.id });
  }

  const token = sqliteStorage.getInstagramAccountToken(accountId);
  if (!token || !account.igUserId) {
    throw new MetaApiError(`Account @${account.username} lacks an active Meta OAuth token.`, { statusCode: 401 });
  }

  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  try {
    const fields = 'id,updated_time,participants,messages{id,message,from,to,created_time,attachments}';
    const res = await metaFetchJson<{ data?: any[] }>(
      `${graph}/${ver}/${encodeURIComponent(account.igUserId)}/conversations?platform=instagram&fields=${encodeURIComponent(fields)}&limit=20&access_token=${encodeURIComponent(token)}`
    );

    const synced: Conversation[] = [];
    for (const thread of res.data || []) {
      const participants: any[] = thread?.participants?.data || [];
      const customer = participants.find(
        p => String(p.id) !== String(account.igUserId) && String(p.username || '').toLowerCase() !== account.username.toLowerCase()
      ) || participants[0] || {};

      const rawMsgs: any[] = thread?.messages?.data || [];
      const mappedMsgs: DirectMessage[] = rawMsgs
        .map((m: any) => {
          const fromBusiness =
            String(m?.from?.id || '') === String(account.igUserId) ||
            String(m?.from?.username || '').toLowerCase() === account.username.toLowerCase();
          const atts = Array.isArray(m?.attachments?.data)
            ? m.attachments.data
                .map((a: any) => ({
                  type: (a?.video_data ? 'video' : a?.image_data ? 'image' : 'file') as 'image' | 'video' | 'file',
                  url: String(a?.image_data?.url || a?.video_data?.url || a?.file_url || '')
                }))
                .filter((a: any) => a.url)
            : undefined;
          return {
            id: `msg_meta_${m.id}`,
            igMessageId: String(m.id),
            sender: (fromBusiness ? 'BUSINESS' : 'CUSTOMER') as 'BUSINESS' | 'CUSTOMER',
            text: String(m.message || ''),
            attachments: atts && atts.length > 0 ? atts : undefined,
            status: 'SENT' as const,
            timestamp: String(m.created_time || new Date().toISOString()),
            read: fromBusiness
          };
        })
        .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

      const latestMsg = mappedMsgs[mappedMsgs.length - 1];
      const latestCustomerMsg = [...mappedMsgs].reverse().find(m => m.sender === 'CUSTOMER');
      const convId = `conv_meta_${account.id}_${thread.id}`;

      const existing = sqliteStorage.getInstagramConversationById(convId);
      const saved = sqliteStorage.upsertInstagramConversation({
        id: convId,
        ownerUid: account.ownerUid || '',
        accountId: account.id,
        igThreadId: String(thread.id),
        recipientIgId: customer?.id ? String(customer.id) : existing?.recipientIgId,
        customerUsername: String(customer?.username || existing?.customerUsername || `ig_user_${thread.id}`),
        customerDisplayName: customer?.name ? String(customer.name) : existing?.customerDisplayName,
        customerAvatar: existing?.customerAvatar || '',
        lastMessage: latestMsg ? (latestMsg.text || '[Attachment]') : (existing?.lastMessage || ''),
        lastMessageAt: latestMsg?.timestamp || String(thread.updated_time || new Date().toISOString()),
        lastCustomerMessageAt: latestCustomerMsg?.timestamp || existing?.lastCustomerMessageAt,
        unreadCount: existing?.unreadCount ?? mappedMsgs.filter(m => m.sender === 'CUSTOMER' && !m.read).length,
        isImportant: existing?.isImportant ?? false,
        isArchived: existing?.isArchived ?? false,
        messages: mappedMsgs
      });
      synced.push(saved);
    }

    sqliteStorage.upsertInstagramAccount({
      ...account,
      lastSyncedAt: new Date().toISOString(),
      syncError: undefined
    });

    return synced;
  } catch (err) {
    return handleAccountTokenError(account, err);
  }
}

export async function sendDirectMessageOnMeta(
  conversationId: string,
  text: string,
  attachment?: { type: 'image' | 'video' | 'file'; url: string },
  publicBaseUrl?: string
): Promise<DirectMessage> {
  const conv = sqliteStorage.getInstagramConversationById(conversationId);
  if (!conv) throw new MetaApiError('Conversation not found.', { statusCode: 404 });

  const account = sqliteStorage.getInstagramAccountById(conv.accountId);
  if (!account) throw new MetaApiError('Instagram account not found.', { statusCode: 404 });

  if (account.authMode === 'MANUAL') {
    const sentMsg: DirectMessage = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      sender: 'BUSINESS',
      text,
      attachments: attachment ? [attachment] : undefined,
      status: 'SENT',
      timestamp: new Date().toISOString(),
      read: true
    };
    sqliteStorage.insertInstagramMessage(conv.id, sentMsg, {
      updateConversation: true,
      isCustomerIncoming: false
    });
    return sentMsg;
  }

  const token = sqliteStorage.getInstagramAccountToken(account.id);
  const recipientId = conv.recipientIgId;
  if (!token || !account.igUserId || !recipientId) {
    const failMsg: DirectMessage = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      sender: 'BUSINESS',
      text,
      attachments: attachment ? [attachment] : undefined,
      status: 'FAILED',
      errorMessage: 'Active Meta OAuth token and recipient Instagram ID are required to send Direct Messages.',
      timestamp: new Date().toISOString(),
      read: true
    };
    sqliteStorage.insertInstagramMessage(conv.id, failMsg, { updateConversation: false });
    throw new MetaApiError(failMsg.errorMessage!, { statusCode: 401 });
  }

  // Enforce Meta 24-hour standard customer messaging window if customer timestamp known
  if (conv.lastCustomerMessageAt) {
    const elapsedMs = Date.now() - new Date(conv.lastCustomerMessageAt).getTime();
    if (elapsedMs > 24 * 3600 * 1000) {
      const failMsg: DirectMessage = {
        id: `msg_${crypto.randomBytes(6).toString('hex')}`,
        sender: 'BUSINESS',
        text,
        attachments: attachment ? [attachment] : undefined,
        status: 'FAILED',
        errorMessage: 'Meta 24-hour standard messaging window has expired since the customer’s last message.',
        timestamp: new Date().toISOString(),
        read: true
      };
      sqliteStorage.insertInstagramMessage(conv.id, failMsg, { updateConversation: false });
      throw new MetaApiError(failMsg.errorMessage!, { statusCode: 400 });
    }
  }

  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  const payload: any = {
    recipient: { id: recipientId },
    messaging_type: 'RESPONSE',
    access_token: token
  };

  if (attachment?.url) {
    const resolvedUrl = buildPublicMediaUrl(attachment.url, publicBaseUrl);
    payload.message = {
      attachment: {
        type: attachment.type === 'video' ? 'video' : attachment.type === 'image' ? 'image' : 'file',
        payload: { url: resolvedUrl }
      }
    };
  } else {
    payload.message = { text };
  }

  try {
    const res = await metaFetchJson<{ message_id?: string; id?: string }>(
      `${graph}/${ver}/${encodeURIComponent(account.igUserId)}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }
    );

    const deliveredId = res.message_id || res.id;
    if (!deliveredId) {
      throw new MetaApiError('Meta Graph API did not return a message ID.', { statusCode: 502 });
    }

    // If both attachment and text were provided, send text follow-up as separate DM
    if (attachment?.url && text.trim()) {
      await metaFetchJson(
        `${graph}/${ver}/${encodeURIComponent(account.igUserId)}/messages`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: { id: recipientId },
            messaging_type: 'RESPONSE',
            message: { text: text.trim() },
            access_token: token
          })
        }
      );
    }

    const sentMsg: DirectMessage = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      igMessageId: String(deliveredId),
      sender: 'BUSINESS',
      text,
      attachments: attachment ? [attachment] : undefined,
      status: 'SENT',
      timestamp: new Date().toISOString(),
      read: true
    };
    sqliteStorage.insertInstagramMessage(conv.id, sentMsg, {
      updateConversation: true,
      isCustomerIncoming: false
    });
    return sentMsg;
  } catch (err: any) {
    const failMsg: DirectMessage = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      sender: 'BUSINESS',
      text,
      attachments: attachment ? [attachment] : undefined,
      status: 'FAILED',
      errorMessage: err?.message || 'Failed to deliver Instagram DM.',
      timestamp: new Date().toISOString(),
      read: true
    };
    sqliteStorage.insertInstagramMessage(conv.id, failMsg, { updateConversation: false });
    if (err instanceof MetaApiError && (err.statusCode === 401 || err.metaCode === 190)) {
      sqliteStorage.upsertInstagramAccount({
        ...account,
        status: 'EXPIRED',
        syncError: err.message
      });
    }
    throw err;
  }
}

export async function syncInsightsFromMeta(accountId: string): Promise<InsightsSnapshotPoint> {
  const account = sqliteStorage.getInstagramAccountById(accountId);
  if (!account) throw new MetaApiError('Instagram account not found.', { statusCode: 404 });

  if (account.authMode === 'MANUAL') {
    const today = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const snapshot = sqliteStorage.upsertInsightsSnapshot({
      ownerUid: account.ownerUid || '',
      accountId: account.id,
      date: today,
      followersCount: account.followersCount ?? null,
      reach: account.reach28d ?? null,
      impressions: account.impressions28d ?? null,
      profileViews: null,
      accountsEngaged: null,
      interactions: account.interactions28d ?? null
    });
    sqliteStorage.upsertInstagramAccount({
      ...account,
      lastSyncedAt: nowIso,
      syncError: undefined
    });
    return snapshot;
  }

  const token = sqliteStorage.getInstagramAccountToken(accountId);
  if (!token || !account.igUserId) {
    throw new MetaApiError(`Account @${account.username} lacks an active Meta OAuth token.`, { statusCode: 401 });
  }

  const cfg = getMetaRuntimeConfig();
  const graph = getGraphBaseUrl();
  const ver = encodeURIComponent(cfg.graphApiVersion);

  try {
    const profile = await metaFetchJson<any>(
      `${graph}/${ver}/${encodeURIComponent(account.igUserId)}?fields=id,followers_count,follows_count,media_count&access_token=${encodeURIComponent(token)}`
    );

    const metricValues: Record<string, number | null> = {
      reach: null,
      impressions: null,
      profile_views: null,
      accounts_engaged: null,
      total_interactions: null
    };

    try {
      const insightsRes = await metaFetchJson<{ data?: any[] }>(
        `${graph}/${ver}/${encodeURIComponent(account.igUserId)}/insights?metric=reach,impressions,profile_views,accounts_engaged,total_interactions&period=day&access_token=${encodeURIComponent(token)}`
      );
      for (const item of insightsRes.data || []) {
        const name = String(item?.name || '');
        if (!(name in metricValues)) continue;
        const val =
          typeof item?.total_value?.value === 'number'
            ? item.total_value.value
            : Array.isArray(item?.values) && item.values.length > 0 && typeof item.values[item.values.length - 1]?.value === 'number'
              ? item.values[item.values.length - 1].value
              : null;
        metricValues[name] = val;
      }
    } catch {
      // Insights permission may be absent for personal/unapproved scopes; keep null (Unavailable), never fabricate 0
    }

    const today = new Date().toISOString().slice(0, 10);
    const followersCount = typeof profile.followers_count === 'number' ? profile.followers_count : null;
    const mediaCount = typeof profile.media_count === 'number' ? profile.media_count : account.mediaCount;

    const snapshot = sqliteStorage.upsertInsightsSnapshot({
      ownerUid: account.ownerUid || '',
      accountId: account.id,
      date: today,
      followersCount,
      reach: metricValues.reach,
      impressions: metricValues.impressions,
      profileViews: metricValues.profile_views,
      accountsEngaged: metricValues.accounts_engaged,
      interactions: metricValues.total_interactions,
      raw: { profile, metricValues }
    });

    sqliteStorage.upsertInstagramAccount({
      ...account,
      followersCount,
      followingCount: typeof profile.follows_count === 'number' ? profile.follows_count : account.followingCount,
      mediaCount,
      reach28d: metricValues.reach,
      impressions28d: metricValues.impressions,
      interactions28d: metricValues.total_interactions,
      lastSyncedAt: new Date().toISOString(),
      syncError: undefined
    });

    return snapshot;
  } catch (err) {
    return handleAccountTokenError(account, err);
  }
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string
): boolean {
  if (!rawBody || !signatureHeader || !appSecret) return false;
  if (!signatureHeader.startsWith('sha256=')) return false;
  const receivedHex = signatureHeader.slice('sha256='.length).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(receivedHex)) return false;
  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');
  return timingSafeEqualStr(receivedHex, expectedHex);
}

export function processMetaWebhookPayload(payload: any): {
  processedEvents: number;
  skippedDuplicates: number;
} {
  if (!payload || typeof payload !== 'object') {
    return { processedEvents: 0, skippedDuplicates: 0 };
  }

  let processedEvents = 0;
  let skippedDuplicates = 0;
  const allAccounts = sqliteStorage.getAllInstagramAccounts();

  const entries: any[] = Array.isArray(payload.entry) ? payload.entry : [];
  for (const entry of entries) {
    const entryIgId = String(entry?.id || '');
    const account = allAccounts.find(a => a.igUserId === entryIgId || a.pageId === entryIgId);
    if (!account) continue;

    // 1. Field changes (comments, mentions)
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const val = change?.value || {};
      const dedupKey = sha256Hex(
        `wh_chg:${entryIgId}:${change?.field}:${val?.id || val?.comment_id || val?.media_id || ''}:${entry?.time || ''}:${JSON.stringify(val)}`
      );
      if (!sqliteStorage.recordWebhookEventIfNew(dedupKey)) {
        skippedDuplicates++;
        continue;
      }

      if (change?.field === 'comments') {
        const igCommentId = String(val.id || val.comment_id || '');
        const igMediaId = String(val?.media?.id || val.media_id || '');
        const fromUsername = String(val?.from?.username || 'instagram_user');
        const text = String(val.text || '');
        if (!text && !igCommentId) continue;

        const comment: Comment = {
          id: igCommentId ? `cmt_meta_${igCommentId}` : `cmt_${crypto.randomBytes(6).toString('hex')}`,
          ownerUid: account.ownerUid || '',
          accountId: account.id,
          postId: igMediaId,
          igCommentId: igCommentId || undefined,
          igMediaId: igMediaId || undefined,
          postThumbnail: '',
          fromUsername,
          text,
          timestamp: new Date().toISOString(),
          status: 'UNREPLIED',
          replies: []
        };
        sqliteStorage.upsertInstagramComment(comment);

        if (account.ownerUid) {
          sqliteStorage.insertNotification({
            id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
            recipientUid: account.ownerUid,
            accountId: account.id,
            type: 'NEW_COMMENT',
            title: `New comment on @${account.username}`,
            message: `@${fromUsername}: "${text.slice(0, 120)}"`,
            relatedId: comment.id,
            link: '/app/comments',
            read: false,
            createdAt: new Date().toISOString()
          });
        }
        processedEvents++;
      } else if (change?.field === 'mentions') {
        if (account.ownerUid) {
          sqliteStorage.insertNotification({
            id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
            recipientUid: account.ownerUid,
            accountId: account.id,
            type: 'MENTION',
            title: `New mention of @${account.username}`,
            message: `Your account @${account.username} was mentioned in media ${val?.media_id || ''}.`.trim(),
            relatedId: val?.comment_id || val?.media_id,
            link: '/app/comments',
            read: false,
            createdAt: new Date().toISOString()
          });
        }
        processedEvents++;
      }
    }

    // 2. Direct messaging events
    for (const msgEvent of Array.isArray(entry?.messaging) ? entry.messaging : []) {
      const mid = String(msgEvent?.message?.mid || '');
      const senderId = String(msgEvent?.sender?.id || '');
      const recipientId = String(msgEvent?.recipient?.id || '');
      const tsMs = Number(msgEvent?.timestamp || Date.now());
      const msgText = String(msgEvent?.message?.text || '');
      const dedupKey = sha256Hex(`wh_dm:${entryIgId}:${mid || `${senderId}:${tsMs}:${msgText}`}`);
      if (!sqliteStorage.recordWebhookEventIfNew(dedupKey)) {
        skippedDuplicates++;
        continue;
      }

      if (!msgEvent?.message) continue;
      if (msgEvent?.message?.is_echo) continue; // Ignore echoes of our own outgoing replies

      const customerIgId = senderId !== account.igUserId ? senderId : recipientId;
      if (!customerIgId) continue;

      const msgTimestamp = new Date(tsMs).toISOString();
      const atts = Array.isArray(msgEvent?.message?.attachments)
        ? msgEvent.message.attachments
            .map((a: any) => {
              const rawUrl = String(a?.payload?.url || '').trim();
              const urlCheck = rawUrl ? validateSafeHttpUrl(rawUrl, { allowHttp: true }) : { valid: false };
              return {
                type: (a?.type === 'video' ? 'video' : a?.type === 'image' ? 'image' : 'file') as 'image' | 'video' | 'file',
                url: urlCheck.valid && urlCheck.normalized ? urlCheck.normalized : ''
              };
            })
            .filter((a: any) => a.url)
        : undefined;

      let conv = sqliteStorage.findInstagramConversation(account.id, customerIgId);
      if (!conv) {
        conv = sqliteStorage.upsertInstagramConversation({
          id: `conv_meta_${account.id}_${customerIgId}`,
          ownerUid: account.ownerUid || '',
          accountId: account.id,
          recipientIgId: customerIgId,
          customerUsername: String(msgEvent?.sender?.username || `ig_user_${customerIgId}`),
          customerDisplayName: msgEvent?.sender?.name ? String(msgEvent.sender.name) : undefined,
          customerAvatar: '',
          lastMessage: msgText || '[Attachment]',
          lastMessageAt: msgTimestamp,
          lastCustomerMessageAt: msgTimestamp,
          unreadCount: 0,
          isImportant: false,
          isArchived: false
        });
      }

      sqliteStorage.insertInstagramMessage(
        conv.id,
        {
          id: mid ? `msg_meta_${mid}` : `msg_${crypto.randomBytes(6).toString('hex')}`,
          igMessageId: mid || undefined,
          sender: 'CUSTOMER',
          text: msgText,
          attachments: atts && atts.length > 0 ? atts : undefined,
          status: 'SENT',
          timestamp: msgTimestamp,
          read: false
        },
        { updateConversation: true, isCustomerIncoming: true }
      );

      if (account.ownerUid) {
        sqliteStorage.insertNotification({
          id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
          recipientUid: account.ownerUid,
          accountId: account.id,
          type: 'NEW_MESSAGE',
          title: `New DM on @${account.username}`,
          message: msgText ? msgText.slice(0, 120) : 'Sent an attachment',
          relatedId: conv.id,
          link: '/app/inbox',
          read: false,
          createdAt: msgTimestamp
        });
      }
      processedEvents++;
    }
  }

  return { processedEvents, skippedDuplicates };
}
