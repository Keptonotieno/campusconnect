import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// Isolate SQLite + uploads directory BEFORE importing backend modules
const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'campusconnect-audit-'));
process.env.CAMPUSCONNECT_DATA_DIR = tempDataDir;
process.env.DISABLE_AUTO_LISTEN = '1';
process.env.DISABLE_BACKGROUND_SCHEDULER = '1';
process.env.META_APP_ID = 'meta_test_app_12345';
process.env.META_APP_SECRET = 'meta_test_secret_abcdef_987654';
process.env.META_WEBHOOK_VERIFY_TOKEN = 'meta_verify_token_xyz';
process.env.META_GRAPH_API_VERSION = 'v21.0';

type MockBehavior = {
  tokenExpired: boolean;
  publishTransientFailuresRemaining: number;
  publishPermanentFail: boolean;
  insightsReturnMissingReach: boolean;
};

const mockState: MockBehavior = {
  tokenExpired: false,
  publishTransientFailuresRemaining: 0,
  publishPermanentFail: false,
  insightsReturnMissingReach: false
};

const recordedMetaCalls: Array<{ method: string; path: string; body?: any }> = [];

function startMockMetaServer(): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const chunks: Buffer[] = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let parsedBody: any = undefined;
        try {
          parsedBody = raw ? JSON.parse(raw) : undefined;
        } catch {
          parsedBody = raw;
        }

        recordedMetaCalls.push({
          method: req.method || 'GET',
          path: urlObj.pathname,
          body: parsedBody
        });

        const sendJson = (status: number, data: any) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(data));
        };

        // 1. OAuth short-lived & long-lived token exchange
        if (urlObj.pathname.endsWith('/oauth/access_token')) {
          const grantType = urlObj.searchParams.get('grant_type');
          if (grantType === 'fb_exchange_token') {
            return sendJson(200, {
              access_token: 'EAAG_LONG_LIVED_TOKEN_XYZ',
              expires_in: 5184000
            });
          }
          return sendJson(200, {
            access_token: 'EAAG_SHORT_LIVED_TOKEN_123',
            expires_in: 3600
          });
        }

        // 2. Discover Facebook Pages & linked Instagram Business account
        if (urlObj.pathname.endsWith('/me/accounts')) {
          return sendJson(200, {
            data: [
              {
                id: 'fb_page_101',
                name: 'Campus Connect Official',
                access_token: 'EAAG_PAGE_ACCESS_TOKEN_A',
                instagram_business_account: {
                  id: 'ig_biz_17841400001',
                  username: 'campus_biz_a',
                  name: 'Campus Biz A',
                  profile_picture_url: 'https://cdn.example.com/avatar-a.jpg',
                  followers_count: 1420,
                  follows_count: 210,
                  media_count: 34
                }
              }
            ]
          });
        }

        // 3. Permissions introspection
        if (urlObj.pathname.endsWith('/me/permissions')) {
          return sendJson(200, {
            data: [
              { permission: 'instagram_basic', status: 'granted' },
              { permission: 'instagram_content_publish', status: 'granted' },
              { permission: 'instagram_manage_comments', status: 'granted' },
              { permission: 'instagram_manage_insights', status: 'granted' },
              { permission: 'instagram_manage_messages', status: 'granted' }
            ]
          });
        }

        // 4. Token expiry / Graph health check
        if (urlObj.pathname.endsWith('/ig_biz_17841400001') && req.method === 'GET') {
          if (mockState.tokenExpired) {
            return sendJson(401, {
              error: {
                message: 'Error validating access token: Session has expired.',
                type: 'OAuthException',
                code: 190
              }
            });
          }
          return sendJson(200, {
            id: 'ig_biz_17841400001',
            username: 'campus_biz_a',
            name: 'Campus Biz A',
            profile_picture_url: 'https://cdn.example.com/avatar-a.jpg',
            followers_count: 1450,
            follows_count: 215,
            media_count: 35
          });
        }

        // 5. Create Media Container
        if (urlObj.pathname.endsWith('/ig_biz_17841400001/media') && req.method === 'POST') {
          if (mockState.publishTransientFailuresRemaining > 0) {
            mockState.publishTransientFailuresRemaining--;
            return sendJson(500, {
              error: {
                message: 'Temporary Graph server issue',
                code: 2,
                is_transient: true
              }
            });
          }
          if (mockState.publishPermanentFail) {
            return sendJson(400, {
              error: {
                message: 'Media URL is not accessible or violates aspect ratio',
                code: 9004,
                is_transient: false
              }
            });
          }
          return sendJson(200, { id: 'container_9001' });
        }

        // 6. Container status polling
        if (urlObj.pathname.endsWith('/container_9001') && req.method === 'GET') {
          return sendJson(200, { status_code: 'FINISHED', status: 'Ready' });
        }

        // 7. Media publish
        if (urlObj.pathname.endsWith('/ig_biz_17841400001/media_publish') && req.method === 'POST') {
          return sendJson(200, { id: 'ig_media_777001' });
        }

        // 8. Published media permalink
        if (urlObj.pathname.endsWith('/ig_media_777001') && req.method === 'GET') {
          return sendJson(200, {
            id: 'ig_media_777001',
            permalink: 'https://www.instagram.com/p/MockRealPost777/'
          });
        }

        // 9. Sync media & comments
        if (urlObj.pathname.endsWith('/ig_biz_17841400001/media') && req.method === 'GET') {
          return sendJson(200, {
            data: [
              {
                id: 'ig_media_777001',
                caption: 'Campus Launch Day!',
                permalink: 'https://www.instagram.com/p/MockRealPost777/',
                media_url: 'https://cdn.example.com/post.jpg',
                comments: {
                  data: [
                    {
                      id: 'ig_cmt_5001',
                      text: 'When does orientation start?',
                      username: 'student_curious',
                      timestamp: new Date().toISOString(),
                      hidden: false,
                      replies: { data: [] }
                    }
                  ]
                }
              }
            ]
          });
        }

        // 10. Reply to comment
        if (urlObj.pathname.endsWith('/ig_cmt_5001/replies') && req.method === 'POST') {
          return sendJson(200, { id: 'ig_reply_8801' });
        }

        // 11. Hide / unhide or delete comment
        if (urlObj.pathname.endsWith('/ig_cmt_5001')) {
          if (req.method === 'POST' || req.method === 'DELETE') {
            return sendJson(200, { success: true });
          }
        }

        // 12. Conversations sync
        if (urlObj.pathname.endsWith('/ig_biz_17841400001/conversations') && req.method === 'GET') {
          const nowIso = new Date().toISOString();
          return sendJson(200, {
            data: [
              {
                id: 'ig_thread_2001',
                updated_time: nowIso,
                participants: {
                  data: [
                    { id: 'ig_biz_17841400001', username: 'campus_biz_a' },
                    { id: 'ig_cust_991', username: 'freshman_sam', name: 'Sam Rivera' }
                  ]
                },
                messages: {
                  data: [
                    {
                      id: 'ig_msg_1001',
                      message: 'Hi! Are admissions spots still open?',
                      from: { id: 'ig_cust_991', username: 'freshman_sam' },
                      to: { data: [{ id: 'ig_biz_17841400001', username: 'campus_biz_a' }] },
                      created_time: nowIso
                    }
                  ]
                }
              }
            ]
          });
        }

        // 13. Send DM
        if (urlObj.pathname.endsWith('/ig_biz_17841400001/messages') && req.method === 'POST') {
          return sendJson(200, {
            recipient_id: parsedBody?.recipient?.id || 'ig_cust_991',
            message_id: `ig_sent_${crypto.randomBytes(3).toString('hex')}`
          });
        }

        // 14. Insights
        if (urlObj.pathname.endsWith('/ig_biz_17841400001/insights') && req.method === 'GET') {
          const items: any[] = [
            { name: 'impressions', values: [{ value: 4200 }] },
            { name: 'profile_views', values: [{ value: 190 }] },
            { name: 'accounts_engaged', values: [{ value: 0 }] }, // genuine zero!
            { name: 'total_interactions', values: [{ value: 85 }] }
          ];
          if (!mockState.insightsReturnMissingReach) {
            items.unshift({ name: 'reach', values: [{ value: 3100 }] });
          }
          return sendJson(200, { data: items });
        }

        return sendJson(404, { error: { message: `Unhandled mock Graph path: ${urlObj.pathname}` } });
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

class CookieClient {
  private cookies = new Map<string, string>();
  constructor(private readonly baseUrl: string) {}

  private cookieHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  private captureCookies(res: Response) {
    const getSetCookie = (res.headers as any).getSetCookie;
    const rawList: string[] = typeof getSetCookie === 'function'
      ? getSetCookie.call(res.headers)
      : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')!] : []);

    for (const raw of rawList) {
      const pair = raw.split(';')[0];
      const idx = pair.indexOf('=');
      if (idx > 0) {
        const name = pair.slice(0, idx).trim();
        const val = pair.slice(idx + 1).trim();
        if (!val || raw.toLowerCase().includes('max-age=0')) {
          this.cookies.delete(name);
        } else {
          this.cookies.set(name, val);
        }
      }
    }
  }

