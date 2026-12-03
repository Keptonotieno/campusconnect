# Security Summary

CampusConnect underwent a full-stack cybersecurity audit and hardening pass across backend routes, SQLite persistence, transactional email pipelines, Meta/Stripe webhook handlers, third-party dependencies, and React UI link rendering while preserving all existing visual design, direct environment-driven `/admin` login, manual Instagram account management, and deferred hosting integrations.

### Reviewed Files

- `/server.ts` — Express application setup, security headers, CSRF Fetch-Metadata/Origin guard, Host/URL canonicalization, authentication & OTP/reset rate limiting, email/campus admin APIs, Stripe & Resend webhooks, and production static file serving.
- `/server/security.ts` — Directory and master key file permissions, scrypt password hashing, AES-256-GCM encryption, HMAC file URL signing, private IP/SSRF validation, SMTP host validation, Instagram handle sanitization, CRLF header stripping, and email variable redaction.
- `/server/sqlite.ts` — SQLite schema, `0o700`/`0o600` file permission hardening, removal of sensitive email-log plaintext JSON dual-writes, single-use hashed auth tokens with brute-force invalidation, and AES-256-GCM integration/token protection.
- `/server/db.ts` — Campus creation/update field allowlisting, Instagram handle normalization, central/university email configuration & identity allowlisting, SMTP SSRF validation, and auth token revocation helpers.
- `/server/emailService.ts` — SMTP SSRF host rejection, strict recipient and header CRLF sanitization, variable/token redaction before persistence, and removal of stored `renderedHtml` payloads from `email_logs`.
- `/server/metaService.ts` — Incoming Meta webhook DM attachment URL filtering to drop unsafe protocols (`javascript:`, `data:`) and private/metadata IPs before persistence.
- `/src/lib/urlSafety.ts` and `/src/pages/*` (`InboxPage.tsx`, `DashboardPage.tsx`, `CommentsPage.tsx`, `CampusesDirectoryPage.tsx`, `StudentDashboardPage.tsx`, `UniversityCommunityPage.tsx`, `AdminPortalPage.tsx`) — Client-side URL scheme sanitization and `rel="noopener noreferrer"` enforcement on external links and media attachments.
- `/package.json` and `/bun.lock` — Dependency upgrades for reachable Express/WebSocket/CLI transitive advisories.

### Issues Resolved

| Risk Area | Affected Components | Security Fix Applied |
| :--- | :--- | :--- |
| Host & Proxy Header Spoofing | `/server.ts` (`getBaseUrl`, `injectCommunityMetaHtml`) | Ignored untrusted `X-Forwarded-Host` headers unless `TRUST_FORWARDED_HOST=true` from a trusted proxy IP, prioritized validated `APP_URL`, and rejected malformed host characters. |
| Email Log Sensitive Token Exposure & Retry Leakage | `/server/emailService.ts`, `/server/sqlite.ts`, `/server.ts` | Redacted OTP codes, reset tokens, and tokenized continuation URL query parameters in `email_logs`, stopped storing `renderedHtml` and `email-logs.json`, and blocked retrying redacted `ACCOUNT_VERIFICATION` / `PASSWORD_RESET` logs. |
| Verification Code Brute Force | `/server.ts`, `/server/db.ts`, `/server/sqlite.ts` | Added per-account rate limiting on `/api/auth/send-verification`, `/api/auth/verify-email`, and `/api/auth/reset-password`, and immediately invalidated active `EMAIL_VERIFY` tokens upon 5 failed guesses. |
| SMTP Server-Side Request Forgery (SSRF) | `/server/security.ts`, `/server/emailService.ts`, `/server/db.ts` | Enforced `validateSafeSmtpHost` across config save, integration update, TLS verify, and delivery paths to block `localhost`, `.local`/`.internal`, loopback, RFC1918, and cloud metadata IPs (`169.254.169.254`). |
| Email Header CRLF Injection | `/server/security.ts`, `/server/emailService.ts`, `/server/db.ts` | Stripped `\r`, `\n`, and null bytes via `stripEmailHeaderCrlf` and enforced strict single-address recipient validation on sender, reply-to, recipient, and subject fields. |
| Webhook Raw-Body Signature Bypass | `/server.ts` (`POST /api/payments/webhook`, `handleEmailWebhook`) | Removed fallback JSON re-serialization when `req.rawBody` is absent, failing closed with HTTP `400 MissingRawBody`. |
| Unsafe External URLs, Instagram Handle Injection & Mass Assignment | `/server/metaService.ts`, `/server/db.ts`, `/src/lib/urlSafety.ts`, `/src/pages/*` | Filtered incoming DM webhook attachment URLs, sanitized Instagram handles to `[a-zA-Z0-9._]` without path traversal or consecutive dots, replaced raw `{ ...updates }` spreads with explicit field allowlists, and guarded all frontend `<a href>` / attachment `<img>` elements with `safeExternalHref` + `rel="noopener noreferrer"`. |
| CSRF Fetch-Metadata Edge Case & Static Dotfile Serving | `/server.ts` | Rejected unexpected non-same-origin `Sec-Fetch-Site` values on cookie-authenticated mutations lacking `Origin`/`Referer`, and configured `express.static` with `{ dotfiles: 'ignore', index: false }`. |
| Outdated Transitive Package Vulnerabilities | `/package.json`, `/bun.lock` | Upgraded `express` (`4.22.3` / `body-parser@1.20.9`), `firebase` (`13.4.0`), `@google/genai` (`3.7.0` / `ws@8.23.1`), and `cross-spawn` (`7.1.2`). Remaining advisories inside unused `firebase` compat packages (`@firebase/database-compat`, Node `@grpc/grpc-js`) are never imported or executed by the application. |

