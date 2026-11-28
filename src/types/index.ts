export type UserRole = 'Student' | 'Admin' | 'Moderator' | 'Owner';

export interface University {
  id: string;
  name: string;
  slug: string;
  logoUrl: string;
  coverUrl?: string;
  description: string;
  location: string;
  officialWebsiteUrl: string;
  instagramProfileUrl: string;
  instagramHandle: string;
  communityEnabled: boolean;
  studentCount?: number;
  featuredCount?: number;
  established?: string;
  classYear?: string;
  primaryColor?: string;
  accentColor?: string;
  secondaryColor?: string;
  gradientFrom?: string;
  gradientTo?: string;
  tagline?: string;
  websiteRoute?: string;
  bioLink?: string;
  createdAt: string;
  updatedAt: string;
}

export type StudentVerificationStatus = 'UNVERIFIED' | 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED';
export type OnboardingStep = 0 | 1 | 2 | 3 | 4; // 0: Not Started, 1: University & Account, 2: Profile, 3: Student Verification, 4: Complete

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  avatarUrl?: string;
  universityId?: string;
  universityName?: string;
  universitySlug?: string;
  course?: string;
  major?: string;
  graduationYear?: string;
  bio?: string;
  interests?: string[];
  personalInstagramHandle?: string;
  housingPreference?: 'On Campus' | 'Off Campus' | 'Looking for Roommate' | 'Not Specified';
  friendshipPreference?: 'Study Buddy' | 'Social & Events' | 'Campus Life' | 'All';
  studentVerificationStatus?: StudentVerificationStatus;
  verificationDocumentUrl?: string;
  onboardingStep?: OnboardingStep;
  onboardingCompleted?: boolean;
  emailAlertsEnabled?: boolean;
  emailAlertPreferences?: {
    instantSubmission?: boolean;
    liveFeature?: boolean;
    classmateInteractions?: boolean;
  };
  createdAt?: string;
  updatedAt?: string;
}

export type SubmissionPaymentStatus = 
  | 'DRAFT' 
  | 'AWAITING_PAYMENT' 
  | 'PAYMENT_PENDING' 
  | 'PAYMENT_CONFIRMED' 
  | 'PAYMENT_FAILED' 
  | 'REFUND_PENDING' 
  | 'REFUNDED';

export type SubmissionModerationStatus = 
  | 'PENDING' 
  | 'UNDER_REVIEW' 
  | 'CHANGES_REQUESTED' 
  | 'APPROVED' 
  | 'REJECTED';

export type SubmissionPublishingStatus = 
  | 'NOT_READY' 
  | 'READY_TO_PUBLISH' 
  | 'PUBLISHING' 
  | 'PUBLISHED' 
  | 'PUBLISHING_FAILED';

export interface FeaturedSubmission {
  id: string;
  studentUid: string;
  studentDisplayName: string;
  studentEmail: string;
  studentAvatarUrl?: string;
  universityId: string;
  universityName: string;
  universitySlug: string;
  universityInstagramHandle: string;
  
  // Photos
  originalImagePath: string;
  watermarkedImagePath: string;
  
  // Content & Legal
  caption: string;
  publicationConsent: boolean;
  rightsConfirmed: boolean;
  termsAgreed: boolean;
  
  // States
  paymentStatus: SubmissionPaymentStatus;
  paymentReference?: string;
  paymentAmount?: number;
  moderationStatus: SubmissionModerationStatus;
  publishingStatus: SubmissionPublishingStatus;
  
  // Moderation feedback
  rejectionReason?: string;
  adminNotes?: string;
  
  // Instagram publishing output
  instagramPostUrl?: string;
  publishedAt?: string;
  
  // Timestamps
  submittedAt: string;
  updatedAt: string;

  // In-progress builder draft fields
  builderStep?: 1 | 2 | 3;
  photos?: { id: string; previewUrl: string; isCover: boolean }[];
  major?: string;
  personalInstagramHandle?: string;
  instagramHandle?: string;
  snapchatHandle?: string;
  tiktokHandle?: string;
  classYear?: string;
}

export type PaymentMethod = 'STRIPE_CARD' | 'STRIPE';

