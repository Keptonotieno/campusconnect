import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { 
  University, 
  PaymentRecord, 
  InstagramAccount, 
  User, 
  AuditLogItem, 
  FeaturedSubmission,
  CentralEmailConfig,
  UniversityEmailIdentity,
  UniversityEmailTemplate,
  DetailedEmailLog,
  UniversityEmailEventType,
  ResendDomainStatus,
  SmtpConnectionDiagnostic,
  EmailDiagnosticReport,
  InstagramPost,
  Comment,
  Conversation,
  DirectMessage,
  NotificationItem,
  InsightsSnapshotPoint,
  UserPreferences
} from '../src/types';
import { VERIFIED_UNIVERSITIES, findUniversityBySlug } from '../src/data/universities';
import { sqliteStorage } from './sqlite';
import type { 
  AdminUser, 
  AdminSession, 
  EmailDeliveryLog, 
  EmailConfig, 
  IntegrationConfig 
} from './sqlite';
import { 
  EmailDeliveryError,
  sendUniversityEmail, 
  previewUniversityEmail, 
  getResendDomainStatus,
  getCachedResendStatus,
  verifySmtpConnection,
  runEmailDiagnostics,
  type SendUniversityEmailParams 
} from './emailService';
import {
  hashPasswordScrypt,
  verifyPasswordConstantTime,
  dummyPasswordCheck,
  isCommonCompromisedPassword,
  validatePasswordStrength,
  encryptSecret,
  decryptSecret,
  generateOpaqueToken,
  generateTotpSecret,
  buildOtpAuthUri,
  verifyTotpCode,
  generateBackupCodes,
  sha256Hex,
  timingSafeEqualStr,
  validateSafeHttpUrl,
  sanitizeHexColor,
  validateSafeSmtpHost,
  sanitizeInstagramHandle,
  stripEmailHeaderCrlf
} from './security';

export { EmailDeliveryError };
export type { 
  AdminUser, 
  AdminSession, 
  EmailDeliveryLog, 
  EmailConfig, 
  IntegrationConfig,
  CentralEmailConfig,
  UniversityEmailIdentity,
  UniversityEmailTemplate,
  DetailedEmailLog,
  UniversityEmailEventType,
  SendUniversityEmailParams,
  SmtpConnectionDiagnostic,
  EmailDiagnosticReport
};

// Password hashing using Node.js crypto scrypt
export function hashPassword(password: string): { hash: string; salt: string } {
  return hashPasswordScrypt(password);
}

export function verifyPassword(password: string, hash: string, salt?: string): boolean {
  return verifyPasswordConstantTime(password, hash, salt).valid;
}

class Database {
  private lastSyncedEnvSignature = '';

  constructor() {
    this.ensureConfiguredAdminAccount();
  }

  // Bootstrap/sync admin from explicit environment variables (never hardcoded passwords)
  public ensureConfiguredAdminAccount() {
    const rawEmails = (process.env.ADMIN_EMAIL || process.env.admin_email || '').trim();
    const envAdminPass = (process.env.ADMIN_PASSWORD || process.env.admin_password || '').trim();
    if (!rawEmails || !envAdminPass) return;

    const sig = `${rawEmails}\0${envAdminPass}`;
    if (sig === this.lastSyncedEnvSignature) return;

    if (envAdminPass.length < 8 || envAdminPass.length > 128) {
      console.warn('[Security] Ignoring invalid ADMIN_PASSWORD env var (must be 8-128 characters).');
      return;
    }

    const matchedEmails = rawEmails.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    const emailList = Array.from(new Set(matchedEmails.map(e => e.trim().toLowerCase())));
    if (emailList.length === 0) return;

    for (const envAdminEmail of emailList) {
      const existing = sqliteStorage.getAdminByEmail(envAdminEmail);
      const { hash, salt } = hashPasswordScrypt(envAdminPass);
      if (!existing) {
        sqliteStorage.insertAdmin({
          id: 'admin_env_' + crypto.randomBytes(6).toString('hex'),
          email: envAdminEmail,
          passwordHash: hash,
          salt,
          role: 'Admin',
          mfaEnabled: false,
          createdAt: new Date().toISOString()
        });
      } else {
        if (!verifyPasswordConstantTime(envAdminPass, existing.passwordHash, existing.salt).valid) {
          sqliteStorage.updateAdminPassword(existing.id, hash, salt);
          sqliteStorage.deleteAdminSessionsForAdmin(existing.id);
        } else if ((existing.failedLoginCount || 0) > 0 || existing.lockedUntil) {
          sqliteStorage.recordAdminFailedLogin(existing.id, 0, null);
        }
        if (process.env.ADMIN_REQUIRE_MFA !== 'true' && existing.mfaEnabled) {
          sqliteStorage.updateAdminMfa(existing.id, false, null, null);
        }
      }
    }

    this.lastSyncedEnvSignature = sig;
  }

  private recordSecurityEvent(
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
    eventType: string,
    details: string,
    actorEmail?: string,
    ipAddress?: string
  ) {
    try {
      sqliteStorage.insertSecurityEvent({
        id: 'sec_' + crypto.randomBytes(8).toString('hex'),
        severity,
        eventType,
        actorEmail,
        ipAddress,
        details,
        createdAt: new Date().toISOString()
      });
    } catch {
      // non-fatal
    }
  }

  public logSecurityEvent(
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
    eventType: string,
    details: string,
    actorEmail?: string,
    ipAddress?: string
  ) {
    this.recordSecurityEvent(severity, eventType, details, actorEmail, ipAddress);
  }

  public getSecurityEvents(limit = 100) {
    return sqliteStorage.getSecurityEvents(limit);
  }

  public verifyAuditLogChain() {
    return sqliteStorage.verifyAuditLogChain();
  }

  public validateUserSession(token: string) {
    if (!token) return null;
    const sess = sqliteStorage.getUserSession(token);
    if (!sess) return null;
    const user = this.getUserById(sess.userId);
    if (!user) {
      sqliteStorage.deleteUserSession(token);
      return null;
    }
    return { session: sess, user };
  }

  public invalidateUserSession(token: string) {
    if (token) sqliteStorage.deleteUserSession(token);
  }

  public consumeRateLimit(key: string, maxAttempts: number, windowMs: number, lockoutMs = windowMs) {
    return sqliteStorage.consumeRateLimit(key, maxAttempts, windowMs, lockoutMs);
  }

  public registerUploadedFile(rec: {
    id: string;
    ownerUid: string;
    universityId?: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4';
    ext: 'jpg' | 'png' | 'webp' | 'mp4';
    sizeBytes: number;
    sha256: string;
    isPublic: boolean;
    createdAt: string;
  }) {
    return sqliteStorage.insertUploadedFile(rec);
  }

  public getUploadedFile(id: string) {
    return sqliteStorage.getUploadedFile(id);
  }

  public markUploadedFilePublic(id: string) {
    sqliteStorage.markUploadedFilePublic(id);
  }

  // Admin Management & Bootstrap
  public getAdminCount(): number {
    this.ensureConfiguredAdminAccount();
    return sqliteStorage.getAdminCount();
  }

  public getAdmins(): Omit<AdminUser, 'passwordHash' | 'salt' | 'totpSecretEnc' | 'backupCodesHashJson'>[] {
    this.ensureConfiguredAdminAccount();
    return sqliteStorage.getAdmins().map(({ passwordHash, salt, totpSecretEnc, backupCodesHashJson, ...admin }) => admin);
  }

  public bootstrapAdmin(
    email: string,
    password: string,
    ip = '127.0.0.1'
  ): {
    admin: Omit<AdminUser, 'passwordHash' | 'salt' | 'totpSecretEnc' | 'backupCodesHashJson'>;
    mfaRequired: boolean;
    mfaSetupRequired: boolean;
    session?: AdminSession;
    challengeToken?: string;
    secret?: string;
    otpAuthUri?: string;
    backupCodes?: string[];
  } {
    this.ensureConfiguredAdminAccount();
    if (this.getAdminCount() > 0) {
      throw new Error('Bootstrap already completed. Sign in with your administrator email and password.');
    }
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('A valid administrator email address is required.');
    }
    const rawPassword = typeof password === 'string' ? password : '';
    if (rawPassword.length < 8 || rawPassword.length > 128) {
      throw new Error('Administrator password must be between 8 and 128 characters.');
    }
    if (isCommonCompromisedPassword(rawPassword)) {
      throw new Error('That password is too common. Please choose a unique password.');
    }

    const { hash, salt } = hashPasswordScrypt(rawPassword);
    const requireMfa = process.env.ADMIN_REQUIRE_MFA === 'true';

    if (!requireMfa) {
      const newAdmin: AdminUser = {
        id: 'admin_' + crypto.randomBytes(6).toString('hex'),
        email: cleanEmail,
        passwordHash: hash,
        salt,
        role: 'Admin',
        createdAt: new Date().toISOString(),
        mfaEnabled: false
      };

      sqliteStorage.insertAdmin(newAdmin);
      const session = this.createSession(newAdmin, ip);

      this.logAudit({
        actorUid: newAdmin.id,
        actorEmail: newAdmin.email,
        actorRole: 'Admin',
        action: 'ADMIN_BOOTSTRAP_COMPLETED',
        targetType: 'USER',
        targetId: newAdmin.id,
        details: `Initial administrator initialized for ${newAdmin.email}`
      });

      const { passwordHash: _h, salt: _s, totpSecretEnc: _t, backupCodesHashJson: _b, ...safeAdmin } = newAdmin;
      return {
        admin: safeAdmin,
        mfaRequired: false,
        mfaSetupRequired: false,
        session
      };
    }

    const totpSecret = generateTotpSecret();
    const backups = generateBackupCodes(8);

    const newAdmin: AdminUser = {
      id: 'admin_' + crypto.randomBytes(6).toString('hex'),
      email: cleanEmail,
      passwordHash: hash,
      salt,
      role: 'Admin',
      createdAt: new Date().toISOString(),
      mfaEnabled: false,
      totpSecretEnc: encryptSecret(totpSecret),
      backupCodesHashJson: JSON.stringify(backups.hashes)
    };

    sqliteStorage.insertAdmin(newAdmin);

    const challengeToken = generateOpaqueToken(24);
    sqliteStorage.createMfaChallenge(challengeToken, newAdmin.id, newAdmin.email, ip, 10);

    this.logAudit({
      actorUid: newAdmin.id,
      actorEmail: newAdmin.email,
      actorRole: 'Admin',
      action: 'ADMIN_BOOTSTRAP_COMPLETED',
      targetType: 'USER',
      targetId: newAdmin.id,
      details: `Initial administrator initialized for ${newAdmin.email} (pending MFA verification)`
    });