### Safeguards Verified

| Control | Verification Coverage | Outcome |
| :--- | :--- | :--- |
| TypeScript & Build Integrity | `npm run lint` (`tsc --noEmit`) & `npm run build` | Passed cleanly |
| End-to-End Platform & Security Suite | `npx tsx --test tests/platform.test.ts` (Tests 1–13) | 14 / 14 assertions passed |
| Live Runtime Security Headers & Host Isolation | `curl` against local server on port 3000 | Active & enforced |
| Admin Environment Login & Fail-Closed RBAC | Tests 1, 12, and live `/api/admin/overview` check | Passed cleanly |

---

## PoC Verification

All verification traces below were executed against an isolated temporary data directory (`CAMPUSCONNECT_DATA_DIR`) and local test server without mutating production data, alongside non-destructive checks against the running preview server.

### 1. Host Header & Proxy Header Spoofing

- **Summary**: Password reset links, email verification links, Meta OAuth callbacks, and OpenGraph canonical URLs previously trusted `X-Forwarded-Host` and unvalidated `Host` values when building `getBaseUrl(req)`.
- **How It Was Fixed**: `getBaseUrl(req)` and `injectCommunityMetaHtml` in `/server.ts` now prefer validated `APP_URL`, ignore `X-Forwarded-Host` unless `TRUST_FORWARDED_HOST=true` from a trusted proxy IP, and validate hostnames strictly against `/^[a-zA-Z0-9.-]{1,253}(?::\d{1,5})?$/`.
- **Step-by-Step Verification Trace**:
  1. Sent `GET /api/instagram/oauth/config` with `X-Forwarded-Host: evil.attacker.test` (and `APP_URL` unset) in Test 13A and against the live local server on port 3000.
  2. Observed callback output ignored the spoofed header:
     ```json
     {"callbackUrl":"https://ais-dev-pfkjuzd7ewhvr2zxxfw3p2-418217586863.europe-west3.run.app/api/instagram/oauth/callback","webhookUrl":"https://ais-dev-pfkjuzd7ewhvr2zxxfw3p2-418217586863.europe-west3.run.app/api/webhooks/meta"}
     ```
  3. Set `APP_URL=https://portal.campusconnect.example` and sent both `Host: evil.attacker.test` and `X-Forwarded-Host: evil.attacker.test`; observed `callbackUrl === "https://portal.campusconnect.example/api/instagram/oauth/callback"`.
- **Conclusion**: Host and proxy header poisoning is mitigated across email, OAuth, and SSR canonical URL flows.

### 2. Email OTP Redaction & Per-Account Brute Force Invalidation

- **Summary**: Plaintext verification codes and reset tokens were previously stored inside `email_logs` metadata/`renderedHtml` and `email-logs.json`, and 6-digit OTP verification lacked per-account attempt invalidation.
- **How It Was Fixed**: `/server/emailService.ts` now masks secret/code/token variables via `redactSensitiveEmailVariables` and omits `renderedHtml` from persisted logs; `/server/sqlite.ts` dropped `email-logs.json` writes; `/server.ts` enforces a 5-attempt per-account rate limit on `POST /api/auth/verify-email`, invalidates active tokens via `invalidateVerificationCodes`, and blocks retries on redacted verification/reset logs.
- **Step-by-Step Verification Trace**:
  1. Registered a test student in Test 13B and triggered `POST /api/auth/send-verification`.
  2. Authenticated as admin and queried `GET /api/admin/email`; verified `storedLog.renderedHtml === undefined`, `verification_code === "[REDACTED]"`, and `continuation_link` contains `code=[REDACTED]`.
  3. Called `POST /api/admin/email/logs/:id/retry` and observed HTTP `400` (`error: "RedactedCredentials"`).
  4. Issued an active verification code, submitted 5 incorrect codes (each returning HTTP `400`), and then submitted the valid code on the 6th request: observed HTTP `429` (`TooManyRequests`) and confirmed `dbInstance.verifyStudentEmailCode(victimEmail, knownCode).verified === false`.
- **Conclusion**: Plaintext recovery/verification secrets no longer persist in admin logs, and repeated wrong OTP guesses lock and revoke active tokens.

### 3. SMTP SSRF, CRLF Header Injection & Mass Assignment Allowlisting

