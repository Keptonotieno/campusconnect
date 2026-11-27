# CampusConnect System Audit & Engineering Walkthrough

## 1. Architecture Summary

CampusConnect runs on a full-stack Node.js/Express + TypeScript backend (`/server.ts`) backed by SQLite (`/server/sqlite.ts`) and a React + Vite frontend (`/src/*`), preserving the existing visual system (`#1D64EC`, `#C28B38`, `#F8FAFC`), navigation, student `$6.00` feature submissions, and administrative workflows.

Key subsystems audited and hardened:
- **Meta / Instagram Graph API Service (`/server/metaService.ts`)**: Implements Meta OAuth 2.0 (`buildMetaOAuthUrl`, `exchangeOAuthCodeForLongLivedToken`, `fetchInstagramBusinessAccounts`), Graph health checks & token expiry detection (`checkAndRefreshAccountHealth`), container/carousel/reel/story publishing (`publishPostToMetaGraph`), comment sync/reply/hide/delete, DM thread sync & outbound messages (enforcing Meta's 24-hour customer window and recording `FAILED` deliveries honestly), real Graph insights sync (`null` vs `0` preservation), and HMAC-SHA256 webhook signature verification + replay deduplication.
- **Background Scheduler (`/server/scheduler.ts`)**: Runs a 15-second background tick with atomic SQLite row locking (`claimDueScheduledPosts`), duplicate publishing prevention, exponential backoff retries (up to 3x: `60s`, `300s`, `900s`) for transient Graph failures, permanent `FAILED` handling, notification generation, and tamper-evident audit logging.
- **Frontend Workspace (`/src/context/AppContext.tsx`, `/src/pages/app/*`) & Admin Portal (`/src/pages/admin/AdminPortalPage.tsx`)**: All fake `localStorage` mocks, synthetic metrics, and simulated OAuth shortcuts were replaced with authenticated SQLite-backed API integrations, server-verified publishing queues, file uploads, notification read state, persisted alert preferences, password-confirmed account deletion, and a dedicated Meta / Instagram Graph API integration card.

---

## 2. Security Summary

- **OAuth State & CSRF Protection**:
  - `GET /api/instagram/oauth/url` generates single-use 24-byte random state tokens hashed with SHA-256 in `oauth_states` (10-minute TTL) and consumed atomically on callback.
  - All state-changing `/api/*` requests enforce Origin/Referer host validation (`403 CsrfBlocked`), exempting only signed external webhook receivers.
- **Token & Credential Confidentiality**:
  - Instagram OAuth access tokens are stored exclusively on the backend encrypted with AES-256-GCM (`ig_access_token_enc` + integration keys) and stripped from all account/API serialization and SQLite `raw_json`.
  - Secrets (`META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, Stripe secret keys, Resend/SMTP secrets) never reach client bundles.
- **Multi-Tenant Authorization & Private File Access**:
  - Every `/api/instagram/*` account, post, comment, conversation, insight, notification, and uploaded media asset checks `account.ownerUid === req.user.id` (or `req.admin`) on the server, returning HTTP `403` on cross-tenant access attempts.
  - Uploaded media is checked against MIME + binary magic-byte signatures (JPEG `FFD8FF`, PNG `89504E47`, WebP `RIFF...WEBP`, MP4 `ftyp`), script/polyglot markers, and size bounds (`8 MB` images / `35 MB` videos), written with `0o600` permissions, and accessed only by authorized owners or short-lived HMAC-signed URLs for Meta fetch.
- **Webhook Cryptographic Verification & Replay Guard**:
  - `POST /api/webhooks/meta` verifies `X-Hub-Signature-256` against the raw request buffer using constant-time comparison and records event hashes in `webhook_events_seen` (48-hour retention) to drop duplicate replays idempotently.
- **Account & Session Hardening**:
  - Passwords use scrypt with per-account salt and constant-time comparison; admin login enforces MFA verification; account deletion (`DELETE /api/users/account`) requires verifying the user's current password before cascading cleanup across all workspace tables.

---

## 3. PoC Verification

All checks below were executed cleanly against an isolated temporary data directory (`CAMPUSCONNECT_DATA_DIR`) and in-process mock Meta OAuth/Graph HTTP server without modifying `/app/applet/data/campusconnect.db`, followed by production bundle build and live dev endpoint verification.

### A. TypeScript Typecheck & Build Verification
```text
$ npm run lint (tsc --noEmit)
Linting completed successfully

$ npm run build (vite build)
vite v8.3.4 building client environment for production...
1723 modules transformed.
built in 1.26s
```

### B. Automated End-to-End Test Suite (`/tests/platform.test.ts`)
```text
$ npx tsx --test tests/platform.test.ts
# Subtest: CampusConnect End-to-End Platform Audit Suite
    ok 1 - 1. Auth, RBAC, CSRF Guard & Registration
    ok 2 - 2. Meta OAuth Initiation, State CSRF, Token Encryption & Lifecycle
    ok 3 - 3. Media Upload Validation, Magic-Byte Security & Private Access Control
    ok 4 - 4. Content Publishing, Background Scheduler, Concurrency Lock & Retries
    ok 5 - 5. Comments Sync, Reply, Hide/Unhide & Delete
    ok 6 - 6. Unified DM Inbox, Sending Replies & Meta 24h Window Enforcement
    ok 7 - 7. Meta Webhooks: Challenge Verification, HMAC Signature & Replay Dedup
    ok 8 - 8. Insights (null vs 0 Distinction), Preferences Persistence & Account Deletion
ok 1 - CampusConnect End-to-End Platform Audit Suite
# tests 9
# pass 9
# fail 0
```

### C. Live Server Runtime Check (Non-Destructive)
```text
$ curl -sS http://127.0.0.1:3000/api/instagram/oauth/config
{"configured":false,"appId":"","hasAppSecret":false,"hasWebhookVerifyToken":false,"graphApiVersion":"v21.0","requiredScopes":["instagram_basic","instagram_content_publish","instagram_manage_comments","instagram_manage_insights","instagram_manage_messages","pages_show_list","pages_read_engagement","business_management"],"callbackUrl":"https://ais-dev-pfkjuzd7ewhvr2zxxfw3p2-418217586863.europe-west3.run.app/api/instagram/oauth/callback","webhookUrl":"https://ais-dev-pfkjuzd7ewhvr2zxxfw3p2-418217586863.europe-west3.run.app/api/webhooks/meta"}

$ curl -sS -o /dev/null -w "unauth_accounts_http:%{http_code}\n" http://127.0.0.1:3000/api/instagram/accounts
unauth_accounts_http:401
```

### D. Hosting Environment Variables Required Before Go-Live
To transition Meta/Instagram, Stripe, and Transactional Email integrations from unconfigured state to live production operation on your hosting provider:
1. `APP_URL`: Public HTTPS origin (e.g., `https://ais-pre-pfkjuzd7ewhvr2zxxfw3p2-418217586863.europe-west3.run.app` or your custom domain)
2. `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `META_GRAPH_API_VERSION="v21.0"` (with Meta App Review approvals for the 8 scopes listed above)
3. `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
4. `RESEND_API_KEY` (and verified sending domain) or SMTP credentials (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`)
5. `ADMIN_EMAIL` / `ADMIN_PASSWORD` (already verified synchronized into SQLite `admins`)