export interface PaymentRecord {
  id: string;
  submissionId: string;
  studentUid: string;
  studentName: string;
  universityId: string;
  provider: 'STRIPE_CARD' | 'STRIPE';
  providerTransactionReference: string;
  amountUsd: number; // 6.00
  currency: 'USD';
  cardLast4?: string;
  status: 'PENDING' | 'CONFIRMED' | 'FAILED' | 'REFUNDED';
  idempotencyKey: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogItem {
  id: string;
  actorUid: string;
  actorEmail?: string;
  actorRole: string;
  action: string;
  targetType: 'SUBMISSION' | 'PAYMENT' | 'UNIVERSITY' | 'CAMPUS' | 'USER' | 'INSTAGRAM_POST' | 'SYSTEM';
  targetId: string;
  details?: string;
  timestamp: string;
}

export type ActivityLogItem = AuditLogItem;

export interface NotificationItem {
  id: string;
  recipientUid: string;
  accountId?: string;
  type:
    | 'SUBMISSION_STATUS'
    | 'PAYMENT_CONFIRMED'
    | 'POST_PUBLISHED'
    | 'ACTION_REQUIRED'
    | 'SYSTEM'
    | 'COMMENT'
    | 'MESSAGE'
    | 'NEW_COMMENT'
    | 'MENTION'
    | 'NEW_MESSAGE'
    | 'PUBLISH_FAILED'
    | 'ACCOUNT_STATUS';
  title: string;
  message: string;
  relatedSubmissionId?: string;
  relatedId?: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

// Retain legacy compatibility for existing dashboard/inbox views if needed
export interface BusinessAccount {
  id: string;
  name: string;
  email: string;
  industry: string;
  createdAt: string;
  onboardingStep: number;
  onboardingCompleted: boolean;
}

export interface InstagramAccount {
  id: string;
  ownerUid?: string;
  businessId: string;
  igUserId?: string;
  pageId?: string;
  username: string;
  displayName: string;
  profilePictureUrl: string;
  accountType: 'BUSINESS' | 'CREATOR';
  followersCount: number | null;
  followingCount: number | null;
  mediaCount: number | null;
  reach28d: number | null;
  impressions28d: number | null;
  interactions28d: number | null;
  status: 'CONNECTED' | 'EXPIRING_SOON' | 'EXPIRED' | 'DISCONNECTED';
  authMode?: 'META_OAUTH' | 'MANUAL' | 'NOT_AUTHENTICATED';
  connectedAt: string;
  tokenExpiresAt: string;
  lastSyncedAt?: string;
  syncError?: string;
  permissions: string[];
  universityId?: string;
  universityName?: string;
}

export interface CommentReply {
  id: string;
  authorUsername: string;
  fromAccount?: string;
  text: string;
  timestamp: string;
  createdAt?: string;
}

export interface Comment {
  id: string;
  igCommentId?: string;
  igMediaId?: string;
  postId: string;
  postPermalink?: string;
  postThumbnail: string;
  accountId: string;
  ownerUid?: string;
  fromUsername: string;
  fromUserAvatar?: string;
  text: string;
  timestamp: string;
  createdAt?: string;
  updatedAt?: string;
  status: 'UNREPLIED' | 'UNANSWERED' | 'REPLIED' | 'HIDDEN' | 'FLAGGED';
  replies: CommentReply[];
}

export interface DirectMessageAttachment {
  type: 'image' | 'video' | 'file';
  url: string;
}

export interface DirectMessage {
  id: string;
  conversationId?: string;
  igMessageId?: string;
  sender: 'CUSTOMER' | 'BUSINESS';
  text: string;
  timestamp: string;
  createdAt?: string;
  read: boolean;
  status?: 'SENT' | 'DELIVERED' | 'FAILED';
  errorMessage?: string;
  attachments?: DirectMessageAttachment[];
}

export interface Conversation {
  id: string;
  accountId: string;
  ownerUid?: string;
  igThreadId?: string;
  recipientIgId?: string;
  customerUsername: string;
  customerDisplayName?: string;
  customerAvatar: string;
  customerBio?: string;
  followersCount?: number;
  isVerified?: boolean;
  lastMessage: string;
  lastMessageAt: string;
  lastMessageTime?: string;
  lastCustomerMessageAt?: string;
  unreadCount: number;
  isImportant?: boolean;
  isArchived?: boolean;
  messages: DirectMessage[];
}

export interface InstagramPostMetrics {
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  saves?: number | null;
  reach?: number | null;
  impressions?: number | null;
  engagementRate?: number | null;
}

export interface InstagramPost {
  id: string;
  ownerUid?: string;
  accountId: string;
  accountUsername: string;
  igMediaId?: string;
  igPermalink?: string;
  mediaType: 'IMAGE' | 'VIDEO' | 'CAROUSEL' | 'REELS' | 'STORY';
  mediaUrls: string[];
  caption: string;
  hashtags?: string;
  status: 'PUBLISHED' | 'SCHEDULED' | 'PUBLISHING' | 'DRAFT' | 'FAILED';
  publishedAt?: string;
  scheduledFor?: string;
  retryCount?: number;
  nextRetryAt?: string;
  idempotencyKey?: string;
  metrics?: InstagramPostMetrics;
  likesCount?: number | null;
  commentsCount?: number | null;
  sharesCount?: number | null;
  savesCount?: number | null;
  reach?: number | null;
  impressions?: number | null;
  engagementRate?: number | null;
  failureReason?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface InsightsSnapshotPoint {
  date: string;
  accountId?: string;
  followersCount: number | null;
  reach: number | null;
  impressions: number | null;
  profileViews: number | null;
  accountsEngaged: number | null;
  interactions: number | null;
  hourlyActivity?: number[];
}

export interface InsightsSummary {
  accountId: string;
  range: '7D' | '14D' | '28D' | '90D';
  hasApiData: boolean;
  unavailableReason?: string;
  lastSyncedAt?: string;
  followersCount: number | null;
  reach: number | null;
  impressions: number | null;
  profileViews: number | null;
  accountsEngaged: number | null;
  interactions: number | null;
  engagementRate: number | null;
  dailySeries: InsightsSnapshotPoint[];
  hourlyActivity: Array<{ hour: string; value: number }> | null;
  postBreakdown: {
    totalPosts: number;
    publishedPosts: number;
    scheduledPosts: number;
    draftPosts: number;
    failedPosts: number;
    imageCount: number;
    videoCount: number;
    carouselCount: number;
  };
}

export interface UserPreferences {
  userId?: string;
  accountAlerts: boolean;
  publishingAlerts: boolean;
  updatedAt?: string;
}

export interface MediaAsset {
  id: string;
  url: string;
  filename: string;
  size: string;
  dimensions: string;
  type: 'IMAGE' | 'VIDEO';
  uploadedAt: string;
  tags: string[];
}

// -----------------------------------------------------------------------------
// CENTRALIZED EMAIL INFRASTRUCTURE & UNIVERSITY EMAIL MANAGEMENT TYPES
// -----------------------------------------------------------------------------

export type UniversityEmailEventType =
  | 'WELCOME'
  | 'ACCOUNT_VERIFICATION'
  | 'PASSWORD_RESET'
  | 'PAYMENT_CONFIRMATION'
  | 'PAYMENT_FAILURE'
  | 'SUBMISSION_RECEIVED'
  | 'SUBMISSION_APPROVED'
  | 'SUBMISSION_REJECTED'
  | 'INSTAGRAM_PUBLISHED';

export interface UniversityEmailIdentity {
  universityId: string;
  universitySlug: string;
  universityName: string;
  senderName: string;
  senderEmail: string;
  replyTo?: string;
  logoUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  signature?: string;
  isEnabled: boolean;
  updatedAt?: string;
}

export interface UniversityEmailTemplate {
  id: string; // `${universityId}_${eventType}`
  universityId: string;
  eventType: UniversityEmailEventType;
  subject: string;
  preheader?: string;
  headline?: string;
  bodyMarkdown: string;
  buttonText?: string;
  buttonLink?: string;
  footerText?: string;
  isCustom: boolean;
  updatedAt?: string;
}

export interface CentralEmailConfig {
  provider: 'SMTP' | 'MAILGUN' | 'SENDGRID' | 'RESEND' | 'POSTMARK' | 'AWS_SES' | 'BREVO';
  senderEmail: string;
  senderName: string;
  replyTo?: string;
  senderDomain: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  apiKey?: string;
  tlsEnabled: boolean;
  status: 'OPERATIONAL' | 'DEGRADED' | 'OFFLINE';
  sendingEnabled: boolean;
  dailyLimit: number;
  spfVerified: boolean;
  dkimVerified: boolean;
  dmarcVerified: boolean;
  updatedAt?: string;
}

export interface DetailedEmailLog {
  id: string;
  universityId?: string;
  universityName?: string;
  recipient: string;
  subject: string;
  template: UniversityEmailEventType | string;
  status: 'DELIVERED' | 'QUEUED' | 'BOUNCED' | 'FAILED';
  sentAt: string;
  messageId: string;
  provider: string;
  errorMessage?: string;
  idempotencyKey?: string;
  renderedHtml?: string;
  metadata?: Record<string, any>;
}

export interface ResendDomainStatus {
  connected: boolean;
  mode: 'PRODUCTION' | 'SANDBOX' | 'UNCONFIGURED';
  verifiedDomains: string[];
  domains: Array<{ name: string; status: string }>;
  ownerEmail?: string;
  externalDeliveryVerified?: boolean;
  productionReady?: boolean;
  authorizedDomain?: string;
  checkedAt?: string;
  lastError?: string;
}

export interface SmtpConnectionDiagnostic {
  configured: boolean;
  status: 'CONNECTED' | 'FAILED' | 'NOT_CONFIGURED';
  host?: string;
  port?: number;
  secure?: boolean;
  tlsEnabled?: boolean;
  latencyMs?: number;
  message: string;
  error?: string;
  errorCode?: string;
}

export interface ResendSendDiagnosticResponse {
  attempted: boolean;
  ok: boolean;
  httpStatus?: number;
  provider: string;
  fromAddress?: string;
  recipient?: string;
  messageId?: string;
  rawResponse?: Record<string, any> | null;
  error?: {
    code: string;
    name: string;
    message: string;
    httpStatus?: number;
  };
}

export interface EmailDiagnosticReport {
  timestamp: string;
  activeProvider: string;
  sendingEnabled: boolean;
  hasResendKey: boolean;
  hasSmtpCredentials: boolean;
  smtpConnection: SmtpConnectionDiagnostic;
  resendApi: {
    configured: boolean;
    connected: boolean;
    mode: 'PRODUCTION' | 'SANDBOX' | 'UNCONFIGURED';
    httpStatus?: number;
    latencyMs?: number;
    verifiedDomains: string[];
    domains: Array<{ name: string; status: string }>;
    rawResponse?: any;
    error?: string;
  };
  resendSendResponse?: ResendSendDiagnosticResponse;
  log?: DetailedEmailLog | null;
}