  async request(method: string, pathAndQuery: string, body?: any, extraHeaders: Record<string, string> = {}) {
    const headers: Record<string, string> = {
      Origin: this.baseUrl,
      ...extraHeaders
    };
    const cookieStr = this.cookieHeader();
    if (cookieStr) headers.Cookie = cookieStr;

    let rawBody: string | undefined;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      rawBody = typeof body === 'string' ? body : JSON.stringify(body);
    }

    const res = await fetch(`${this.baseUrl}${pathAndQuery}`, {
      method,
      headers,
      body: rawBody,
      redirect: 'manual'
    });
    this.captureCookies(res);
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, headers: res.headers, text, json };
  }
}

// Tiny valid 1x1 transparent PNG
const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// Minimal valid MP4 header containing 'ftypisom' (>= 32 bytes)
const VALID_MP4_BUFFER = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypisom', 'ascii'),
  Buffer.from([0x00, 0x00, 0x02, 0x00]),
  Buffer.from('isomiso2mp41', 'ascii'),
  Buffer.from([0x00, 0x00, 0x00, 0x08]),
  Buffer.from('mdat', 'ascii')
]);
const VALID_MP4_DATA_URL = `data:video/mp4;base64,${VALID_MP4_BUFFER.toString('base64')}`;

test('CampusConnect End-to-End Platform Audit Suite', async t => {
  const mockMeta = await startMockMetaServer();
  process.env.META_GRAPH_BASE_URL = mockMeta.baseUrl;
  process.env.META_OAUTH_BASE_URL = mockMeta.baseUrl;

  const [{ app }, { sqliteStorage }, { processScheduledPostsTick }] = await Promise.all([
    import('../server'),
    import('../server/sqlite'),
    import('../server/scheduler')
  ]);

  const appServer = await new Promise<http.Server>(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const appAddr = appServer.address() as any;
  const appBaseUrl = `http://127.0.0.1:${appAddr.port}`;
  process.env.APP_URL = appBaseUrl;

  t.after(async () => {
    await new Promise<void>(resolve => appServer.close(() => resolve()));
    await new Promise<void>(resolve => mockMeta.server.close(() => resolve()));
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  });

  const userA = new CookieClient(appBaseUrl);
  const userB = new CookieClient(appBaseUrl);
  const anon = new CookieClient(appBaseUrl);

  let connectedAccountId = '';
  let uploadedPngUrl = '';
  let uploadedPngFileId = '';
  let createdPostId = '';
  let syncedCommentId = '';
  let syncedConvId = '';

  await t.test('1. Auth, RBAC, CSRF Guard & Registration', async () => {
    // Unauthenticated access blocked
    const unauth = await anon.request('GET', '/api/instagram/accounts');
    assert.equal(unauth.status, 401);

    // Register User A & User B
    const regA = await userA.request('POST', '/api/users/register', {
      name: 'Alice Business',
      email: 'alice@campus.edu',
      password: 'StrongPassword#2026'
    });
    assert.equal(regA.status, 201);
    assert.equal(regA.json?.success, true);

    const regB = await userB.request('POST', '/api/users/register', {
      name: 'Bob Competitor',
      email: 'bob@campus.edu',
      password: 'StrongPassword#2026'
    });
    assert.equal(regB.status, 201);
    assert.equal(regB.json?.success, true);

    // Cross-origin CSRF rejected
    const csrfRes = await userA.request(
      'PUT',
      '/api/users/preferences',
      { accountAlerts: false },
      { Origin: 'https://evil-attacker.example' }
    );
    assert.equal(csrfRes.status, 403);
  });

  await t.test('2. Meta OAuth Initiation, State CSRF, Token Encryption & Lifecycle', async () => {
    const cfgRes = await userA.request('GET', '/api/instagram/oauth/config');
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.json.configured, true);
    assert.equal(cfgRes.json.hasAppSecret, true);
    assert.equal(cfgRes.json.hasWebhookVerifyToken, true);

    // Invalid state rejected at callback
    const badCb = await anon.request('GET', '/api/instagram/oauth/callback?code=fake&state=tampered_state');
    assert.equal(badCb.status, 400);
    assert.match(badCb.text, /Invalid or expired OAuth state token/);

    // Initiate valid OAuth state
    const urlRes = await userA.request('GET', '/api/instagram/oauth/url');
    assert.equal(urlRes.status, 200);
    const parsedAuth = new URL(urlRes.json.authUrl);
    const state = parsedAuth.searchParams.get('state');
    assert.ok(state, 'OAuth URL must contain state');

    // Complete callback with valid code & state
    const cbRes = await anon.request('GET', `/api/instagram/oauth/callback?code=auth_code_ok&state=${encodeURIComponent(state!)}`);
    assert.equal(cbRes.status, 200);
    assert.match(cbRes.text, /Instagram Connected/);

    // Single-use state replay rejected
    const replayCb = await anon.request('GET', `/api/instagram/oauth/callback?code=auth_code_ok&state=${encodeURIComponent(state!)}`);
    assert.equal(replayCb.status, 400);

    // Verify account saved & access token NEVER exposed in API response or raw_json
    const listA = await userA.request('GET', '/api/instagram/accounts');
    assert.equal(listA.status, 200);
    assert.equal(listA.json.accounts.length, 1);
    const acct = listA.json.accounts[0];
    connectedAccountId = acct.id;
    assert.equal(acct.username, 'campus_biz_a');
    assert.equal(acct.status, 'CONNECTED');
    assert.equal(acct.authMode, 'META_OAUTH');
    assert.equal((acct as any).accessToken, undefined);
    assert.equal(JSON.stringify(acct).includes('EAAG_'), false);

    // Multi-tenant isolation: User B sees 0 accounts and gets 403 accessing User A's account
    const listB = await userB.request('GET', '/api/instagram/accounts');
    assert.equal(listB.json.accounts.length, 0);
    const crossHealth = await userB.request('GET', `/api/instagram/accounts/${connectedAccountId}/health`);
    assert.equal(crossHealth.status, 403);

    // Token expiry detection (Graph code 190) -> marks EXPIRED, then recovery on valid token
    mockState.tokenExpired = true;
    const expiredCheck = await userA.request('GET', `/api/instagram/accounts/${connectedAccountId}/health`);
    assert.equal(expiredCheck.status, 200);
    assert.equal(expiredCheck.json.tokenValid, false);
    assert.equal(expiredCheck.json.account.status, 'EXPIRED');

    mockState.tokenExpired = false;
    const recovered = await userA.request('POST', `/api/instagram/accounts/${connectedAccountId}/refresh`);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.json.account.status, 'CONNECTED');
  });

  await t.test('3. Media Upload Validation, Magic-Byte Security & Private Access Control', async () => {
    // Reject HTML/script payload masquerading as PNG
    const fakePng = `data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
    const badUpload = await userA.request('POST', '/api/instagram/posts/upload', { dataUrl: fakePng });
    assert.equal(badUpload.status, 400);

    // Accept valid PNG
    const goodPng = await userA.request('POST', '/api/instagram/posts/upload', { dataUrl: VALID_PNG_DATA_URL });
    assert.equal(goodPng.status, 201);
    assert.equal(goodPng.json.mediaKind, 'IMAGE');
    uploadedPngUrl = goodPng.json.url;
    uploadedPngFileId = goodPng.json.fileId;

    // Accept valid MP4
    const goodMp4 = await userA.request('POST', '/api/instagram/posts/upload', { dataUrl: VALID_MP4_DATA_URL });
    assert.equal(goodMp4.status, 201);
    assert.equal(goodMp4.json.mediaKind, 'VIDEO');
    assert.equal(goodMp4.json.mimeType, 'video/mp4');

    // Owner can fetch file, User B cannot
    const ownerFetch = await userA.request('GET', uploadedPngUrl);
    assert.equal(ownerFetch.status, 200);
    const otherFetch = await userB.request('GET', uploadedPngUrl);
    assert.equal(otherFetch.status, 403);
  });

  await t.test('4. Content Publishing, Background Scheduler, Concurrency Lock & Retries', async () => {
    // Create Draft
    const draftRes = await userA.request('POST', '/api/instagram/posts', {
      accountId: connectedAccountId,
      mediaType: 'IMAGE',
      mediaUrls: [uploadedPngUrl],
      caption: 'Draft campus spotlight',
      hashtags: '#campus #launch',
      status: 'DRAFT'
    });
    assert.equal(draftRes.status, 201);
    assert.equal(draftRes.json.post.status, 'DRAFT');
    createdPostId = draftRes.json.post.id;

    // Update Draft & Schedule in future
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const editRes = await userA.request('PUT', `/api/instagram/posts/${createdPostId}`, {
      caption: 'Scheduled campus spotlight',
      status: 'SCHEDULED',
      scheduledFor: futureIso
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.json.post.status, 'SCHEDULED');

    // User B cannot edit/publish/delete User A's post
    const crossEdit = await userB.request('PUT', `/api/instagram/posts/${createdPostId}`, { caption: 'Hijack' });
    assert.equal(crossEdit.status, 403);

    // Move scheduledFor to the past so scheduler picks it up; trigger 1 transient Meta 500 first
    sqliteStorage.upsertInstagramPost({
      ...editRes.json.post,
      scheduledFor: new Date(Date.now() - 5000).toISOString()
    });
    mockState.publishTransientFailuresRemaining = 1;

    const tick1 = await processScheduledPostsTick(appBaseUrl);
    assert.equal(tick1.claimed, 1);
    assert.equal(tick1.rescheduled, 1);
    assert.equal(tick1.published, 0);

    // Move nextRetryAt into the past and run two concurrent ticks -> atomic lock guarantees 1 publish
    const retryingPost = sqliteStorage.getInstagramPostById(createdPostId)!;
    assert.equal(retryingPost.retryCount, 1);
    assert.equal(retryingPost.status, 'SCHEDULED');
    sqliteStorage.upsertInstagramPost({
      ...retryingPost,
      nextRetryAt: new Date(Date.now() - 1000).toISOString()
    });

    const [tick2a, tick2b] = await Promise.all([
      processScheduledPostsTick(appBaseUrl),
      processScheduledPostsTick(appBaseUrl)
    ]);
    assert.equal(tick2a.published + tick2b.published, 1);

    const publishedPost = sqliteStorage.getInstagramPostById(createdPostId)!;
    assert.equal(publishedPost.status, 'PUBLISHED');
    assert.equal(publishedPost.igMediaId, 'ig_media_777001');
    assert.equal(publishedPost.igPermalink, 'https://www.instagram.com/p/MockRealPost777/');

    // Permanent publish failure is never marked PUBLISHED
    mockState.publishPermanentFail = true;
    const failPubRes = await userA.request('POST', '/api/instagram/posts', {
      accountId: connectedAccountId,
      mediaType: 'IMAGE',
      mediaUrls: [`https://cdn.example.com/bad-ratio-${uploadedPngFileId}.jpg`],
      caption: 'Should fail cleanly',
      publishNow: true
    });
    assert.equal(failPubRes.status, 400);
    assert.equal(failPubRes.json.post.status, 'FAILED');
    assert.match(failPubRes.json.post.failureReason, /Media URL is not accessible/);
    mockState.publishPermanentFail = false;
  });

  await t.test('5. Comments Sync, Reply, Hide/Unhide & Delete', async () => {
    const syncRes = await userA.request('POST', '/api/instagram/comments/sync', {
      accountId: connectedAccountId
    });
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.json.comments.length, 1);
    syncedCommentId = syncRes.json.comments[0].id;
    assert.equal(syncRes.json.comments[0].status, 'UNREPLIED');

    // Reply
    const replyRes = await userA.request('POST', `/api/instagram/comments/${syncedCommentId}/reply`, {
      text: 'Orientation starts Monday at 9 AM!'
    });
    assert.equal(replyRes.status, 200);
    assert.equal(replyRes.json.comment.status, 'REPLIED');
    assert.equal(replyRes.json.comment.replies.length, 1);

    // Hide & Unhide
    const hideRes = await userA.request('POST', `/api/instagram/comments/${syncedCommentId}/hide`, { hide: true });
    assert.equal(hideRes.status, 200);
    assert.equal(hideRes.json.comment.status, 'HIDDEN');

    const unhideRes = await userA.request('POST', `/api/instagram/comments/${syncedCommentId}/hide`, { hide: false });
    assert.equal(unhideRes.status, 200);
    assert.equal(unhideRes.json.comment.status, 'REPLIED');

    // Cross-tenant delete blocked
    const crossDel = await userB.request('DELETE', `/api/instagram/comments/${syncedCommentId}`);
    assert.equal(crossDel.status, 403);

    // Owner delete succeeds
    const delRes = await userA.request('DELETE', `/api/instagram/comments/${syncedCommentId}`);
    assert.equal(delRes.status, 200);
  });

  await t.test('6. Unified DM Inbox, Sending Replies & Meta 24h Window Enforcement', async () => {
    const syncRes = await userA.request('POST', '/api/instagram/conversations/sync', {
      accountId: connectedAccountId
    });
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.json.conversations.length, 1);
    syncedConvId = syncRes.json.conversations[0].id;

    // Send DM within 24h window -> succeeds
    const sendOk = await userA.request('POST', `/api/instagram/conversations/${syncedConvId}/messages`, {
      text: 'Yes, admissions are open until Friday!'
    });
    assert.equal(sendOk.status, 201);
    assert.equal(sendOk.json.message.status, 'SENT');

    // Force customer lastCustomerMessageAt > 24h ago -> fails honestly with 400 and logs FAILED message
    const convRecord = sqliteStorage.getInstagramConversationById(syncedConvId)!;
    const oldPreview = convRecord.lastMessage;
    sqliteStorage.upsertInstagramConversation({
      ...convRecord,
      lastCustomerMessageAt: new Date(Date.now() - 26 * 3600 * 1000).toISOString()
    });

    const sendExpired = await userA.request('POST', `/api/instagram/conversations/${syncedConvId}/messages`, {
      text: 'Late follow-up should be rejected'
    });
    assert.equal(sendExpired.status, 400);
    assert.match(sendExpired.json.message, /24-hour/);

    const convAfterFail = sqliteStorage.getInstagramConversationById(syncedConvId)!;
    assert.equal(convAfterFail.lastMessage, oldPreview); // Preview NOT overwritten by failed message
    const failedMsg = convAfterFail.messages.find(m => m.status === 'FAILED');
    assert.ok(failedMsg, 'Failed DM should be persisted with FAILED status');
  });

  await t.test('7. Meta Webhooks: Challenge Verification, HMAC Signature & Replay Dedup', async () => {
    // Challenge check
    const badVerify = await anon.request('GET', '/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345');
    assert.equal(badVerify.status, 403);

    const okVerify = await anon.request(
      'GET',
      `/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=${process.env.META_WEBHOOK_VERIFY_TOKEN}&hub.challenge=challenge_ok_99`
    );
    assert.equal(okVerify.status, 200);
    assert.equal(okVerify.text, 'challenge_ok_99');

    // Webhook POST without valid HMAC fails with 401
    const whPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: 'ig_biz_17841400001',
          time: Math.floor(Date.now() / 1000),
          changes: [
            {
              field: 'comments',
              value: {
                id: 'wh_cmt_901',
                text: 'Webhook comment incoming!',
                from: { username: 'webhook_fan' },
                media: { id: 'ig_media_777001' }
              }
            }
          ],
          messaging: [
            {
              sender: { id: 'ig_cust_991', username: 'freshman_sam' },
              recipient: { id: 'ig_biz_17841400001' },
              timestamp: Date.now(),
              message: {
                mid: 'wh_mid_901',
                text: 'Reopening 24h window via webhook!'
              }
            }
          ]
        }
      ]
    });

    const badSig = await anon.request('POST', '/api/webhooks/meta', whPayload, {
      'x-hub-signature-256': 'sha256=' + '0'.repeat(64)
    });
    assert.equal(badSig.status, 401);

    const validSig = 'sha256=' + crypto.createHmac('sha256', process.env.META_APP_SECRET!).update(whPayload).digest('hex');
    const firstDelivery = await anon.request('POST', '/api/webhooks/meta', whPayload, {
      'x-hub-signature-256': validSig
    });
    assert.equal(firstDelivery.status, 200);
    assert.equal(firstDelivery.json.processedEvents, 2);
    assert.equal(firstDelivery.json.skippedDuplicates, 0);

    // Replay identical webhook payload -> skipped cleanly
    const replayDelivery = await anon.request('POST', '/api/webhooks/meta', whPayload, {
      'x-hub-signature-256': validSig
    });
    assert.equal(replayDelivery.status, 200);
    assert.equal(replayDelivery.json.processedEvents, 0);
    assert.equal(replayDelivery.json.skippedDuplicates, 2);
  });

  await t.test('8. Insights (null vs 0 Distinction), Preferences Persistence & Account Deletion', async () => {
    // Simulate unavailable reach while accounts_engaged is genuinely 0
    mockState.insightsReturnMissingReach = true;
    const insSync = await userA.request('POST', '/api/instagram/insights/sync', {
      accountId: connectedAccountId
    });
    assert.equal(insSync.status, 200);

    const insGet = await userA.request('GET', `/api/instagram/insights?accountId=${connectedAccountId}&range=28d`);
    assert.equal(insGet.status, 200);
    assert.equal(insGet.json.summary.followersCount, 1450);
    assert.equal(insGet.json.summary.reach, null, 'Missing reach must remain null, never coerced to 0');
    assert.equal(insGet.json.summary.accountsEngaged, 0, 'Genuine zero accounts_engaged must stay 0');
    assert.equal(insGet.json.summary.impressions, 4200);

    // Notifications persisted & mark read
    const notifList = await userA.request('GET', '/api/notifications');
    assert.equal(notifList.status, 200);
    assert.ok(notifList.json.notifications.length >= 2);
    const readAll = await userA.request('POST', '/api/notifications/read-all', {});
    assert.equal(readAll.status, 200);

    // Preferences round-trip
    const prefPut = await userA.request('PUT', '/api/users/preferences', {
      accountAlerts: false,
      publishingAlerts: true
    });
    assert.equal(prefPut.status, 200);
    const prefGet = await userA.request('GET', '/api/users/preferences');
    assert.equal(prefGet.status, 200);
    assert.equal(prefGet.json.preferences.accountAlerts, false);
    assert.equal(prefGet.json.preferences.publishingAlerts, true);

    // Disconnect account blocks publishing
    const discRes = await userA.request('POST', `/api/instagram/accounts/${connectedAccountId}/disconnect`, {});
    assert.equal(discRes.status, 200);
    assert.equal(discRes.json.account.status, 'DISCONNECTED');

    // User account deletion requires valid currentPassword & cascades cleanup
    const badDel = await userA.request('DELETE', '/api/users/account', { currentPassword: 'WrongPassword!' });
    assert.equal(badDel.status, 401);

    const okDel = await userA.request('DELETE', '/api/users/account', { currentPassword: 'StrongPassword#2026' });
    assert.equal(okDel.status, 200);

    const afterDel = await userA.request('GET', '/api/users/me');
    assert.equal(afterDel.status, 401);
    assert.equal(sqliteStorage.getAllInstagramAccounts().length, 0);
  });

  await t.test('9. Manual Instagram Business & Creator Accounts & Deferred Integrations (No Meta/Stripe/Email Keys)', async () => {
    delete process.env.META_APP_ID;
    delete process.env.META_APP_SECRET;
    delete process.env.META_WEBHOOK_VERIFY_TOKEN;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PUBLISHABLE_KEY;
    delete process.env.RESEND_API_KEY;

    const oauthCfg = await userB.request('GET', '/api/instagram/oauth/config');
    assert.equal(oauthCfg.status, 200);
    assert.equal(oauthCfg.json?.configured, false);

    const payCfg = await userB.request('GET', '/api/payment-config');
    assert.equal(payCfg.status, 200);
    assert.equal(payCfg.json?.stripeConfigured, false);

    // Connect manual BUSINESS account without Meta OAuth
    const bizRes = await userB.request('POST', '/api/instagram/accounts', {
      username: 'campus_manual_biz',
      displayName: 'Campus Manual Business',
      accountType: 'BUSINESS',
      followersCount: 1500
    });
    assert.equal(bizRes.status, 200);
    assert.equal(bizRes.json?.account?.authMode, 'MANUAL');
    assert.equal(bizRes.json?.account?.accountType, 'BUSINESS');
    assert.equal(bizRes.json?.account?.status, 'CONNECTED');
    const bizId = bizRes.json.account.id as string;

    // Connect manual CREATOR account too
    const creatorRes = await userB.request('POST', '/api/instagram/accounts', {
      username: '@campus_manual_creator',
      displayName: 'Campus Creator',
      accountType: 'CREATOR'
    });
    assert.equal(creatorRes.status, 200);
    assert.equal(creatorRes.json?.account?.authMode, 'MANUAL');
    assert.equal(creatorRes.json?.account?.accountType, 'CREATOR');
    assert.equal(creatorRes.json?.account?.followersCount, null);

    // Refresh / Health check succeeds cleanly for manual accounts
    const refreshRes = await userB.request('POST', `/api/instagram/accounts/${bizId}/refresh`, {});
    assert.equal(refreshRes.status, 200);
    assert.equal(refreshRes.json?.success, true);

    // Upload media & publish post on manual account
    const upRes = await userB.request('POST', '/api/instagram/posts/upload', { dataUrl: VALID_PNG_DATA_URL });
    assert.equal(upRes.status, 201);
    const mediaUrl = upRes.json.url as string;

    const pubRes = await userB.request('POST', '/api/instagram/posts', {
      accountId: bizId,
      mediaType: 'IMAGE',
      mediaUrls: [mediaUrl],
      caption: 'Manual workspace post launch',
      hashtags: '#campusconnect',
      status: 'PUBLISHED',
      publishNow: true
    });
    assert.equal(pubRes.status, 201);
    assert.equal(pubRes.json?.post?.status, 'PUBLISHED');

    // Schedule post & run scheduler tick
    const schedRes = await userB.request('POST', '/api/instagram/posts', {
      accountId: bizId,
      mediaType: 'IMAGE',
      mediaUrls: [mediaUrl],
      caption: 'Manual scheduled post',
      status: 'SCHEDULED',
      scheduledFor: new Date(Date.now() + 60_000).toISOString()
    });
    assert.equal(schedRes.status, 201);
    const schedId = schedRes.json.post.id as string;

    sqliteStorage.upsertInstagramPost({
      ...schedRes.json.post,
      scheduledFor: new Date(Date.now() - 5000).toISOString()
    });
    await processScheduledPostsTick(appBaseUrl);
    const updatedSched = sqliteStorage.getInstagramPostById(schedId);
    assert.equal(updatedSched?.status, 'PUBLISHED');

    // Comments manual creation, sync, reply, hide, delete
    const cmtCreate = await userB.request('POST', '/api/instagram/comments', {
      accountId: bizId,
      fromUsername: 'curious_student',
      text: 'When do applications close?'
    });
    assert.equal(cmtCreate.status, 201);
    const cmtId = cmtCreate.json.comment.id as string;

    const cmtSync = await userB.request('POST', '/api/instagram/comments/sync', { accountId: bizId });
    assert.equal(cmtSync.status, 200);
    assert.ok(cmtSync.json.count >= 1);

    const cmtReply = await userB.request('POST', `/api/instagram/comments/${cmtId}/reply`, {
      text: 'Applications are open until May 15!'
    });
    assert.equal(cmtReply.status, 200);
    assert.equal(cmtReply.json.comment.status, 'REPLIED');

    const cmtHide = await userB.request('POST', `/api/instagram/comments/${cmtId}/hide`, { hide: true });
    assert.equal(cmtHide.status, 200);
    assert.equal(cmtHide.json.comment.status, 'HIDDEN');

    const cmtDel = await userB.request('DELETE', `/api/instagram/comments/${cmtId}`);
    assert.equal(cmtDel.status, 200);

    // Direct Messages manual creation, send, sync
    const convCreate = await userB.request('POST', '/api/instagram/conversations', {
      accountId: bizId,
      customerUsername: 'incoming_fresher',
      initialMessage: 'Hello! Quick question about orientation.'
    });
    assert.equal(convCreate.status, 201);
    const convId = convCreate.json.conversation.id as string;

    const dmSend = await userB.request('POST', `/api/instagram/conversations/${convId}/messages`, {
      text: 'Welcome! Orientation starts Aug 25.'
    });
    assert.equal(dmSend.status, 201);
    assert.equal(dmSend.json.message.status, 'SENT');

    const convSync = await userB.request('POST', '/api/instagram/conversations/sync', { accountId: bizId });
    assert.equal(convSync.status, 200);
    assert.ok(convSync.json.count >= 1);

    // Insights sync & fetch
    const insSync = await userB.request('POST', '/api/instagram/insights/sync', { accountId: bizId });
    assert.equal(insSync.status, 200);
    const insGet = await userB.request('GET', `/api/instagram/insights?accountId=${bizId}&range=28d`);
    assert.equal(insGet.status, 200);
    assert.equal(insGet.json.summary.followersCount, 1500);

    // Disconnect & Reconnect manual account
    const discRes = await userB.request('POST', `/api/instagram/accounts/${bizId}/disconnect`, {});
    assert.equal(discRes.status, 200);
    assert.equal(discRes.json.account.status, 'DISCONNECTED');

    const reconnRes = await userB.request('POST', `/api/instagram/accounts/${bizId}/reconnect`, {});
    assert.equal(reconnRes.status, 200);
    assert.equal(reconnRes.json.account.status, 'CONNECTED');

    // Deferred outbound email (no RESEND_API_KEY / SMTP configured) returns 200 deferred: true
    const verifRes = await userB.request('POST', '/api/auth/send-verification', {
      email: 'bob@campus.edu',
      studentName: 'Bob Competitor'
    });
    assert.equal(verifRes.status, 200);
    assert.equal(verifRes.json?.success, true);
    assert.equal(verifRes.json?.deferred, true);
  });

  await t.test('10. VIDEO Post Type, Scheduled Private MP4 Dynamic Re-Signing & Multi-Account Insights Aggregation', async () => {
    // Restore Meta config & connect a Meta OAuth account for User B
    process.env.META_APP_ID = 'meta_test_app_12345';
    process.env.META_APP_SECRET = 'meta_test_secret_abcdef_987654';
    process.env.META_WEBHOOK_VERIFY_TOKEN = 'meta_verify_token_xyz';

    const urlRes = await userB.request('GET', '/api/instagram/oauth/url');
    assert.equal(urlRes.status, 200);
    const state = new URL(urlRes.json.authUrl).searchParams.get('state')!;
    const cbRes = await anon.request('GET', `/api/instagram/oauth/callback?code=auth_vid_ok&state=${encodeURIComponent(state)}`);
    assert.equal(cbRes.status, 200);

    const acctsRes = await userB.request('GET', '/api/instagram/accounts');
    const oauthAcct = acctsRes.json.accounts.find((a: any) => a.authMode === 'META_OAUTH');
    assert.ok(oauthAcct, 'Meta OAuth account should exist for User B');

    // Upload private MP4 and create a SCHEDULED VIDEO post using the unsigned /api/files/:id reference
    const mp4Up = await userB.request('POST', '/api/instagram/posts/upload', { dataUrl: VALID_MP4_DATA_URL });
    assert.equal(mp4Up.status, 201);
    const unsignedVideoUrl = mp4Up.json.url as string;

    const schedVidRes = await userB.request('POST', '/api/instagram/posts', {
      accountId: oauthAcct.id,
      mediaType: 'VIDEO',
      mediaUrls: [unsignedVideoUrl],
      caption: 'Campus tour reel',
      status: 'SCHEDULED',
      scheduledFor: new Date(Date.now() + 60_000).toISOString()
    });
    assert.equal(schedVidRes.status, 201);
    assert.equal(schedVidRes.json.post.mediaType, 'VIDEO', 'VIDEO mediaType must be preserved');
    const videoPostId = schedVidRes.json.post.id as string;

    // Put schedule in the past and run scheduler tick
    sqliteStorage.upsertInstagramPost({
      ...schedVidRes.json.post,
      scheduledFor: new Date(Date.now() - 5000).toISOString()
    });
    const callCountBefore = recordedMetaCalls.length;
    const tickRes = await processScheduledPostsTick(appBaseUrl);
    assert.equal(tickRes.published, 1);

    const newMetaCalls = recordedMetaCalls.slice(callCountBefore);
    const mediaCreateCall = newMetaCalls.find(c => c.path.endsWith('/ig_biz_17841400001/media') && c.method === 'POST');
    assert.ok(mediaCreateCall, 'Expected Meta Graph /media call for scheduled VIDEO post');
    assert.equal(mediaCreateCall!.body?.media_type, 'REELS');
    assert.match(String(mediaCreateCall!.body?.video_url || ''), /\/api\/files\/[a-zA-Z0-9_-]+\?exp=\d+&sig=[a-f0-9]+/);

    // Verify anonymous Meta server can actually download the dynamically signed private MP4
    const signedUrlObj = new URL(mediaCreateCall!.body.video_url);
    const publicFetch = await anon.request('GET', `${signedUrlObj.pathname}${signedUrlObj.search}`);
    assert.equal(publicFetch.status, 200);

    const publishedVid = sqliteStorage.getInstagramPostById(videoPostId);
    assert.equal(publishedVid?.status, 'PUBLISHED');
    assert.equal(publishedVid?.igMediaId, 'ig_media_777001');

    // Sync Insights across multiple accounts & verify 'ALL' endpoint preserves null vs real sums
    const manualCreator = acctsRes.json.accounts.find((a: any) => a.username === 'campus_manual_creator');
    assert.ok(manualCreator);
    await userB.request('PATCH', `/api/instagram/accounts/${manualCreator.id}`, { followersCount: 500 });
    await userB.request('POST', '/api/instagram/insights/sync', { accountId: manualCreator.id });
    await userB.request('POST', '/api/instagram/insights/sync', { accountId: oauthAcct.id });

    const allIns = await userB.request('GET', '/api/instagram/insights?range=28d');
    assert.equal(allIns.status, 200);
    // campus_manual_biz (1500) + campus_manual_creator (500) + campus_biz_a (1450) = 3450
    assert.equal(allIns.json.summary.followersCount, 3450);
  });

  await t.test('11. Stripe Hosted Checkout Session, Verification, Signed Webhook & IDOR Protection', async () => {
    const userC = new CookieClient(appBaseUrl);
    const regC = await userC.request('POST', '/api/users/register', {
      name: 'Clara Student',
      email: 'clara@campus.edu',
      password: 'StrongPassword#2026'
    });
    assert.equal(regC.status, 201);

    // Discover a valid seeded campus
    const campusesRes = await userB.request('GET', '/api/campuses');
    assert.equal(campusesRes.status, 200);
    const campus = campusesRes.json.campuses[0];
    assert.ok(campus?.slug, 'Seeded campus should exist');

    // Create two student submissions belonging to User B
    const createSub = async (caption: string) => {
      const res = await userB.request('POST', '/api/submissions', {
        studentDisplayName: 'Bob Competitor',
        studentEmail: 'bob@campus.edu',
        personalInstagramHandle: 'bob_campus',
        graduationYear: '2028',
        major: 'Computer Science',
        universityId: campus.id,
        universityName: campus.universityName,
        universitySlug: campus.slug,
        caption,
        originalImagePath: VALID_PNG_DATA_URL,
        publicationConsent: true,
        rightsConfirmed: true,
        termsAgreed: true
      });
      assert.equal(res.status, 201, `Submission failed: ${JSON.stringify(res.json)}`);
      return res.json.submission.id as string;
    };

    const subId1 = await createSub('First submission for checkout');
    const subId2 = await createSub('Second submission for webhook settlement');

    // Configure Stripe environment & wrap globalThis.fetch for api.stripe.com only
    process.env.STRIPE_SECRET_KEY = 'sk_test_mock_secret_123';
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_mock_pub_123';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_mock_secret_987';

    const payCfg = await userB.request('GET', '/api/payment-config');
    assert.equal(payCfg.status, 200);
    assert.equal(payCfg.json.stripeConfigured, true);

    let mockSessionPaymentStatus: 'paid' | 'unpaid' = 'unpaid';
    let lastRequestedSuccessUrl = '';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: any, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input?.url || '';
      if (urlStr === 'https://api.stripe.com/v1/checkout/sessions' && init?.method === 'POST') {
        const bodyParams = new URLSearchParams(String(init.body || ''));
        assert.equal(bodyParams.get('line_items[0][price_data][unit_amount]'), '600');
        assert.equal(bodyParams.get('metadata[submissionId]'), subId1);
        assert.equal(bodyParams.get('metadata[studentUid]'), regB_id(userB));
        const successUrl = bodyParams.get('success_url') || '';
        lastRequestedSuccessUrl = successUrl;
        assert.ok(successUrl.startsWith(appBaseUrl), `success_url must stay on app origin: ${successUrl}`);
        return new Response(
          JSON.stringify({
            id: 'cs_test_session_101',
            url: 'https://checkout.stripe.com/c/pay/cs_test_session_101'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr === 'https://api.stripe.com/v1/checkout/sessions/cs_test_session_101' && init?.method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'cs_test_session_101',
            payment_status: mockSessionPaymentStatus,
            amount_total: 600,
            currency: 'usd',
            payment_intent: 'pi_test_settled_101',
            metadata: {
              submissionId: subId1,
              studentUid: regB_id(userB)
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    function regB_id(_client: CookieClient) {
      const sub = sqliteStorage.getSubmissionById(subId1)!;
      return sub.studentUid;
    }

    try {
      // Create Stripe Checkout Session (malicious protocol-relative returnPath ignored safely)
      const csRes = await userB.request('POST', '/api/payments/create-checkout-session', {
        submissionId: subId1,
        returnPath: '//evil.attacker.example/steal'
      });
      assert.equal(csRes.status, 200);
      assert.equal(csRes.json.sessionId, 'cs_test_session_101');
      assert.equal(csRes.json.checkoutUrl, 'https://checkout.stripe.com/c/pay/cs_test_session_101');
      assert.ok(lastRequestedSuccessUrl.startsWith(`${appBaseUrl}/submit/`));

      // Also test valid relative returnPath
      const csValidPath = await userB.request('POST', '/api/payments/create-checkout-session', {
        submissionId: subId1,
        returnPath: '/student'
      });
      assert.equal(csValidPath.status, 200);
      assert.ok(lastRequestedSuccessUrl.startsWith(`${appBaseUrl}/student`));

      // IDOR check: User C cannot verify User B's checkout session
      const idorRes = await userC.request('POST', '/api/payments/verify-session', {
        submissionId: subId1,
        sessionId: 'cs_test_session_101'
      });
      assert.equal(idorRes.status, 403);

      // Unpaid session rejected cleanly
      const unpaidRes = await userB.request('POST', '/api/payments/verify-session', {
        submissionId: subId1,
        sessionId: 'cs_test_session_101'
      });
      assert.equal(unpaidRes.status, 402);

      // Mark session paid -> verification succeeds & settles submission
      mockSessionPaymentStatus = 'paid';
      const verifyOk = await userB.request('POST', '/api/payments/verify-session', {
        submissionId: subId1,
        sessionId: 'cs_test_session_101'
      });
      assert.equal(verifyOk.status, 200);
      assert.equal(verifyOk.json.success, true);
      assert.equal(verifyOk.json.submission.paymentStatus, 'PAYMENT_CONFIRMED');
      assert.equal(verifyOk.json.submission.paymentReference, 'pi_test_settled_101');
      assert.equal(verifyOk.json.submission.paymentAmount, 6);

      // Helper to sign Stripe webhooks
      const signStripePayload = (payloadStr: string) => {
        const ts = Math.floor(Date.now() / 1000);
        const sig = crypto
          .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!)
          .update(`${ts}.${payloadStr}`)
          .digest('hex');
        return `t=${ts},v1=${sig}`;
      };

      // Invalid webhook signature rejected
      const badHook = await anon.request('POST', '/api/payments/webhook', JSON.stringify({ id: 'evt_bad' }), {
        'stripe-signature': 't=12345,v1=' + '0'.repeat(64)
      });
      assert.equal(badHook.status, 401);

      // Replay checkout.session.completed for subId1 -> deduplicated by payment_intent
      const dupPayload = JSON.stringify({
        id: 'evt_cs_dup_101',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_session_101',
            payment_intent: 'pi_test_settled_101',
            amount_total: 600,
            currency: 'usd',
            metadata: { submissionId: subId1, studentUid: regB_id(userB), universityId: 'harvard' }
          }
        }
      });
      const dupHook = await anon.request('POST', '/api/payments/webhook', dupPayload, {
        'stripe-signature': signStripePayload(dupPayload)
      });
      assert.equal(dupHook.status, 200);
      assert.equal(dupHook.json.duplicate, true);

      // Settle subId2 purely via signed checkout.session.completed webhook
      const sub2Payload = JSON.stringify({
        id: 'evt_cs_sub2_202',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_session_202',
            payment_intent: 'pi_test_settled_202',
            amount_total: 600,
            currency: 'usd',
            metadata: { submissionId: subId2, studentUid: regB_id(userB), universityId: 'harvard' }
          }
        }
      });
      const sub2Hook = await anon.request('POST', '/api/payments/webhook', sub2Payload, {
        'stripe-signature': signStripePayload(sub2Payload)
      });
      assert.equal(sub2Hook.status, 200);
      assert.equal(sub2Hook.json.duplicate, false);
      assert.equal(sub2Hook.json.status, 'CONFIRMED');

      const settledSub2 = sqliteStorage.getSubmissionById(subId2)!;
      assert.equal(settledSub2.paymentStatus, 'PAYMENT_CONFIRMED');
      assert.equal(settledSub2.paymentReference, 'pi_test_settled_202');
      assert.equal(settledSub2.paymentAmount, 6);
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.STRIPE_SECRET_KEY;
      delete process.env.STRIPE_PUBLISHABLE_KEY;
      delete process.env.STRIPE_WEBHOOK_SECRET;
    }
  });

  await t.test('12. Direct 1-Step Admin Login via Environment Variables (No Mandatory MFA)', async () => {
    const adminClient = new CookieClient(appBaseUrl);
    const prevEmail = process.env.ADMIN_EMAIL;
    const prevPass = process.env.ADMIN_PASSWORD;
    const prevMfa = process.env.ADMIN_REQUIRE_MFA;

    try {
      delete process.env.ADMIN_REQUIRE_MFA;
      process.env.ADMIN_EMAIL = 'campusconnect@gmail.com';
      // Passphrase without uppercase letters or digits
      process.env.ADMIN_PASSWORD = 'keptonotieno@gmail.com';

      const statusRes = await anon.request('GET', '/api/auth/admin-status');
      assert.equal(statusRes.status, 200);
      assert.equal(statusRes.json.bootstrapped, true);
      assert.ok(statusRes.json.adminCount >= 1);

      // Wrong password must still fail with 401
      const badLogin = await adminClient.request('POST', '/api/auth/admin-login', {
        email: 'campusconnect@gmail.com',
        password: 'wrong-password-123'
      });
      assert.equal(badLogin.status, 401);

      // Valid env-configured email + password unlocks admin session directly in 1 step
      const okLogin = await adminClient.request('POST', '/api/auth/admin-login', {
        email: 'campusconnect@gmail.com',
        password: 'keptonotieno@gmail.com'
      });
      assert.equal(okLogin.status, 200);
      assert.equal(okLogin.json.success, true);
      assert.equal(okLogin.json.mfaRequired, false);
      assert.equal(okLogin.json.admin.email, 'campusconnect@gmail.com');

      const meRes = await adminClient.request('GET', '/api/auth/admin-me');
      assert.equal(meRes.status, 200);
      assert.equal(meRes.json.authenticated, true);
      assert.equal(meRes.json.admin.email, 'campusconnect@gmail.com');

      const overviewRes = await adminClient.request('GET', '/api/admin/overview');
      assert.equal(overviewRes.status, 200);

      // Logout clears session cleanly
      const logoutRes = await adminClient.request('POST', '/api/auth/admin-logout', {});
      assert.equal(logoutRes.status, 200);
      const afterLogout = await adminClient.request('GET', '/api/auth/admin-me');
      assert.equal(afterLogout.status, 401);
    } finally {
      if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevEmail;
      if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = prevPass;
      if (prevMfa === undefined) delete process.env.ADMIN_REQUIRE_MFA;
      else process.env.ADMIN_REQUIRE_MFA = prevMfa;
    }
  });

  await t.test('13. Cybersecurity Hardening & PoC Verification', async () => {
    const { safeExternalHref } = await import('../src/lib/urlSafety');
    const { dbInstance } = await import('../server/db');
    const secAdmin = new CookieClient(appBaseUrl);
    const prevEmail = process.env.ADMIN_EMAIL;
    const prevPass = process.env.ADMIN_PASSWORD;
    const prevMfa = process.env.ADMIN_REQUIRE_MFA;
    const prevAppUrl = process.env.APP_URL;
    const prevStripeWebhook = process.env.STRIPE_WEBHOOK_SECRET;
    const prevResendWebhook = process.env.RESEND_WEBHOOK_SECRET;

    try {
      delete process.env.ADMIN_REQUIRE_MFA;
      process.env.ADMIN_EMAIL = 'campusconnect@gmail.com';
      process.env.ADMIN_PASSWORD = 'keptonotieno@gmail.com';
      const loginRes = await secAdmin.request('POST', '/api/auth/admin-login', {
        email: 'campusconnect@gmail.com',
        password: 'keptonotieno@gmail.com'
      });
      assert.equal(loginRes.status, 200);

      // A. Host header & X-Forwarded-Host spoofing blocked in getBaseUrl
      delete process.env.APP_URL;
      const spoofXfh = await anon.request('GET', '/api/instagram/oauth/config', undefined, {
        'X-Forwarded-Host': 'evil.attacker.test'
      });
      assert.equal(spoofXfh.status, 200);
      assert.ok(!String(spoofXfh.json.callbackUrl || '').includes('evil.attacker.test'));
      assert.ok(!String(spoofXfh.json.webhookUrl || '').includes('evil.attacker.test'));

      process.env.APP_URL = 'https://portal.campusconnect.example';
      const pinnedUrl = await anon.request('GET', '/api/instagram/oauth/config', undefined, {
        Host: 'evil.attacker.test',
        'X-Forwarded-Host': 'evil.attacker.test'
      });
      assert.equal(pinnedUrl.status, 200);
      assert.equal(pinnedUrl.json.callbackUrl, 'https://portal.campusconnect.example/api/instagram/oauth/callback');
      delete process.env.APP_URL;

      // B. Verification OTP redaction in email logs & retry guard + per-account brute force invalidation
      const victimEmail = `otp.victim.${Date.now()}@stanford.edu`;
      dbInstance.registerUser({
        name: 'OTP Victim',
        email: victimEmail,
        password: 'StrongPassword#2026',
        universitySlug: 'stanford'
      });

      const sendOtpRes = await anon.request('POST', '/api/auth/send-verification', {
        email: victimEmail,
        universityId: 'stanford'
      });
      assert.equal(sendOtpRes.status, 200);
      const createdLogId = sendOtpRes.json.logId;
      assert.ok(createdLogId);

      const adminEmailLogsRes = await secAdmin.request('GET', '/api/admin/email');
      assert.equal(adminEmailLogsRes.status, 200);
      const storedLog = (adminEmailLogsRes.json.logs || []).find((l: any) => l.id === createdLogId);
      assert.ok(storedLog);
      assert.equal(storedLog.renderedHtml, undefined);
      assert.equal(storedLog.metadata?.variables?.verification_code, '[REDACTED]');
      assert.ok(String(storedLog.metadata?.variables?.continuation_link || '').includes('code=[REDACTED]'));

      // Retrying a redacted ACCOUNT_VERIFICATION log must be blocked rather than emailing "[REDACTED]"
      const retryBlocked = await secAdmin.request('POST', `/api/admin/email/logs/${createdLogId}/retry`, {});
      assert.equal(retryBlocked.status, 400);
      assert.equal(retryBlocked.json.error, 'RedactedCredentials');

      // Issue known active code directly and test 5 failed guesses -> 6th locked & invalidates active code
      const knownCode = dbInstance.issueVerificationCode(victimEmail);
      dbInstance.resetRateLimit(`verif_check_acct:${victimEmail}`);
      for (let i = 0; i < 5; i++) {
        const guess = await anon.request('POST', '/api/auth/verify-email', {
          email: victimEmail,
          code: `00000${i}`
        });
        assert.equal(guess.status, 400);
      }
      const lockedGuess = await anon.request('POST', '/api/auth/verify-email', {
        email: victimEmail,
        code: knownCode
      });
      assert.equal(lockedGuess.status, 429);
      // Even bypassing rate limit, the underlying code in auth_tokens was invalidated
      const directAfterLock = dbInstance.verifyStudentEmailCode(victimEmail, knownCode);
      assert.equal(directAfterLock.verified, false);

      // C. SMTP SSRF & CRLF injection rejected
      for (const badHost of ['127.0.0.1', '169.254.169.254', 'localhost', '10.0.0.4']) {
        const ssrfRes = await secAdmin.request('POST', '/api/admin/email/config', {
          provider: 'SMTP',
          smtpHost: badHost,
          smtpPort: 587
        });
        assert.equal(ssrfRes.status, 400, `Expected SSRF block for ${badHost}`);
      }

      const crlfRes = await secAdmin.request('POST', '/api/admin/email/identities/stanford', {
        senderName: 'Stanford Admin',
        senderEmail: 'alerts@stanford.edu\r\nBcc: attacker@evil.test'
      });
      assert.equal(crlfRes.status, 400);

      // D. Fail-closed webhook rawBody check (non-JSON payload without req.rawBody rejected with 400)
      process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_rawbody_guard';
      process.env.RESEND_WEBHOOK_SECRET = 'whsec_dGVzdHJhd2JvZHk=';
      const formBody = 'id=evt_forged_1&type=checkout.session.completed';
      const ts = Math.floor(Date.now() / 1000);
      const forgedJsonBodySig = crypto
        .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
        .update(`${ts}.${JSON.stringify({ id: 'evt_forged_1', type: 'checkout.session.completed' })}`)
        .digest('hex');

      const rawStripeRes = await fetch(`${appBaseUrl}/api/payments/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Stripe-Signature': `t=${ts},v1=${forgedJsonBodySig}`
        },
        body: formBody
      });
      assert.equal(rawStripeRes.status, 400);

      const rawEmailWebhookRes = await fetch(`${appBaseUrl}/api/webhooks/resend`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'x-webhook-secret': process.env.RESEND_WEBHOOK_SECRET
        },
        body: 'type=email.delivered'
      });
      assert.equal(rawEmailWebhookRes.status, 400);

      // E. Meta DM attachment SSRF/XSS filtering + Instagram handle sanitization + campus mass assignment
      const seededAcc = sqliteStorage.upsertInstagramAccount({
        id: `acc_sec_dm_${Date.now()}`,
        ownerUid: 'admin',
        businessId: 'biz_sec_test',
        igUserId: '178414999999',
        pageId: 'fb_page_sec',
        username: 'sec_campus_ig',
        displayName: 'Sec Campus',
        profilePictureUrl: 'https://cdn.example.com/p.jpg',
        accountType: 'BUSINESS',
        followersCount: 100,
        followingCount: 10,
        mediaCount: 5,
        reach28d: null,
        impressions28d: null,
        interactions28d: null,
        status: 'CONNECTED',
        authMode: 'META_OAUTH',
        connectedAt: new Date().toISOString(),
        tokenExpiresAt: new Date(Date.now() + 86400000).toISOString(),
        permissions: ['instagram_manage_messages']
      }, 'EAAG_SEC_TEST');

      const webhookBody = JSON.stringify({
        object: 'instagram',
        entry: [{
          id: seededAcc.igUserId,
          messaging: [{
            sender: { id: 'cust_ssrf_1' },
            recipient: { id: seededAcc.igUserId },
            timestamp: Date.now(),
            message: {
              mid: `mid_ssrf_${Date.now()}`,
              text: 'Check these attachments',
              attachments: [
                { type: 'image', payload: { url: 'javascript:alert(1)' } },
                { type: 'image', payload: { url: 'http://169.254.169.254/latest/meta-data/' } },
                { type: 'image', payload: { url: 'https://cdn.example.com/safe.jpg' } }
              ]
            }
          }]
        }]
      });
      const metaSig = 'sha256=' + crypto.createHmac('sha256', process.env.META_APP_SECRET!).update(webhookBody).digest('hex');
      const whRes = await anon.request('POST', '/api/webhooks/meta', webhookBody, { 'x-hub-signature-256': metaSig });
      assert.equal(whRes.status, 200);

      const convs = sqliteStorage.getInstagramConversations({ accountId: seededAcc.id });
      const secConv = convs.find((c) => c.recipientIgId === 'cust_ssrf_1');
      assert.ok(secConv);
      const storedAtts = secConv.messages[secConv.messages.length - 1].attachments || [];
      assert.equal(storedAtts.length, 1);
      assert.equal(storedAtts[0].url, 'https://cdn.example.com/safe.jpg');

      const createdCampus = dbInstance.createCampus({
        name: 'Security Test University',
        slug: `sectest-${Date.now()}`,
        instagramHandle: '@sec/../../inject?bad=1'
      }, 'campusconnect@gmail.com');
      assert.ok(!createdCampus.instagramHandle.includes('/'));
      assert.ok(!createdCampus.instagramHandle.includes('?'));
      assert.ok(!createdCampus.instagramHandle.includes('..'));
      assert.equal(createdCampus.instagramProfileUrl, 'https://instagram.com/sec.injectbad1');
      assert.throws(() => {
        dbInstance.updateCampus(createdCampus.id, { instagramProfileUrl: 'javascript:alert(1)' }, 'campusconnect@gmail.com');
      });

      // F. Frontend URL safety utility
      assert.equal(safeExternalHref('javascript:alert(document.cookie)'), undefined);
      assert.equal(safeExternalHref('data:text/html,<script>alert(1)</script>'), undefined);
      assert.equal(safeExternalHref('//evil.attacker.test/phish'), undefined);
      assert.equal(safeExternalHref('https://instagram.com/harvard'), 'https://instagram.com/harvard');
      assert.equal(safeExternalHref('/api/files/img_12345678', { allowRelativeApiFiles: true }), '/api/files/img_12345678');
      assert.equal(safeExternalHref('/api/files/../../etc/passwd', { allowRelativeApiFiles: true }), undefined);
    } finally {
      if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevEmail;
      if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = prevPass;
      if (prevMfa === undefined) delete process.env.ADMIN_REQUIRE_MFA;
      else process.env.ADMIN_REQUIRE_MFA = prevMfa;
      if (prevAppUrl === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevAppUrl;
      if (prevStripeWebhook === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = prevStripeWebhook;
      if (prevResendWebhook === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
      else process.env.RESEND_WEBHOOK_SECRET = prevResendWebhook;
    }
  });

  await t.test('15. University route slug integrity & single-React Vite bundle verification', async () => {
    const { VERIFIED_UNIVERSITIES, findUniversityBySlug } = await import('../src/data/universities');

    // Every verified university must resolve cleanly via slug without runtime errors or empty required fields
    assert.ok(VERIFIED_UNIVERSITIES.length >= 25);
    for (const uni of VERIFIED_UNIVERSITIES) {
      assert.ok(uni.id && uni.slug && uni.name, `University missing core fields: ${JSON.stringify(uni)}`);
      assert.ok(uni.instagramHandle && uni.instagramHandle.startsWith('@'), `University missing @handle: ${uni.slug}`);
      const resolved = findUniversityBySlug(uni.slug);
      assert.ok(resolved, `Failed to resolve university slug: ${uni.slug}`);
      assert.equal(resolved.slug, uni.slug);
    }

    // Symbol-only or malformed slugs must never falsely match a random university
    assert.equal(findUniversityBySlug('---'), undefined);
    assert.equal(findUniversityBySlug('@'), undefined);
    assert.equal(findUniversityBySlug('!!!'), undefined);
    assert.equal(findUniversityBySlug('a'), undefined);

    // Vite config & built bundle must keep a single deduplicated React runtime chunk
    const viteConfigSrc = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    assert.ok(viteConfigSrc.includes("dedupe: ['react', 'react-dom'"));
    assert.ok(viteConfigSrc.includes('optimizeDeps'));

    const distAssetsDir = path.resolve(process.cwd(), 'dist', 'assets');
    if (fs.existsSync(distAssetsDir)) {
      const jsChunks = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith('.js'));
      const chunksWithReactInternals = jsChunks.filter((f) =>
        fs.readFileSync(path.join(distAssetsDir, f), 'utf8').includes('__CLIENT_INTERNALS')
      );
      assert.equal(
        chunksWithReactInternals.length,
        1,
        `Expected React internals in exactly 1 bundle chunk, found: ${chunksWithReactInternals.join(', ')}`
      );
      assert.ok(chunksWithReactInternals[0].startsWith('vendor-react-'));
    }
  });

  await t.test('16. Regression & Lifecycle Hardening Verification', async () => {
    const prevEmail = process.env.ADMIN_EMAIL;
    const prevPass = process.env.ADMIN_PASSWORD;
    const prevMfa = process.env.ADMIN_REQUIRE_MFA;
    const prevTrustXfh = process.env.TRUST_FORWARDED_HOST;
    const adminClient = new CookieClient(appBaseUrl);
    const userClient = new CookieClient(appBaseUrl);

    try {
      delete process.env.TRUST_FORWARDED_HOST;
      delete process.env.ADMIN_REQUIRE_MFA;
      process.env.ADMIN_EMAIL = 'campusconnect@gmail.com';
      process.env.ADMIN_PASSWORD = 'keptonotieno@gmail.com';

      // A. Spoofed X-Forwarded-Host cannot bypass CSRF Origin check
      const csrfBypassAttempt = await anon.request(
        'POST',
        '/api/users/login',
        { email: 'nobody@harvard.edu', password: 'Password!123' },
        {
          Origin: 'https://evil.attacker.test',
          'X-Forwarded-Host': 'evil.attacker.test'
        }
      );
      assert.equal(csrfBypassAttempt.status, 403);
      assert.equal(csrfBypassAttempt.json.error, 'CsrfBlocked');

      // B. Admin /api/admin/email/send-test handles missing JSON body gracefully without 500 crash
      const admLogin = await adminClient.request('POST', '/api/auth/admin-login', {
        email: 'campusconnect@gmail.com',
        password: 'keptonotieno@gmail.com'
      });
      assert.equal(admLogin.status, 200);

      const emptyBodyRes = await fetch(`${appBaseUrl}/api/admin/email/send-test`, {
        method: 'POST',
        headers: {
          Origin: appBaseUrl,
          Cookie: admLogin.headers.get('set-cookie')?.split(';')[0] || ''
        }
      });
      // Unconfigured email returns structured 400 (MISSING_CREDENTIALS), never 500 TypeError
      assert.notEqual(emptyBodyRes.status, 500);

      // C. Unsaved user preferences start with empty updatedAt, then populate upon explicit save + in-page password change
      const regEmail = `pwrotate.${Date.now()}@harvard.edu`;
      const regRes = await userClient.request('POST', '/api/users/register', {
        name: 'Password Rotator',
        email: regEmail,
        password: 'InitialStrong#2026',
        universitySlug: 'harvard'
      });
      assert.equal(regRes.status, 201);

      const prefBefore = await userClient.request('GET', '/api/users/preferences');
      assert.equal(prefBefore.status, 200);
      assert.equal(prefBefore.json.preferences.updatedAt, '');

      const prefSave = await userClient.request('PUT', '/api/users/preferences', {
        accountAlerts: true,
        publishingAlerts: false
      });
      assert.equal(prefSave.status, 200);
      assert.ok(prefSave.json.preferences.updatedAt);

      const chgRes = await userClient.request('POST', '/api/users/change-password', {
        currentPassword: 'InitialStrong#2026',
        newPassword: 'RotatedStrong#2027'
      });
      assert.equal(chgRes.status, 200);
      assert.equal(chgRes.json.sessionRevoked, true);

      // Old session cookie revoked
      const meAfterRotate = await userClient.request('GET', '/api/users/me');
      assert.equal(meAfterRotate.status, 401);

      // Old password rejected, new password accepted
      const oldPwLogin = await userClient.request('POST', '/api/users/login', {
        email: regEmail,
        password: 'InitialStrong#2026'
      });
      assert.equal(oldPwLogin.status, 401);

      const newPwLogin = await userClient.request('POST', '/api/users/login', {
        email: regEmail,
        password: 'RotatedStrong#2027'
      });
      assert.equal(newPwLogin.status, 200);

      // D. Failed admin submission IG publish transitions post from PUBLISHING -> FAILED cleanly
      const subRes = await userClient.request('POST', '/api/submissions', {
        universitySlug: 'harvard',
        studentDisplayName: 'Fail Cleanup Student',
        originalImagePath: VALID_PNG_DATA_URL,
        watermarkedImagePath: VALID_PNG_DATA_URL,
        caption: 'Cleanup verification post',
        publicationConsent: true,
        rightsConfirmed: true,
        termsAgreed: true
      });
      assert.equal(subRes.status, 201);
      const subId = subRes.json.submission.id;

      const approveRes = await adminClient.request('POST', `/api/admin/submissions/${subId}/review`, {
        decision: 'APPROVE'
      });
      assert.equal(approveRes.status, 200);

      // Seed an OAuth account for a unique campus handle whose Meta call fails permanently
      const failHandle = `failclean_${Date.now()}`;
      const campusCreate = await adminClient.request('POST', '/api/admin/campuses', {
        name: 'Cleanup Test College',
        slug: failHandle,
        instagramHandle: `@${failHandle}`
      });
      assert.equal(campusCreate.status, 201);

      const failSubRes = await userClient.request('POST', '/api/submissions', {
        universitySlug: failHandle,
        studentDisplayName: 'Cleanup Fail Check',
        originalImagePath: VALID_PNG_DATA_URL,
        watermarkedImagePath: VALID_PNG_DATA_URL,
        caption: 'Should transition to FAILED on Meta publish failure',
        publicationConsent: true,
        rightsConfirmed: true,
        termsAgreed: true
      });
      assert.equal(failSubRes.status, 201);
      const failSubId = failSubRes.json.submission.id;
      await adminClient.request('POST', `/api/admin/submissions/${failSubId}/review`, { decision: 'APPROVE' });

      sqliteStorage.upsertInstagramAccount({
        id: `acc_failclean_${Date.now()}`,
        ownerUid: 'admin',
        businessId: 'biz_failclean',
        igUserId: '17841400001',
        pageId: 'fb_failclean',
        username: failHandle,
        displayName: 'Fail Clean Campus',
        profilePictureUrl: 'https://cdn.example.com/a.jpg',
        accountType: 'BUSINESS',
        followersCount: 10,
        followingCount: 1,
        mediaCount: 1,
        reach28d: null,
        impressions28d: null,
        interactions28d: null,
        status: 'CONNECTED',
        authMode: 'META_OAUTH',
        connectedAt: new Date().toISOString(),
        tokenExpiresAt: new Date(Date.now() + 86400000).toISOString(),
        permissions: ['instagram_content_publish']
      }, 'EAAG_VALID_TEST_TOKEN');

      mockState.publishPermanentFail = true;
      const failPubRes = await adminClient.request('POST', `/api/admin/submissions/${failSubId}/publish-instagram`, {
        targetInstagramHandle: failHandle
      });
      assert.ok(failPubRes.status >= 400);

      const matchingPosts = sqliteStorage.getInstagramPosts({}).filter(p => p.accountUsername === failHandle);
      assert.ok(matchingPosts.length >= 1);
      assert.equal(matchingPosts.some(p => p.status === 'PUBLISHING'), false);
      assert.equal(matchingPosts[0].status, 'FAILED');
    } finally {
      mockState.publishPermanentFail = false;
      if (prevTrustXfh === undefined) delete process.env.TRUST_FORWARDED_HOST;
      else process.env.TRUST_FORWARDED_HOST = prevTrustXfh;
      if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevEmail;
      if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = prevPass;
      if (prevMfa === undefined) delete process.env.ADMIN_REQUIRE_MFA;
      else process.env.ADMIN_REQUIRE_MFA = prevMfa;
    }
  });
});