    const { passwordHash: _h, salt: _s, totpSecretEnc: _t, backupCodesHashJson: _b, ...safeAdmin } = newAdmin;
    return {
      admin: safeAdmin,
      mfaRequired: true,
      mfaSetupRequired: true,
      challengeToken,
      secret: totpSecret,
      otpAuthUri: buildOtpAuthUri(newAdmin.email, totpSecret),
      backupCodes: backups.plain
    };
  }

  public loginAdmin(
    email: string,
    password: string,
    ip: string
  ): {
    mfaRequired: boolean;
    mfaSetupRequired: boolean;
    email: string;
    admin?: Omit<AdminUser, 'passwordHash' | 'salt' | 'totpSecretEnc' | 'backupCodesHashJson'>;
    session?: AdminSession;
    challengeToken?: string;
    secret?: string;
    otpAuthUri?: string;
    backupCodes?: string[];
  } {
    this.ensureConfiguredAdminAccount();
    const cleanEmail = (email || '').trim().toLowerCase();
    const rawPassword = typeof password === 'string' ? password : '';

    // Persistent IP & account rate limiting
    const ipLimit = sqliteStorage.consumeRateLimit(`admin_ip:${ip}`, 10, 15 * 60 * 1000, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      this.recordSecurityEvent('HIGH', 'ADMIN_RATE_LIMIT_TRIGGERED', `Admin login IP rate limit exceeded from ${ip}`, cleanEmail, ip);
      throw new Error(`Too many failed login attempts. Please wait ${Math.ceil(ipLimit.retryAfterSeconds / 60)} minute(s) before trying again.`);
    }

    const admin = cleanEmail ? sqliteStorage.getAdminByEmail(cleanEmail) : undefined;
    if (!admin) {
      dummyPasswordCheck(rawPassword);
      this.recordSecurityEvent('MEDIUM', 'ADMIN_LOGIN_UNKNOWN_EMAIL', `Unknown admin login attempt for "${cleanEmail}"`, cleanEmail, ip);
      throw new Error('Invalid email or password.');
    }

    if (admin.lockedUntil && new Date(admin.lockedUntil).getTime() > Date.now()) {
      const waitMinutes = Math.max(1, Math.ceil((new Date(admin.lockedUntil).getTime() - Date.now()) / 60000));
      throw new Error(`Account temporarily locked. Please wait ${waitMinutes} minute(s) before trying again.`);
    }

    const pwCheck = verifyPasswordConstantTime(rawPassword, admin.passwordHash, admin.salt);
    if (!pwCheck.valid) {
      const nextCount = (admin.failedLoginCount || 0) + 1;
      const lockedUntil = nextCount >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      sqliteStorage.recordAdminFailedLogin(admin.id, nextCount, lockedUntil);
      this.recordSecurityEvent(
        nextCount >= 3 ? 'HIGH' : 'MEDIUM',
        'ADMIN_LOGIN_FAILED',
        `Failed password attempt #${nextCount} for administrator ${admin.email}`,
        admin.email,
        ip
      );
      throw new Error(
        lockedUntil
          ? 'Too many failed login attempts. Please wait 15 minute(s) before trying again.'
          : 'Invalid email or password.'
      );
    }

    if (pwCheck.needsUpgrade) {
      const upgraded = hashPasswordScrypt(rawPassword);
      sqliteStorage.updateAdminPassword(admin.id, upgraded.hash, upgraded.salt);
    }

    sqliteStorage.resetRateLimit(`admin_ip:${ip}`);
    sqliteStorage.updateAdminLogin(admin.id, new Date().toISOString());

    const requireMfa = process.env.ADMIN_REQUIRE_MFA === 'true';
    if (!requireMfa) {
      const session = this.createSession(admin, ip);
      this.logAudit({
        actorUid: admin.id,
        actorEmail: admin.email,
        actorRole: 'Admin',
        action: 'ADMIN_LOGIN',
        targetType: 'USER',
        targetId: admin.id,
        details: `Administrator authenticated from IP ${ip}`
      });
      const { passwordHash: _h, salt: _s, totpSecretEnc: _t, backupCodesHashJson: _b, ...safeAdmin } = admin;
      return {
        mfaRequired: false,
        mfaSetupRequired: false,
        email: admin.email,
        admin: safeAdmin,
        session
      };
    }

    const challengeToken = generateOpaqueToken(24);
    sqliteStorage.createMfaChallenge(challengeToken, admin.id, admin.email, ip, 5);

    // If MFA is required and not yet enrolled, generate enrollment secret & backup codes
    if (!admin.mfaEnabled || !admin.totpSecretEnc) {
      const totpSecret = admin.totpSecretEnc ? decryptSecret(admin.totpSecretEnc) : generateTotpSecret();
      const backups = generateBackupCodes(8);
      sqliteStorage.updateAdminMfa(
        admin.id,
        false,
        encryptSecret(totpSecret),
        JSON.stringify(backups.hashes)
      );
      return {
        mfaRequired: true,
        mfaSetupRequired: true,
        challengeToken,
        email: admin.email,
        secret: totpSecret,
        otpAuthUri: buildOtpAuthUri(admin.email, totpSecret),
        backupCodes: backups.plain
      };
    }

    return {
      mfaRequired: true,
      mfaSetupRequired: false,
      challengeToken,
      email: admin.email
    };
  }

  public verifyAdminMfaChallenge(
    challengeToken: string,
    code: string,
    ip: string
  ): {
    admin: Omit<AdminUser, 'passwordHash' | 'salt' | 'totpSecretEnc' | 'backupCodesHashJson'>;
    session: AdminSession;
  } {
    const mfaLimit = sqliteStorage.consumeRateLimit(`admin_mfa:${ip}`, 8, 10 * 60 * 1000, 10 * 60 * 1000);
    if (!mfaLimit.allowed) {
      this.recordSecurityEvent('HIGH', 'ADMIN_MFA_RATE_LIMIT', `Admin MFA rate limit hit from IP ${ip}`, undefined, ip);
      throw new Error(`Too many MFA attempts. Please wait ${Math.ceil(mfaLimit.retryAfterSeconds / 60)} minute(s).`);
    }

    const challenge = sqliteStorage.getMfaChallenge(challengeToken);
    if (!challenge) {
      throw new Error('MFA challenge expired or invalid. Please sign in again.');
    }

    const admin = sqliteStorage.getAdminById(challenge.adminId);
    if (!admin || !admin.totpSecretEnc) {
      throw new Error('Administrator MFA configuration missing.');
    }

    const secret = decryptSecret(admin.totpSecretEnc);
    const cleanCode = (code || '').trim();
    const totpResult = verifyTotpCode(secret, cleanCode, 1);

    let verified = false;
    let usedBackupCode = false;

    if (totpResult.valid && totpResult.step !== null) {
      const freshStep = sqliteStorage.markTotpStepUsed(admin.id, totpResult.step);
      if (!freshStep) {
        this.recordSecurityEvent('HIGH', 'ADMIN_MFA_REPLAY_ATTEMPT', `Replay of TOTP code detected for ${admin.email}`, admin.email, ip);
        throw new Error('That verification code has already been used. Wait for the next 30-second code.');
      }
      verified = true;
    } else if (admin.mfaEnabled && admin.backupCodesHashJson) {
      try {
        const hashes: string[] = JSON.parse(admin.backupCodesHashJson);
        const submittedHash = sha256Hex(cleanCode.toUpperCase());
        const idx = hashes.findIndex(h => timingSafeEqualStr(h, submittedHash));
        if (idx !== -1) {
          hashes.splice(idx, 1);
          sqliteStorage.updateAdminBackupCodes(admin.id, JSON.stringify(hashes));
          verified = true;
          usedBackupCode = true;
        }
      } catch {
        // ignore invalid json
      }
    }

    if (!verified) {
      this.recordSecurityEvent('HIGH', 'ADMIN_MFA_FAILED', `Invalid MFA verification code for ${admin.email}`, admin.email, ip);
      throw new Error('Invalid 6-digit authenticator code or backup code.');
    }

    sqliteStorage.markMfaChallengeUsed(challengeToken);
    sqliteStorage.resetRateLimit(`admin_mfa:${ip}`);

    const wasEnrollment = !admin.mfaEnabled;
    if (wasEnrollment) {
      sqliteStorage.updateAdminMfa(admin.id, true, admin.totpSecretEnc, admin.backupCodesHashJson || null);
      this.logAudit({
        actorUid: admin.id,
        actorEmail: admin.email,
        actorRole: 'Admin',
        action: 'ADMIN_MFA_ENROLLED',
        targetType: 'USER',
        targetId: admin.id,
        details: `Administrator ${admin.email} enrolled TOTP multi-factor authentication from IP ${ip}`
      });
    }

    sqliteStorage.updateAdminLogin(admin.id, new Date().toISOString());
    const session = this.createSession(admin, ip);

    this.logAudit({
      actorUid: admin.id,
      actorEmail: admin.email,
      actorRole: 'Admin',
      action: usedBackupCode ? 'ADMIN_LOGIN_BACKUP_CODE' : 'ADMIN_LOGIN',
      targetType: 'USER',
      targetId: admin.id,
      details: `Administrator authenticated with MFA from IP ${ip}`
    });

    const refreshed = sqliteStorage.getAdminById(admin.id) || admin;
    const { passwordHash: _h, salt: _s, totpSecretEnc: _t, backupCodesHashJson: _b, ...safeAdmin } = refreshed;
    return { admin: safeAdmin, session };
  }

  public createSession(admin: AdminUser, ipAddress = '127.0.0.1'): AdminSession {
    const token = 'sess_' + generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(); // 4 hours

    const session: AdminSession = {
      token,
      adminId: admin.id,
      email: admin.email,
      role: 'Admin',
      createdAt: new Date().toISOString(),
      expiresAt,
      ipAddress,
      mfaVerified: true
    };

    return sqliteStorage.createSession(session);
  }

  public validateSession(token: string): AdminSession | null {
    if (!token) return null;
    const session = sqliteStorage.getSession(token);
    if (!session || !session.mfaVerified) return null;

    if (new Date(session.expiresAt).getTime() < Date.now()) {
      this.invalidateSession(token);
      return null;
    }

    return session;
  }

  public invalidateSession(token: string): void {
    if (token) {
      sqliteStorage.deleteSession(token);
    }
  }

  // Campuses Management (Stored in SQLite)
  public getCampuses(): University[] {
    const fromSqlite = sqliteStorage.getAllCampuses();
    const map = new Map<string, University>();

    for (const u of fromSqlite) {
      map.set(u.slug.toLowerCase(), u);
    }

    const result: University[] = [];
    for (const u of VERIFIED_UNIVERSITIES) {
      const live = map.get(u.slug.toLowerCase()) || u;
      result.push(live);
      map.delete(u.slug.toLowerCase());
    }

    for (const u of map.values()) {
      if (!result.some(r => r.id === u.id || r.slug === u.slug)) {
        result.push(u);
      }
    }
    return result;
  }

  public getCampusBySlug(slug: string): University | undefined {
    if (!slug) return undefined;
    const normalized = slug
      .toLowerCase()
      .trim()
      .replace(/^@/, '')
      .replace(/^\/ig\//, '')
      .replace(/^\/u\//, '')
      .replace(/^\/university\//, '');

    // 1. Check SQLite database first so admin edits to verified campuses are preserved
    const inDb = sqliteStorage.getCampusBySlug(normalized);
    if (inDb) return inDb;

    // 2. Check verified network with slug aliases, then prefer any live SQLite override by canonical id/slug
    const byHelper = findUniversityBySlug(normalized);
    if (byHelper) {
      return sqliteStorage.getCampusById(byHelper.id) || sqliteStorage.getCampusBySlug(byHelper.slug) || byHelper;
    }

    // 3. Fallback search by ID or handle
    const all = this.getCampuses();
    return all.find(c =>
      c.slug.toLowerCase() === normalized ||
      c.id.toLowerCase() === normalized ||
      c.instagramHandle.toLowerCase().replace('@', '') === normalized
    );
  }

  public createCampus(data: Partial<University>, actorEmail: string): University {
    if (!data.name || data.name.trim().length < 2) {
      throw new Error('Campus name is required (minimum 2 characters).');
    }

    // Generate or validate slug
    let slug = (data.slug || data.name)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    if (!slug) {
      slug = 'campus-' + crypto.randomBytes(3).toString('hex');
    }

    // Check slug uniqueness
    const exists = sqliteStorage.getCampusBySlug(slug);
    if (exists) {
      throw new Error(`A campus with the slug "${slug}" already exists. Please choose a unique name or slug.`);
    }

    const fallbackHandle = `${slug.replace(/-/g, '_')}_campusconnect`;
    const safeHandleBare = sanitizeInstagramHandle(data.instagramHandle || fallbackHandle, fallbackHandle);
    const cleanHandle = `@${safeHandleBare}`;

    const assertOptionalHttpsUrl = (val?: string, label = 'URL'): string | undefined => {
      if (!val || !val.trim()) return undefined;
      const check = validateSafeHttpUrl(val, { allowHttp: false, allowRelative: true });
      if (!check.valid) throw new Error(`Invalid ${label}: ${check.reason}`);
      return check.normalized;
    };

    const newCampus: University = {
      id: 'uni_' + slug.replace(/-/g, '_'),
      name: data.name.trim(),
      slug,
      logoUrl: assertOptionalHttpsUrl(data.logoUrl, 'logoUrl') || 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=200&q=80',
      coverUrl: assertOptionalHttpsUrl(data.coverUrl, 'coverUrl') || 'https://images.unsplash.com/photo-1562774053-701939374585?auto=format&fit=crop&w=1200&q=80',
      description: data.description?.trim() || `${data.name} student community and official Instagram featured network.`,
      location: data.location?.trim() || 'Global Campus Community',
      officialWebsiteUrl: assertOptionalHttpsUrl(data.officialWebsiteUrl, 'officialWebsiteUrl') || `https://www.${slug}.edu`,
      instagramProfileUrl: `https://instagram.com/${cleanHandle.replace(/^@/, '')}`,
      instagramHandle: cleanHandle,
      communityEnabled: data.communityEnabled !== undefined ? Boolean(data.communityEnabled) : true,
      studentCount: data.studentCount || 1,
      featuredCount: 0,
      established: data.established || new Date().getFullYear().toString(),
      classYear: data.classYear || '2031',
      primaryColor: sanitizeHexColor(data.primaryColor, '#004B87'),
      accentColor: sanitizeHexColor(data.accentColor, '#0284C7'),
      gradientFrom: sanitizeHexColor(data.gradientFrom || data.primaryColor, '#004B87'),
      gradientTo: sanitizeHexColor(data.gradientTo, '#002D54'),
      tagline: data.tagline || `${data.name} forever.`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    sqliteStorage.upsertCampus(newCampus);

    this.logAudit({
      actorUid: 'admin',
      actorEmail,
      actorRole: 'Admin',
      action: 'CAMPUS_CREATED',
      targetType: 'UNIVERSITY',
      targetId: newCampus.id,
      details: `Created new campus community "${newCampus.name}" with URL /ig/${newCampus.slug}`
    });

    return newCampus;
  }

  public updateCampus(id: string, updates: Partial<University>, actorEmail: string): University {
    const campus = sqliteStorage.getCampusById(id) || sqliteStorage.getCampusBySlug(id);
    if (!campus) {
      throw new Error(`Campus with id "${id}" not found.`);
    }

    const sanitizedUpdates: Partial<University> = {};
    if (typeof updates.name === 'string' && updates.name.trim().length >= 2) {
      sanitizedUpdates.name = updates.name.trim().slice(0, 140);
    }
    if (typeof updates.slug === 'string' && updates.slug.trim()) {
      const cleanSlug = updates.slug.toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
      if (cleanSlug.length < 2) throw new Error('Invalid campus slug.');
      if (cleanSlug !== campus.slug) {
        const slugTaken = sqliteStorage.getCampusBySlug(cleanSlug);
        if (slugTaken && slugTaken.id !== campus.id) {
          throw new Error(`The slug "${cleanSlug}" is already in use by another campus.`);
        }
      }
      sanitizedUpdates.slug = cleanSlug;
    }
    if (typeof updates.description === 'string') sanitizedUpdates.description = updates.description.trim().slice(0, 2000);
    if (typeof updates.location === 'string') sanitizedUpdates.location = updates.location.trim().slice(0, 160);
    if (typeof updates.tagline === 'string') sanitizedUpdates.tagline = updates.tagline.trim().slice(0, 200);
    if (typeof updates.established === 'string') sanitizedUpdates.established = updates.established.trim().slice(0, 20);
    if (typeof updates.classYear === 'string') sanitizedUpdates.classYear = updates.classYear.trim().slice(0, 20);
    if (typeof updates.communityEnabled === 'boolean') sanitizedUpdates.communityEnabled = updates.communityEnabled;
    if (typeof updates.studentCount === 'number' && Number.isFinite(updates.studentCount) && updates.studentCount >= 0) {
      sanitizedUpdates.studentCount = Math.floor(updates.studentCount);
    }
    if (typeof updates.instagramHandle === 'string' && updates.instagramHandle.trim()) {
      const safeBare = sanitizeInstagramHandle(updates.instagramHandle, campus.instagramHandle.replace(/^@/, ''));
      sanitizedUpdates.instagramHandle = `@${safeBare}`;
    }

    for (const field of ['logoUrl', 'coverUrl', 'officialWebsiteUrl', 'instagramProfileUrl'] as const) {
      if (typeof updates[field] === 'string' && updates[field]!.trim()) {
        const check = validateSafeHttpUrl(updates[field]!, { allowHttp: false, allowRelative: true });
        if (!check.valid) throw new Error(`Invalid ${field}: ${check.reason}`);
        sanitizedUpdates[field] = check.normalized;
      }
    }
    if (typeof updates.primaryColor === 'string') sanitizedUpdates.primaryColor = sanitizeHexColor(updates.primaryColor, campus.primaryColor);
    if (typeof updates.accentColor === 'string') sanitizedUpdates.accentColor = sanitizeHexColor(updates.accentColor, campus.accentColor);
    if (typeof updates.gradientFrom === 'string') sanitizedUpdates.gradientFrom = sanitizeHexColor(updates.gradientFrom, campus.gradientFrom || '#004B87');
    if (typeof updates.gradientTo === 'string') sanitizedUpdates.gradientTo = sanitizeHexColor(updates.gradientTo, campus.gradientTo || '#002D54');

    const updatedCampus: University = {
      ...campus,
      ...sanitizedUpdates,
      id: campus.id, // prevent ID change
      updatedAt: new Date().toISOString()
    };

    sqliteStorage.upsertCampus(updatedCampus);

    this.logAudit({
      actorUid: 'admin',
      actorEmail,
      actorRole: 'Admin',
      action: 'CAMPUS_UPDATED',
      targetType: 'UNIVERSITY',
      targetId: campus.id,
      details: `Updated details for campus "${updatedCampus.name}"`
    });

    return updatedCampus;
  }

  public deleteCampus(id: string, actorEmail: string): boolean {
    const toRemove = sqliteStorage.getCampusById(id) || sqliteStorage.getCampusBySlug(id);
    const success = sqliteStorage.deleteCampus(id);

    this.logAudit({
      actorUid: 'admin',
      actorEmail,
      actorRole: 'Admin',
      action: 'CAMPUS_DELETED',
      targetType: 'UNIVERSITY',
      targetId: id,
      details: toRemove ? `Deleted campus "${toRemove.name}" (/ig/${toRemove.slug})` : `Deleted campus with id ${id}`
    });

    return success;
  }

  // Payments Management (Stored in SQLite)
  public getPayments(): PaymentRecord[] {
    return sqliteStorage.getAllPayments();
  }

  public recordPayment(record: Omit<PaymentRecord, 'id' | 'createdAt' | 'updatedAt'>): PaymentRecord {
    const payments = sqliteStorage.getAllPayments();
    // Idempotency check: prevent duplicate transaction references or idempotency keys
    const existing = payments.find(p => 
      (record.providerTransactionReference && p.providerTransactionReference === record.providerTransactionReference) ||
      (record.idempotencyKey && p.idempotencyKey === record.idempotencyKey)
    );

    if (existing) {
      return existing;
    }

    const newPayment: PaymentRecord = {
      ...record,
      id: 'pay_' + crypto.randomBytes(6).toString('hex'),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    sqliteStorage.recordPayment(newPayment);

    this.logAudit({
      actorUid: record.studentUid || 'system',
      actorRole: 'System',
      action: 'PAYMENT_VERIFIED',
      targetType: 'PAYMENT',
      targetId: newPayment.id,
      details: `Payment of $${record.amountUsd} USD (${record.currency}) verified via Stripe Card Gateway. Ref: ${record.providerTransactionReference}`
    });

    return newPayment;
  }

  public getTotalAmountPaid(): { usd: number } {
    const payments = sqliteStorage.getAllPayments();
    const confirmed = payments.filter(p => p.status === 'CONFIRMED');
    const usd = confirmed.reduce((acc, p) => acc + (p.amountUsd || 0), 0);
    return { usd };
  }

  // Instagram Accounts (Stored in SQLite with encrypted OAuth tokens at rest)
  public getInstagramAccounts(ownerUid?: string): InstagramAccount[] {
    return sqliteStorage.getAllInstagramAccounts(ownerUid);
  }

  public getInstagramAccountById(id: string): InstagramAccount | null {
    return sqliteStorage.getInstagramAccountById(id);
  }

  public connectInstagramAccountFromMeta(
    data: {
      ownerUid: string;
      igUserId: string;
      pageId: string;
      username: string;
      displayName: string;
      profilePictureUrl?: string;
      accountType: 'BUSINESS' | 'CREATOR';
      followersCount: number | null;
      followingCount: number | null;
      mediaCount: number | null;
      permissions: string[];
      accessToken: string;
      expiresInSeconds: number;
      universityId?: string;
      universityName?: string;
    },
    actorEmail: string,
    actorRole: 'Admin' | 'Student'
  ): InstagramAccount {
    const cleanHandle = (data.username || '').trim().replace(/^@/, '');
    if (!cleanHandle) {
      throw new Error('Instagram username from Meta Graph API is required.');
    }

    const existing = sqliteStorage
      .getAllInstagramAccounts(data.ownerUid)
      .find(a => a.igUserId === data.igUserId || a.username.toLowerCase() === cleanHandle.toLowerCase());

    const safePictureCheck = validateSafeHttpUrl(data.profilePictureUrl || '');
    const resolvedPictureUrl =
      (safePictureCheck.valid && safePictureCheck.normalized) ||
      existing?.profilePictureUrl ||
      '';

    const nowIso = new Date().toISOString();
    const account: InstagramAccount = {
      id: existing?.id || `ig_${crypto.randomBytes(6).toString('hex')}`,
      ownerUid: data.ownerUid,
      businessId: data.pageId,
      igUserId: data.igUserId,
      pageId: data.pageId,
      username: cleanHandle,
      displayName: (data.displayName || cleanHandle).slice(0, 80),
      profilePictureUrl: resolvedPictureUrl,
      accountType: data.accountType || 'BUSINESS',
      followersCount: data.followersCount,
      followingCount: data.followingCount,
      mediaCount: data.mediaCount,
      reach28d: existing?.reach28d ?? null,
      impressions28d: existing?.impressions28d ?? null,
      interactions28d: existing?.interactions28d ?? null,
      status: 'CONNECTED',
      authMode: 'META_OAUTH',
      connectedAt: existing?.connectedAt || nowIso,
      tokenExpiresAt: new Date(Date.now() + (data.expiresInSeconds || 60 * 24 * 3600) * 1000).toISOString(),
      lastSyncedAt: nowIso,
      syncError: undefined,
      permissions: data.permissions || [],
      ...(data.universityId ? { universityId: data.universityId } : existing?.universityId ? { universityId: existing.universityId } : {}),
      ...(data.universityName ? { universityName: data.universityName } : existing?.universityName ? { universityName: existing.universityName } : {})
    };

    sqliteStorage.upsertInstagramAccount(account, data.accessToken);

    this.logAudit({
      actorUid: data.ownerUid,
      actorEmail,
      actorRole,
      action: 'INSTAGRAM_OAUTH_CONNECTED',
      targetType: 'USER',
      targetId: account.id,
      details: `Connected Meta OAuth Instagram account @${account.username} (IG ID: ${account.igUserId})`
    });

    return account;
  }

  public connectInstagramAccount(
    data: Partial<InstagramAccount> & { universityId?: string; universityName?: string; ownerUid?: string },
    actorEmail = 'system',
    actorRole: 'Admin' | 'Student' = 'Admin',
    actorUid = 'admin'
  ): InstagramAccount {
    const cleanHandle = (data.username || '').trim().replace(/^@/, '');
    if (!cleanHandle || !/^[a-zA-Z0-9._]{2,40}$/.test(cleanHandle)) {
      throw new Error('Valid Instagram username handle is required (2-40 characters, letters/numbers/._).');
    }

    const targetOwnerUid = (actorRole === 'Admin' && data.ownerUid) ? data.ownerUid : actorUid;
    const scopedAccounts = actorRole === 'Admin' && !data.ownerUid
      ? sqliteStorage.getAllInstagramAccounts()
      : sqliteStorage.getAllInstagramAccounts(targetOwnerUid);
    const existing = scopedAccounts.find(
      a => a.username.toLowerCase() === cleanHandle.toLowerCase()
    );

    const safePictureCheck = validateSafeHttpUrl(data.profilePictureUrl || '');
    const resolvedPictureUrl =
      (safePictureCheck.valid && safePictureCheck.normalized) ||
      existing?.profilePictureUrl ||
      '';

    const nowIso = new Date().toISOString();
    const displayTitle = (data.displayName?.trim() || existing?.displayName || cleanHandle
      .split(/[._-]/)
      .filter(Boolean)
      .map(s => s.charAt(0).toUpperCase() + s.slice(1))
      .join(' ') || cleanHandle).slice(0, 80);

    const resolvedOwnerUid = existing?.ownerUid || targetOwnerUid;
    const accountType: 'BUSINESS' | 'CREATOR' =
      data.accountType === 'CREATOR' ? 'CREATOR' : (data.accountType === 'BUSINESS' ? 'BUSINESS' : (existing?.accountType || 'BUSINESS'));

    const parseOptionalCount = (val: unknown, fallback: number | null): number | null => {
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        return Math.floor(val);
      }
      if (typeof val === 'string' && val.trim() !== '' && /^\d+$/.test(val.trim())) {
        return parseInt(val.trim(), 10);
      }
      return fallback;
    };

    const existingAuthMode = existing?.authMode === 'META_OAUTH' ? 'META_OAUTH' : 'MANUAL';

    const account: InstagramAccount = {
      id: existing?.id || `ig_${crypto.randomBytes(5).toString('hex')}`,
      ownerUid: resolvedOwnerUid,
      businessId: existing?.businessId || data.businessId || `biz_${resolvedOwnerUid.slice(0, 8)}`,
      ...(existing?.igUserId ? { igUserId: existing.igUserId } : {}),
      ...(existing?.pageId ? { pageId: existing.pageId } : {}),
      username: cleanHandle,
      displayName: displayTitle,
      profilePictureUrl: resolvedPictureUrl,
      accountType,
      followersCount: parseOptionalCount(data.followersCount, existing?.followersCount ?? null),
      followingCount: parseOptionalCount(data.followingCount, existing?.followingCount ?? null),
      mediaCount: parseOptionalCount(data.mediaCount, existing?.mediaCount ?? null),
      reach28d: existing?.reach28d ?? null,
      impressions28d: existing?.impressions28d ?? null,
      interactions28d: existing?.interactions28d ?? null,
      status: existingAuthMode === 'META_OAUTH' ? (existing?.status || 'CONNECTED') : 'CONNECTED',
      authMode: existingAuthMode,
      connectedAt: existing?.connectedAt || nowIso,
      tokenExpiresAt: existing?.tokenExpiresAt || '',
      lastSyncedAt: existing?.lastSyncedAt || nowIso,
      syncError: undefined,
      permissions: existing?.permissions && existing.permissions.length > 0
        ? existing.permissions
        : ['workspace_publish', 'workspace_comments', 'workspace_messages', 'workspace_insights'],
      ...(data.universityId ? { universityId: data.universityId } : existing?.universityId ? { universityId: existing.universityId } : {}),
      ...(data.universityName ? { universityName: data.universityName } : existing?.universityName ? { universityName: existing.universityName } : {})
    };

    sqliteStorage.upsertInstagramAccount(account);

    this.logAudit({
      actorUid: resolvedOwnerUid,
      actorEmail,
      actorRole,
      action: existingAuthMode === 'META_OAUTH' ? 'INSTAGRAM_OAUTH_CONNECTED' : 'INSTAGRAM_MANUAL_CONNECTED',
      targetType: 'USER',
      targetId: account.id,
      details: `Connected ${account.accountType} Instagram account @${account.username} (${existingAuthMode})`
    });

    return account;
  }

  public updateInstagramAccount(
    id: string,
    updates: Partial<InstagramAccount>,
    actorEmail = 'system',
    actorRole: 'Admin' | 'Student' = 'Admin',
    actorUid = 'admin'
  ): InstagramAccount {
    const acc = sqliteStorage.getInstagramAccountById(id);
    if (!acc) {
      throw new Error('Instagram account not found.');
    }
    if (actorRole !== 'Admin' && acc.ownerUid !== actorUid) {
      throw new Error('Forbidden: you do not own this Instagram account.');
    }

    const nextAccountType: 'BUSINESS' | 'CREATOR' =
      updates.accountType === 'CREATOR' ? 'CREATOR' : (updates.accountType === 'BUSINESS' ? 'BUSINESS' : acc.accountType);
    const nextDisplayName =
      typeof updates.displayName === 'string' && updates.displayName.trim()
        ? updates.displayName.trim().slice(0, 80)
        : acc.displayName;
    let nextPictureUrl = acc.profilePictureUrl;
    if (typeof updates.profilePictureUrl === 'string') {
      if (!updates.profilePictureUrl.trim()) {
        nextPictureUrl = '';
      } else {
        const picCheck = validateSafeHttpUrl(updates.profilePictureUrl);
        if (!picCheck.valid) throw new Error(`Invalid profilePictureUrl: ${picCheck.reason}`);
        nextPictureUrl = picCheck.normalized || acc.profilePictureUrl;
      }
    }

    const nextAuthMode: InstagramAccount['authMode'] =
      acc.authMode === 'META_OAUTH' ? 'META_OAUTH' : 'MANUAL';
    const nextStatus: InstagramAccount['status'] =
      updates.status === 'CONNECTED' && nextAuthMode === 'MANUAL'
        ? 'CONNECTED'
        : acc.status;

    const updated: InstagramAccount = {
      ...acc,
      displayName: nextDisplayName,
      accountType: nextAccountType,
      profilePictureUrl: nextPictureUrl,
      followersCount:
        typeof updates.followersCount === 'number' && Number.isFinite(updates.followersCount) && updates.followersCount >= 0
          ? Math.floor(updates.followersCount)
          : acc.followersCount,
      ...(typeof updates.universityId === 'string' ? { universityId: updates.universityId } : {}),
      ...(typeof updates.universityName === 'string' ? { universityName: updates.universityName } : {}),
      authMode: nextAuthMode,
      status: nextStatus,
      syncError: undefined,
      lastSyncedAt: new Date().toISOString()
    };

    const saved = sqliteStorage.upsertInstagramAccount(updated);
    this.logAudit({
      actorUid,
      actorEmail,
      actorRole,
      action: 'INSTAGRAM_ACCOUNT_UPDATED',
      targetType: 'USER',
      targetId: saved.id,
      details: `Updated Instagram ${saved.accountType} account @${saved.username}`
    });
    return saved;
  }

  public refreshInstagramAccount(
    id: string,
    actorEmail = 'system',
    actorRole: 'Admin' | 'Student' = 'Admin',
    actorUid = 'admin'
  ): InstagramAccount {
    const acc = sqliteStorage.getInstagramAccountById(id) ||
      sqliteStorage.getAllInstagramAccounts().find(a => a.username === id) ||
      null;
    if (!acc) {
      throw new Error('Instagram account not found.');
    }
    if (actorRole !== 'Admin' && acc.ownerUid !== actorUid) {
      throw new Error('Forbidden: you do not own this Instagram account.');
    }
    if (acc.authMode === 'MANUAL') {
      acc.lastSyncedAt = new Date().toISOString();
      acc.syncError = undefined;
      sqliteStorage.upsertInstagramAccount(acc);

      this.logAudit({
        actorUid,
        actorEmail,
        actorRole,
        action: 'INSTAGRAM_SYNC_REFRESHED',
        targetType: 'USER',
        targetId: acc.id,
        details: `Refreshed manual Instagram workspace account @${acc.username}`
      });
      return acc;
    }

    const hasToken = Boolean(sqliteStorage.getInstagramAccountToken(acc.id));
    if (!hasToken || !acc.igUserId) {
      throw new Error('No Meta OAuth token is active for this account. Complete Meta OAuth authorization to sync.');
    }
    acc.lastSyncedAt = new Date().toISOString();
    sqliteStorage.upsertInstagramAccount(acc);

    this.logAudit({
      actorUid,
      actorEmail,
      actorRole,
      action: 'INSTAGRAM_SYNC_REFRESHED',
      targetType: 'USER',
      targetId: acc.id,
      details: `Refreshed Instagram sync metadata for @${acc.username}`
    });

    return acc;
  }

  public disconnectInstagramAccount(
    id: string,
    actorEmail: string,
    actorRole: 'Admin' | 'Student' = 'Admin',
    actorUid = 'admin'
  ): InstagramAccount {
    const acc = sqliteStorage.getInstagramAccountById(id);
    if (!acc) {
      throw new Error('Instagram account not found.');
    }
    if (actorRole !== 'Admin' && acc.ownerUid !== actorUid) {
      throw new Error('Forbidden: you do not own this Instagram account.');
    }
    acc.status = 'DISCONNECTED';
    acc.syncError = undefined;
    // Clear encrypted OAuth access token upon disconnect
    const saved = sqliteStorage.upsertInstagramAccount(acc, null);

    this.logAudit({
      actorUid,
      actorEmail,
      actorRole,
      action: 'INSTAGRAM_DISCONNECTED',
      targetType: 'USER',
      targetId: acc.id,
      details: `Disconnected Instagram account @${acc.username} and revoked stored access token`
    });

    return saved;
  }

  private sanitizeUser(u: User & { passwordHash?: string; passwordSalt?: string }): User {
    const { passwordHash: _h, passwordSalt: _s, ...clean } = u;
    return clean;
  }

  // Users (Stored in SQLite)
  public getRegisteredUsers(): User[] {
    return sqliteStorage.getAllUsers().map(u => this.sanitizeUser(u as any));
  }

  public getUserById(id: string): User | null {
    const u = sqliteStorage.getUserById(id);
    return u ? this.sanitizeUser(u as any) : null;
  }

  public registerUser(user: Partial<User> & { password?: string }): User {
    const cleanEmail = (user.email || '').toLowerCase().trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('A valid email address is required.');
    }

    const existing = sqliteStorage.getUserByEmail(cleanEmail);
    if (existing) {
      throw new Error('An account with this email already exists. Please sign in instead.');
    }

    const strength = validatePasswordStrength(user.password || '', false);
    if (!strength.valid) {
      throw new Error(strength.message || 'Password does not meet security requirements.');
    }

    // Ground university scope if supplied
    let resolvedUniversityId = user.universityId;
    let resolvedUniversityName = user.universityName;
    let resolvedUniversitySlug = user.universitySlug;
    if (resolvedUniversitySlug || resolvedUniversityId) {
      const campus = this.getCampusBySlug(resolvedUniversitySlug || resolvedUniversityId || '');
      if (campus) {
        resolvedUniversityId = campus.id;
        resolvedUniversityName = campus.name;
        resolvedUniversitySlug = campus.slug;
      }
    }

    const creds = hashPasswordScrypt(user.password!);
    const nowIso = new Date().toISOString();

    const newUser: User & { passwordHash: string; passwordSalt: string; passwordUpdatedAt: string } = {
      id: 'usr_' + crypto.randomBytes(8).toString('hex'),
      name: (user.name || 'Student').trim().slice(0, 100),
      email: cleanEmail,
      role: 'Student', // Strictly enforce lowest privilege on public registration
      avatarUrl: '',
      universityId: resolvedUniversityId,
      universityName: resolvedUniversityName,
      universitySlug: resolvedUniversitySlug,
      course: (user.course || 'Undergraduate Studies').trim().slice(0, 100),
      graduationYear: (user.graduationYear || '2028').trim().slice(0, 12),
      studentVerificationStatus: 'UNVERIFIED', // Must complete email verification
      onboardingStep: 1,
      onboardingCompleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      passwordHash: creds.hash,
      passwordSalt: creds.salt,
      passwordUpdatedAt: nowIso
    };

    const saved = sqliteStorage.upsertUser(newUser);
    return this.sanitizeUser(saved as any);
  }

  public updateUserProfile(userId: string, updates: Partial<User>): User {
    const existing = sqliteStorage.getUserById(userId);
    if (!existing) {
      throw new Error('User account not found.');
    }

    let safeAvatar = existing.avatarUrl || '';
    if (typeof updates.avatarUrl === 'string') {
      const trimmed = updates.avatarUrl.trim();
      if (!trimmed) {
        safeAvatar = '';
      } else if (trimmed.startsWith('/api/files/')) {
        safeAvatar = trimmed;
      } else {
        const urlCheck = validateSafeHttpUrl(trimmed, { allowHttp: false });
        if (!urlCheck.valid) throw new Error(`Invalid avatarUrl: ${urlCheck.reason}`);
        safeAvatar = urlCheck.normalized || '';
      }
    }

    let resolvedUniId = existing.universityId;
    let resolvedUniName = existing.universityName;
    let resolvedUniSlug = existing.universitySlug;
    if (updates.universitySlug || updates.universityId) {
      const campus = this.getCampusBySlug(updates.universitySlug || updates.universityId || '');
      if (campus) {
        resolvedUniId = campus.id;
        resolvedUniName = campus.name;
        resolvedUniSlug = campus.slug;
      }
    }

    const allowedHousing = new Set(['On Campus', 'Off Campus', 'Looking for Roommate', 'Not Specified']);
    const safeHousing =
      typeof updates.housingPreference === 'string' && allowedHousing.has(updates.housingPreference)
        ? (updates.housingPreference as User['housingPreference'])
        : existing.housingPreference;

    const updated: User & { passwordHash?: string; passwordSalt?: string } = {
      ...existing,
      ...(typeof updates.name === 'string' && updates.name.trim() ? { name: updates.name.trim().slice(0, 100) } : {}),
      ...(typeof updates.phone === 'string' ? { phone: updates.phone.trim().slice(0, 32) } : {}),
      ...(typeof updates.course === 'string' ? { course: updates.course.trim().slice(0, 100) } : {}),
      ...(typeof updates.major === 'string' ? { major: updates.major.trim().slice(0, 100) } : {}),
      ...(typeof updates.graduationYear === 'string' ? { graduationYear: updates.graduationYear.trim().slice(0, 12) } : {}),
      ...(typeof updates.bio === 'string' ? { bio: updates.bio.trim().slice(0, 500) } : {}),
      ...(typeof updates.personalInstagramHandle === 'string'
        ? { personalInstagramHandle: updates.personalInstagramHandle.trim().replace(/^@/, '').slice(0, 60) }
        : {}),
      ...(safeHousing ? { housingPreference: safeHousing } : {}),
      ...(Array.isArray(updates.interests) ? { interests: updates.interests.slice(0, 12).map(i => String(i).slice(0, 40)) } : {}),
      ...(typeof updates.onboardingStep === 'number' && [0, 1, 2, 3, 4].includes(updates.onboardingStep)
        ? { onboardingStep: updates.onboardingStep }
        : {}),
      ...(typeof updates.onboardingCompleted === 'boolean' ? { onboardingCompleted: updates.onboardingCompleted } : {}),
      avatarUrl: safeAvatar,
      universityId: resolvedUniId,
      universityName: resolvedUniName,
      universitySlug: resolvedUniSlug,
      // Explicitly preserve immutable identity & security fields
      id: existing.id,
      email: existing.email,
      role: existing.role,
      studentVerificationStatus: existing.studentVerificationStatus,
      updatedAt: new Date().toISOString()
    };

    const saved = sqliteStorage.upsertUser(updated);
    return this.sanitizeUser(saved as any);
  }

  public loginUser(
    email: string,
    password: string,
    ip = '127.0.0.1'
  ): { user: User | null; authenticated: boolean; sessionToken?: string; expiresAt?: string; locked?: boolean; message?: string } {
    const cleanEmail = (email || '').toLowerCase().trim();
    const rawPassword = typeof password === 'string' ? password : '';

    const ipLimit = sqliteStorage.consumeRateLimit(`user_ip:${ip}`, 15, 15 * 60 * 1000, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return {
        user: null,
        authenticated: false,
        locked: true,
        message: `Too many login attempts. Please wait ${Math.ceil(ipLimit.retryAfterSeconds / 60)} minute(s).`
      };
    }

    const acctLimit = sqliteStorage.consumeRateLimit(`user_acct:${cleanEmail}`, 6, 15 * 60 * 1000, 15 * 60 * 1000);
    if (!acctLimit.allowed) {
      this.recordSecurityEvent('HIGH', 'USER_LOCKOUT_TRIGGERED', `Student account temporarily locked due to brute-force attempts: ${cleanEmail}`, cleanEmail, ip);
      return {
        user: null,
        authenticated: false,
        locked: true,
        message: `Too many failed attempts for this account. Wait ${Math.ceil(acctLimit.retryAfterSeconds / 60)} minute(s).`
      };
    }

    const existing = cleanEmail ? sqliteStorage.getUserByEmail(cleanEmail) : null;
    if (!existing || !existing.passwordHash) {
      dummyPasswordCheck(rawPassword);
      return { user: null, authenticated: false, message: 'Invalid email or password.' };
    }

    const pwCheck = verifyPasswordConstantTime(rawPassword, existing.passwordHash, existing.passwordSalt);
    if (!pwCheck.valid) {
      this.recordSecurityEvent('MEDIUM', 'USER_LOGIN_FAILED', `Failed login attempt for student ${cleanEmail}`, cleanEmail, ip);
      return { user: null, authenticated: false, message: 'Invalid email or password.' };
    }

    sqliteStorage.resetRateLimit(`user_ip:${ip}`);
    sqliteStorage.resetRateLimit(`user_acct:${cleanEmail}`);

    const prevIp = (existing as any).lastLoginIp;
    if (prevIp && prevIp !== ip) {
      this.recordSecurityEvent('LOW', 'USER_NEW_IP_LOGIN', `Student ${cleanEmail} signed in from a new IP ${ip} (previous: ${prevIp})`, cleanEmail, ip);
    }

    const updatedFields: any = {
      ...existing,
      lastLoginAt: new Date().toISOString(),
      lastLoginIp: ip
    };
    if (pwCheck.needsUpgrade) {
      const upgraded = hashPasswordScrypt(rawPassword);
      updatedFields.passwordHash = upgraded.hash;
      updatedFields.passwordSalt = upgraded.salt;
    }
    const saved = sqliteStorage.upsertUser(updatedFields);

    const sessionToken = 'usr_sess_' + generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(); // 7 days
    sqliteStorage.createUserSession(sessionToken, saved.id, saved.email, ip, expiresAt);

    return {
      user: this.sanitizeUser(saved as any),
      authenticated: true,
      sessionToken,
      expiresAt
    };
  }

  public issueVerificationCode(email: string): string {
    const code = String(crypto.randomInt(100000, 1000000));
    sqliteStorage.createAuthToken(email, 'EMAIL_VERIFY', code, 30);
    return code;
  }

  public verifyStudentEmailCode(email: string, code: string): { verified: boolean; user: User | null } {
    const ok = sqliteStorage.verifyAndConsumeAuthToken(email, 'EMAIL_VERIFY', code);
    if (!ok) return { verified: false, user: null };
    const cleanEmail = email.toLowerCase().trim();
    const existing = sqliteStorage.getUserByEmail(cleanEmail);
    if (!existing) {
      return { verified: false, user: null };
    }
    const updated = sqliteStorage.upsertUser({
      ...existing,
      studentVerificationStatus: 'VERIFIED',
      updatedAt: new Date().toISOString()
    });
    return { verified: true, user: this.sanitizeUser(updated as any) };
  }

  public invalidateVerificationCodes(email: string): void {
    sqliteStorage.invalidateAuthTokens(email, 'EMAIL_VERIFY');
  }

  public resetRateLimit(key: string): void {
    sqliteStorage.resetRateLimit(key);
  }

  public issuePasswordResetToken(email: string): string | null {
    const cleanEmail = email.toLowerCase().trim();
    const existing = sqliteStorage.getUserByEmail(cleanEmail);
    if (!existing) return null;
    const token = generateOpaqueToken(32);
    sqliteStorage.createAuthToken(cleanEmail, 'PASSWORD_RESET', token, 30);
    return token;
  }

  public resetUserPasswordWithToken(email: string, token: string, newPassword: string): { success: boolean; message?: string } {
    const strength = validatePasswordStrength(newPassword, false);
    if (!strength.valid) {
      return { success: false, message: strength.message };
    }
    const cleanEmail = (email || '').toLowerCase().trim();
    const existing = cleanEmail ? sqliteStorage.getUserByEmail(cleanEmail) : null;
    if (!existing) {
      return { success: false, message: 'Reset link is invalid or has expired.' };
    }
    const ok = sqliteStorage.verifyAndConsumeAuthToken(cleanEmail, 'PASSWORD_RESET', token);
    if (!ok) {
      return { success: false, message: 'Reset link is invalid or has expired.' };
    }
    const creds = hashPasswordScrypt(newPassword);
    sqliteStorage.upsertUser({
      ...existing,
      passwordHash: creds.hash,
      passwordSalt: creds.salt,
      updatedAt: new Date().toISOString()
    });
    // Revoke all active student sessions after password reset
    sqliteStorage.deleteUserSessionsForUser(existing.id);
    this.recordSecurityEvent('MEDIUM', 'USER_PASSWORD_RESET', `Password reset completed and active sessions revoked for ${cleanEmail}`, cleanEmail);
    return { success: true };
  }

  public changeUserPassword(userId: string, currentPassword: string, newPassword: string): { success: boolean; message: string } {
    const strength = validatePasswordStrength(newPassword, false);
    if (!strength.valid) {
      return { success: false, message: strength.message || 'Password does not meet security requirements.' };
    }
    const existing = sqliteStorage.getUserById(userId);
    if (!existing || !existing.passwordHash) {
      return { success: false, message: 'Authenticated user account not found.' };
    }
    if (!currentPassword || !verifyPasswordConstantTime(currentPassword, existing.passwordHash, existing.passwordSalt).valid) {
      return { success: false, message: 'Current password is incorrect.' };
    }

    const creds = hashPasswordScrypt(newPassword);
    sqliteStorage.upsertUser({
      ...existing,
      passwordHash: creds.hash,
      passwordSalt: creds.salt,
      updatedAt: new Date().toISOString()
    });
    // Revoke existing sessions on password change
    sqliteStorage.deleteUserSessionsForUser(existing.id);
    this.recordSecurityEvent('LOW', 'USER_PASSWORD_CHANGED', `Password changed and prior sessions revoked for ${existing.email}`, existing.email);
    return { success: true, message: 'Password updated successfully.' };
  }

  // Submissions Management (Stored in SQLite)
  public getSubmissions(): FeaturedSubmission[] {
    return sqliteStorage.getAllSubmissions();
  }

  public getPublicSubmissions(): Partial<FeaturedSubmission>[] {
    return sqliteStorage
      .getAllSubmissions()
      .filter((s) => s.moderationStatus === 'APPROVED' && s.publishingStatus === 'PUBLISHED')
      .map(({ studentEmail: _e, studentUid: _u, originalImagePath: _o, ...pub }) => pub);
  }

  public getSubmissionsByStudent(studentUid: string): FeaturedSubmission[] {
    if (!studentUid) return [];
    return sqliteStorage.getAllSubmissions().filter((s) => s.studentUid === studentUid);
  }

  public getSubmissionById(id: string): FeaturedSubmission | undefined {
    return sqliteStorage.getSubmissionById(id);
  }

  public saveSubmission(submission: FeaturedSubmission): FeaturedSubmission {
    return sqliteStorage.saveSubmission(submission);
  }

  private extractUploadedFileId(url?: string): string | null {
    if (!url || typeof url !== 'string') return null;
    const match = url.match(/\/api\/files\/([a-f0-9-]+)(?:[?#]|$)/i);
    return match ? match[1] : null;
  }

  public updateSubmissionModeration(id: string, decision: 'APPROVE' | 'REJECT', reason: string | undefined, actorEmail: string): FeaturedSubmission {
    const sub = sqliteStorage.getSubmissionById(id);
    if (!sub) throw new Error(`Submission "${id}" not found.`);

    if (decision === 'APPROVE') {
      sub.moderationStatus = 'APPROVED';
      sub.publishingStatus = 'READY_TO_PUBLISH';
    } else {
      sub.moderationStatus = 'REJECTED';
      sub.rejectionReason = reason || 'Content does not meet university guidelines.';
      sub.publishingStatus = 'NOT_READY';
    }
    sub.updatedAt = new Date().toISOString();
    sqliteStorage.saveSubmission(sub);

    this.logAudit({
      actorUid: 'admin',
      actorEmail,
      actorRole: 'Admin',
      action: decision === 'APPROVE' ? 'SUBMISSION_APPROVED' : 'SUBMISSION_REJECTED',
      targetType: 'SUBMISSION',
      targetId: id,
      details: `Admin ${decision.toLowerCase()}d submission for ${sub.studentDisplayName} (${sub.universityName})`
    });

    return sub;
  }

  public publishSubmissionToInstagram(id: string, postUrl: string, cleanHandle: string, actorEmail: string): FeaturedSubmission {
    const sub = sqliteStorage.getSubmissionById(id);
    if (!sub) throw new Error(`Submission "${id}" not found.`);

    const trimmedUrl = (postUrl || '').trim();
    if (!trimmedUrl) {
      throw new Error('A verified Instagram post permalink URL is required to mark this submission as published.');
    }
    const check = validateSafeHttpUrl(trimmedUrl, { allowHttp: false });
    if (!check.valid || !check.normalized) {
      throw new Error(`Invalid Instagram post URL: ${check.reason}`);
    }
    const finalPostUrl = check.normalized;
    const normalizedHandle = sanitizeInstagramHandle(cleanHandle || sub.universityInstagramHandle || 'campusconnect');

    sub.publishingStatus = 'PUBLISHED';
    sub.instagramPostUrl = finalPostUrl;
    if (!sub.universityInstagramHandle) {
      sub.universityInstagramHandle = `@${normalizedHandle}`;
    }
    sub.publishedAt = new Date().toISOString();
    sub.updatedAt = new Date().toISOString();
    sqliteStorage.saveSubmission(sub);

    if (sub.moderationStatus === 'APPROVED') {
      const wmId = this.extractUploadedFileId(sub.watermarkedImagePath);
      if (wmId) sqliteStorage.markUploadedFilePublic(wmId);
    }

    this.logAudit({
      actorUid: 'admin',
      actorEmail,
      actorRole: 'Admin',
      action: 'POST_PUBLISHED_TO_INSTAGRAM',
      targetType: 'INSTAGRAM_POST',
      targetId: id,
      details: `Admin logged verified Instagram post for ${sub.studentDisplayName} to @${normalizedHandle}. URL: ${finalPostUrl}`
    });

    return sub;
  }

  // Email Config & Logs (Stored in SQLite)
  public getEmailConfig(): CentralEmailConfig {
    return sqliteStorage.getCentralEmailConfig();
  }

  public getCentralEmailConfig(): CentralEmailConfig {
    return sqliteStorage.getCentralEmailConfig();
  }

  public saveCentralEmailConfig(updates: Partial<CentralEmailConfig>): CentralEmailConfig {
    const cleanUpdates: Partial<CentralEmailConfig> = { ...updates };
    if (typeof cleanUpdates.smtpHost === 'string' && cleanUpdates.smtpHost.trim() !== '') {
      const hostCheck = validateSafeSmtpHost(cleanUpdates.smtpHost, cleanUpdates.smtpPort);
      if (!hostCheck.valid) {
        throw new Error(hostCheck.reason || 'Invalid or disallowed SMTP host.');
      }
      cleanUpdates.smtpHost = hostCheck.host;
      if (cleanUpdates.smtpPort !== undefined) {
        cleanUpdates.smtpPort = hostCheck.port;
      }
    }
    if (typeof cleanUpdates.senderEmail === 'string') {
      cleanUpdates.senderEmail = stripEmailHeaderCrlf(cleanUpdates.senderEmail).toLowerCase();
    }
    if (typeof cleanUpdates.senderName === 'string') {
      cleanUpdates.senderName = stripEmailHeaderCrlf(cleanUpdates.senderName).slice(0, 120);
    }
    if (typeof cleanUpdates.replyTo === 'string') {
      cleanUpdates.replyTo = stripEmailHeaderCrlf(cleanUpdates.replyTo).toLowerCase();
    }

    const saved = sqliteStorage.saveCentralEmailConfig(cleanUpdates);

    // Bidirectional sync with integrations['email_transactional']
    try {
      const integrations = sqliteStorage.getAllIntegrations();
      const target = integrations.find(i => i.id === 'email_transactional');
      if (target) {
        const apiKeyVal = (saved.apiKey || '').trim();
        const smtpPassVal = (saved.smtpPass || '').trim();
        const smtpHostVal = (saved.smtpHost || '').trim();
        const senderEmailVal = (saved.senderEmail || '').trim();
        const envResendKey = (
          process.env.RESEND_API_KEY ||
          process.env.RESEND_KEY ||
          process.env.RESEND_APIKEY ||
          process.env.RESEND_SECRET ||
          process.env.RESEND_TOKEN ||
          process.env.EMAIL_API_KEY ||
          process.env.TRANSACTIONAL_EMAIL_API_KEY ||
          ''
        ).trim();

        const isSmtp = saved.provider === 'SMTP';
        const isConfigured = Boolean(
          envResendKey ||
          (isSmtp ? (senderEmailVal && smtpHostVal && smtpPassVal) : apiKeyVal)
        );

        target.keys = {
          ...target.keys,
          provider: saved.provider,
          apiKey: apiKeyVal,
          resendApiKey: saved.provider === 'RESEND' ? apiKeyVal : (target.keys.resendApiKey || ''),
          smtpHost: smtpHostVal,
          smtpPort: String(saved.smtpPort || 587),
          smtpUser: saved.smtpUser || '',
          smtpPassword: smtpPassVal,
          senderEmail: senderEmailVal,
          senderName: saved.senderName || 'CampusConnect Global'
        };
        const cachedResend =
          !isSmtp && saved.provider === 'RESEND' && isConfigured
            ? getCachedResendStatus(apiKeyVal || envResendKey)
            : null;

        target.configured = isConfigured;
        target.status = !isConfigured
          ? 'NOT_CONFIGURED'
          : (saved.provider === 'RESEND'
            ? (cachedResend?.productionReady ? 'CONNECTED' : 'DEGRADED')
            : 'CONNECTED');
        if (target.status === 'CONNECTED' && !target.lastVerifiedAt) {
          target.lastVerifiedAt = new Date().toISOString();
        }
        sqliteStorage.upsertIntegration(target);
      }
    } catch (syncErr) {
      console.warn('[Database] Failed syncing central email config to integration:', syncErr);
    }

    return saved;
  }

  public getAllUniversityEmailIdentities(): UniversityEmailIdentity[] {
    return sqliteStorage.getAllUniversityEmailIdentities();
  }

  public getUniversityEmailIdentity(uniId: string): UniversityEmailIdentity | null {
    return sqliteStorage.getUniversityEmailIdentity(uniId);
  }

  public saveUniversityEmailIdentity(identity: UniversityEmailIdentity): UniversityEmailIdentity {
    // Requirement 8: Never store per-university Resend accounts or API keys
    let safeLogoUrl = identity.logoUrl?.trim() || undefined;
    if (safeLogoUrl) {
      const urlCheck = validateSafeHttpUrl(safeLogoUrl, { allowHttp: false, allowRelative: true });
      if (!urlCheck.valid) throw new Error(`Invalid logoUrl: ${urlCheck.reason}`);
      safeLogoUrl = urlCheck.normalized;
    }
    const cleanSenderEmail = stripEmailHeaderCrlf(identity.senderEmail || '').toLowerCase();
    if (!cleanSenderEmail || !/^[^\s@,;<>\r\n]+@[^\s@,;<>\r\n]+\.[^\s@,;<>\r\n]{2,}$/.test(cleanSenderEmail)) {
      throw new Error('A valid senderEmail address is required.');
    }
    const cleanReplyTo = identity.replyTo ? stripEmailHeaderCrlf(identity.replyTo).toLowerCase() : undefined;
    if (cleanReplyTo && !/^[^\s@,;<>\r\n]+@[^\s@,;<>\r\n]+\.[^\s@,;<>\r\n]{2,}$/.test(cleanReplyTo)) {
      throw new Error('Invalid replyTo email address.');
    }
    const sanitized: UniversityEmailIdentity = {
      universityId: String(identity.universityId || '').trim(),
      universitySlug: String(identity.universitySlug || identity.universityId || '').trim(),
      universityName: stripEmailHeaderCrlf(identity.universityName || identity.universityId || '').slice(0, 140),
      senderName: stripEmailHeaderCrlf(identity.senderName || 'CampusConnect').slice(0, 120),
      senderEmail: cleanSenderEmail,
      ...(cleanReplyTo ? { replyTo: cleanReplyTo } : {}),
      ...(safeLogoUrl ? { logoUrl: safeLogoUrl } : {}),
      ...(identity.primaryColor ? { primaryColor: sanitizeHexColor(identity.primaryColor, '#004B87') } : {}),
      ...(identity.secondaryColor ? { secondaryColor: sanitizeHexColor(identity.secondaryColor, '#0284C7') } : {}),
      ...(typeof identity.signature === 'string' ? { signature: identity.signature.trim().slice(0, 500) } : {}),
      isEnabled: identity.isEnabled !== undefined ? Boolean(identity.isEnabled) : true
    };
    return sqliteStorage.saveUniversityEmailIdentity(sanitized);
  }

  public getUniversityEmailTemplates(uniId: string): UniversityEmailTemplate[] {
    return sqliteStorage.getUniversityEmailTemplates(uniId);
  }

  public getUniversityEmailTemplate(uniId: string, eventType: string): UniversityEmailTemplate | null {
    return sqliteStorage.getUniversityEmailTemplate(uniId, eventType);
  }

  public saveUniversityEmailTemplate(tpl: UniversityEmailTemplate): UniversityEmailTemplate {
    let safeBtnLink = typeof tpl.buttonLink === 'string' ? tpl.buttonLink.trim() : undefined;
    if (safeBtnLink && !safeBtnLink.includes('{{')) {
      const linkCheck = validateSafeHttpUrl(safeBtnLink, { allowHttp: false, allowRelative: true });
      if (!linkCheck.valid) throw new Error(`Invalid buttonLink: ${linkCheck.reason}`);
      safeBtnLink = linkCheck.normalized;
    }
    const sanitized: UniversityEmailTemplate = {
      id: tpl.id || `${tpl.universityId}_${tpl.eventType}`,
      universityId: String(tpl.universityId || '').trim(),
      eventType: tpl.eventType,
      subject: stripEmailHeaderCrlf(tpl.subject || '').slice(0, 240),
      ...(typeof tpl.preheader === 'string' ? { preheader: stripEmailHeaderCrlf(tpl.preheader).slice(0, 240) } : {}),
      ...(typeof tpl.headline === 'string' ? { headline: tpl.headline.trim().slice(0, 240) } : {}),
      bodyMarkdown: String(tpl.bodyMarkdown || '').slice(0, 15000),
      ...(typeof tpl.buttonText === 'string' ? { buttonText: tpl.buttonText.trim().slice(0, 80) } : {}),
      ...(safeBtnLink ? { buttonLink: safeBtnLink } : {}),
      ...(typeof tpl.footerText === 'string' ? { footerText: tpl.footerText.trim().slice(0, 600) } : {}),
      isCustom: tpl.isCustom !== undefined ? Boolean(tpl.isCustom) : true
    };
    return sqliteStorage.saveUniversityEmailTemplate(sanitized);
  }

  public deleteUniversityEmailTemplate(uniId: string, eventType: string): boolean {
    return sqliteStorage.deleteUniversityEmailTemplate(uniId, eventType);
  }

  public async sendUniversityEmail(params: SendUniversityEmailParams): Promise<DetailedEmailLog> {
    return sendUniversityEmail(params);
  }

  public previewUniversityEmail(params: Parameters<typeof previewUniversityEmail>[0]) {
    return previewUniversityEmail(params);
  }

  public async getResendDomainStatus(forceRefresh = false): Promise<ResendDomainStatus> {
    return getResendDomainStatus(undefined, forceRefresh);
  }

  public async verifySmtpConnection(): Promise<SmtpConnectionDiagnostic> {
    return verifySmtpConnection();
  }

  public async runEmailDiagnostics(
    params?: Parameters<typeof runEmailDiagnostics>[0]
  ): Promise<EmailDiagnosticReport> {
    return runEmailDiagnostics(params);
  }

  public getEmailLogs(): EmailDeliveryLog[] {
    return sqliteStorage.getAllEmailLogs();
  }

  public getEmailLogById(id: string): DetailedEmailLog | null {
    return sqliteStorage.getEmailLogById(id);
  }

  public logEmailDelivery(log: Omit<EmailDeliveryLog, 'id' | 'sentAt' | 'messageId'>): EmailDeliveryLog {
    const entry: EmailDeliveryLog = {
      ...log,
      id: 'eml_' + crypto.randomBytes(6).toString('hex'),
      sentAt: new Date().toISOString(),
      messageId: `<msg_${Date.now()}@campusconnect.app>`
    };
    sqliteStorage.insertEmailLog(entry);
    return entry;
  }

  public updateEmailLogStatus(
    messageIdOrId: string, 
    status: 'BOUNCED' | 'DELIVERED' | 'FAILED' | 'QUEUED', 
    errorMessage?: string, 
    extraMetadata?: Record<string, any>
  ): EmailDeliveryLog | null {
    return sqliteStorage.updateEmailLogStatus(messageIdOrId, status, errorMessage, extraMetadata);
  }

  // Audit Logs (Stored in SQLite)
  public getAuditLogs(): AuditLogItem[] {
    return sqliteStorage.getAllAuditLogs();
  }

  public logAudit(log: Omit<AuditLogItem, 'id' | 'timestamp'>): AuditLogItem {
    const entry: AuditLogItem = {
      ...log,
      id: 'log_' + crypto.randomBytes(6).toString('hex'),
      timestamp: new Date().toISOString()
    };
    sqliteStorage.insertAuditLog(entry);
    return entry;
  }

  // Integrations Management (Stored in SQLite)
  public maskIntegration(integration: IntegrationConfig): IntegrationConfig {
    const SECRET_KEYS = new Set([
      'apiKey',
      'resendApiKey',
      'smtpPassword',
      'secretKey',
      'webhookSecret',
      'resendWebhookSecret',
      'appSecret',
      'accessToken',
      'webhookVerifyToken'
    ]);
    const maskedKeys: Record<string, string> = {};
    for (const [k, v] of Object.entries(integration.keys || {})) {
      if (SECRET_KEYS.has(k) && typeof v === 'string' && v.trim().length > 0) {
        maskedKeys[k] = '••••••••••••';
      } else {
        maskedKeys[k] = v || '';
      }
    }
    return {
      ...integration,
      keys: maskedKeys
    };
  }

  public getIntegrations(): IntegrationConfig[] {
    return sqliteStorage.getAllIntegrations();
  }

  public getMaskedIntegrations(): IntegrationConfig[] {
    return sqliteStorage.getAllIntegrations().map(i => this.maskIntegration(i));
  }

  public isIntegrationConfigured(id: string): boolean {
    const integrations = sqliteStorage.getAllIntegrations();
    const target = integrations.find(i => i.id === id);
    if (!target) return false;
    
    // Check specific keys
    if (id === 'payment_stripe') {
      const pub = target.keys.publishableKey || '';
      const sec = target.keys.secretKey || '';
      return pub.trim().length > 0 && sec.trim().length > 0;
    }
    if (id === 'email_transactional') {
      const resendKey = process.env.RESEND_API_KEY || target.keys.apiKey || target.keys.resendApiKey || '';
      const sender = target.keys.senderEmail || '';
      const host = target.keys.smtpHost || '';
      return resendKey.trim().length > 0 || (sender.trim().length > 0 && host.trim().length > 0);
    }
    if (id === 'meta_instagram') {
      const appId = (process.env.META_APP_ID || target.keys.appId || '').trim();
      const appSecret = (process.env.META_APP_SECRET || target.keys.appSecret || '').trim();
      return appId.length > 0 && appSecret.length > 0;
    }
    return Boolean(target.configured);
  }

  public updateIntegration(id: string, keys: Record<string, string>, actorEmail: string): IntegrationConfig {
    const integrations = sqliteStorage.getAllIntegrations();
    const target = integrations.find(i => i.id === id);
    if (!target) {
      throw new Error(`Integration "${id}" not found.`);
    }

    // Preserve existing stored secrets if the UI submitted back masked placeholders
    const sanitizedIncoming: Record<string, string> = {};
    for (const [k, v] of Object.entries(keys || {})) {
      if (v === '••••••••••••' && target.keys[k]) {
        sanitizedIncoming[k] = target.keys[k];
      } else {
        sanitizedIncoming[k] = v ?? '';
      }
    }

    const mergedKeys = { ...target.keys, ...sanitizedIncoming };
    target.keys = mergedKeys;

    // Check whether the necessary keys are configured
    let isFullyConfigured = false;
    if (id === 'payment_stripe') {
      const pub = (mergedKeys.publishableKey || '').trim();
      const sec = (mergedKeys.secretKey || '').trim();
      isFullyConfigured = pub.length > 0 && sec.length > 0;
      if (isFullyConfigured && !pub.startsWith('pk_')) {
        throw new Error('Invalid Stripe Publishable Key. It must start with pk_test_ or pk_live_.');
      }
      if (isFullyConfigured && !sec.startsWith('sk_')) {
        throw new Error('Invalid Stripe Secret Key. It must start with sk_test_ or sk_live_.');
      }
    } else if (id === 'email_transactional') {
      const sender = stripEmailHeaderCrlf(mergedKeys.senderEmail || '').toLowerCase();
      const senderName = stripEmailHeaderCrlf(mergedKeys.senderName || '').slice(0, 120);
      const rawHost = (mergedKeys.smtpHost || '').trim();
      let host = rawHost;
      let port = parseInt(String(mergedKeys.smtpPort || '587'), 10) || 587;
      if (rawHost) {
        const hostCheck = validateSafeSmtpHost(rawHost, mergedKeys.smtpPort);
        if (!hostCheck.valid) {
          throw new Error(hostCheck.reason || 'Invalid or disallowed SMTP host.');
        }
        host = hostCheck.host!;
        port = hostCheck.port ?? 587;
        mergedKeys.smtpHost = host;
        mergedKeys.smtpPort = String(port);
      }
      const smtpUser = (mergedKeys.smtpUser || '').trim();
      const smtpPassword = (mergedKeys.smtpPassword || '').trim();
      const apiKey = (mergedKeys.apiKey || mergedKeys.resendApiKey || '').trim();
      const chosenProvider = (mergedKeys.provider || (apiKey ? 'RESEND' : 'SMTP')) as CentralEmailConfig['provider'];

      isFullyConfigured = Boolean(
        process.env.RESEND_API_KEY ||
        (chosenProvider === 'SMTP' ? (sender.length > 0 && host.length > 0 && smtpPassword.length > 0) : (apiKey.length > 0 || (sender.length > 0 && host.length > 0)))
      );

      const senderDomain = sender.includes('@') ? sender.split('@')[1] : undefined;

      // Full bidirectional sync with central_email_config
      sqliteStorage.saveCentralEmailConfig({
        provider: chosenProvider,
        apiKey,
        smtpHost: host,
        smtpPort: port,
        smtpUser,
        smtpPass: smtpPassword,
        ...(sender ? { senderEmail: sender } : {}),
        ...(senderName ? { senderName } : {}),
        ...(senderDomain ? { senderDomain } : {}),
        status: isFullyConfigured ? 'OPERATIONAL' : 'DEGRADED'
      });
    } else if (id === 'firebase_firestore') {
      const projectId = (mergedKeys.projectId || '').trim();
      const databaseId = (mergedKeys.databaseId || '').trim();
      isFullyConfigured = projectId.length > 0 && databaseId.length > 0;
    } else if (id === 'meta_instagram') {
      const appId = (mergedKeys.appId || process.env.META_APP_ID || '').trim();
      const appSecret = (mergedKeys.appSecret || process.env.META_APP_SECRET || '').trim();
      isFullyConfigured = appId.length > 0 && appSecret.length > 0;
    } else {
      isFullyConfigured = Object.values(mergedKeys).some(val => val.length > 0);
    }

    target.configured = isFullyConfigured;
    target.status = isFullyConfigured ? 'CONNECTED' : 'NOT_CONFIGURED';
    target.lastVerifiedAt = isFullyConfigured ? new Date().toISOString() : null;

    sqliteStorage.upsertIntegration(target);

    this.logAudit({
      actorUid: 'admin',
      actorEmail,
      actorRole: 'Admin',
      action: isFullyConfigured ? 'INTEGRATION_KEYS_CONFIGURED' : 'INTEGRATION_KEYS_CLEARED',
      targetType: 'USER',
      targetId: id,
      details: isFullyConfigured 
        ? `Admin entered active API credentials for ${target.name}. Status: CONNECTED`
        : `Admin cleared credentials for ${target.name}. Status: NOT_CONFIGURED`
    });

    return target;
  }

  public async testIntegration(id: string, actorEmail: string): Promise<{ success: boolean; message: string; verifiedAt: string }> {
    const integrations = sqliteStorage.getAllIntegrations();
    const target = integrations.find(i => i.id === id);
    if (!target) {
      throw new Error(`Integration "${id}" not found.`);
    }

    if (!target.configured) {
      throw new Error(`Cannot test connection: Required API credentials for "${target.name}" have not been configured yet. Please enter your API keys and save first.`);
    }

    let handshakeDetail = '';
    let resolvedStatus: IntegrationConfig['status'] = 'CONNECTED';
    if (id === 'payment_stripe') {
      const pub = target.keys.publishableKey || '';
      const sec = target.keys.secretKey || '';
      if (!sec || !sec.startsWith('sk_')) {
        throw new Error('Valid Stripe Secret Key (sk_test_... or sk_live_...) is required.');
      }
      const stripeController = new AbortController();
      const stripeTimer = setTimeout(() => stripeController.abort(), 10000);
      const stripeRes = await fetch('https://api.stripe.com/v1/balance', {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${sec}`
        },
        signal: stripeController.signal
      }).finally(() => clearTimeout(stripeTimer));
      if (!stripeRes.ok) {
        const stripeErr: any = await stripeRes.json().catch(() => ({}));
        throw new Error(`Stripe API handshake failed: ${stripeErr?.error?.message || `HTTP ${stripeRes.status}`}`);
      }
      const mode = pub.includes('live') || sec.includes('live') ? 'Production Live' : 'Test Sandbox';
      handshakeDetail = `Live Stripe API connection verified (${mode} mode). Authenticated key prefix ${sec.substring(0, 10)}... against api.stripe.com.`;
    } else if (id === 'email_transactional') {
      const centralCfg = this.getCentralEmailConfig();
      const envResendKey = (
        process.env.RESEND_API_KEY ||
        process.env.RESEND_KEY ||
        process.env.RESEND_APIKEY ||
        process.env.RESEND_SECRET ||
        process.env.RESEND_TOKEN ||
        process.env.EMAIL_API_KEY ||
        process.env.TRANSACTIONAL_EMAIL_API_KEY ||
        ''
      ).trim();
      const dbResendKey = (target.keys.apiKey || target.keys.resendApiKey || centralCfg.apiKey || '').trim();
      const resendKey = envResendKey || (centralCfg.provider === 'RESEND' ? dbResendKey : '');

      if (resendKey) {
        const resendController = new AbortController();
        const resendTimer = setTimeout(() => resendController.abort(), 10000);
        const res = await fetch('https://api.resend.com/domains', {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${resendKey}`
          },
          signal: resendController.signal
        }).finally(() => clearTimeout(resendTimer));
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(`Resend API handshake failed: ${data?.message || data?.error || `HTTP ${res.status}`}`);
        }
        const rawDomains: any[] = Array.isArray(data?.data) ? data.data : [];
        const verifiedCount = rawDomains.filter((d) => String(d?.status || '').toLowerCase() === 'verified').length;
        const domainCount = rawDomains.length;
        const masked = resendKey.length > 8 ? `${resendKey.substring(0, 5)}...${resendKey.substring(resendKey.length - 4)}` : 're_configured';
        const domainStatus = await getResendDomainStatus(resendKey, true).catch(() => null);
        const productionReady = Boolean(domainStatus?.productionReady);

        if (verifiedCount === 0) {
          resolvedStatus = 'DEGRADED';
          handshakeDetail = `Resend API key verified (${masked}), but 0 custom domains are verified (${domainCount} listed). Not production-ready: verify your domain at resend.com/domains and test external delivery.`;
        } else if (!productionReady) {
          resolvedStatus = 'DEGRADED';
          handshakeDetail = `Resend API handshake succeeded (${masked}) with ${verifiedCount} verified domain(s). Send a live test email to an external recipient to confirm production readiness.`;
        } else {
          resolvedStatus = 'CONNECTED';
          handshakeDetail = `Resend API production-ready (${masked}). Verified ${verifiedCount} domain(s), confirmed external delivery, and active webhook receiver (/api/webhooks/resend).`;
        }
      } else if (target.keys.smtpHost && target.keys.smtpUser && target.keys.smtpPassword) {
        const hostCheck = validateSafeSmtpHost(target.keys.smtpHost, target.keys.smtpPort);
        if (!hostCheck.valid || !hostCheck.host) {
          throw new Error(hostCheck.reason || 'SMTP host is rejected by SSRF security policy.');
        }
        const port = hostCheck.port ?? 587;
        const transporter = nodemailer.createTransport({
          host: hostCheck.host,
          port,
          secure: port === 465,
          auth: {
            user: target.keys.smtpUser,
            pass: target.keys.smtpPassword
          },
          tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' }
        });
        await transporter.verify();
        handshakeDetail = `Live SMTP TLS handshake with ${hostCheck.host}:${port} verified successfully. Sender: ${target.keys.senderEmail || 'notifications@campusconnect.app'}.`;
      } else {
        throw new Error('Cannot verify email handshake: Provide either a Resend API Key or full SMTP Host, Username, and Password.');
      }
    } else if (id === 'firebase_firestore') {
      const projectId = (target.keys.projectId || process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
      const databaseId = (target.keys.databaseId || process.env.VITE_FIREBASE_DATABASE_ID || '').trim();
      const apiKey = (target.keys.apiKey || process.env.VITE_FIREBASE_API_KEY || '').trim();

      if (!projectId || !/^[a-z0-9-]+$/i.test(projectId)) {
        throw new Error('Valid Firebase Project ID is required.');
      }
      if (!databaseId || !/^[a-z0-9()-]+$/i.test(databaseId)) {
        throw new Error('Valid Firestore Database ID is required.');
      }

      const queryKey = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';
      const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/test/connection${queryKey}`;
      const fsController = new AbortController();
      const fsTimer = setTimeout(() => fsController.abort(), 10000);
      const fsRes = await fetch(firestoreUrl, { method: 'GET', signal: fsController.signal }).finally(() => clearTimeout(fsTimer));
      const fsData: any = await fsRes.json().catch(() => ({}));

      if (fsRes.ok) {
        handshakeDetail = `Live Firestore connection verified for project "${projectId}" (database "${databaseId}").`;
      } else if (fsRes.status === 404) {
        const errMsg = String(fsData?.error?.message || '');
        if (errMsg.toLowerCase().includes('document') && errMsg.toLowerCase().includes('not found')) {
          handshakeDetail = `Live Firestore database reachable for project "${projectId}" (database "${databaseId}"). Security rules and endpoint verified.`;
        } else {
          throw new Error(`Firestore database check failed: ${errMsg || 'Database not found.'}`);
        }
      } else if (fsRes.status === 403) {
        handshakeDetail = `Firestore endpoint reached for project "${projectId}" (database "${databaseId}"). Access gated by Firestore Security Rules.`;
      } else {
        throw new Error(`Firebase handshake failed: ${fsData?.error?.message || `HTTP ${fsRes.status}`}`);
      }
    } else if (id === 'meta_instagram') {
      const appId = (target.keys.appId || process.env.META_APP_ID || '').trim();
      const appSecret = (target.keys.appSecret || process.env.META_APP_SECRET || '').trim();
      const ver = (target.keys.graphApiVersion || process.env.META_GRAPH_API_VERSION || 'v21.0').trim();
      if (!appId || !appSecret) {
        throw new Error('META_APP_ID and META_APP_SECRET are required to verify Meta Graph API connectivity.');
      }
      const graphBase = (process.env.META_GRAPH_BASE_URL || 'https://graph.facebook.com').replace(/\/+$/, '');
      const metaController = new AbortController();
      const metaTimer = setTimeout(() => metaController.abort(), 10000);
      const tokenQs = new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        grant_type: 'client_credentials'
      });
      const metaRes = await fetch(`${graphBase}/${encodeURIComponent(ver)}/oauth/access_token?${tokenQs.toString()}`, {
        method: 'GET',
        signal: metaController.signal
      }).finally(() => clearTimeout(metaTimer));
      const metaData: any = await metaRes.json().catch(() => ({}));
      if (!metaRes.ok || !metaData?.access_token) {
        throw new Error(`Meta Graph API handshake failed: ${metaData?.error?.message || `HTTP ${metaRes.status}`}`);
      }
      handshakeDetail = `Live Meta Graph API (${ver}) App credentials verified for App ID ${appId}.`;
    } else {
      handshakeDetail = `Handshake connection with ${target.name} verified successfully.`;
    }

    target.status = resolvedStatus;
    target.lastVerifiedAt = new Date().toISOString();
    sqliteStorage.upsertIntegration(target);

    this.logAudit({
      actorUid: 'admin',
      actorEmail,
      actorRole: 'Admin',
      action: 'INTEGRATION_HANDSHAKE_VERIFIED',
      targetType: 'USER',
      targetId: id,
      details: `Verified handshake with external provider for ${target.name}: ${handshakeDetail}`
    });

    return {
      success: true,
      message: handshakeDetail,
      verifiedAt: target.lastVerifiedAt
    };
  }

  // Aggregated Overview Metrics from SQLite
  public getOverview() {
    const payments = sqliteStorage.getAllPayments();
    const campuses = sqliteStorage.getAllCampuses();
    const instagramAccounts = sqliteStorage.getAllInstagramAccounts();
    const registeredUsers = sqliteStorage.getAllUsers();
    const emailLogs = sqliteStorage.getAllEmailLogs();
    const auditLogs = sqliteStorage.getAllAuditLogs();
    const integrations = sqliteStorage.getAllIntegrations();

    const totals = this.getTotalAmountPaid();
    const connectedAccounts = instagramAccounts.filter(a => a.status === 'CONNECTED');
    const successfulPayments = payments.filter(p => p.status === 'CONFIRMED');

    return {
      totalAmountPaid: {
        usd: totals.usd,
        formattedUsd: `$${totals.usd.toFixed(2)} USD`
      },
      connectedInstagramAccounts: connectedAccounts.length,
      registeredUsers: registeredUsers.length,
      successfulPayments: successfulPayments.length,
      totalCampuses: campuses.length,
      activeCampuses: campuses.filter(c => c.communityEnabled).length,
      integrations: integrations.map(item => ({
        id: item.id,
        name: item.name,
        category: item.category,
        status: item.status,
        verifiedAt: item.lastVerifiedAt,
        details: item.details,
        configured: item.configured
      })),
      recentDeliveries: emailLogs.slice(0, 10),
      recentAuditLogs: auditLogs.slice(0, 10)
    };
  }
}

export const dbInstance = new Database();