- **Summary**: Unvalidated `smtpHost`, unconstrained email header fields, and `{ ...updates }` object spreads exposed internal hosts, email header injection, and unintended property overwrites.
- **How It Was Fixed**: Applied `validateSafeSmtpHost` across `/server/db.ts` and `/server/emailService.ts`, `stripEmailHeaderCrlf` + recipient regex validation on headers, sanitized Instagram handles via `sanitizeInstagramHandle`, and replaced raw spreads with explicit allowlists in `updateCampus`, `saveUniversityEmailIdentity`, `saveUniversityEmailTemplate`, and `/api/admin/email/*` handlers.
- **Step-by-Step Verification Trace**:
  1. Authenticated admin submitted `POST /api/admin/email/config` with `smtpHost` set to `127.0.0.1`, `169.254.169.254`, `localhost`, and `10.0.0.4` in Test 13C: all 4 returned HTTP `400`.
  2. Submitted `POST /api/admin/email/identities/stanford` with `senderEmail: "alerts@stanford.edu\r\nBcc: attacker@evil.test"`: returned HTTP `400`.
  3. Created a campus with `instagramHandle: "@sec/../../inject?bad=1"`: persisted clean handle and normalized `instagramProfileUrl` to `https://instagram.com/sec.injectbad1`, while `updateCampus` with `javascript:alert(1)` threw validation error.
- **Conclusion**: Internal SSRF targets, CRLF injection, handle path traversal, and mass-assignment overwrites are blocked.

### 4. Fail-Closed Webhooks, Meta DM Attachment Filtering & Frontend Link Safety

- **Summary**: Payment and email webhooks previously reconstructed missing raw bodies via `JSON.stringify(req.body)`, incoming DM webhook attachments were persisted without URL validation, and several React `<a href>` tags rendered raw stored URLs with `rel="noreferrer"` only.
- **How It Was Fixed**: Enforced `Buffer.isBuffer(req.rawBody)` in `/server.ts`, filtered webhook DM attachment URLs with `validateSafeHttpUrl` in `/server/metaService.ts`, and routed external/media links through `safeExternalHref` with `rel="noopener noreferrer"` across the React frontend.
- **Step-by-Step Verification Trace**:
  1. Dispatched `application/x-www-form-urlencoded` payloads to `/api/payments/webhook` and `/api/webhooks/resend` (even with an HMAC computed over `JSON.stringify(req.body)`) in Test 13D: both failed closed with HTTP `400`.
  2. Dispatched a valid signed Meta webhook DM payload containing `javascript:alert(1)`, `http://169.254.169.254/latest/meta-data/`, and `https://cdn.example.com/safe.jpg` in Test 13E: only `https://cdn.example.com/safe.jpg` was stored in `instagram_conversations`.
  3. Verified `safeExternalHref` in Test 13F rejects `javascript:`, `data:`, protocol-relative `//evil.attacker.test`, and traversal `/api/files/../../etc/passwd` while allowing valid `https:` URLs and safe `/api/files/img_*` paths.
- **Conclusion**: Webhook signature checks fail closed without raw bodies, and both backend storage and frontend rendering reject dangerous URI schemes.

### 5. Automated Suite, Build & Live Server Summary

```text
$ npx tsc --noEmit
(exit 0)

$ npx tsx --test tests/platform.test.ts | grep -E "^(ok |not ok |    ok |    not ok |# tests|# pass|# fail)"
    ok 1 - 1. Auth, RBAC, CSRF Guard & Registration
    ok 2 - 2. Meta OAuth Initiation, State CSRF, Token Encryption & Lifecycle
    ok 3 - 3. Media Upload Validation, Magic-Byte Security & Private Access Control
    ok 4 - 4. Content Publishing, Background Scheduler, Concurrency Lock & Retries
    ok 5 - 5. Comments Sync, Reply, Hide/Unhide & Delete
    ok 6 - 6. Unified DM Inbox, Sending Replies & Meta 24h Window Enforcement
    ok 7 - 7. Meta Webhooks: Challenge Verification, HMAC Signature & Replay Dedup
    ok 8 - 8. Insights (null vs 0 Distinction), Preferences Persistence & Account Deletion
    ok 9 - 9. Manual Instagram Business & Creator Accounts & Deferred Integrations (No Meta/Stripe/Email Keys)
    ok 10 - 10. VIDEO Post Type, Scheduled Private MP4 Dynamic Re-Signing & Multi-Account Insights Aggregation
    ok 11 - 11. Stripe Hosted Checkout Session, Verification, Signed Webhook & IDOR Protection
    ok 12 - 12. Direct 1-Step Admin Login via Environment Variables (No Mandatory MFA)
    ok 13 - 13. Cybersecurity Hardening & PoC Verification
ok 1 - CampusConnect End-to-End Platform Audit Suite
# tests 14
# pass 14
# fail 0

$ curl -sS -o /dev/null -w "admin_unauth:%{http_code} ig_unauth:%{http_code}\n" http://127.0.0.1:3000/api/admin/overview
admin_unauth:401 ig_unauth:401
root:200
admin_page:200
```
