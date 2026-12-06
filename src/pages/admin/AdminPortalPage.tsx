import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { 
  ShieldCheck, 
  Lock, 
  LogOut,
  X, 
  Instagram, 
  ExternalLink, 
  Copy, 
  Filter, 
  Search, 
  AlertCircle, 
  CheckCircle2, 
  Building2, 
  DollarSign, 
  Eye, 
  EyeOff,
  Sparkles,
  RefreshCw,
  Plus,
  Mail,
  Layers,
  ChevronRight,
  User,
  CreditCard,
  Sun,
  Moon,
  Key,
  Sliders,
  Trash2,
  GraduationCap
} from 'lucide-react';
import { 
  collection, 
  doc, 
  getDocs, 
  deleteDoc, 
  setDoc, 
  onSnapshot, 
  query, 
  where,
  limit
} from 'firebase/firestore';
import { db, auth } from '../../lib/firebase';
import { safeExternalHref, sanitizeInstagramHandleClient } from '../../lib/urlSafety';

const toFirestoreUniversityPayload = (u: University) => ({
  id: u.id,
  name: u.name,
  slug: u.slug,
  ...(u.logoUrl ? { logoUrl: u.logoUrl.slice(0, 1000) } : {}),
  ...(u.description ? { description: u.description.slice(0, 2000) } : {}),
  ...(u.location ? { location: u.location.slice(0, 200) } : {}),
  ...(u.officialWebsiteUrl ? { officialWebsiteUrl: u.officialWebsiteUrl.slice(0, 1000) } : {}),
  ...(u.instagramProfileUrl ? { instagramProfileUrl: u.instagramProfileUrl.slice(0, 1000) } : {}),
  communityEnabled: u.communityEnabled !== false,
  studentCount: typeof u.studentCount === 'number' ? u.studentCount : 0,
  createdAt: u.createdAt || new Date().toISOString(),
  updatedAt: u.updatedAt || new Date().toISOString()
});
import { 
  FeaturedSubmission, 
  University, 
  PaymentRecord, 
  InstagramAccount, 
  AuditLogItem, 
  User as StudentUser,
  CentralEmailConfig,
  DetailedEmailLog,
  ResendDomainStatus
} from '../../types';
import { VERIFIED_UNIVERSITIES } from '../../data/universities';
import { 
  getAdminStatus, 
  bootstrapAdmin, 
  loginAdmin, 
  logoutAdmin, 
  checkAdminSession, 
  fetchAdminUsers,
  fetchAdminOverview, 
  fetchAdminCampuses, 
  createAdminCampus, 
  updateAdminCampus, 
  deleteAdminCampus, 
  fetchAdminPayments, 
  simulateWebhookTest, 
  fetchAdminInstagram, 
  connectAdminInstagram,
  refreshAdminInstagram,
  disconnectAdminInstagram, 
  fetchAdminEmail, 
  fetchAdminAuditLogs, 
  fetchAdminSecurityEvents,
  verifyAuditLogChain,
  verifyAdminMfa,
  fetchAdminIntegrations, 
  updateAdminIntegration, 
  testAdminIntegration, 
  fetchAdminSubmissions, 
  reviewAdminSubmission, 
  publishSubmissionToUniversityInstagram, 
  IntegrationItem, 
  AdminOverviewData, 
  EmailConfigData, 
  SecurityEventItem,
  AuditChainVerification,
  fetchCentralEmailConfig,
  retryEmailLog
} from '../../lib/adminApi';
import { CentralEmailConfigModule } from '../../components/admin/CentralEmailConfigModule';
import { EmailLogDetailModal } from '../../components/admin/EmailLogDetailModal';
import { UniversityEmailManagerModal } from '../../components/admin/UniversityEmailManagerModal';

export const AdminPortalPage: React.FC = () => {
  const { 
    submissions, 
    reviewSubmission, 
    publishToInstagram, 
    addToast,
    refreshCampuses,
    addOrUpdateCampus,
    removeCampus,
    navigateTo 
  } = useApp();

  // Auth & MFA Session State
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(false);
  const [adminUser, setAdminUser] = useState<any>(null);
  const [isBootstrapped, setIsBootstrapped] = useState<boolean>(true);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(true);

  // Login / Bootstrap / MFA Form States
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [mfaChallenge, setMfaChallenge] = useState<{
    challengeToken: string;
    mfaSetupRequired: boolean;
    secret?: string;
    otpAuthUri?: string;
    backupCodes?: string[];
  } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isFormDimmed, setIsFormDimmed] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(false);

  // Integrations API Keys Management State
  const [integrationsList, setIntegrationsList] = useState<IntegrationItem[]>([]);
  const [editingIntegration, setEditingIntegration] = useState<IntegrationItem | null>(null);
  const [integrationKeysForm, setIntegrationKeysForm] = useState<Record<string, string>>({});
  const [savingIntegration, setSavingIntegration] = useState(false);
  const [testingIntegrationId, setTestingIntegrationId] = useState<string | null>(null);
  const [confirmClearIntegrationId, setConfirmClearIntegrationId] = useState<string | null>(null);

  // University Instagram Publishing Modal State
  const [publishModalSub, setPublishModalSub] = useState<FeaturedSubmission | null>(null);
  const [publishingInstagram, setPublishingInstagram] = useState(false);
  const [customPublishUrl, setCustomPublishUrl] = useState('');

  // Standalone Instagram Account Management State
  const [showConnectIgModal, setShowConnectIgModal] = useState(false);
  const [igHandleInput, setIgHandleInput] = useState('');
  const [igDisplayNameInput, setIgDisplayNameInput] = useState('');
  const [igAccountType, setIgAccountType] = useState<'BUSINESS' | 'CREATOR'>('BUSINESS');
  const [igUniId, setIgUniId] = useState('');
  const [connectingIg, setConnectingIg] = useState(false);
  const [refreshingIgId, setRefreshingIgId] = useState<string | null>(null);
  const [confirmDisconnectIgId, setConfirmDisconnectIgId] = useState<string | null>(null);

  // Active Dashboard Tab
  const [activeTab, setActiveTab] = useState<
    'OVERVIEW' | 'CAMPUSES' | 'STUDENTS' | 'INTEGRATIONS' | 'INSTAGRAM' | 'PAYMENTS' | 'EMAIL' | 'SUBMISSIONS' | 'AUDIT_LOGS'
  >('OVERVIEW');

  // Global University Filter for centralized operations across all views
  const [selectedAdminUniFilter, setSelectedAdminUniFilter] = useState<string>('ALL');

  // Registered Students Management State
  const [registeredStudents, setRegisteredStudents] = useState<StudentUser[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentStatusFilter, setStudentStatusFilter] = useState<'ALL' | 'VERIFIED' | 'UNVERIFIED'>('ALL');

  // Backend Live Data
  const [overviewData, setOverviewData] = useState<AdminOverviewData | null>(null);

  const [campuses, setCampuses] = useState<University[]>(() => {
    const map = new Map<string, University>();
    VERIFIED_UNIVERSITIES.forEach(u => {
      if (u && (u.slug || u.id)) {
        map.set((u.slug || u.id).toLowerCase(), u);
      }
    });
    try {
      const stored = localStorage.getItem('campusconnect_campuses');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          parsed.forEach((u: any) => {
            if (u && typeof u === 'object' && (u.slug || u.id)) {
              const key = String(u.slug || u.id).toLowerCase();
              const existing = map.get(key);
              map.set(key, {
                ...(existing || {}),
                ...u,
                id: u.id || existing?.id || `uni_${key}`,
                slug: u.slug || existing?.slug || key,
                name: u.name || existing?.name || key,
                primaryColor: u.primaryColor || existing?.primaryColor || '#004B87',
                accentColor: u.accentColor || existing?.accentColor || '#0284C7',
                communityEnabled: u.communityEnabled !== false
              });
            }
          });
        }
      }
    } catch {}
    return Array.from(map.values());
  });
  const [loadingCampuses, setLoadingCampuses] = useState<boolean>(false);

  const campusesRef = useRef<University[]>(campuses);
  useEffect(() => {
    campusesRef.current = campuses;
  }, [campuses]);

  // Real-time Firestore sync & direct dynamic fetching for universities
  useEffect(() => {
    const universitiesRef = query(collection(db, 'universities'), where('communityEnabled', '==', true), limit(200));

    const unsubscribe = onSnapshot(
      universitiesRef,
      (snapshot) => {
        const firestoreCampuses: University[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as University | undefined;
          if (!data || typeof data !== 'object') return;
          firestoreCampuses.push({
            ...data,
            id: docSnap.id,
            slug: data.slug || docSnap.id,
            name: data.name || docSnap.id,
            primaryColor: data.primaryColor || '#004B87',
            accentColor: data.accentColor || '#0284C7',
            communityEnabled: data.communityEnabled !== false
          });
        });

        if (firestoreCampuses.length > 0) {
          setCampuses(prev => {
            const map = new Map<string, University>();
            VERIFIED_UNIVERSITIES.forEach(u => {
              if (u && (u.slug || u.id)) {
                map.set((u.slug || u.id).toLowerCase(), u);
              }
            });
            (prev || []).forEach(u => {
              if (!u || typeof u !== 'object' || (!u.slug && !u.id)) return;
              const key = String(u.slug || u.id).toLowerCase();
              map.set(key, {
                ...(map.get(key) || {}),
                ...u,
                primaryColor: u.primaryColor || '#004B87',
                accentColor: u.accentColor || '#0284C7',
                communityEnabled: u.communityEnabled !== false
              });
            });
            firestoreCampuses.forEach(u => {
              if (!u || typeof u !== 'object' || (!u.slug && !u.id)) return;
              const key = String(u.slug || u.id).toLowerCase();
              map.set(key, {
                ...(map.get(key) || {}),
                ...u,
                primaryColor: u.primaryColor || '#004B87',
                accentColor: u.accentColor || '#0284C7',
                communityEnabled: u.communityEnabled !== false
              });
            });
            const merged = Array.from(map.values());
            try {
              localStorage.setItem('campusconnect_campuses', JSON.stringify(merged));
            } catch {}
            return merged;
          });

          // Sync Firestore updates into AppContext outside the state updater
          firestoreCampuses.forEach((item) => addOrUpdateCampus(item));
        } else {
          // Preserve verified / cached campuses if Firestore snapshot is empty
          const validCurrent = (campusesRef.current || []).filter((c): c is University => Boolean(c && c.id));
          let sourceList = validCurrent;
          if (sourceList.length === 0) {
            try {
              const stored = localStorage.getItem('campusconnect_campuses');
              if (stored) {
                const parsed = JSON.parse(stored);
                if (Array.isArray(parsed)) {
                  sourceList = parsed.filter((c): c is University => Boolean(c && c.id));
                }
              }
            } catch {}
          }
          if (sourceList.length > 0) {
            setCampuses(sourceList);
          }
        }
        setLoadingCampuses(false);
      },
      (error) => {
        if (error?.code !== 'unavailable' && error?.code !== 'failed-precondition') {
          console.warn('Firestore universities fetch/sync notice:', error);
        }
        setLoadingCampuses(false);
      }
    );

    return () => unsubscribe();
  }, [addOrUpdateCampus]);

  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [paymentTotals, setPaymentTotals] = useState<{ usd: number }>({ usd: 0 });
  const [instagramAccounts, setInstagramAccounts] = useState<InstagramAccount[]>([]);
  const [emailData, setEmailData] = useState<EmailConfigData | null>(null);
  const [centralEmailConfig, setCentralEmailConfig] = useState<CentralEmailConfig | null>(null);
  const [resendDomainStatus, setResendDomainStatus] = useState<ResendDomainStatus | undefined>(undefined);
  const [selectedCampusForEmailModal, setSelectedCampusForEmailModal] = useState<University | null>(null);
  const [selectedLogForInspectModal, setSelectedLogForInspectModal] = useState<DetailedEmailLog | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventItem[]>([]);
  const [auditVerification, setAuditVerification] = useState<AuditChainVerification | null>(null);
  const [verifyingAuditChain, setVerifyingAuditChain] = useState(false);
  const [loadingData, setLoadingData] = useState(false);

  // Campus Form & Modal State
  const [showCreateCampusModal, setShowCreateCampusModal] = useState(false);
  const [campusSearch, setCampusSearch] = useState('');
  const [campusStatusFilter, setCampusStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [editingCampus, setEditingCampus] = useState<University | null>(null);
  const [campusPendingDelete, setCampusPendingDelete] = useState<University | null>(null);
  const [isDeletingCampus, setIsDeletingCampus] = useState<boolean>(false);

  const [newCampusName, setNewCampusName] = useState('');
  const [newCampusSlug, setNewCampusSlug] = useState('');
  const [newCampusHandle, setNewCampusHandle] = useState('');
  const [newCampusLocation, setNewCampusLocation] = useState('');
  const [newCampusDesc, setNewCampusDesc] = useState('');
  const [newCampusLogo, setNewCampusLogo] = useState('');
  const [newCampusCover, setNewCampusCover] = useState('');
  const [newCampusPrimaryColor, setNewCampusPrimaryColor] = useState('#004B87');
  const [newCampusAccentColor, setNewCampusAccentColor] = useState('#0284C7');
  const [newCampusClassYear, setNewCampusClassYear] = useState('2031');
  const [newCampusTagline, setNewCampusTagline] = useState('');
  const [newCampusInstagramUrl, setNewCampusInstagramUrl] = useState('');
  const [newCampusOfficialWebsite, setNewCampusOfficialWebsite] = useState('');
  const [newCampusEnabled, setNewCampusEnabled] = useState(true);
  const [campusSaving, setCampusSaving] = useState(false);
  const [campusError, setCampusError] = useState<string | null>(null);
  const [overviewCampusSearch, setOverviewCampusSearch] = useState('');

  // Webhook Test State (Workflow D)
  const [webhookSubmitting, setWebhookSubmitting] = useState(false);
  const [webhookResult, setWebhookResult] = useState<any>(null);

  // Submissions State
  const [submissionFilter, setSubmissionFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'PUBLISHED'>('ALL');
  const [backendSubmissions, setBackendSubmissions] = useState<FeaturedSubmission[]>([]);

  // Safe Date Formatters to prevent RangeError: Invalid time value on mobile/tablet WebKit/V8
  const safeFormatDateTime = (val: any, fallback = '—'): string => {
    if (!val) return fallback;
    try {
      const d = new Date(val);
      if (isNaN(d.getTime())) return fallback;
      return d.toLocaleString();
    } catch {
      return fallback;
    }
  };

  const safeFormatTime = (val: any, fallback = 'Unverified'): string => {
    if (!val) return fallback;
    try {
      const d = new Date(val);
      if (isNaN(d.getTime())) return fallback;
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return fallback;
    }
  };

  // Loading & Initialization Guards (Prevents duplicate fetches and runaway re-render loops)
  const isLoadingDataRef = useRef(false);
  const initialDataLoadedRef = useRef(false);

  // 1. Check Auth Status on Mount via HttpOnly session cookie
  const verifyAuth = useCallback(async () => {
    if (isAdminAuthenticated) return;
    setCheckingAuth(true);
    try {
      const status = await getAdminStatus();
      setIsBootstrapped(status.bootstrapped);

      const sessionRes = await checkAdminSession();
      if (sessionRes.authenticated) {
        setIsAdminAuthenticated(true);
        setAdminUser(sessionRes.admin);
      } else {
        setIsAdminAuthenticated(false);
        setAdminUser(null);
      }
    } catch (err) {
      console.error('Admin auth check failed:', err);
    } finally {
      setCheckingAuth(false);
    }
  }, [isAdminAuthenticated]);

  useEffect(() => {
    verifyAuth();
  }, [verifyAuth]);

  // 2. Fetch Live Admin Data when authenticated
  const loadAllAdminData = useCallback(async () => {
    if (isLoadingDataRef.current) return;
    isLoadingDataRef.current = true;
    setLoadingData(true);
    try {
      const rethrowAuth = <T,>(fallback: T) => (err: any): T => {
        if (err?.status === 401 || err?.status === 403) throw err;
        return fallback;
      };
      const [ov, cp, py, ig, em, al, secEv, chainVerif, itg, subsData, usersData, centralEmail] = await Promise.all([
        fetchAdminOverview().catch(rethrowAuth(null)),
        fetchAdminCampuses().catch(rethrowAuth({ campuses: [] })),
        fetchAdminPayments().catch(rethrowAuth({ payments: [], totals: { usd: 0 } })),
        fetchAdminInstagram().catch(rethrowAuth({ accounts: [] })),
        fetchAdminEmail().catch(rethrowAuth(null)),
        fetchAdminAuditLogs().catch(rethrowAuth({ logs: [] })),
        fetchAdminSecurityEvents().catch(rethrowAuth({ events: [] })),
        verifyAuditLogChain().catch(rethrowAuth(null)),
        fetchAdminIntegrations().catch(rethrowAuth({ integrations: [] })),
        fetchAdminSubmissions().catch(rethrowAuth({ submissions: [] })),
        fetchAdminUsers().catch(rethrowAuth({ users: [] })),
        fetchCentralEmailConfig().catch(rethrowAuth(null))
      ]);
      if (Array.isArray(secEv?.events)) {
        setSecurityEvents(secEv.events);
      }
      if (chainVerif) {
        setAuditVerification(chainVerif);
      }

      if (ov) {
        setOverviewData(ov);
      }
      if (centralEmail?.config) {
        setCentralEmailConfig(centralEmail.config);
      }
      if (centralEmail?.resendStatus) {
        setResendDomainStatus(centralEmail.resendStatus);
      }
      // Merge backend SQLite campuses with live Firestore state
      if (Array.isArray(cp?.campuses) && cp.campuses.length > 0) {
        setCampuses(prev => {
          const merged = new Map<string, University>();
          prev.forEach(u => {
            if (u && (u.slug || u.id)) {
              merged.set((u.slug || u.id).toLowerCase(), u);
            }
          });
          cp.campuses.forEach((u: any) => {
            if (u && (u.slug || u.id)) {
              const key = String(u.slug || u.id).toLowerCase();
              const existing = merged.get(key);
              merged.set(key, {
                ...(existing || {}),
                ...u,
                id: u.id || existing?.id || `uni_${key}`,
                slug: u.slug || existing?.slug || key,
                name: u.name || existing?.name || key,
                primaryColor: u.primaryColor || existing?.primaryColor || '#004B87',
                accentColor: u.accentColor || existing?.accentColor || '#0284C7',
                communityEnabled: u.communityEnabled !== false
              });
            }
          });
          return Array.from(merged.values());
        });
      }
      if (Array.isArray(py?.payments)) {
        setPayments(py.payments);
      }
      if (py?.totals && typeof py.totals.usd === 'number') {
        setPaymentTotals(py.totals);
      }
      if (Array.isArray(ig?.accounts)) {
        setInstagramAccounts(ig.accounts);
      }
      if (em) {
        setEmailData({
          config: em.config || {
            senderEmail: 'notifications@campusconnect.app',
            senderName: 'CampusConnect Global',
            smtpHost: 'smtp.mailgun.org',
            smtpPort: 587,
            tlsEnabled: true,
            dkimVerified: true,
            spfVerified: true,
            status: 'OPERATIONAL'
          },
          logs: Array.isArray(em.logs) ? em.logs : []
        });
      }
      if (Array.isArray(al?.logs)) {
        setAuditLogs(al.logs);
      }
      if (itg?.integrations && Array.isArray(itg.integrations)) {
        setIntegrationsList(itg.integrations);
      }
      if (subsData?.submissions && Array.isArray(subsData.submissions)) {
        setBackendSubmissions(subsData.submissions);
      }

      // Build unified student registry from SQLite users + active submissions
      const studentMap = new Map<string, StudentUser>();
      if (Array.isArray(usersData?.users)) {
        usersData.users.forEach(u => {
          if (u && (u.id || u.email)) {
            studentMap.set((u.id || u.email).toLowerCase(), u);
          }
        });
      }
      if (subsData?.submissions && Array.isArray(subsData.submissions)) {
        subsData.submissions.forEach((s: any) => {
          if (!s || (!s.studentUid && !s.studentEmail && !s.id)) return;
          const key = String(s.studentUid || s.studentEmail || s.id).toLowerCase();
          if (!studentMap.has(key)) {
            studentMap.set(key, {
              id: s.studentUid || `stu_${s.id}`,
              name: s.studentDisplayName || s.studentName || 'Student',
              email: s.studentEmail || 'student@campus.edu',
              role: 'Student',
              universityId: s.universityId,
              universityName: s.universityName,
              universitySlug: s.universitySlug,
              avatarUrl: s.originalImagePath || s.watermarkedImagePath || '',
              studentVerificationStatus: 'UNVERIFIED',
              createdAt: s.submittedAt || new Date().toISOString()
            });
          }
        });
      }
      setRegisteredStudents(Array.from(studentMap.values()));
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setIsAdminAuthenticated(false);
        setAdminUser(null);
      } else {
        console.warn('Notice fetching admin data:', err?.message || err);
      }
    } finally {
      isLoadingDataRef.current = false;
      setLoadingData(false);
    }
  }, []);

  const handleOpenConfigureIntegration = (integration: any) => {
    const existing = integrationsList.find(i => i.id === integration.id);
    const itemToEdit: IntegrationItem = existing || {
      id: integration.id,
      name: integration.name,
      category: integration.category,
      status: integration.status,
      configured: true,
      lastVerifiedAt: integration.verifiedAt || new Date().toISOString(),
      details: integration.details,
      keys: {}
    };
    setEditingIntegration(itemToEdit);
    setIntegrationKeysForm({ ...itemToEdit.keys });
  };

  const handleSaveIntegrationKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingIntegration) return;
    setSavingIntegration(true);
    try {
      await updateAdminIntegration(editingIntegration.id, integrationKeysForm);
      addToast('Integration Updated', `API credentials for ${editingIntegration.name} saved successfully.`, 'success');
      setEditingIntegration(null);
      loadAllAdminData();
    } catch (err: any) {
      addToast('Error Saving Keys', err.message || 'Failed to save integration keys.', 'error');
    } finally {
      setSavingIntegration(false);
    }
  };

  const handleTestIntegrationHandshake = async (integrationId: string) => {
    setTestingIntegrationId(integrationId);
    try {
      const res = await testAdminIntegration(integrationId);
      addToast('Handshake Verified', res.message, 'success');
      loadAllAdminData();
    } catch (err: any) {
      addToast('Handshake Failed', err.message || 'Connection test failed.', 'error');
    } finally {
      setTestingIntegrationId(null);
    }
  };

  const handleClearIntegrationKeys = async (id: string) => {
    if (confirmClearIntegrationId !== id) {
      setConfirmClearIntegrationId(id);
      return;
    }
    setConfirmClearIntegrationId(null);
    setSavingIntegration(true);
    try {
      const emptyKeys: Record<string, string> = {};
      if (editingIntegration?.keys) {
        for (const k of Object.keys(editingIntegration.keys)) {
          emptyKeys[k] = '';
        }
      }
      await updateAdminIntegration(id, emptyKeys);
      addToast('Credentials Cleared', 'Integration reset to unconfigured.', 'info');
      setEditingIntegration(null);
      loadAllAdminData();
    } catch (err: any) {
      addToast('Error', err.message || 'Could not clear keys.', 'error');
    } finally {
      setSavingIntegration(false);
    }
  };

  const handlePublishToUniversityInstagram = async (sub: FeaturedSubmission) => {
    setPublishingInstagram(true);
    try {
      const res = await publishSubmissionToUniversityInstagram(sub.id, {
        targetInstagramHandle: sub.universityInstagramHandle,
        customPostUrl: customPublishUrl.trim() || undefined,
        studentName: sub.studentDisplayName,
        universityName: sub.universityName
      });
      await publishToInstagram(sub.id, res.instagramPostUrl, { silent: true });
      addToast('Published to Instagram!', `Featured post published to official account ${res.targetHandle}.`, 'success');
      setPublishModalSub(null);
      setCustomPublishUrl('');
      loadAllAdminData();
    } catch (err: any) {
      addToast('Publishing Failed', err.message || 'Could not publish to Instagram.', 'error');
    } finally {
      setPublishingInstagram(false);
    }
  };

  useEffect(() => {
    if (isAdminAuthenticated && !initialDataLoadedRef.current) {
      initialDataLoadedRef.current = true;
      loadAllAdminData();
    }
  }, [isAdminAuthenticated, loadAllAdminData]);

  // Handle Login (Step 1: Password -> Step 2: Mandatory TOTP MFA)
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);

    const cleanEmail = (authEmail || '').trim().toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g, '');
    const cleanPass = (authPassword || '').trim().replace(/[\u200B-\u200D\uFEFF]/g, '');

    try {
      const res = await loginAdmin(cleanEmail, cleanPass);
      if (res.mfaRequired && res.challengeToken) {
        setMfaChallenge({
          challengeToken: res.challengeToken,
          mfaSetupRequired: Boolean(res.mfaSetupRequired),
          secret: res.secret,
          otpAuthUri: res.otpAuthUri,
          backupCodes: res.backupCodes
        });
        setMfaCode('');
        addToast('MFA Required', res.message || 'Enter your 6-digit authenticator code to complete sign-in.', 'info');
        return;
      }
      setIsAdminAuthenticated(true);
      setAdminUser(res.admin);
      addToast('Administrator Verified', 'Secure session initiated.', 'success');
      setTimeout(() => {
        loadAllAdminData();
      }, 50);
    } catch (err: any) {
      setAuthError(err?.message || 'Authentication failed. Please verify credentials.');
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Bootstrap (8+ char password -> enters dashboard directly unless optional MFA is enabled)
  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (authPassword !== authConfirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    if (authPassword.length < 8) {
      setAuthError('Administrator password must be at least 8 characters long.');
      return;
    }

    setAuthLoading(true);
    try {
      const res = await bootstrapAdmin(authEmail, authPassword);
      setIsBootstrapped(true);
      if (res.mfaRequired && res.challengeToken) {
        setMfaChallenge({
          challengeToken: res.challengeToken,
          mfaSetupRequired: Boolean(res.mfaSetupRequired),
          secret: res.secret,
          otpAuthUri: res.otpAuthUri,
          backupCodes: res.backupCodes
        });
        setMfaCode('');
        addToast('MFA Enrollment Required', 'Scan or copy your TOTP secret in an authenticator app to activate your admin session.', 'info');
        return;
      }
      setIsAdminAuthenticated(true);
      setAdminUser(res.admin);
      addToast('Administrator Initialized', 'Primary system administrator account created.', 'success');
      loadAllAdminData();
    } catch (err: any) {
      setAuthError(err.message || 'Bootstrap failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Step 2: Verify TOTP / Backup Code MFA Challenge
  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge?.challengeToken || !mfaCode.trim()) return;
    setAuthError(null);
    setAuthLoading(true);

    try {
      const res = await verifyAdminMfa(mfaChallenge.challengeToken, mfaCode);
      setIsAdminAuthenticated(true);
      setIsBootstrapped(true);
      setAdminUser(res.admin);
      setMfaChallenge(null);
      setMfaCode('');
      addToast('MFA Verified', 'Zero-trust administrator session established.', 'success');
      setTimeout(() => {
        loadAllAdminData();
      }, 50);
    } catch (err: any) {
      setAuthError(err?.message || 'Invalid or expired authenticator code.');
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Audit Chain Integrity Check
  const handleVerifyAuditChain = async () => {
    setVerifyingAuditChain(true);
    try {
      const res = await verifyAuditLogChain();
      setAuditVerification(res);
      addToast(
        res.valid ? 'Audit Chain Verified' : 'Audit Integrity Warning',
        res.valid
          ? `Cryptographic HMAC chain intact across ${res.checkedCount} audit records.`
          : `Integrity mismatch detected at log ${res.brokenAtId || 'unknown'}.`,
        res.valid ? 'success' : 'error'
      );
    } catch (err: any) {
      addToast('Verification Failed', err?.message || 'Could not verify audit log chain.', 'error');
    } finally {
      setVerifyingAuditChain(false);
    }
  };

  // Handle Logout
  const handleLogout = async () => {
    await logoutAdmin();
    setIsAdminAuthenticated(false);
    setAdminUser(null);
    setMfaChallenge(null);
    setMfaCode('');
    setAuthEmail('');
    setAuthPassword('');
    addToast('Logged Out', 'Administrative session securely ended.', 'info');
  };

  // Auto-generate slug when typing campus name
  const handleCampusNameChange = (name: string) => {
    setNewCampusName(name);
    if (!editingCampus) {
      const cleanSlug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      setNewCampusSlug(cleanSlug);
      setNewCampusHandle(`@${cleanSlug.replace(/-/g, '_')}_campusconnect`);
    }
  };

  // Handle Create / Edit Campus Submit
  const handleCampusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCampusError(null);
    setCampusSaving(true);

    try {
      if (editingCampus) {
        // Update existing
        const updatedCampus: University = {
          ...editingCampus,
          name: newCampusName.trim(),
          slug: newCampusSlug.trim(),
          instagramHandle: newCampusHandle.trim(),
          instagramProfileUrl: newCampusInstagramUrl.trim() || editingCampus.instagramProfileUrl || `https://instagram.com/${newCampusHandle.trim().replace(/^@/, '')}`,
          officialWebsiteUrl: newCampusOfficialWebsite.trim() || editingCampus.officialWebsiteUrl,
          websiteRoute: `/university/${newCampusSlug.trim()}`,
          bioLink: `https://campusconnect.app/ig/${newCampusSlug.trim()}`,
          location: newCampusLocation.trim(),
          description: newCampusDesc.trim(),
          logoUrl: newCampusLogo.trim() || editingCampus.logoUrl,
          coverUrl: newCampusCover.trim() || editingCampus.coverUrl,
          primaryColor: newCampusPrimaryColor.trim() || '#004B87',
          accentColor: newCampusAccentColor.trim() || '#0284C7',
          classYear: newCampusClassYear.trim() || '2031',
          tagline: newCampusTagline.trim() || `${newCampusName.trim()} forever.`,
          communityEnabled: newCampusEnabled,
          updatedAt: new Date().toISOString()
        };

        // 1. Authoritative backend update in SQLite
        const savedResp = await updateAdminCampus(editingCampus.id, updatedCampus);
        const savedCampus = (savedResp as any)?.campus || savedResp;
        const mergedCampus = { ...updatedCampus, ...(savedCampus || {}) };

        // 2. Optional Firestore mirror when signed into Firebase
        if (auth.currentUser) {
          try {
            await setDoc(doc(db, 'universities', editingCampus.id), toFirestoreUniversityPayload(mergedCampus), { merge: true });
          } catch (fsErr) {
            console.warn('Firestore campus update notice:', fsErr);
          }
        }

        // 3. Update UI state & close modal
        setCampuses(prev => prev.map(c => c.id === editingCampus.id ? mergedCampus : c));
        addOrUpdateCampus(mergedCampus);
        addToast('Campus Updated', `Saved settings for ${mergedCampus.name}.`, 'success');
        setShowCreateCampusModal(false);
        setEditingCampus(null);
        resetCampusForm();
      } else {
        // Create new
        const docId = 'uni_' + newCampusSlug.trim().replace(/[^a-z0-9]/g, '');
        const cleanHandle = newCampusHandle.trim().replace(/^@/, '');
        const newPayload: University = {
          id: docId,
          name: newCampusName.trim(),
          slug: newCampusSlug.trim(),
          instagramHandle: newCampusHandle.trim(),
          instagramProfileUrl: newCampusInstagramUrl.trim() || `https://instagram.com/${cleanHandle}`,
          officialWebsiteUrl: newCampusOfficialWebsite.trim() || `https://${newCampusSlug.trim()}.edu`,
          websiteRoute: `/university/${newCampusSlug.trim()}`,
          bioLink: `https://campusconnect.app/ig/${newCampusSlug.trim()}`,
          location: newCampusLocation.trim(),
          description: newCampusDesc.trim(),
          logoUrl: newCampusLogo.trim() || 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=200&q=80',
          coverUrl: newCampusCover.trim() || 'https://images.unsplash.com/photo-1562774053-701939374585?auto=format&fit=crop&w=1200&q=80',
          primaryColor: newCampusPrimaryColor.trim() || '#004B87',
          accentColor: newCampusAccentColor.trim() || '#0284C7',
          classYear: newCampusClassYear.trim() || '2031',
          tagline: newCampusTagline.trim() || `${newCampusName.trim()} forever.`,
          communityEnabled: newCampusEnabled,
          studentCount: 0,
          featuredCount: 0,
          established: '2026',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

        // 1. Authoritative backend creation in SQLite
        const createdResp = await createAdminCampus(newPayload);
        const createdCampus = (createdResp as any)?.campus || createdResp;
        const persistedCampus = { ...newPayload, ...(createdCampus || {}) };

        // 2. Optional Firestore mirror when signed into Firebase
        if (auth.currentUser) {
          try {
            await setDoc(doc(db, 'universities', persistedCampus.id), toFirestoreUniversityPayload(persistedCampus));
          } catch (fsErr) {
            console.warn('Firestore campus create notice:', fsErr);
          }
        }

        // 3. Update UI state cleanly after persistence succeeds
        setCampuses(prev => {
          const filtered = prev.filter(c => c.id !== persistedCampus.id && c.slug !== persistedCampus.slug);
          const next = [persistedCampus, ...filtered];
          try {
            localStorage.setItem('campusconnect_campuses', JSON.stringify(next));
          } catch {}
          return next;
        });
        addOrUpdateCampus(persistedCampus);
        addToast('Campus Created', `Created ${persistedCampus.name}. Canonical route: /ig/${persistedCampus.slug}`, 'success');

        setShowCreateCampusModal(false);
        setEditingCampus(null);
        resetCampusForm();
      }
    } catch (err: any) {
      setCampusError(err.message || 'Failed to save campus.');
    } finally {
      setCampusSaving(false);
    }
  };

  const resetCampusForm = () => {
    setNewCampusName('');
    setNewCampusSlug('');
    setNewCampusHandle('');
    setNewCampusInstagramUrl('');
    setNewCampusOfficialWebsite('');
    setNewCampusLocation('');
    setNewCampusDesc('');
    setNewCampusLogo('');
    setNewCampusCover('');
    setNewCampusPrimaryColor('#004B87');
    setNewCampusAccentColor('#0284C7');
    setNewCampusClassYear('2031');
    setNewCampusTagline('');
    setNewCampusEnabled(true);
    setCampusError(null);
  };

  const openEditModal = (c: University) => {
    if (!c) return;
    setEditingCampus(c);
    setNewCampusName(c.name || '');
    setNewCampusSlug(c.slug || '');
    setNewCampusHandle(c.instagramHandle || '');
    setNewCampusInstagramUrl(c.instagramProfileUrl || '');
    setNewCampusOfficialWebsite(c.officialWebsiteUrl || '');
    setNewCampusLocation(c.location || '');
    setNewCampusDesc(c.description || '');
    setNewCampusLogo(c.logoUrl || '');
    setNewCampusCover(c.coverUrl || '');
    setNewCampusPrimaryColor(c?.primaryColor || '#004B87');
    setNewCampusAccentColor(c?.accentColor || '#0284C7');
    setNewCampusClassYear(c.classYear || '2031');
    setNewCampusTagline(c.tagline || '');
    setNewCampusEnabled(c.communityEnabled !== false);
    setShowCreateCampusModal(true);
  };

  // Toggle Campus Status (Active / Deactivated)
  const handleToggleCampusStatus = async (c: University) => {
    const nextStatus = !c.communityEnabled;
    const updated = { ...c, communityEnabled: nextStatus, updatedAt: new Date().toISOString() };
    setCampuses(prev => prev.map(item => item.id === c.id ? updated : item));
    addOrUpdateCampus(updated);
    try {
      await updateAdminCampus(c.id, { communityEnabled: nextStatus });
      if (auth.currentUser) {
        try {
          await setDoc(doc(db, 'universities', c.id), toFirestoreUniversityPayload(updated), { merge: true });
        } catch (fsErr) {
          console.warn('Firestore campus status mirror notice:', fsErr);
        }
      }
      addToast(
        nextStatus ? 'Campus Activated' : 'Campus Deactivated',
        `${c.name} is now ${nextStatus ? 'live' : 'paused'}.`,
        'info'
      );
      loadAllAdminData();
    } catch (err: any) {
      // Roll back optimistic state on backend failure
      setCampuses(prev => prev.map(item => item.id === c.id ? c : item));
      addOrUpdateCampus(c);
      addToast('Error', err.message || 'Failed to update campus status.', 'error');
    }
  };

  // Open in-app Delete Confirmation Modal (Reliable across mobile, desktop, and iframe)
  const handleDeleteCampus = (c: University) => {
    setCampusPendingDelete(c);
  };

  // Perform Delete execution: Authoritative SQLite deletion first, then UI + optional Firestore cleanup
  const handleConfirmDeleteCampus = async () => {
    if (!campusPendingDelete) return;
    const c = campusPendingDelete;
    const targetId = c.id;
    const targetSlug = c.slug;
    setIsDeletingCampus(true);

    try {
      // 1. Authoritative backend database deletion first
      await deleteAdminCampus(targetId);

      // 2. Update UI state & local cache after server confirms deletion
      setCampuses(prev => prev.filter(item => item.id !== targetId && item.slug !== targetSlug));
      removeCampus(targetId);
      if (targetSlug) removeCampus(targetSlug);

      try {
        const stored = localStorage.getItem('campusconnect_campuses');
        if (stored) {
          const parsed: University[] = JSON.parse(stored);
          const next = parsed.filter(item => item.id !== targetId && item.slug !== targetSlug);
          localStorage.setItem('campusconnect_campuses', JSON.stringify(next));
        }
      } catch {}

      // 3. Optional Firestore cleanup when signed into Firebase
      if (auth.currentUser) {
        try {
          await deleteDoc(doc(db, 'universities', targetId));
        } catch {}

        if (targetSlug && targetSlug !== targetId) {
          try {
            await deleteDoc(doc(db, 'universities', targetSlug));
          } catch {}
        }

        try {
          const q = query(collection(db, 'universities'), where('slug', '==', targetSlug));
          const querySnap = await getDocs(q);
          for (const docSnapshot of querySnap.docs) {
            await deleteDoc(doc(db, 'universities', docSnapshot.id));
          }
        } catch {}
      }

      addToast('Campus Deleted', `Successfully removed ${c.name} from the database.`, 'success');
      setCampusPendingDelete(null);
      refreshCampuses();
    } catch (err: any) {
      console.error('Error deleting campus from database:', err);
      addToast('Error', err.message || 'Failed to delete campus from database.', 'error');
    } finally {
      setIsDeletingCampus(false);
    }
  };

  // Generate & Copy Direct Instagram Bio Link
  const handleCopyBioLink = (slug: string) => {
    const bioUrl = `https://campusconnect.app/ig/${slug}`;
    try {
      navigator.clipboard.writeText(bioUrl);
    } catch {}
    addToast('Instagram Bio Link Copied', `Copied: ${bioUrl}. Ready to paste in Instagram Bio!`, 'success');
  };

  // Test Webhook Simulator (Workflow D)
  const handleTestWebhook = async (isDuplicateTest = false) => {
    setWebhookSubmitting(true);
    setWebhookResult(null);

    const testTxnId = isDuplicateTest ? 'TXN_TEST_IDEMPOTENT_999' : `TXN_TEST_${Date.now()}`;
    const testIdempotencyKey = isDuplicateTest ? 'idem_fixed_key_999' : `idem_${Date.now()}`;

    try {
      const res = await simulateWebhookTest({
        event: 'charge.successful',
        transactionId: testTxnId,
        idempotencyKey: testIdempotencyKey,
        submissionId: 'sub_test_hook',
        studentUid: 'usr_test_student',
        studentName: 'Test Student',
        universityId: 'uni_harvard',
        amountUsd: 6.00,
        status: 'CONFIRMED'
      });

      setWebhookResult(res);
      if (res.duplicate) {
        addToast('Idempotency Verified', `Duplicate webhook recognized & suppressed cleanly!`, 'info');
      } else {
        addToast('Webhook Handled', `Verified transaction ${testTxnId} saved to database.`, 'success');
      }
      loadAllAdminData();
    } catch (err: any) {
      addToast('Webhook Error', err.message || 'Webhook failed.', 'error');
    } finally {
      setWebhookSubmitting(false);
    }
  };

  // Connect Instagram Account (Standalone, no Meta Graph API keys required)
  const handleConnectAdminInstagram = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHandle = igHandleInput.trim().replace(/^@/, '');
    if (!cleanHandle) return;
    setConnectingIg(true);
    try {
      const linkedUni = (campuses || []).find(c => c && c.id === igUniId);
      await connectAdminInstagram({
        username: cleanHandle,
        displayName: igDisplayNameInput.trim() || linkedUni?.name || cleanHandle,
        accountType: igAccountType,
        universityId: linkedUni?.id,
        universityName: linkedUni?.name
      });
      addToast('Instagram Connected', `@${cleanHandle} linked and ready for direct publishing.`, 'success');
      setShowConnectIgModal(false);
      setIgHandleInput('');
      setIgDisplayNameInput('');
      setIgUniId('');
      loadAllAdminData();
    } catch (err: any) {
      addToast('Connect Failed', err.message || 'Could not connect Instagram account.', 'error');
    } finally {
      setConnectingIg(false);
    }
  };

  // Refresh Instagram Account Sync
  const handleRefreshAdminInstagram = async (id: string, username: string) => {
    setRefreshingIgId(id);
    try {
      await refreshAdminInstagram(id);
      addToast('Instagram Synced', `@${username} connection refreshed cleanly.`, 'success');
      loadAllAdminData();
    } catch (err: any) {
      addToast('Sync Error', err.message || 'Could not refresh Instagram account.', 'error');
    } finally {
      setRefreshingIgId(null);
    }
  };

  // Disconnect Instagram Account
  const handleDisconnectAccount = async (id: string, username: string) => {
    if (confirmDisconnectIgId !== id) {
      setConfirmDisconnectIgId(id);
      return;
    }
    setConfirmDisconnectIgId(null);
    try {
      await disconnectAdminInstagram(id);
      addToast('Account Disconnected', `@${username} disconnected.`, 'info');
      loadAllAdminData();
    } catch (err: any) {
      addToast('Error', err.message || 'Could not disconnect account.', 'error');
    }
  };

  // Submissions filter
  const activeSubmissionsList = Array.isArray(backendSubmissions) ? backendSubmissions : [];

  const filteredSubmissions = useMemo(() => {
    return activeSubmissionsList.filter(sub => {
      if (!sub) return false;
      if (selectedAdminUniFilter !== 'ALL') {
        const matches = sub.universityId === selectedAdminUniFilter || 
                        sub.universitySlug === selectedAdminUniFilter ||
                        (sub.universityName && sub.universityName.toLowerCase().includes(selectedAdminUniFilter.toLowerCase()));
        if (!matches) return false;
      }
      if (submissionFilter === 'PENDING') return sub.moderationStatus === 'PENDING' || sub.moderationStatus === 'UNDER_REVIEW';
      if (submissionFilter === 'APPROVED') return sub.moderationStatus === 'APPROVED' && sub.publishingStatus !== 'PUBLISHED';
      if (submissionFilter === 'PUBLISHED') return sub.publishingStatus === 'PUBLISHED';
      return true;
    });
  }, [activeSubmissionsList, submissionFilter, selectedAdminUniFilter]);

  const filteredPayments = useMemo(() => {
    const list = (Array.isArray(payments) ? payments : []).filter(Boolean);
    if (selectedAdminUniFilter === 'ALL') return list;
    return list.filter(p => p.universityId === selectedAdminUniFilter || (p as any).universitySlug === selectedAdminUniFilter);
  }, [payments, selectedAdminUniFilter]);

  const filteredStudents = useMemo(() => {
    const list = Array.isArray(registeredStudents) ? registeredStudents : [];
    const q = (studentSearch || '').toLowerCase().trim();
    return list.filter(stu => {
      if (!stu) return false;
      if (selectedAdminUniFilter !== 'ALL') {
        const matchUni = stu.universityId === selectedAdminUniFilter || 
                         stu.universitySlug === selectedAdminUniFilter || 
                         (stu.universityName && stu.universityName.toLowerCase().includes(selectedAdminUniFilter.toLowerCase()));
        if (!matchUni) return false;
      }
      if (studentStatusFilter === 'VERIFIED' && stu.studentVerificationStatus !== 'VERIFIED') return false;
      if (studentStatusFilter === 'UNVERIFIED' && stu.studentVerificationStatus === 'VERIFIED') return false;
      if (!q) return true;
      const name = (stu.name || '').toLowerCase();
      const email = (stu.email || '').toLowerCase();
      const uni = (stu.universityName || '').toLowerCase();
      return name.includes(q) || email.includes(q) || uni.includes(q);
    });
  }, [registeredStudents, studentSearch, studentStatusFilter, selectedAdminUniFilter]);

  const handleAdminReview = async (id: string, decision: 'APPROVE' | 'REJECT', reason?: string) => {
    try {
      await reviewAdminSubmission(id, decision, reason);
      await reviewSubmission(id, decision, reason, { silent: true });
      addToast(decision === 'APPROVE' ? 'Submission Approved' : 'Submission Rejected', 'Student submission status updated.', 'success');
      loadAllAdminData();
    } catch (err: any) {
      addToast('Review Failed', err.message || 'Could not update submission', 'error');
    }
  };

  // Filtered campuses
  const filteredCampuses = useMemo(() => {
    const list = (Array.isArray(campuses) ? campuses : []).filter((c): c is University => Boolean(c && (c.id || c.slug)));
    const q = (campusSearch || '').toLowerCase().trim();
    const noSpecialQ = q.replace(/[^a-z0-9]/g, '');
    return list.filter(c => {
      const name = (c.name || '').toLowerCase();
      const slug = (c.slug || '').toLowerCase();
      const loc = (c.location || '').toLowerCase();
      const handle = (c.instagramHandle || '').toLowerCase();
      const cText = `${name} ${slug} ${loc} ${handle}`.replace(/[^a-z0-9]/g, '');
      const matchesSearch = !q || name.includes(q) || slug.includes(q) || loc.includes(q) || handle.includes(q) || cText.includes(noSpecialQ);
      
      const matchesFilter = campusStatusFilter === 'ALL' ||
        (campusStatusFilter === 'ACTIVE' && c.communityEnabled) ||
        (campusStatusFilter === 'INACTIVE' && !c.communityEnabled);

      const matchesGlobal = selectedAdminUniFilter === 'ALL' || c.id === selectedAdminUniFilter || c.slug === selectedAdminUniFilter;

      return matchesSearch && matchesFilter && matchesGlobal;
    });
  }, [campuses, campusSearch, campusStatusFilter, selectedAdminUniFilter]);

  // Overview Tab Universities Filter
  const overviewCampuses = useMemo(() => {
    const list = (Array.isArray(campuses) ? campuses : []).filter((c): c is University => Boolean(c && (c.id || c.slug)));
    if (!overviewCampusSearch.trim()) return list;
    const q = overviewCampusSearch.toLowerCase().trim();
    return list.filter(c => {
      const name = (c.name || '').toLowerCase();
      const slug = (c.slug || '').toLowerCase();
      const loc = (c.location || '').toLowerCase();
      const handle = (c.instagramHandle || '').toLowerCase();
      return name.includes(q) || slug.includes(q) || loc.includes(q) || handle.includes(q);
    });
  }, [campuses, overviewCampusSearch]);

  // ---------------------------------------------------------------------------
  // RENDER 1: AUTHENTICATION / BOOTSTRAP GATEWAY (WHEN NOT LOGGED IN)
  // ---------------------------------------------------------------------------
  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#0F172A] flex items-center justify-center text-slate-400 font-sans">
        <div className="flex items-center gap-3">
          <RefreshCw className="w-5 h-5 animate-spin text-blue-500" />
          <span className="text-sm font-semibold">Validating security authorization...</span>
        </div>
      </div>
    );
  }

  if (!isAdminAuthenticated) {
    return (
      <div className={`min-h-screen flex flex-col justify-center items-center p-4 sm:p-6 font-sans relative selection:bg-blue-600 selection:text-white overflow-hidden transition-colors duration-200 ${
        isDarkMode ? 'bg-[#050811] text-slate-100' : 'bg-[#F8FAFC] text-slate-900'
      }`}>
        
        {/* Subtle background glow */}
        <div className={`absolute w-[600px] h-[600px] rounded-full blur-[120px] pointer-events-none ${
          isDarkMode ? 'bg-blue-900/10' : 'bg-blue-500/10'
        }`} />

        {/* Top Stealth Status Bar */}
        <div className="mb-4 flex items-center justify-between w-full max-w-md px-2 text-xs">
          <div className="flex items-center gap-2 text-slate-500 text-[11px]">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500/70 animate-pulse" />
            <span className="tracking-wider uppercase font-semibold">Admin Gateway</span>
          </div>

          <div className="flex items-center gap-2">
            {/* Theme Toggle Button */}
            <button
              type="button"
              onClick={() => setIsDarkMode(!isDarkMode)}
              className={`p-1.5 rounded-full border transition-colors cursor-pointer flex items-center gap-1 ${
                isDarkMode 
                  ? 'bg-slate-900/80 border-slate-800 text-slate-300 hover:text-white' 
                  : 'bg-white border-slate-200 text-slate-700 hover:text-slate-900 shadow-2xs'
              }`}
              title="Toggle theme"
            >
              {isDarkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-700" />}
            </button>

            {/* Dim / Reveal Toggle */}
            <button
              type="button"
              onClick={() => setIsFormDimmed(!isFormDimmed)}
              className={`flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
                isDarkMode
                  ? 'bg-slate-900/70 border-slate-800/80 text-slate-400 hover:text-slate-200'
                  : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900 shadow-2xs'
              }`}
              title="Toggle between dim mode and illuminated view"
            >
              {isFormDimmed ? (
                <>
                  <Eye className="w-3 h-3 text-blue-500" />
                  <span>Dim Mode</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3 h-3 text-slate-400" />
                  <span>Illuminated</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Sign-In Form Card */}
        <div 
          className={`w-full max-w-md rounded-3xl p-7 sm:p-9 border relative z-10 space-y-6 transition-all duration-300 ${
            isDarkMode 
              ? (isFormDimmed
                  ? 'opacity-40 hover:opacity-100 focus-within:opacity-100 bg-[#090E1C]/60 border-slate-800/50 backdrop-blur-xs shadow-none hover:shadow-2xl hover:bg-[#10172A]/95 hover:border-slate-700 text-white'
                  : 'opacity-100 bg-[#10172A]/95 border-slate-700 shadow-2xl backdrop-blur-md text-white')
              : (isFormDimmed
                  ? 'opacity-60 hover:opacity-100 focus-within:opacity-100 bg-white/80 border-slate-200/90 shadow-2xs hover:shadow-xl hover:bg-white hover:border-slate-300 text-slate-900'
                  : 'opacity-100 bg-white border-slate-200 shadow-xl text-slate-900')
          }`}
        >
          
          {/* Header */}
          <div className="text-center space-y-2">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center mx-auto shadow-inner ${
              isDarkMode ? 'bg-blue-500/10 border border-blue-500/20 text-blue-400' : 'bg-blue-50 border border-blue-200 text-blue-600'
            }`}>
              <Lock className="w-5 h-5" />
            </div>
            
            <div className="space-y-1">
              <span className={`text-[10px] font-bold tracking-widest uppercase px-2.5 py-0.5 rounded-full border ${
                isDarkMode ? 'text-blue-400/90 bg-blue-950/70 border-blue-800/50' : 'text-blue-700 bg-blue-50 border-blue-200'
              }`}>
                Admin Portal Gateway
              </span>
              <h1 className={`text-lg sm:text-xl font-extrabold tracking-tight pt-1 ${
                isDarkMode ? 'text-white' : 'text-slate-900'
              }`}>
                {isBootstrapped ? 'Administrator Sign In' : 'Initial Administrator Bootstrap'}
              </h1>
              <div className="space-y-1 text-xs text-slate-500">
                {mfaChallenge
                  ? 'Two-Factor Authentication Required. Enter the 6-digit TOTP code from your authenticator app.'
                  : isBootstrapped
                    ? 'Enter your administrator email and password to access the dashboard.'
                    : 'One-time setup: Create your administrator email and password.'}
              </div>
            </div>
          </div>

          {/* Error Banner */}
          {authError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-medium flex flex-col gap-2 animate-in fade-in">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1">{authError}</span>
              </div>
            </div>
          )}

          {/* Form */}
          {mfaChallenge ? (
            <form onSubmit={handleMfaSubmit} className="space-y-4">
              {mfaChallenge.mfaSetupRequired && mfaChallenge.secret && (
                <div className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                  isDarkMode ? 'bg-blue-950/40 border-blue-800/50 text-blue-200' : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}>
                  <div className="font-bold flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-blue-500" />
                    <span>One-Time Authenticator Setup</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Add this secret key to Google Authenticator, 1Password, or Authy (Time-based, 6 digits, 30s):
                  </p>
                  <div className={`p-2 rounded-lg font-mono text-[11px] break-all select-all border ${
                    isDarkMode ? 'bg-[#070B16] border-slate-700 text-emerald-400' : 'bg-white border-blue-200 text-slate-900'
                  }`}>
                    {mfaChallenge.secret}
                  </div>
                  {Array.isArray(mfaChallenge.backupCodes) && mfaChallenge.backupCodes.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider">Save Single-Use Recovery Codes:</div>
                      <div className={`p-2 rounded-lg font-mono text-[10px] grid grid-cols-2 gap-1 border ${
                        isDarkMode ? 'bg-[#070B16] border-slate-700 text-slate-300' : 'bg-white border-blue-200 text-slate-700'
                      }`}>
                        {mfaChallenge.backupCodes.map((bc) => (
                          <span key={bc} className="select-all">{bc}</span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className={`block text-xs font-semibold mb-1.5 ${
                  isDarkMode ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  6-Digit Authenticator Code (or Recovery Code)
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456"
                  autoComplete="one-time-code"
                  className={`w-full rounded-xl px-4 py-3 text-sm font-mono tracking-widest text-center focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                    isDarkMode
                      ? 'bg-[#070B16] border border-slate-700/80 text-white placeholder-slate-500 focus:border-blue-500'
                      : 'bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-blue-500'
                  }`}
                />
              </div>

              <div className="pt-1 flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {authLoading && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>{authLoading ? 'Verifying 2FA Code...' : 'Verify & Unlock Dashboard'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMfaChallenge(null);
                    setMfaCode('');
                    setAuthError(null);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 py-1 cursor-pointer"
                >
                  ← Back to password step
                </button>
              </div>
            </form>
          ) : isBootstrapped ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label className={`block text-xs font-semibold mb-1.5 ${
                  isDarkMode ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  Administrator Email
                </label>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="admin@campusconnect.app"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className={`w-full rounded-xl px-4 py-3 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                    isDarkMode 
                      ? 'bg-[#070B16] border border-slate-700/80 text-white placeholder-slate-500 focus:border-blue-500'
                      : 'bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-blue-500'
                  }`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className={`text-xs font-semibold ${
                    isDarkMode ? 'text-slate-300' : 'text-slate-700'
                  }`}>
                    Administrator Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3 text-blue-500" />}
                    <span>{showPassword ? 'Hide' : 'Show'}</span>
                  </button>
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="••••••••••••"
                  autoComplete="current-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className={`w-full rounded-xl px-4 py-3 text-xs font-mono tracking-wide focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                    isDarkMode 
                      ? 'bg-[#070B16] border border-slate-700/80 text-white placeholder-slate-500 focus:border-blue-500'
                      : 'bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-blue-500'
                  }`}
                />
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-3.5 rounded-xl bg-[#1D64EC] hover:bg-blue-600 text-white font-bold text-xs shadow-md shadow-blue-600/20 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {authLoading && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>{authLoading ? 'Signing In...' : 'Sign In to Admin Dashboard'}</span>
                </button>
              </div>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => navigateTo('/')}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 transition-colors"
                >
                  ← Return to public website
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleBootstrapSubmit} className="space-y-4">
              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-300 text-xs">
                One-time setup: Set your administrator email and password (min 8 characters) to access the dashboard.
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Admin Email
                </label>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="admin@campusconnect.app"
                  className={`w-full rounded-xl px-4 py-3 text-xs focus:outline-none ${
                    isDarkMode ? 'bg-[#070B16] border border-slate-700 text-white' : 'bg-slate-50 border border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Create Admin Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`w-full rounded-xl px-4 py-3 text-xs focus:outline-none ${
                    isDarkMode ? 'bg-[#070B16] border border-slate-700 text-white' : 'bg-slate-50 border border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Confirm Admin Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authConfirmPassword}
                  onChange={(e) => setAuthConfirmPassword(e.target.value)}
                  placeholder="Confirm admin password"
                  className={`w-full rounded-xl px-4 py-3 text-xs focus:outline-none ${
                    isDarkMode ? 'bg-[#070B16] border border-slate-700 text-white' : 'bg-slate-50 border border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {authLoading && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>{authLoading ? 'Creating Admin Account...' : 'Create Admin Account & Enter'}</span>
                </button>
              </div>
            </form>
          )}

          <div className="border-t border-slate-200 dark:border-slate-800/80 pt-3 text-center text-[10px] text-slate-500 space-y-0.5">
            <div>Session expires after 4 hours • IP audited • Enterprise Grade</div>
          </div>

        </div>

      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // RENDER 2: FULL AUTHENTICATED ADMINISTRATOR DASHBOARD
  // ---------------------------------------------------------------------------
  return (
    <div className={`min-h-screen font-sans selection:bg-blue-600 selection:text-white transition-colors duration-200 ${
      isDarkMode ? 'bg-[#0B0F19] text-slate-100' : 'bg-[#F8FAFC] text-slate-900'
    }`}>
      
      {/* 1. TOP SECURE ADMIN BAR */}
      <header className={`h-16 border-b backdrop-blur-md px-4 sm:px-8 flex items-center justify-between sticky top-0 z-40 transition-colors ${
        isDarkMode ? 'border-slate-800 bg-[#101726]/90 text-white' : 'border-slate-200/80 bg-white/95 text-slate-900 shadow-2xs'
      }`}>
        
        {/* Brand & Authorization Badge (Clickable to return to Overview) */}
        <button
          type="button"
          onClick={() => setActiveTab('OVERVIEW')}
          className="flex items-center gap-3 text-left cursor-pointer group focus:outline-none"
          title="CampusConnect Admin Dashboard Overview"
        >
          <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white font-extrabold shadow-md group-hover:scale-105 transition-transform">
            CC
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className={`font-extrabold text-sm tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'} group-hover:text-blue-500 transition-colors`}>
                CampusConnect <span className="text-blue-500 font-black">Admin</span>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px] font-bold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Authorized</span>
              </span>
            </div>
            <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              Live DB Synced • Role: Master Administrator
            </div>
          </div>
        </button>

        {/* Admin User Info, Theme Toggle & Logout */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={loadAllAdminData}
            title="Refresh database records"
            className={`p-2 rounded-xl transition-colors cursor-pointer ${
              isDarkMode ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin text-blue-500' : ''}`} />
          </button>

          {/* Theme Toggle Button */}
          <button
            type="button"
            onClick={() => setIsDarkMode(!isDarkMode)}
            className={`px-3 py-1.5 rounded-xl border transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-semibold ${
              isDarkMode 
                ? 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800' 
                : 'bg-slate-100 border-slate-200 text-slate-700 hover:text-slate-900 hover:bg-slate-200/70 shadow-2xs'
            }`}
            title="Toggle Light / Dark mode"
          >
            {isDarkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-700" />}
            <span className="hidden sm:inline">{isDarkMode ? 'Dark Mode' : 'Light Mode'}</span>
          </button>

          <div className={`hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium ${
            isDarkMode ? 'bg-slate-900 border-slate-800 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'
          }`}>
            <User className="w-3.5 h-3.5 text-blue-500" />
            <span className="font-mono">{adminUser?.email || 'admin@campusconnect.app'}</span>
          </div>

          <button
            onClick={handleLogout}
            className="px-3.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 dark:text-rose-400 border border-rose-500/20 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Secure Logout</span>
          </button>
        </div>

      </header>

      {/* 2. DASHBOARD BODY & TABS */}
      <div className="max-w-7xl mx-auto p-4 sm:p-8 space-y-6">

        {/* Global University Filter Dropdown Bar */}
        <div className={`p-3.5 rounded-2xl border flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-2xs ${
          isDarkMode ? 'bg-[#101726] border-slate-800' : 'bg-white border-slate-200'
        }`}>
          <div className="flex items-center gap-2.5">
            <Filter className="w-4 h-4 text-blue-500 shrink-0" />
            <div>
              <div className={`text-xs font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'} flex items-center gap-2`}>
                <span>Global University Scope:</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  selectedAdminUniFilter === 'ALL'
                    ? 'bg-blue-500/10 text-blue-500 border border-blue-500/20'
                    : 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                }`}>
                  {selectedAdminUniFilter === 'ALL' ? 'All Universities' : ((campuses || []).find(c => c && c.id === selectedAdminUniFilter)?.name || 'Filtered Campus')}
                </span>
              </div>
              <div className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Controls active views across Submissions, Payments, Students & Instagram Publishing queues
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start md:self-auto w-full md:w-auto">
            <select
              value={selectedAdminUniFilter}
              onChange={(e) => setSelectedAdminUniFilter(e.target.value)}
              className={`w-full md:w-80 py-2 px-3 rounded-xl border text-xs font-semibold focus:outline-none focus:border-blue-500 cursor-pointer ${
                isDarkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              <option value="ALL">🌐 All Campuses ({(campuses || []).length} institutions)</option>
              {(campuses || [])
                .filter((u): u is University => Boolean(u && u.id))
                .slice()
                .sort((a, b) => (a?.name || '').localeCompare(b?.name || ''))
                .map(u => (
                  <option key={u.id} value={u.id}>
                    {u.name || 'University'} — {u.location || 'United States'}
                  </option>
                ))}
            </select>
            {selectedAdminUniFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedAdminUniFilter('ALL')}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 transition-colors whitespace-nowrap cursor-pointer shrink-0"
              >
                Clear Scope
              </button>
            )}
          </div>
        </div>
        
        {/* Mobile Tab Dropdown & Tappable Touch Pills for Phones & Tablets */}
        <div className="md:hidden space-y-2.5">
          <label className={`block text-[11px] font-bold uppercase tracking-wider ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            Select Dashboard Section:
          </label>
          <select
            value={activeTab}
            onChange={(e) => setActiveTab(e.target.value as any)}
            className={`w-full py-2.5 px-3.5 rounded-xl border text-xs font-bold focus:outline-none focus:border-blue-500 shadow-2xs ${
              isDarkMode ? 'bg-[#101726] border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <option value="OVERVIEW">📊 Admin Overview</option>
            <option value="CAMPUSES">🏛️ Campus Management ({(campuses || []).length})</option>
            <option value="STUDENTS">🎓 Student Directory ({(registeredStudents || []).length})</option>
            <option value="INTEGRATIONS">🔑 Integrations & API Keys ({(integrationsList || []).filter(i => i?.configured).length}/{(integrationsList || []).length || 3})</option>
            <option value="INSTAGRAM">📸 Instagram Accounts ({(instagramAccounts || []).length})</option>
            <option value="PAYMENTS">💳 Payment Transactions ({(payments || []).length})</option>
            <option value="EMAIL">✉️ Email Infrastructure & Templates</option>
            <option value="SUBMISSIONS">✨ Photo Moderation ({(backendSubmissions || []).length})</option>
            <option value="AUDIT_LOGS">🛡️ Security & Audit Logs ({(auditLogs || []).length})</option>
          </select>

          {/* Direct Tap Pills for Mobile Users */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1">
            {[
              { id: 'OVERVIEW', label: 'Overview', icon: Layers },
              { id: 'CAMPUSES', label: `Campuses (${(campuses || []).length})`, icon: Building2 },
              { id: 'STUDENTS', label: `Students (${(registeredStudents || []).length})`, icon: GraduationCap },
              { id: 'INSTAGRAM', label: 'Instagram', icon: Instagram },
              { id: 'PAYMENTS', label: 'Payments', icon: CreditCard },
              { id: 'INTEGRATIONS', label: 'Integrations', icon: Key },
              { id: 'EMAIL', label: 'Email', icon: Mail },
              { id: 'SUBMISSIONS', label: 'Submissions', icon: Sparkles },
              { id: 'AUDIT_LOGS', label: 'Audit Logs', icon: ShieldCheck }
            ].map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all active:scale-95 ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : isDarkMode
                        ? 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white'
                        : 'bg-slate-100 border border-slate-200 text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Navigation Tabs (Scrollable on Tablet & Desktop) */}
        <div className={`hidden md:flex items-center gap-2 border-b pb-3 overflow-x-auto scrollbar-none text-xs font-semibold ${
          isDarkMode ? 'border-slate-800' : 'border-slate-200'
        }`}>
          {[
            { id: 'OVERVIEW', label: 'Admin Overview', icon: Layers },
            { id: 'CAMPUSES', label: 'Campus Management', icon: Building2, count: (campuses || []).length },
            { id: 'STUDENTS', label: 'Student Directory', icon: GraduationCap, count: (registeredStudents || []).length },
            { id: 'INTEGRATIONS', label: 'Integrations & API Keys', icon: Key, count: `${(integrationsList || []).filter(i => i?.configured).length}/${(integrationsList || []).length || 3}` },
            { id: 'INSTAGRAM', label: 'Instagram Accounts', icon: Instagram, count: (instagramAccounts || []).length },
            { id: 'PAYMENTS', label: 'Payment Transactions', icon: CreditCard, count: (payments || []).length },
            { id: 'EMAIL', label: 'Email Infrastructure & Templates', icon: Mail },
            { id: 'SUBMISSIONS', label: 'Photo Moderation', icon: Sparkles, count: (backendSubmissions || []).length },
            { id: 'AUDIT_LOGS', label: 'Security & Audit Logs', icon: ShieldCheck, count: (auditLogs || []).length },
          ].map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-4 py-2.5 rounded-xl transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-600/25'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-white hover:bg-slate-800/80'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                    isActive 
                      ? 'bg-white/20 text-white' 
                      : isDarkMode 
                        ? 'bg-slate-800 text-slate-400' 
                        : 'bg-slate-200 text-slate-700 font-semibold'
                  }`}>
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ------------------------------------------------------------------- */}
        {/* TAB 1: ADMIN OVERVIEW                                              */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === 'OVERVIEW' && (
          <div className="space-y-6 animate-in fade-in">
            
            {/* Heading and Subtitle */}
            <div className="space-y-1">
              <h2 className={`text-2xl font-black tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                Admin Overview
              </h2>
              <p className={`text-xs sm:text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                Authoritative platform telemetry, live campus registries, direct Instagram publishing, and payment ledger.
              </p>
            </div>

            {/* 5 Primary KPI Metric Cards (Clickable & Dynamic) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              
              {/* 1. Total amount paid - Clickable to Payments */}
              <button 
                type="button"
                onClick={() => setActiveTab('PAYMENTS')}
                className={`p-5 rounded-2xl border space-y-2 cursor-pointer transition-all active:scale-[0.98] group text-left w-full focus:outline-none ${
                  isDarkMode 
                    ? 'bg-[#131B2E] border-slate-800 hover:border-emerald-500/60 hover:bg-[#162036]' 
                    : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md hover:border-emerald-400'
                }`}
                title="Click to inspect all verified payment transactions"
              >
                <div className={`flex items-center justify-between text-xs font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  <span className="group-hover:text-emerald-500 transition-colors">Total Amount Paid</span>
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <DollarSign className="w-4 h-4" />
                  </div>
                </div>
                <div className={`text-2xl font-black ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  ${(paymentTotals?.usd ?? 0).toFixed(2)} USD
                </div>
                <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center justify-between">
                  <span>Stripe Gateway</span>
                  <span className="opacity-0 group-hover:opacity-100 transition-opacity">View →</span>
                </div>
              </button>

              {/* 2. Registered Universities & Hubs - Clickable to Campuses */}
              <button 
                type="button"
                onClick={() => setActiveTab('CAMPUSES')}
                className={`p-5 rounded-2xl border space-y-2 cursor-pointer transition-all active:scale-[0.98] group text-left w-full focus:outline-none ${
                  isDarkMode 
                    ? 'bg-[#131B2E] border-slate-800 hover:border-blue-500/60 hover:bg-[#162036]' 
                    : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md hover:border-blue-400'
                }`}
                title="Click to manage all registered campus websites"
              >
                <div className={`flex items-center justify-between text-xs font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  <span className="group-hover:text-blue-500 transition-colors">Registered Campuses</span>
                  <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <Building2 className="w-4 h-4" />
                  </div>
                </div>
                <div className={`text-2xl font-black ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  {(campuses || []).length}
                </div>
                <div className="text-[11px] text-blue-600 dark:text-blue-400 font-semibold flex items-center justify-between">
                  <span>{(campuses || []).filter(c => c?.communityEnabled).length} active community hubs</span>
                  <span className="opacity-0 group-hover:opacity-100 transition-opacity">Manage →</span>
                </div>
              </button>

              {/* 3. Connected Instagram accounts - Clickable to Instagram */}
              <button 
                type="button"
                onClick={() => setActiveTab('INSTAGRAM')}
                className={`p-5 rounded-2xl border space-y-2 cursor-pointer transition-all active:scale-[0.98] group text-left w-full focus:outline-none ${
                  isDarkMode 
                    ? 'bg-[#131B2E] border-slate-800 hover:border-pink-500/60 hover:bg-[#162036]' 
                    : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md hover:border-pink-400'
                }`}
                title="Click to manage Instagram Business accounts"
              >
                <div className={`flex items-center justify-between text-xs font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  <span className="group-hover:text-pink-500 transition-colors">Instagram Accounts</span>
                  <div className="w-8 h-8 rounded-xl bg-pink-500/10 text-pink-600 dark:text-pink-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <Instagram className="w-4 h-4" />
                  </div>
                </div>
                <div className={`text-2xl font-black ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  {overviewData?.connectedInstagramAccounts ?? (instagramAccounts || []).length}
                </div>
                <div className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'} flex items-center justify-between`}>
                  <span>{(instagramAccounts || []).filter(a => a?.status === 'CONNECTED').length} active sync</span>
                  <span className="text-pink-500 opacity-0 group-hover:opacity-100 transition-opacity font-semibold">Inspect →</span>
                </div>
              </button>

              {/* 4. Registered users - Clickable to Students Directory */}
              <button 
                type="button"
                onClick={() => setActiveTab('STUDENTS')}
                className={`p-5 rounded-2xl border space-y-2 cursor-pointer transition-all active:scale-[0.98] group text-left w-full focus:outline-none ${
                  isDarkMode 
                    ? 'bg-[#131B2E] border-slate-800 hover:border-indigo-500/60 hover:bg-[#162036]' 
                    : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md hover:border-indigo-400'
                }`}
                title="Click to view registered student accounts"
              >
                <div className={`flex items-center justify-between text-xs font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  <span className="group-hover:text-indigo-500 transition-colors">Registered Users</span>
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <User className="w-4 h-4" />
                  </div>
                </div>
                <div className={`text-2xl font-black ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  {overviewData?.registeredUsers ?? 0}
                </div>
                <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold flex items-center justify-between">
                  <span>Across campus profiles</span>
                  <span className="opacity-0 group-hover:opacity-100 transition-opacity">View →</span>
                </div>
              </button>

              {/* 5. Successful payments - Clickable to Payments */}
              <button 
                type="button"
                onClick={() => setActiveTab('PAYMENTS')}
                className={`p-5 rounded-2xl border space-y-2 cursor-pointer transition-all active:scale-[0.98] group text-left w-full focus:outline-none ${
                  isDarkMode 
                    ? 'bg-[#131B2E] border-slate-800 hover:border-purple-500/60 hover:bg-[#162036]' 
                    : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md hover:border-purple-400'
                }`}
                title="Click to review payment ledger & webhooks"
              >
                <div className={`flex items-center justify-between text-xs font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  <span className="group-hover:text-purple-500 transition-colors">Successful Payments</span>
                  <div className="w-8 h-8 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                </div>
                <div className={`text-2xl font-black ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  {overviewData?.successfulPayments ?? (payments || []).filter(p => p?.status === 'CONFIRMED').length}
                </div>
                <div className="text-[11px] text-purple-600 dark:text-purple-400 font-semibold flex items-center justify-between">
                  <span>Verified receipts</span>
                  <span className="opacity-0 group-hover:opacity-100 transition-opacity">Audit →</span>
                </div>
              </button>

            </div>

            {/* Registered Universities & Campus Hubs (Immediately visible in Overview with Accessible Links) */}
            <div className={`p-6 rounded-3xl border space-y-5 ${
              isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-xs'
            }`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className={`text-base font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                      Registered Universities & Campus Communities
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 font-mono">
                      {(campuses || []).length} Total Campuses
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                      {(campuses || []).filter(c => c?.communityEnabled).length} Active Networks
                    </span>
                  </div>
                  <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'} mt-0.5`}>
                    Every registered university is immediately available in the public routing engine with live, accessible links.
                  </p>
                </div>

                <div className="flex items-center gap-2.5 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCampus(null);
                      resetCampusForm();
                      setShowCreateCampusModal(true);
                    }}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-2 cursor-pointer shadow-md transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Register New University</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('CAMPUSES')}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isDarkMode ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white' : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>Full Campus Manager →</span>
                  </button>
                </div>
              </div>

              {/* Search filter for universities on overview */}
              <div className="relative">
                <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`} />
                <input
                  type="text"
                  value={overviewCampusSearch}
                  onChange={(e) => setOverviewCampusSearch(e.target.value)}
                  placeholder="Search registered universities by name, slug, or location..."
                  className={`w-full rounded-xl pl-10 pr-4 py-2.5 text-xs focus:outline-none focus:border-blue-500 border ${
                    isDarkMode 
                      ? 'bg-[#0A0E1A] border-slate-800 text-white placeholder-slate-500' 
                      : 'bg-slate-50/70 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                  }`}
                />
              </div>

              {/* Grid of registered universities with accessible live links */}
              {loadingCampuses && campuses.length === 0 ? (
                <div className={`p-8 rounded-2xl border text-center space-y-2 ${
                  isDarkMode ? 'bg-[#0A0E1A] border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'
                }`}>
                  <RefreshCw className="w-5 h-5 mx-auto animate-spin text-blue-500" />
                  <p className="text-xs font-semibold">Fetching universities dynamically from Firestore...</p>
                </div>
              ) : overviewCampuses.length === 0 ? (
                <div className={`p-8 rounded-2xl border text-center space-y-3 ${
                  isDarkMode ? 'bg-[#0A0E1A] border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'
                }`}>
                  <Building2 className="w-8 h-8 mx-auto text-slate-400 opacity-60" />
                  <p className="text-xs font-medium">
                    {overviewCampusSearch ? 'No registered universities match your search criteria.' : 'No universities registered in the database yet. Click "Register New University" above to add one.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {overviewCampuses.filter((campus): campus is University => Boolean(campus && (campus.id || campus.slug))).map((campus) => {
                    const campusSlug = campus.slug || campus.id || 'campus';
                    const campusName = campus.name || campusSlug;
                    const canonicalUrl = `/ig/${campusSlug}`;
                    const fullHubUrl = `/university/${campusSlug}`;
                    const isActive = campus.communityEnabled !== false;

                    return (
                      <div 
                        key={campus.id || campusSlug}
                        className={`rounded-2xl border overflow-hidden flex flex-col justify-between transition-all ${
                          isDarkMode 
                            ? 'bg-[#0F1626] border-slate-800 hover:border-slate-700' 
                            : 'bg-white border-slate-200/90 hover:border-blue-500 shadow-2xs hover:shadow-md'
                        }`}
                      >
                        {/* Cover header */}
                        <div className="h-20 w-full relative bg-slate-800 overflow-hidden">
                          {campus.coverUrl ? (
                            <img 
                              src={campus.coverUrl} 
                              alt={campusName} 
                              className="w-full h-full object-cover opacity-80" 
                            />
                          ) : (
                            <div
                              className="w-full h-full"
                              style={{ background: `linear-gradient(135deg, ${campus?.primaryColor || '#004B87'}, ${campus?.accentColor || '#1E3A8A'})` }}
                            />
                          )}
                          <div className="absolute top-2 right-2">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shadow-xs ${
                              isActive 
                                ? 'bg-emerald-500 text-white' 
                                : 'bg-slate-700 text-slate-300'
                            }`}>
                              {isActive ? 'Active Network' : 'Paused'}
                            </span>
                          </div>
                        </div>

                        {/* Body details */}
                        <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                          <div className="space-y-1.5">
                            <div className="flex items-start gap-2.5">
                              {campus.logoUrl ? (
                                <img 
                                  src={campus.logoUrl} 
                                  alt={campusName} 
                                  className="w-10 h-10 rounded-xl object-cover ring-2 ring-white/10 shrink-0 bg-white" 
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                                  {campusName.charAt(0).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <h4 className={`text-xs sm:text-sm font-bold truncate ${isDarkMode ? 'text-white' : 'text-slate-900'}`} title={campus.name}>
                                  {campus.name}
                                </h4>
                                <div className="flex items-center gap-1.5 text-[11px] text-pink-600 dark:text-pink-400 font-semibold truncate">
                                  <Instagram className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{campus.instagramHandle}</span>
                                </div>
                              </div>
                            </div>

                            <p className={`text-[11px] line-clamp-2 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                              {campus.description || `${campus.name} official community network and Instagram features.`}
                            </p>
                          </div>

                          {/* Direct Accessible Links Box */}
                          <div className={`p-2.5 rounded-xl border space-y-2 text-[11px] font-mono ${
                            isDarkMode ? 'bg-[#0A0E1A] border-slate-800/80' : 'bg-slate-50 border-slate-200'
                          }`}>
                            <div className="flex items-center justify-between gap-1">
                              <span className={`text-[10px] uppercase font-bold tracking-wider ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                                Canonical Route:
                              </span>
                              <span className="font-bold text-blue-500 truncate">{canonicalUrl}</span>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className={`text-[10px] uppercase font-bold tracking-wider ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                                Hub URL:
                              </span>
                              <span className="text-slate-400 truncate">{fullHubUrl}</span>
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                navigateTo(fullHubUrl);
                              }}
                              className="py-1.5 px-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                              title="Open live student campus page"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open Live Page</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const fullUrl = `${window.location.origin}${canonicalUrl}`;
                                navigator.clipboard.writeText(fullUrl);
                                addToast('Link Copied', `Copied ${fullUrl} to clipboard.`, 'success');
                              }}
                              className={`py-1.5 px-2.5 rounded-xl border font-bold text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                                isDarkMode 
                                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700' 
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-2xs'
                              }`}
                              title="Copy canonical share link"
                            >
                              <Copy className="w-3.5 h-3.5 text-blue-500" />
                              <span>Copy Link</span>
                            </button>
                          </div>

                          <div className="pt-0.5 flex items-center justify-between text-[11px]">
                            <span className={isDarkMode ? 'text-slate-500' : 'text-slate-400'}>
                              {campus.location || 'Global Campus'}
                            </span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => handleDeleteCampus(campus)}
                                className="text-rose-500 hover:text-rose-600 hover:underline font-semibold cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(campus)}
                                className="text-blue-500 hover:underline font-semibold cursor-pointer"
                              >
                                Edit Settings
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Integrations Section */}
            <div className={`p-6 rounded-3xl border space-y-4 ${
              isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-xs'
            }`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className={`text-base font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Production Integrations</h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                      Admin Configurable
                    </span>
                  </div>
                  <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    Real-time external API keys, OAuth gateways, and automated webhook states configured by the administrator.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {(integrationsList || []).every(i => i?.configured) ? (
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-xs font-semibold">
                      All Gateways Online
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-500 border border-amber-500/20 text-xs font-semibold">
                      {(integrationsList || []).filter(i => !i?.configured).length} Awaiting Credentials
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('INTEGRATIONS')}
                    className="px-3 py-1 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer transition-colors shadow-2xs"
                  >
                    Manage Environments →
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {(overviewData?.integrations || []).map((item) => {
                  const fullItem = (integrationsList || []).find(i => i?.id === item.id);
                  const isConnected = item.status === 'CONNECTED';
                  const isTesting = testingIntegrationId === item.id;

                  return (
                    <div key={item.id} className={`p-4 rounded-2xl border space-y-3 flex flex-col justify-between ${
                      isDarkMode ? 'bg-[#0F1626] border-slate-800/80 hover:border-slate-700' : 'bg-slate-50/80 border-slate-200 hover:border-slate-300'
                    }`}>
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className={`text-xs font-bold block ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                              {item.name}
                            </span>
                            <span className={`text-[10px] ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                              {item.category}
                            </span>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            isConnected
                              ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                              : 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                          }`}>
                            {item.status}
                          </span>
                        </div>
                        <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                          {item.details}
                        </p>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800/80">
                        {/* Masked Active Credentials indicator */}
                        <div className={`text-[11px] font-mono flex items-center justify-between ${
                          isDarkMode ? 'text-slate-400' : 'text-slate-500'
                        }`}>
                          <span className="flex items-center gap-1.5 truncate">
                            <Key className="w-3 h-3 text-blue-500 shrink-0" />
                            <span className={item.configured ? (isDarkMode ? 'text-slate-300' : 'text-slate-700') : 'text-amber-500 font-semibold'}>
                              {item.configured
                                ? (fullItem?.keys && Object.keys(fullItem.keys).length > 0 
                                    ? `${Object.keys(fullItem.keys)[0]}: ${Object.values(fullItem.keys)[0] || '••••••••'}`
                                    : 'Credentials Active')
                                : 'Awaiting API Keys (Setup Required)'}
                            </span>
                          </span>
                          <span className="text-[10px] text-slate-400 shrink-0 ml-2">
                            {safeFormatTime(item.verifiedAt)}
                          </span>
                        </div>

                        {/* Interactive Buttons */}
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => handleOpenConfigureIntegration(item)}
                            className={`flex-1 py-1.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                              isDarkMode 
                                ? 'bg-slate-900 border-slate-700 hover:border-blue-500 text-slate-200' 
                                : 'bg-white border-slate-200 hover:border-blue-500 text-slate-700 shadow-2xs'
                            }`}
                          >
                            <Sliders className="w-3.5 h-3.5 text-blue-500" />
                            <span>Configure API Keys</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleTestIntegrationHandshake(item.id)}
                            disabled={isTesting}
                            title="Test live handshake with external service"
                            className={`py-1.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors disabled:opacity-50 ${
                              isDarkMode
                                ? 'bg-slate-800/70 border-slate-700 hover:bg-slate-800 text-slate-300'
                                : 'bg-slate-100 border-slate-200 hover:bg-slate-200 text-slate-700'
                            }`}
                          >
                            <RefreshCw className={`w-3.5 h-3.5 text-emerald-500 ${isTesting ? 'animate-spin' : ''}`} />
                            <span>{isTesting ? 'Testing...' : 'Test Handshake'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Quick Navigation Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <button 
                type="button"
                onClick={() => setActiveTab('CAMPUSES')}
                className={`p-5 rounded-2xl border transition-all cursor-pointer space-y-2 text-left w-full focus:outline-none active:scale-[0.98] ${
                  isDarkMode 
                    ? 'bg-[#131B2E] border-slate-800 hover:border-blue-500/50' 
                    : 'bg-white border-slate-200/90 hover:border-blue-500 shadow-2xs hover:shadow-md'
                }`}
              >
                <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Building2 className="w-4 h-4" />
                </div>
                <h4 className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Manage Campus Websites</h4>
                <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>Create new campus websites, edit branding, and manage canonical public routes.</p>
              </button>

              <button 
                type="button"
                onClick={() => setActiveTab('PAYMENTS')}
                className={`p-5 rounded-2xl border transition-all cursor-pointer space-y-2 text-left w-full focus:outline-none active:scale-[0.98] ${
                  isDarkMode 
                    ? 'bg-[#131B2E] border-slate-800 hover:border-emerald-500/50' 
                    : 'bg-white border-slate-200/90 hover:border-emerald-500 shadow-2xs hover:shadow-md'
                }`}
              >
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <CreditCard className="w-4 h-4" />
                </div>
                <h4 className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Payment Audit & Webhooks</h4>
                <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>Review verified student payments and test webhook idempotency handling.</p>
              </button>

              <button 
                type="button"
                onClick={() => setActiveTab('EMAIL')}
                className={`p-5 rounded-2xl border transition-all cursor-pointer space-y-2 text-left w-full focus:outline-none active:scale-[0.98] ${
                  isDarkMode 
                    ? 'bg-[#131B2E] border-slate-800 hover:border-purple-500/50' 
                    : 'bg-white border-slate-200/90 hover:border-purple-500 shadow-2xs hover:shadow-md'
                }`}
              >
                <div className="w-8 h-8 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                  <Mail className="w-4 h-4" />
                </div>
                <h4 className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Delivery Logs & Email SMTP</h4>
                <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>View real transactional delivery logs and test SMTP handshake.</p>
              </button>
            </div>

          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 2: CAMPUS MANAGEMENT                                            */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === 'CAMPUSES' && (
          <div className="space-y-6 animate-in fade-in">
            
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className={`text-2xl font-black tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  Campus Management
                </h2>
                <p className={`text-xs sm:text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  Manage all campus-specific websites, canonical public routes (/ig/:slug), and active branding.
                </p>
              </div>

              <button
                onClick={() => {
                  setEditingCampus(null);
                  resetCampusForm();
                  setShowCreateCampusModal(true);
                }}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-2 cursor-pointer shadow-md transition-colors whitespace-nowrap self-start sm:self-center"
              >
                <Plus className="w-4 h-4" />
                <span>Create New Campus</span>
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <div className="relative flex-1 w-full">
                <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`} />
                <input
                  type="text"
                  value={campusSearch}
                  onChange={(e) => setCampusSearch(e.target.value)}
                  placeholder="Search campuses by name, slug, or location..."
                  className={`w-full rounded-xl pl-10 pr-4 py-2.5 text-xs focus:outline-none focus:border-blue-500 border ${
                    isDarkMode 
                      ? 'bg-[#131B2E] border-slate-800 text-white placeholder-slate-500' 
                      : 'bg-white border-slate-200 text-slate-900 placeholder-slate-400 shadow-2xs'
                  }`}
                />
              </div>

              <div className="flex items-center gap-1.5 self-end sm:self-center">
                {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map(f => (
                  <button
                    key={f}
                    onClick={() => setCampusStatusFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      campusStatusFilter === f
                        ? (isDarkMode ? 'bg-slate-700 text-white font-bold' : 'bg-slate-900 text-white font-bold')
                        : (isDarkMode ? 'text-slate-400 hover:text-white bg-[#131B2E]' : 'text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70')
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {/* Campuses Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCampuses.filter(Boolean).map((c) => (
                <div 
                  key={c.id}
                  className={`p-5 rounded-2xl border transition-all flex flex-col justify-between space-y-4 ${
                    isDarkMode 
                      ? 'bg-[#131B2E] border-slate-800 hover:border-slate-700' 
                      : 'bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs hover:shadow-md'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      {c?.logoUrl ? (
                        <img 
                          src={c.logoUrl} 
                          alt={c?.name || 'University'}
                          className={`w-12 h-12 rounded-xl object-cover p-0.5 border shrink-0 ${
                            isDarkMode ? 'bg-[#0A0E1A] border-slate-700' : 'bg-white border-slate-200'
                          }`} 
                        />
                      ) : (
                        <div
                          className="w-12 h-12 rounded-xl text-white font-black text-base flex items-center justify-center shrink-0 shadow-xs"
                          style={{ backgroundColor: c?.primaryColor || '#004B87' }}
                        >
                          {(c?.name || 'U').charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="flex items-center gap-1.5">
                        <span 
                          className="w-3.5 h-3.5 rounded-full border border-white/50 shadow-xs" 
                          style={{ backgroundColor: c?.primaryColor || '#004B87' }} 
                          title={`Brand Color: ${c?.primaryColor || '#004B87'}`}
                        />
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          c?.communityEnabled !== false
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' 
                            : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                        }`}>
                          {c?.communityEnabled !== false ? 'ACTIVE' : 'DEACTIVATED'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h3 className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{c.name}</h3>
                      <div className={`text-xs mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{c.location}</div>
                      <div className="flex items-center gap-2 mt-1">
                        <a 
                          href={
                            safeExternalHref(c.instagramProfileUrl) ||
                            `https://instagram.com/${sanitizeInstagramHandleClient(c.instagramHandle)}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-500 hover:text-blue-600 font-semibold flex items-center gap-1"
                        >
                          <Instagram className="w-3 h-3" />
                          <span>{c.instagramHandle}</span>
                        </a>
                        {safeExternalHref(c.officialWebsiteUrl) && (
                          <a 
                            href={safeExternalHref(c.officialWebsiteUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`text-[10px] ${isDarkMode ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-800'} flex items-center gap-0.5`}
                          >
                            <span>Official Web</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    <p className={`text-xs line-clamp-2 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      {c.description}
                    </p>

                    {/* Operational Metrics Badges */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div className={`p-2 rounded-xl border text-center ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-800/80' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Submissions</div>
                        <div className={`text-sm font-black ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                          {backendSubmissions.filter(s => s.universityId === c.id || s.universitySlug === c.slug).length}
                        </div>
                      </div>
                      <div className={`p-2 rounded-xl border text-center ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-800/80' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Students</div>
                        <div className={`text-sm font-black ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                          {registeredStudents.filter(u => u.universityId === c.id || u.universitySlug === c.slug).length}
                        </div>
                      </div>
                    </div>

                    {/* Instagram Bio Link Box with One-Click Copy */}
                    <div className={`p-2.5 rounded-xl border space-y-1.5 ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-800/80 text-slate-300' : 'bg-blue-50/50 border-blue-200/80 text-slate-800'
                    }`}>
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                        <span>Instagram Bio Link</span>
                        <span className="font-mono text-[9px] text-slate-400">Direct Entrypoint</span>
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[11px] font-mono">
                        <span className="truncate">https://campusconnect.app/ig/{c.slug}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyBioLink(c.slug)}
                          title="Copy Instagram Bio Link"
                          className="px-2 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-sans text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0 transition-colors shadow-2xs"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Copy Bio Link</span>
                        </button>
                      </div>
                    </div>

                    {/* Website Route */}
                    <div className={`px-2 py-1.5 rounded-lg border text-[11px] font-mono flex items-center justify-between ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-800/80 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}>
                      <span className="truncate">Route: /university/{c.slug}</span>
                      <button
                        type="button"
                        onClick={() => navigateTo(`/university/${c.slug}`)}
                        className="text-blue-500 hover:underline text-[10px] font-semibold cursor-pointer shrink-0 flex items-center gap-0.5"
                      >
                        <span>Visit Site</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className={`pt-3 border-t flex items-center justify-between gap-2 text-xs ${
                    isDarkMode ? 'border-slate-800' : 'border-slate-100'
                  }`}>
                    <button
                      onClick={() => handleToggleCampusStatus(c)}
                      className={`text-xs font-semibold cursor-pointer ${
                        c.communityEnabled ? 'text-amber-500 hover:underline' : 'text-emerald-500 hover:underline'
                      }`}
                    >
                      {c.communityEnabled ? 'Deactivate' : 'Activate'}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDeleteCampus(c)}
                        aria-label={`Delete ${c.name}`}
                        className="p-2 rounded-xl text-rose-600 hover:text-rose-700 bg-rose-500/10 hover:bg-rose-500/20 active:scale-95 transition-all cursor-pointer flex items-center justify-center shrink-0"
                        title={`Delete ${c.name}`}
                      >
                        <Trash2 className="w-4 h-4 text-rose-600" />
                      </button>

                      <button
                        onClick={() => openEditModal(c)}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer font-medium ${
                          isDarkMode 
                            ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' 
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedCampusForEmailModal(c)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60 font-semibold flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                        title={`Configure Email Identity & Templates for ${c.name}`}
                      >
                        <Mail className="w-3 h-3" />
                        <span>Email</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigateTo(`/university/${c.slug}`)}
                        className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1 shadow-2xs cursor-pointer"
                        title={`Preview university website /university/${c.slug}`}
                      >
                        <span>Preview</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                </div>
              ))}
            </div>

            {loadingCampuses && campuses.length === 0 ? (
              <div className={`p-12 text-center rounded-2xl border ${
                isDarkMode ? 'bg-[#131B2E] border-slate-800 text-slate-400' : 'bg-white border-slate-200 text-slate-500'
              }`}>
                <div className="flex items-center justify-center gap-2.5">
                  <RefreshCw className="w-5 h-5 animate-spin text-blue-500" />
                  <span className="text-xs font-semibold">Fetching universities dynamically from Firestore database...</span>
                </div>
              </div>
            ) : filteredCampuses.length === 0 ? (
              <div className={`p-12 text-center rounded-2xl border space-y-3 ${
                isDarkMode ? 'bg-[#131B2E] border-slate-800 text-slate-400' : 'bg-white border-slate-200 text-slate-500'
              }`}>
                <Building2 className="w-8 h-8 mx-auto text-slate-400 opacity-60" />
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {campusSearch ? 'No campuses match your search' : 'No universities in database'}
                </div>
                <p className="text-xs max-w-sm mx-auto text-slate-500 dark:text-slate-400">
                  {campusSearch 
                    ? 'Try clearing the search query to see all universities.' 
                    : 'The portal contains zero hardcoded universities. Create your first dynamic campus website below.'}
                </p>
                {!campusSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCampus(null);
                      resetCampusForm();
                      setShowCreateCampusModal(true);
                    }}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer shadow-md transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create First Campus</span>
                  </button>
                )}
              </div>
            ) : null}

          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 2.5: STUDENT MANAGEMENT DIRECTORY                               */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === 'STUDENTS' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className={`text-2xl font-black tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'} flex items-center gap-2.5`}>
                  <GraduationCap className="w-7 h-7 text-blue-500" />
                  <span>Student Directory & Registration Management</span>
                </h2>
                <p className={`text-xs sm:text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  Centralized administrative record of all student accounts, associated university communities, and submission verification statuses.
                </p>
              </div>

              <div className="flex items-center gap-2">
                {(['ALL', 'VERIFIED', 'UNVERIFIED'] as const).map(st => (
                  <button
                    key={st}
                    onClick={() => setStudentStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      studentStatusFilter === st
                        ? 'bg-blue-600 text-white font-bold shadow-2xs'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-white bg-[#131B2E]'
                          : 'text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Student Directory Summary Metrics */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className={`p-4 rounded-2xl border ${
                isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
              }`}>
                <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Total Registered</div>
                <div className={`text-2xl font-black mt-1 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  {(registeredStudents || []).length}
                </div>
                <div className="text-[11px] text-blue-500 font-medium mt-0.5">Across all institutions</div>
              </div>

              <div className={`p-4 rounded-2xl border ${
                isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
              }`}>
                <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Filtered in View</div>
                <div className={`text-2xl font-black mt-1 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  {filteredStudents.length}
                </div>
                <div className="text-[11px] text-slate-500 font-medium mt-0.5">Matching current filters</div>
              </div>

              <div className={`p-4 rounded-2xl border ${
                isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
              }`}>
                <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Verified Accounts</div>
                <div className={`text-2xl font-black mt-1 text-emerald-500`}>
                  {(registeredStudents || []).filter(s => s.studentVerificationStatus === 'VERIFIED').length}
                </div>
                <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-0.5">Payment verified</div>
              </div>

              <div className={`p-4 rounded-2xl border ${
                isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
              }`}>
                <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Campuses Represented</div>
                <div className={`text-2xl font-black mt-1 text-purple-500`}>
                  {new Set((registeredStudents || []).map(s => s.universityId || s.universitySlug).filter(Boolean)).size}
                </div>
                <div className="text-[11px] text-purple-600 dark:text-purple-400 font-medium mt-0.5">Unique colleges</div>
              </div>
            </div>

            {/* Search Bar */}
            <div className="relative w-full">
              <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`} />
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search students by name, email, or affiliated university..."
                className={`w-full rounded-xl pl-10 pr-4 py-2.5 text-xs focus:outline-none focus:border-blue-500 border ${
                  isDarkMode 
                    ? 'bg-[#131B2E] border-slate-800 text-white placeholder-slate-500' 
                    : 'bg-white border-slate-200 text-slate-900 placeholder-slate-400 shadow-2xs'
                }`}
              />
            </div>

            {/* Students Table */}
            <div className={`rounded-2xl border overflow-hidden ${
              isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
            }`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b text-[11px] font-bold uppercase tracking-wider ${
                    isDarkMode ? 'bg-slate-900/60 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}>
                    <tr>
                      <th className="py-3 px-4">Student</th>
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-4">University Community</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-center">Submissions</th>
                      <th className="py-3 px-4">Registered Date</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isDarkMode ? 'divide-slate-800 text-slate-200' : 'divide-slate-100 text-slate-800'}`}>
                    {filteredStudents.map((stu) => {
                      const studentSubs = backendSubmissions.filter(s => 
                        s.studentUid === stu.id || 
                        (s.studentEmail && s.studentEmail.toLowerCase() === stu.email?.toLowerCase())
                      );
                      const uni = (campuses || []).find(c => c && (c.id === stu.universityId || c.slug === stu.universitySlug));
                      return (
                        <tr key={stu.id} className={`transition-colors ${isDarkMode ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50/70'}`}>
                          <td className="py-3 px-4 font-semibold">
                            <div className="flex items-center gap-2.5">
                              <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white text-[11px] font-bold shadow-2xs shrink-0">
                                {(stu.name || 'S').charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-bold">{stu.name || 'Student Account'}</div>
                                <div className="text-[10px] text-slate-400 font-mono">{stu.id}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{stu.email}</span>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5">
                              <span 
                                className="w-2.5 h-2.5 rounded-full shrink-0" 
                                style={{ backgroundColor: uni?.primaryColor || '#004B87' }} 
                              />
                              <span className="font-semibold">{stu.universityName || uni?.name || 'Unassigned'}</span>
                              {stu.universitySlug && (
                                <button
                                  type="button"
                                  onClick={() => navigateTo(`/university/${stu.universitySlug}`)}
                                  className="text-blue-500 hover:text-blue-600 ml-1 cursor-pointer"
                                  title="View university website"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
                              stu.studentVerificationStatus === 'VERIFIED'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                            }`}>
                              {stu.studentVerificationStatus === 'VERIFIED' && <CheckCircle2 className="w-3 h-3" />}
                              <span>{stu.studentVerificationStatus || 'UNVERIFIED'}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold text-[11px]">
                              {studentSubs.length}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-500 dark:text-slate-400 text-[11px]">
                            {safeFormatDateTime(stu.createdAt)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveTab('SUBMISSIONS');
                                if (stu.universityId) {
                                  setSelectedAdminUniFilter(stu.universityId);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[11px] cursor-pointer transition-colors shadow-2xs"
                            >
                              View Submissions
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {filteredStudents.length === 0 && (
                <div className="p-8 text-center space-y-2">
                  <GraduationCap className="w-8 h-8 mx-auto text-slate-400 opacity-60" />
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {studentSearch ? 'No students match your search' : 'No registered students found'}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                    Students who sign up through university-specific websites or submit introduction photos will appear here automatically.
                  </p>
                </div>
              )}
            </div>

          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 3: INSTAGRAM ACCOUNTS                                           */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === 'INSTAGRAM' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className={`text-2xl font-black tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  Instagram Accounts Management
                </h2>
                <p className={`text-xs sm:text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  Manage university and creator Instagram accounts directly — operates standalone without external API integration.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConnectIgModal(true)}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-rose-500 hover:from-purple-500 hover:to-rose-400 text-white font-bold text-xs flex items-center gap-2 cursor-pointer shadow-md shadow-pink-600/20 self-start sm:self-auto"
              >
                <Plus className="w-4 h-4" />
                <span>Connect Instagram Account</span>
              </button>
            </div>

            {showConnectIgModal && (
              <form
                onSubmit={handleConnectAdminInstagram}
                className={`p-6 rounded-2xl border space-y-4 ${
                  isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-xs'
                }`}
              >
                <div className="flex items-center justify-between">
                  <h3 className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                    Link Instagram Account Directly
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowConnectIgModal(false)}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    value={igHandleInput}
                    onChange={(e) => setIgHandleInput(e.target.value)}
                    placeholder="@harvard_classof2031"
                    className={`rounded-xl px-3.5 py-2 text-xs border focus:outline-none focus:border-blue-500 ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                  <input
                    type="text"
                    value={igDisplayNameInput}
                    onChange={(e) => setIgDisplayNameInput(e.target.value)}
                    placeholder="Display Name (optional)"
                    className={`rounded-xl px-3.5 py-2 text-xs border focus:outline-none focus:border-blue-500 ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                  <select
                    value={igUniId}
                    onChange={(e) => setIgUniId(e.target.value)}
                    className={`rounded-xl px-3.5 py-2 text-xs border focus:outline-none focus:border-blue-500 ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  >
                    <option value="">Select University (optional)</option>
                    {(campuses || []).filter((c): c is University => Boolean(c && c.id)).map(c => (
                      <option key={c.id} value={c.id}>{c.name || c.slug}</option>
                    ))}
                  </select>
                  <select
                    value={igAccountType}
                    onChange={(e) => setIgAccountType(e.target.value as 'BUSINESS' | 'CREATOR')}
                    className={`rounded-xl px-3.5 py-2 text-xs border focus:outline-none focus:border-blue-500 ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  >
                    <option value="BUSINESS">Business Account</option>
                    <option value="CREATOR">Creator Account</option>
                  </select>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowConnectIgModal(false)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={connectingIg}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {connectingIg ? 'Connecting...' : 'Save Instagram Account'}
                  </button>
                </div>
              </form>
            )}

            {(instagramAccounts || []).length === 0 ? (
              <div className={`p-10 rounded-2xl border text-center space-y-3 ${
                isDarkMode ? 'bg-[#131B2E] border-slate-800 text-slate-400' : 'bg-white border-slate-200 text-slate-600'
              }`}>
                <Instagram className="w-8 h-8 mx-auto text-pink-500" />
                <div className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  No Instagram Accounts Linked Yet
                </div>
                <p className="text-xs max-w-md mx-auto">
                  Connect any campus or creator Instagram handle above to manage sync health, analytics, and featured spotlight publishing directly.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(instagramAccounts || []).map(acc => (
                  <div key={acc.id} className={`p-6 rounded-2xl border space-y-4 ${
                    isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md'
                  }`}>
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full border-2 border-fuchsia-500 p-0.5">
                          <img src={acc.profilePictureUrl || 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=400&q=80'} alt={acc.username} className="w-full h-full rounded-full object-cover" />
                        </div>
                        <div>
                          <div className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>@{acc.username}</div>
                          <div className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{acc.displayName || acc.username} • {acc.accountType || 'BUSINESS'}</div>
                        </div>
                      </div>

                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        acc.status === 'CONNECTED' 
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' 
                          : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                      }`}>
                        {acc.status || 'CONNECTED'}
                      </span>
                    </div>

                    <div className={`grid grid-cols-3 gap-2 p-3 rounded-xl border text-center ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <div>
                        <div className={`text-xs font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                          {typeof acc.followersCount === 'number' ? acc.followersCount.toLocaleString() : '—'}
                        </div>
                        <div className="text-[10px] text-slate-500">Followers</div>
                      </div>
                      <div>
                        <div className={`text-xs font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                          {typeof acc.mediaCount === 'number' ? acc.mediaCount.toLocaleString() : '—'}
                        </div>
                        <div className="text-[10px] text-slate-500">Posts</div>
                      </div>
                      <div>
                        <div className={`text-xs font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                          {typeof acc.reach28d === 'number' ? `${(acc.reach28d / 1000).toFixed(1)}K` : '—'}
                        </div>
                        <div className="text-[10px] text-slate-500">28d Reach</div>
                      </div>
                    </div>

                    <div className={`text-xs flex items-center justify-between pt-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                      <span>Sync Health: {acc.status === 'CONNECTED' ? 'Active' : 'Paused'}</span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleRefreshAdminInstagram(acc.id, acc.username)}
                          disabled={refreshingIgId === acc.id}
                          className="text-blue-500 hover:text-blue-600 font-semibold cursor-pointer flex items-center gap-1 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${refreshingIgId === acc.id ? 'animate-spin' : ''}`} />
                          <span>{acc.status === 'CONNECTED' ? 'Refresh Sync' : 'Reconnect'}</span>
                        </button>
                        {acc.status === 'CONNECTED' && (
                          confirmDisconnectIgId === acc.id ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDisconnectAccount(acc.id, acc.username)}
                                className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-bold text-[11px] cursor-pointer hover:bg-rose-500"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDisconnectIgId(null)}
                                className="text-slate-400 hover:text-slate-600 font-semibold text-[11px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleDisconnectAccount(acc.id, acc.username)}
                              className="text-rose-500 hover:text-rose-600 dark:text-rose-400 font-semibold cursor-pointer"
                            >
                              Disconnect
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 4: PAYMENT MANAGEMENT & WEBHOOK SIMULATOR                       */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === 'PAYMENTS' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className={`text-2xl font-black tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  Payment Management & Webhooks
                </h2>
                <p className={`text-xs sm:text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  Authoritative verified payment transactions, gateway callbacks, and duplicate webhook suppression.
                </p>
              </div>

              {/* Webhook Idempotency Test Buttons (Workflow D requirement) */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleTestWebhook(false)}
                  disabled={webhookSubmitting}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                    isDarkMode 
                      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' 
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 shadow-2xs'
                  }`}
                >
                  Test Webhook Event
                </button>
                <button
                  onClick={() => handleTestWebhook(true)}
                  disabled={webhookSubmitting}
                  className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-xs text-white font-semibold cursor-pointer transition-colors shadow-2xs"
                >
                  Test Duplicate Webhook (Idempotency)
                </button>
              </div>
            </div>

            {/* Webhook Result Banner */}
            {webhookResult && (
              <div className={`p-4 rounded-2xl border text-xs ${
                webhookResult.duplicate 
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300' 
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              }`}>
                <div className="font-bold mb-1">
                  {webhookResult.duplicate ? '✓ Duplicate Webhook Handled Safely' : '✓ Webhook Processed Successfully'}
                </div>
                <div>{webhookResult.message || `Payment recorded with ID: ${webhookResult.paymentId}`}</div>
              </div>
            )}

            {/* Authoritative Totals Summary */}
            <div className={`p-6 rounded-2xl border flex flex-col sm:flex-row items-center justify-between gap-4 ${
              isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-2xs'
            }`}>
              <div>
                <div className={`text-xs font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Authoritative Revenue</div>
                <div className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400">
                  ${(paymentTotals?.usd ?? 0).toFixed(2)} USD
                </div>
                <div className={`text-xs mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  100% Stripe Card Gateway Verified across {(payments || []).length} audited transaction(s)
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className={`px-4 py-2 rounded-xl border text-xs text-center ${
                  isDarkMode ? 'bg-[#0A0E1A] border-slate-800' : 'bg-slate-50 border-slate-200'
                }`}>
                  <div className={`font-medium ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Confirmed</div>
                  <div className={`font-black text-base ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                    {(payments || []).filter(p => p?.status === 'CONFIRMED').length}
                  </div>
                </div>
                <div className={`px-4 py-2 rounded-xl border text-xs text-center ${
                  isDarkMode ? 'bg-[#0A0E1A] border-slate-800' : 'bg-slate-50 border-slate-200'
                }`}>
                  <div className={`font-medium ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Failed</div>
                  <div className={`font-black text-base ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    {(payments || []).filter(p => p?.status === 'FAILED').length}
                  </div>
                </div>
              </div>
            </div>

            {/* Transactions Ledger Table */}
            <div className={`rounded-2xl border overflow-hidden shadow-xs ${
              isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200'
            }`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[640px]">
                  <thead className={`border-b font-semibold ${
                    isDarkMode ? 'bg-[#0A0E1A] text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-500 border-slate-200 uppercase text-[11px]'
                  }`}>
                    <tr>
                      <th className="px-4 py-3">Txn Reference</th>
                      <th className="px-4 py-3">Student Name</th>
                      <th className="px-4 py-3">University/Campus</th>
                      <th className="px-4 py-3">Amount</th>
                      <th className="px-4 py-3">Provider</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Verified At</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${
                    isDarkMode ? 'divide-slate-800 text-slate-300' : 'divide-slate-100 text-slate-700 bg-white'
                  }`}>
                    {filteredPayments.map(p => (
                      <tr key={p.id} className={`transition-colors ${isDarkMode ? 'hover:bg-slate-800/40' : 'hover:bg-blue-50/40'}`}>
                        <td className="px-4 py-3 font-mono font-medium text-blue-500">{p.providerTransactionReference || p.id}</td>
                        <td className={`px-4 py-3 font-semibold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{p.studentName || 'Student'}</td>
                        <td className="px-4 py-3">{p.universityId}</td>
                        <td className="px-4 py-3 font-bold text-emerald-600 dark:text-emerald-400">${(p.amountUsd ?? 0).toFixed(2)} {p.currency || 'USD'}</td>
                        <td className="px-4 py-3">{p.provider || 'STRIPE'}</td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            p.status === 'CONFIRMED' 
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' 
                              : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                          }`}>
                            {p.status || 'CONFIRMED'}
                          </span>
                        </td>
                        <td className={`px-4 py-3 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{safeFormatDateTime(p.verifiedAt || p.createdAt)}</td>
                      </tr>
                    ))}
                    {filteredPayments.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-6 py-12 text-center text-slate-400 text-xs">
                          No payments recorded yet. Live payment transactions will appear here when students verify submissions.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 5: EMAIL CONFIGURATION & DELIVERY LOGS                          */}
        {/* ------------------------------------------------------------------- */}
        {/* ------------------------------------------------------------------- */}
        {/* TAB 5: CENTRAL EMAIL INFRASTRUCTURE & UNIVERSITY EMAIL MANAGEMENT    */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === 'EMAIL' && (
          <CentralEmailConfigModule
            initialConfig={centralEmailConfig || {
              provider: 'RESEND',
              senderEmail: 'notifications@campusconnect.app',
              senderName: 'CampusConnect Global',
              senderDomain: 'campusconnect.app',
              replyTo: 'support@campusconnect.app',
              smtpHost: '',
              smtpPort: 587,
              tlsEnabled: true,
              status: 'DEGRADED',
              sendingEnabled: true,
              dailyLimit: 5000,
              spfVerified: false,
              dkimVerified: false,
              dmarcVerified: false
            }}
            initialResendStatus={resendDomainStatus}
            logs={(emailData?.logs as DetailedEmailLog[]) || []}
            campuses={campuses}
            onRefresh={loadAllAdminData}
            onInspectLog={(log) => setSelectedLogForInspectModal(log)}
            onOpenCampusEmail={(c) => setSelectedCampusForEmailModal(c)}
            onToast={(t, m, type) => addToast(t, m, type)}
            isDarkMode={isDarkMode}
          />
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 5B: PRODUCTION INTEGRATIONS & API CREDENTIALS                   */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === 'INTEGRATIONS' && (
          <div className="space-y-6 animate-in fade-in">
            
            {/* Header */}
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 className={`text-2xl font-black tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  Integration Environments & API Keys
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                  Zero Hardcoded Keys
                </span>
              </div>
              <p className={`text-xs sm:text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                Third-party production gateways for Stripe payments, transactional email, Firebase, and Meta / Instagram Graph API.
              </p>
            </div>

            {/* Environment Health Summary Banner */}
            {(() => {
              const configuredCount = integrationsList.filter(i => i?.configured).length;
              const totalCount = integrationsList.length || 4;
              const allConfigured = configuredCount >= totalCount && totalCount > 0;

              return (
                <div className={`p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  allConfigured
                    ? isDarkMode ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-emerald-50 border-emerald-200'
                    : isDarkMode ? 'bg-amber-500/10 border-amber-500/30' : 'bg-amber-50/90 border-amber-200'
                }`}>
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      allConfigured 
                        ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' 
                        : 'bg-amber-500/20 text-amber-600 dark:text-amber-500'
                    }`}>
                      {allConfigured ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
                    </div>
                    <div>
                      <div className={`text-sm font-bold ${
                        allConfigured 
                          ? isDarkMode ? 'text-emerald-300' : 'text-emerald-900'
                          : isDarkMode ? 'text-amber-300' : 'text-amber-900'
                      }`}>
                        {allConfigured 
                          ? 'All Integration Environments Active' 
                          : `${totalCount - configuredCount} Integration(s) Awaiting API Credentials`}
                      </div>
                      <div className={`text-xs mt-0.5 ${
                        allConfigured
                          ? isDarkMode ? 'text-emerald-400/80' : 'text-emerald-700'
                          : isDarkMode ? 'text-amber-400/80' : 'text-amber-700'
                      }`}>
                        {allConfigured
                          ? 'Stripe, transactional email, Firebase, and Meta / Instagram Graph API gateways are configured.'
                          : 'External Stripe, email, and Meta Graph API credentials can be supplied here or via hosting environment variables when deploying.'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className={`px-3 py-1.5 rounded-xl border text-center text-xs font-mono font-bold ${
                      allConfigured
                        ? isDarkMode ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300' : 'bg-white border-emerald-200 text-emerald-800'
                        : isDarkMode ? 'bg-amber-950/40 border-amber-800 text-amber-300' : 'bg-white border-amber-200 text-amber-800'
                    }`}>
                      {configuredCount} of {totalCount} Active
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Integration Cards Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              
              {/* CARD 1: STRIPE GATEWAY */}
              {(() => {
                const stripe = integrationsList.find(i => i.id === 'payment_stripe') || {
                  id: 'payment_stripe',
                  name: 'Stripe Gateway',
                  category: 'Payment Processing',
                  status: 'NOT_CONFIGURED',
                  configured: false,
                  lastVerifiedAt: null,
                  details: 'Processes student $6.00 feature fees with 256-bit SSL encryption. Requires Stripe publishable and secret keys to activate live checkouts.',
                  keys: {}
                };
                const isTesting = testingIntegrationId === 'payment_stripe';

                return (
                  <div className={`p-6 rounded-3xl border flex flex-col justify-between space-y-5 transition-all ${
                    isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md'
                  }`}>
                    <div className="space-y-4">
                      
                      {/* Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                            <CreditCard className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className={`text-base font-extrabold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                              Stripe Gateway
                            </h3>
                            <div className="text-[11px] text-blue-500 font-semibold">
                              Payment Processing
                            </div>
                          </div>
                        </div>

                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          stripe.configured
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-600 dark:text-amber-500 border border-amber-500/20'
                        }`}>
                          {stripe.configured ? 'CONFIGURED' : 'NOT CONFIGURED'}
                        </span>
                      </div>

                      <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                        Powers student payment checkouts for the <strong>$6.00 USD</strong> feature fee across all campus portals. Card checkout activates once live Stripe keys are configured on hosting.
                      </p>

                      {/* Credentials Summary Box */}
                      <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-800/90' : 'bg-slate-50 border-slate-200/80'
                      }`}>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Configured Credentials
                        </div>
                        
                        <div className="space-y-1.5 font-mono text-[11px]">
                          <div className="flex items-center justify-between">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Publishable:</span>
                            <span className={stripe.keys?.publishableKey ? 'text-blue-500 font-semibold truncate max-w-[180px]' : 'text-slate-400 font-medium'}>
                              {stripe.keys?.publishableKey 
                                ? `${stripe.keys.publishableKey.substring(0, 8)}••••••••` 
                                : 'Pending Hosting Setup'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Secret Key:</span>
                            <span className={stripe.keys?.secretKey ? 'text-slate-300 font-semibold' : 'text-slate-400 font-medium'}>
                              {stripe.keys?.secretKey ? 'sk_••••••••••••' : 'Pending Hosting Setup'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Webhook:</span>
                            <span className={stripe.keys?.webhookSecret ? 'text-slate-300 font-semibold' : 'text-slate-400'}>
                              {stripe.keys?.webhookSecret ? 'whsec_••••••••' : 'Optional'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Last Handshake Verified */}
                      <div className={`text-[11px] flex items-center justify-between ${
                        isDarkMode ? 'text-slate-400' : 'text-slate-500'
                      }`}>
                        <span>Last Verified:</span>
                        <span className="font-mono text-[10px]">
                          {safeFormatDateTime(stripe.lastVerifiedAt, 'Never tested')}
                        </span>
                      </div>

                    </div>

                    {/* Actions */}
                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => handleOpenConfigureIntegration(stripe)}
                        className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-blue-600/20 transition-all"
                      >
                        <Key className="w-3.5 h-3.5" />
                        <span>{stripe.configured ? 'Edit Stripe Credentials' : 'Add Stripe API Keys'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTestIntegrationHandshake('payment_stripe')}
                        disabled={isTesting || !stripe.configured}
                        className={`w-full py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          isDarkMode ? 'bg-slate-900 border-slate-800 hover:bg-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isTesting && <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-500" />}
                        <span>{stripe.configured ? 'Test Connection Handshake' : 'Add Keys to Test'}</span>
                      </button>

                      <div className="text-[10px] text-center text-slate-400">
                        Get keys at dashboard.stripe.com/apikeys
                      </div>
                    </div>

                  </div>
                );
              })()}

              {/* CARD 2: TRANSACTIONAL EMAIL SERVICE */}
              {(() => {
                const email = integrationsList.find(i => i.id === 'email_transactional') || {
                  id: 'email_transactional',
                  name: 'Transactional Email Service',
                  category: 'Notifications & Verification',
                  status: 'NOT_CONFIGURED',
                  configured: false,
                  lastVerifiedAt: null,
                  details: 'Outbound SMTP / Email service for sending submission receipts, status updates, and verification codes to students.',
                  keys: {}
                };
                const isTesting = testingIntegrationId === 'email_transactional';

                return (
                  <div className={`p-6 rounded-3xl border flex flex-col justify-between space-y-5 transition-all ${
                    isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md'
                  }`}>
                    <div className="space-y-4">
                      
                      {/* Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                            <Mail className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className={`text-base font-extrabold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                              Transactional Email
                            </h3>
                            <div className="text-[11px] text-emerald-500 font-semibold">
                              Notifications & Verification
                            </div>
                          </div>
                        </div>

                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          email.status === 'CONNECTED'
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                            : email.configured
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                            : 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20'
                        }`}>
                          {email.status === 'CONNECTED'
                            ? 'PRODUCTION READY'
                            : email.configured
                            ? 'SANDBOX / VERIFY DOMAIN'
                            : 'NOT CONFIGURED'}
                        </span>
                      </div>

                      <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                        Delivers student submission confirmation receipts, review outcome notifications, and administrative alerts. Outbound email delivery pauses gracefully until Resend or SMTP credentials are added on hosting.
                      </p>

                      {/* Credentials Summary Box */}
                      <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-800/90' : 'bg-slate-50 border-slate-200/80'
                      }`}>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Configured Credentials
                        </div>
                        
                        <div className="space-y-1.5 font-mono text-[11px]">
                          <div className="flex items-center justify-between">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Engine / Provider:</span>
                            <span className="text-emerald-500 font-semibold">
                              {(email.keys?.provider === 'RESEND' || (!email.keys?.provider && (email.keys?.apiKey || email.keys?.resendApiKey)))
                                ? 'Resend API'
                                : (email.keys?.provider || 'SMTP Relay')}
                            </span>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Sender Address:</span>
                            <span className={email.keys?.senderEmail ? 'text-emerald-500 font-semibold truncate max-w-[180px]' : 'text-slate-400 font-medium'}>
                              {email.keys?.senderEmail || 'Pending Hosting Setup'}
                            </span>
                          </div>

                          {(email.keys?.provider === 'RESEND' || (!email.keys?.smtpHost && (email.keys?.apiKey || email.keys?.resendApiKey))) ? (
                            <>
                              <div className="flex items-center justify-between">
                                <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Resend API Key:</span>
                                <span className={(email.keys?.apiKey || email.keys?.resendApiKey) ? 'text-emerald-500 font-semibold' : 'text-slate-400 font-medium'}>
                                  {(email.keys?.apiKey || email.keys?.resendApiKey) ? '••••••••••••' : 'Pending Hosting Setup'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Webhook Secret:</span>
                                <span className={(email.keys?.webhookSecret || email.keys?.resendWebhookSecret) ? 'text-slate-300 font-semibold' : 'text-slate-400 font-medium'}>
                                  {(email.keys?.webhookSecret || email.keys?.resendWebhookSecret) ? '••••••••••••' : 'Optional'}
                                </span>
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="flex items-center justify-between">
                                <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>SMTP Relay:</span>
                                <span className={email.keys?.smtpHost ? 'text-slate-300 font-semibold' : 'text-slate-400 font-medium'}>
                                  {email.keys?.smtpHost ? `${email.keys.smtpHost}:${email.keys.smtpPort || 587}` : 'Pending Hosting Setup'}
                                </span>
                              </div>

                              <div className="flex items-center justify-between">
                                <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Password / Key:</span>
                                <span className={(email.keys?.smtpPassword || email.keys?.apiKey) ? 'text-slate-300 font-semibold' : 'text-amber-500 font-medium'}>
                                  {(email.keys?.smtpPassword || email.keys?.apiKey) ? '••••••••••••' : 'Not Configured'}
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Last Handshake Verified */}
                      <div className={`text-[11px] flex items-center justify-between ${
                        isDarkMode ? 'text-slate-400' : 'text-slate-500'
                      }`}>
                        <span>Last Verified:</span>
                        <span className="font-mono text-[10px]">
                          {safeFormatDateTime(email.lastVerifiedAt, 'Never tested')}
                        </span>
                      </div>

                    </div>

                    {/* Actions */}
                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => handleOpenConfigureIntegration(email)}
                        className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-emerald-600/20 transition-all"
                      >
                        <Key className="w-3.5 h-3.5" />
                        <span>{email.configured ? 'Edit Email Credentials' : 'Add Email Credentials'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTestIntegrationHandshake('email_transactional')}
                        disabled={isTesting || !email.configured}
                        className={`w-full py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          isDarkMode ? 'bg-slate-900 border-slate-800 hover:bg-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isTesting && <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-500" />}
                        <span>{email.configured ? 'Test Connection Handshake' : 'Add Keys to Test'}</span>
                      </button>

                      <div className="text-[10px] text-center text-slate-400">
                        Supports Resend API, Mailgun, SendGrid, AWS SES, or SMTP
                      </div>
                    </div>

                  </div>
                );
              })()}

              {/* CARD 3: FIREBASE FIRESTORE & AUTH */}
              {(() => {
                const firebaseInt = integrationsList.find(i => i.id === 'firebase_firestore') || {
                  id: 'firebase_firestore',
                  name: 'Firebase Firestore & Auth',
                  category: 'Persistent Database & Identity',
                  status: 'NOT_CONFIGURED',
                  configured: false,
                  lastVerifiedAt: null,
                  details: 'Authoritative cloud database with granular RBAC security rules.',
                  keys: {}
                };
                const isTesting = testingIntegrationId === 'firebase_firestore';

                return (
                  <div className={`p-6 rounded-3xl border flex flex-col justify-between space-y-5 transition-all lg:col-span-2 ${
                    isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md'
                  }`}>
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                            <Layers className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className={`text-base font-extrabold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                              Firebase Firestore &amp; Auth
                            </h3>
                            <div className="text-[11px] text-amber-500 font-semibold">
                              Persistent Database &amp; Identity
                            </div>
                          </div>
                        </div>

                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          firebaseInt.configured
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-600 dark:text-amber-500 border border-amber-500/20'
                        }`}>
                          {firebaseInt.configured ? 'CONNECTED' : 'NOT CONFIGURED'}
                        </span>
                      </div>

                      <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                        Provides real-time university synchronization, Firestore database storage, and Firebase Auth identity backed by hardened <code className="font-mono text-[11px]">firestore.rules</code>.
                      </p>

                      <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-800/90' : 'bg-slate-50 border-slate-200/80'
                      }`}>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Configured Firebase Identifiers
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Project ID:</span>
                            <span className={firebaseInt.keys?.projectId ? 'text-amber-500 font-semibold truncate max-w-[220px]' : 'text-slate-400'}>
                              {firebaseInt.keys?.projectId || 'Not Configured'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Database ID:</span>
                            <span className={firebaseInt.keys?.databaseId ? 'text-emerald-500 font-semibold truncate max-w-[240px]' : 'text-slate-400'}>
                              {firebaseInt.keys?.databaseId || 'Not Configured'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Auth Domain:</span>
                            <span className={firebaseInt.keys?.authDomain ? (isDarkMode ? 'text-slate-300 truncate max-w-[220px]' : 'text-slate-700 truncate max-w-[220px]') : 'text-slate-400'}>
                              {firebaseInt.keys?.authDomain || 'Not Configured'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Web API Key:</span>
                            <span className={firebaseInt.keys?.apiKey ? 'text-emerald-500 font-semibold' : 'text-slate-400'}>
                              {firebaseInt.keys?.apiKey ? '••••••••••••' : 'Configured via JSON'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className={`text-[11px] flex items-center justify-between ${
                        isDarkMode ? 'text-slate-400' : 'text-slate-500'
                      }`}>
                        <span>Last Verified:</span>
                        <span className="font-mono text-[10px]">
                          {safeFormatDateTime(firebaseInt.lastVerifiedAt, 'Connected at boot')}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => handleOpenConfigureIntegration(firebaseInt)}
                        className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-amber-600/20 transition-all"
                      >
                        <Key className="w-3.5 h-3.5" />
                        <span>{firebaseInt.configured ? 'View / Update Firebase Config' : 'Configure Firebase Keys'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTestIntegrationHandshake('firebase_firestore')}
                        disabled={isTesting || !firebaseInt.configured}
                        className={`w-full py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          isDarkMode ? 'bg-slate-900 border-slate-800 hover:bg-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isTesting && <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-500" />}
                        <span>{firebaseInt.configured ? 'Test Firestore Connection' : 'Requires Config to Test'}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* CARD 4: META / INSTAGRAM GRAPH API */}
              {(() => {
                const metaInt = integrationsList.find(i => i.id === 'meta_instagram') || {
                  id: 'meta_instagram',
                  name: 'Meta / Instagram Graph API',
                  category: 'Social Publishing & Insights',
                  status: 'NOT_CONFIGURED',
                  configured: false,
                  lastVerifiedAt: null,
                  details: 'Official Meta OAuth 2.0 & Instagram Graph API integration for Business/Creator accounts, content publishing, comments, DMs, webhooks, and insights.',
                  keys: { appId: '', appSecret: '', webhookVerifyToken: '', graphApiVersion: 'v21.0' }
                };
                const isTesting = testingIntegrationId === 'meta_instagram';
                const origin = typeof window !== 'undefined' ? window.location.origin : 'https://campusconnect.app';

                return (
                  <div className={`p-6 rounded-3xl border flex flex-col justify-between space-y-5 transition-all lg:col-span-2 ${
                    isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md'
                  }`}>
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-amber-500/15 via-rose-500/15 to-purple-600/15 text-pink-500 flex items-center justify-center">
                            <Instagram className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className={`text-base font-extrabold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                              Meta / Instagram Graph API
                            </h3>
                            <div className="text-[11px] text-pink-500 font-semibold">
                              OAuth 2.0, Publishing, Comments, DMs &amp; Webhooks
                            </div>
                          </div>
                        </div>

                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          metaInt.configured
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-600 dark:text-amber-500 border border-amber-500/20'
                        }`}>
                          {metaInt.configured ? 'CONFIGURED' : 'NOT CONFIGURED'}
                        </span>
                      </div>

                      <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                        Optional Meta OAuth 2.0 &amp; Graph API integration for automated webhook sync. Instagram Business &amp; Creator accounts also connect and operate directly inside the dashboard without Meta App credentials.
                      </p>

                      <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-800/90' : 'bg-slate-50 border-slate-200/80'
                      }`}>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Configured Meta App &amp; Endpoint URLs
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Meta App ID:</span>
                            <span className={metaInt.keys?.appId ? 'text-blue-500 font-semibold' : 'text-slate-400 font-medium'}>
                              {metaInt.keys?.appId || 'Optional (Hosting OAuth)'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Meta App Secret:</span>
                            <span className={metaInt.keys?.appSecret ? 'text-emerald-500 font-semibold' : 'text-slate-400 font-medium'}>
                              {metaInt.keys?.appSecret ? '••••••••••••' : 'Optional (Hosting OAuth)'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Webhook Token:</span>
                            <span className={metaInt.keys?.webhookVerifyToken ? 'text-emerald-500 font-semibold' : 'text-slate-400 font-medium'}>
                              {metaInt.keys?.webhookVerifyToken ? '••••••••••••' : 'Optional (Hosting OAuth)'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Graph Version:</span>
                            <span className="text-blue-500 font-semibold">{metaInt.keys?.graphApiVersion || 'v21.0'}</span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5 font-mono text-[10px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>OAuth Redirect URI:</span>
                            <button
                              type="button"
                              onClick={() => {
                                const url = `${origin}/api/instagram/oauth/callback`;
                                navigator.clipboard.writeText(url);
                                addToast('Copied', 'OAuth Redirect URI copied to clipboard.', 'success');
                              }}
                              className="text-blue-500 hover:underline truncate max-w-[360px] cursor-pointer text-right"
                            >
                              {`${origin}/api/instagram/oauth/callback`}
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>Webhook Callback URL:</span>
                            <button
                              type="button"
                              onClick={() => {
                                const url = `${origin}/api/webhooks/meta`;
                                navigator.clipboard.writeText(url);
                                addToast('Copied', 'Meta Webhook URL copied to clipboard.', 'success');
                              }}
                              className="text-blue-500 hover:underline truncate max-w-[360px] cursor-pointer text-right"
                            >
                              {`${origin}/api/webhooks/meta`}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className={`text-[11px] flex items-center justify-between ${
                        isDarkMode ? 'text-slate-400' : 'text-slate-500'
                      }`}>
                        <span>Last Verified:</span>
                        <span className="font-mono text-[10px]">
                          {safeFormatDateTime(metaInt.lastVerifiedAt, 'Never tested')}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => handleOpenConfigureIntegration(metaInt)}
                        className="w-full py-2.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-pink-600/20 transition-all"
                      >
                        <Key className="w-3.5 h-3.5" />
                        <span>{metaInt.configured ? 'Edit Meta App Credentials' : 'Add Meta App Credentials'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTestIntegrationHandshake('meta_instagram')}
                        disabled={isTesting || !metaInt.configured}
                        className={`w-full py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          isDarkMode ? 'bg-slate-900 border-slate-800 hover:bg-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isTesting && <RefreshCw className="w-3.5 h-3.5 animate-spin text-pink-500" />}
                        <span>{metaInt.configured ? 'Verify Meta App Handshake' : 'Add Keys to Test'}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

            </div>

          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 6: SUBMISSION PHOTO REVIEW & PUBLISHING                         */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === 'SUBMISSIONS' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className={`text-2xl font-black tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  Student Photo Submissions Review
                </h2>
                <p className={`text-xs sm:text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  Inspect student verification photos with official watermarks, approve/reject, and record Instagram publications.
                </p>
              </div>

              <div className="flex items-center gap-2">
                {(['ALL', 'PENDING', 'APPROVED', 'PUBLISHED'] as const).map(f => (
                  <button
                    key={f}
                    onClick={() => setSubmissionFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      submissionFilter === f
                        ? 'bg-blue-600 text-white font-bold shadow-2xs'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-white bg-[#131B2E]'
                          : 'text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {(filteredSubmissions || []).map(sub => (
                <div key={sub.id} className={`p-5 rounded-2xl border space-y-4 flex flex-col justify-between ${
                  isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-md'
                }`}>
                  <div className="space-y-3">
                    <div className="relative aspect-square rounded-xl overflow-hidden bg-black/40 border border-slate-700">
                      <img src={sub.watermarkedImagePath || sub.originalImagePath || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=600&q=80'} alt="Submission" className="w-full h-full object-cover" />
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-black/70 text-white backdrop-blur-xs">
                        {sub.universityInstagramHandle || '@campus'}
                      </span>
                    </div>

                    <div>
                      <div className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{sub.studentDisplayName}</div>
                      <div className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{sub.universityName}</div>
                      <div className={`text-xs italic mt-2 line-clamp-3 ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>"{sub.caption}"</div>
                    </div>
                  </div>

                  {/* Review Actions */}
                  <div className={`pt-3 border-t space-y-2.5 text-xs ${isDarkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                    {(() => {
                      const stripeConfigured = Boolean(integrationsList.find(i => i.id === 'payment_stripe')?.configured);
                      const isPaymentSatisfied = sub.paymentStatus === 'PAYMENT_CONFIRMED' || !stripeConfigured;
                      return (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-400 uppercase">Payment ($6.00 Stripe)</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              sub.paymentStatus === 'PAYMENT_CONFIRMED'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                                : !stripeConfigured
                                  ? 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border border-slate-500/20'
                                  : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                            }`}>
                              {sub.paymentStatus === 'PAYMENT_CONFIRMED'
                                ? '✓ Paid ($6.00 Stripe)'
                                : !stripeConfigured
                                  ? 'Deferred (Hosting Launch)'
                                  : '⚠ Payment Required'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-400 uppercase">Moderation</span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">{sub.moderationStatus}</span>
                          </div>

                          {/* Require payment before admin approval only when Stripe keys are configured */}
                          {!isPaymentSatisfied ? (
                            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs text-center font-medium">
                              Student must complete $6.00 Stripe payment before submission can be approved or published to Instagram.
                            </div>
                          ) : (
                            <>
                              {sub.moderationStatus === 'PENDING' && (
                                <div className="flex items-center gap-2 pt-1">
                                  <button
                                    onClick={() => handleAdminReview(sub.id, 'APPROVE')}
                                    className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer transition-colors text-center"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    onClick={() => handleAdminReview(sub.id, 'REJECT', 'Image quality does not meet resolution standards.')}
                                    className="flex-1 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-500 dark:text-rose-400 font-bold border border-rose-600/30 cursor-pointer transition-colors text-center"
                                  >
                                    Reject
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </>
                      );
                    })()}

                    {sub.moderationStatus === 'APPROVED' && sub.publishingStatus !== 'PUBLISHED' && (
                      <div className="space-y-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPublishModalSub(sub);
                            setCustomPublishUrl('');
                          }}
                          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-rose-500 hover:from-purple-500 hover:to-rose-400 text-white font-bold text-xs shadow-md shadow-pink-600/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
                        >
                          <Instagram className="w-3.5 h-3.5" />
                          <span>Publish to {sub.universityInstagramHandle}</span>
                        </button>
                        <div className="text-[10px] text-center text-slate-400">
                          Authorized admin posting for {sub.universityName}
                        </div>
                      </div>
                    )}

                    {sub.publishingStatus === 'PUBLISHED' && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold px-1">
                          <span className="flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Live on {sub.universityInstagramHandle}</span>
                          </span>
                        </div>
                        {safeExternalHref(sub.instagramPostUrl) && (
                          <a
                            href={safeExternalHref(sub.instagramPostUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`block text-center py-2 rounded-xl text-xs font-bold text-blue-500 hover:underline border transition-colors ${
                              isDarkMode ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            View Official Instagram Post ↗
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {filteredSubmissions.length === 0 && (
                <div className={`col-span-full p-12 text-center rounded-2xl border ${
                  isDarkMode ? 'bg-[#131B2E] border-slate-800 text-slate-400' : 'bg-white border-slate-200 text-slate-500'
                }`}>
                  <div className="max-w-md mx-auto space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-blue-500/10 text-blue-500 flex items-center justify-center mx-auto mb-3">
                      <Instagram className="w-6 h-6" />
                    </div>
                    <div className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                      No student submissions received yet
                    </div>
                    <p className="text-xs leading-relaxed">
                      Submissions from students via your university Instagram bio links (/ig/:slug) will appear here in real time for review and direct publishing.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 7: AUDIT LOGS & SETTINGS                                        */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === 'AUDIT_LOGS' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className={`text-2xl font-black tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  Audit Trail & Security Monitoring
                </h2>
                <p className={`text-xs sm:text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  Tamper-evident HMAC hash-chained audit logs and real-time security anomaly alerts.
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                {auditVerification && (
                  <span className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                    auditVerification.valid
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-500'
                  }`}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {auditVerification.valid
                        ? `Chain Intact (${auditVerification.checkedCount})`
                        : `Integrity Broken`}
                    </span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleVerifyAuditChain}
                  disabled={verifyingAuditChain}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${verifyingAuditChain ? 'animate-spin' : ''}`} />
                  <span>Verify Chain Integrity</span>
                </button>
              </div>
            </div>

            {/* Security Events & Suspicious Activity Monitor */}
            <div className={`rounded-2xl border overflow-hidden shadow-xs ${
              isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200'
            }`}>
              <div className={`px-4 py-3 border-b flex items-center justify-between ${
                isDarkMode ? 'border-slate-800 bg-[#0A0E1A]' : 'border-slate-200 bg-slate-50'
              }`}>
                <div className="flex items-center gap-2 text-xs font-extrabold">
                  <AlertCircle className="w-4 h-4 text-amber-500" />
                  <span>Security Alerts & Intrusion Events ({securityEvents.length})</span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[640px]">
                  <thead className={`border-b font-semibold ${
                    isDarkMode ? 'bg-[#0A0E1A] text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-500 border-slate-200 uppercase text-[11px]'
                  }`}>
                    <tr>
                      <th className="px-4 py-2.5">Timestamp</th>
                      <th className="px-4 py-2.5">Severity</th>
                      <th className="px-4 py-2.5">Event Type</th>
                      <th className="px-4 py-2.5">Actor</th>
                      <th className="px-4 py-2.5">IP</th>
                      <th className="px-4 py-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${
                    isDarkMode ? 'divide-slate-800 text-slate-300' : 'divide-slate-100 text-slate-700 bg-white'
                  }`}>
                    {securityEvents.slice(0, 25).map(ev => (
                      <tr key={ev.id} className={isDarkMode ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-400">{safeFormatDateTime(ev.createdAt)}</td>
                        <td className="px-4 py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            ev.severity === 'CRITICAL' || ev.severity === 'HIGH'
                              ? 'bg-rose-500/10 text-rose-500 border-rose-500/30'
                              : ev.severity === 'MEDIUM'
                                ? 'bg-amber-500/10 text-amber-600 border-amber-500/30'
                                : 'bg-blue-500/10 text-blue-500 border-blue-500/30'
                          }`}>
                            {ev.severity}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold">{ev.eventType}</td>
                        <td className="px-4 py-2.5">{ev.actorEmail || 'anonymous'}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">{ev.ipAddress || '—'}</td>
                        <td className="px-4 py-2.5">{ev.details}</td>
                      </tr>
                    ))}
                    {securityEvents.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-6 py-8 text-center text-slate-400 text-xs">
                          No security alerts detected.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className={`rounded-2xl border overflow-hidden shadow-xs ${
              isDarkMode ? 'bg-[#131B2E] border-slate-800' : 'bg-white border-slate-200'
            }`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[640px]">
                  <thead className={`border-b font-semibold ${
                    isDarkMode ? 'bg-[#0A0E1A] text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-500 border-slate-200 uppercase text-[11px]'
                  }`}>
                    <tr>
                      <th className="px-4 py-3">Timestamp</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Actor Email</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Target</th>
                      <th className="px-4 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${
                    isDarkMode ? 'divide-slate-800 text-slate-300' : 'divide-slate-100 text-slate-700 bg-white'
                  }`}>
                    {(auditLogs || []).map(log => (
                      <tr key={log.id} className={`transition-colors ${isDarkMode ? 'hover:bg-slate-800/40' : 'hover:bg-blue-50/40'}`}>
                        <td className={`px-4 py-3 whitespace-nowrap ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{safeFormatDateTime(log.timestamp)}</td>
                        <td className="px-4 py-3 font-mono font-bold text-blue-500">{log.action}</td>
                        <td className={`px-4 py-3 font-semibold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{log.actorEmail || 'system'}</td>
                        <td className="px-4 py-3">{log.actorRole}</td>
                        <td className={`px-4 py-3 font-mono text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{log.targetType}:{log.targetId}</td>
                        <td className={`px-4 py-3 ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>{log.details}</td>
                      </tr>
                    ))}
                    {(auditLogs || []).length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-6 py-12 text-center text-slate-400 text-xs">
                          No audit events recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* --------------------------------------------------------------------- */}
      {/* MODAL: CREATE / EDIT CAMPUS                                           */}
      {/* --------------------------------------------------------------------- */}
      {showCreateCampusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className={`border rounded-3xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 sm:p-8 space-y-6 shadow-2xl relative ${
            isDarkMode ? 'bg-[#131B2E] border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            
            <div className={`flex items-center justify-between pb-3 border-b ${
              isDarkMode ? 'border-slate-800' : 'border-slate-100'
            }`}>
              <div className="space-y-0.5">
                <h3 className={`text-lg font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  {editingCampus ? `Edit Campus: ${editingCampus.name}` : 'Create New Campus Website'}
                </h3>
                <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  Instance will be immediately published to the public routing system.
                </p>
              </div>
              <button
                onClick={() => setShowCreateCampusModal(false)}
                className={`p-1.5 rounded-lg transition-colors ${
                  isDarkMode ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {campusError && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{campusError}</span>
              </div>
            )}

            <form onSubmit={handleCampusSubmit} className="space-y-4 text-xs">
              
              <div>
                <label className={`block font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  Campus / University Name *
                </label>
                <input
                  type="text"
                  required
                  value={newCampusName}
                  onChange={(e) => handleCampusNameChange(e.target.value)}
                  placeholder="e.g. Lindsey Wilson College Class of 2031"
                  className={`w-full rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-blue-500 border ${
                    isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                  }`}
                />
              </div>

              <div>
                <label className={`block font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  Unique Slug (Canonical URL Path) *
                </label>
                <input
                  type="text"
                  required
                  value={newCampusSlug}
                  onChange={(e) => setNewCampusSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, ''))}
                  placeholder="lindseywilsoncollege2031class"
                  className={`w-full rounded-xl px-3.5 py-2.5 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                    isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                  }`}
                />
                <div className="text-[11px] text-blue-500 mt-1 flex items-center gap-1 font-mono">
                  <span>Canonical Route:</span>
                  <strong>/ig/{newCampusSlug || ':slug'}</strong>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    Official Instagram Handle *
                  </label>
                  <input
                    type="text"
                    required
                    value={newCampusHandle}
                    onChange={(e) => setNewCampusHandle(e.target.value)}
                    placeholder="@miamiuniversity2031class"
                    className={`w-full rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-blue-500 border ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                    }`}
                  />
                </div>

                <div>
                  <label className={`block font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    Campus Location *
                  </label>
                  <input
                    type="text"
                    required
                    value={newCampusLocation}
                    onChange={(e) => setNewCampusLocation(e.target.value)}
                    placeholder="Oxford, Ohio, USA"
                    className={`w-full rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-blue-500 border ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    Verified Instagram Profile URL
                  </label>
                  <input
                    type="url"
                    value={newCampusInstagramUrl}
                    onChange={(e) => setNewCampusInstagramUrl(e.target.value)}
                    placeholder="https://instagram.com/miamiuniversity2031class"
                    className={`w-full rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-blue-500 border ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                    }`}
                  />
                </div>

                <div>
                  <label className={`block font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    Official University Website
                  </label>
                  <input
                    type="url"
                    value={newCampusOfficialWebsite}
                    onChange={(e) => setNewCampusOfficialWebsite(e.target.value)}
                    placeholder="https://www.miamioh.edu"
                    className={`w-full rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-blue-500 border ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className={`block font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  Description & Welcome Message
                </label>
                <textarea
                  rows={3}
                  value={newCampusDesc}
                  onChange={(e) => setNewCampusDesc(e.target.value)}
                  placeholder="Official student community portal for incoming freshmen and student organizations."
                  className={`w-full rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-blue-500 resize-none border ${
                    isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    Logo Image URL
                  </label>
                  <input
                    type="url"
                    value={newCampusLogo}
                    onChange={(e) => setNewCampusLogo(e.target.value)}
                    placeholder="https://images.unsplash.com/..."
                    className={`w-full rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-blue-500 border ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                    }`}
                  />
                </div>

                <div>
                  <label className={`block font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    Cover Banner Image URL
                  </label>
                  <input
                    type="url"
                    value={newCampusCover}
                    onChange={(e) => setNewCampusCover(e.target.value)}
                    placeholder="https://images.unsplash.com/..."
                    className={`w-full rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-blue-500 border ${
                      isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                    }`}
                  />
                </div>
              </div>

              {/* University Brand Theme & Colors */}
              <div className={`p-3.5 rounded-2xl border space-y-3 ${
                isDarkMode ? 'bg-[#0A0E1A] border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex items-center justify-between">
                  <div className={`font-bold text-xs ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                    University Brand Colors & Class Year
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Distinct collegiate themes
                  </span>
                </div>

                {/* Preset Palettes */}
                <div className="space-y-1.5">
                  <span className={`text-[11px] block font-medium ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                    Quick Palette Presets:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { name: 'Thomas More', p: '#004B87', a: '#0284C7' },
                      { name: 'Spalding', p: '#00205B', a: '#D97706' },
                      { name: 'Campbellsville', p: '#7A1C29', a: '#BE123C' },
                      { name: 'Georgetown', p: '#EA580C', a: '#C2410C' },
                      { name: 'Centre', p: '#B45309', a: '#D97706' },
                      { name: 'Bellarmine', p: '#991B1B', a: '#DC2626' },
                      { name: 'Murray State', p: '#1E3A8A', a: '#EAB308' },
                      { name: 'Lindsey Wilson', p: '#0284C7', a: '#0369A1' }
                    ].map(preset => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => {
                          setNewCampusPrimaryColor(preset.p);
                          setNewCampusAccentColor(preset.a);
                        }}
                        className="px-2 py-1 rounded-lg border text-[10px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-blue-500"
                      >
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: preset.p }} />
                        <span>{preset.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <div>
                    <label className={`block text-[11px] font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Primary Color
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={newCampusPrimaryColor}
                        onChange={(e) => setNewCampusPrimaryColor(e.target.value)}
                        className="w-7 h-7 rounded border border-slate-300 cursor-pointer p-0 shrink-0"
                      />
                      <input
                        type="text"
                        value={newCampusPrimaryColor}
                        onChange={(e) => setNewCampusPrimaryColor(e.target.value)}
                        className={`w-full rounded-lg px-2 py-1 text-xs font-mono border ${
                          isDarkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-800'
                        }`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={`block text-[11px] font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Accent Color
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={newCampusAccentColor}
                        onChange={(e) => setNewCampusAccentColor(e.target.value)}
                        className="w-7 h-7 rounded border border-slate-300 cursor-pointer p-0 shrink-0"
                      />
                      <input
                        type="text"
                        value={newCampusAccentColor}
                        onChange={(e) => setNewCampusAccentColor(e.target.value)}
                        className={`w-full rounded-lg px-2 py-1 text-xs font-mono border ${
                          isDarkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-800'
                        }`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={`block text-[11px] font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Class Year
                    </label>
                    <input
                      type="text"
                      value={newCampusClassYear}
                      onChange={(e) => setNewCampusClassYear(e.target.value)}
                      placeholder="2031"
                      className={`w-full rounded-lg px-2.5 py-1 text-xs font-mono border ${
                        isDarkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-800'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className={`block text-[11px] font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    Tagline (Shown in Hero Subtitle)
                  </label>
                  <input
                    type="text"
                    value={newCampusTagline}
                    onChange={(e) => setNewCampusTagline(e.target.value)}
                    placeholder="e.g. Thomas More University forever."
                    className={`w-full rounded-lg px-2.5 py-1 text-xs border ${
                      isDarkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  />
                </div>
              </div>

              <div className={`pt-2 flex items-center justify-between p-3 rounded-xl border ${
                isDarkMode ? 'bg-[#0A0E1A] border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <div>
                  <div className={`font-semibold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Active Public Status</div>
                  <div className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>When active, visitors can view and submit to this campus.</div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newCampusEnabled}
                    onChange={(e) => setNewCampusEnabled(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-400 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                </label>
              </div>

              <div className={`pt-3 border-t flex items-center justify-end gap-3 ${
                isDarkMode ? 'border-slate-800' : 'border-slate-100'
              }`}>
                <button
                  type="button"
                  onClick={() => setShowCreateCampusModal(false)}
                  className={`px-4 py-2.5 rounded-xl cursor-pointer ${
                    isDarkMode ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={campusSaving}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer disabled:opacity-50 flex items-center gap-2 shadow-md"
                >
                  {campusSaving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingCampus ? 'Save Campus Changes' : 'Create & Publish Campus'}</span>
                </button>
              </div>

            </form>

          </div>
        </div>
      )}

      {/* MODAL: CAMPUS DELETION CONFIRMATION (Reliable on mobile Chrome & iframe) */}
      {campusPendingDelete && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className={`w-full max-w-md rounded-3xl p-6 sm:p-7 border shadow-2xl space-y-5 animate-in zoom-in-95 ${
            isDarkMode ? 'bg-[#0F1626] border-slate-700/80 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center shrink-0 border border-rose-500/20">
                <Trash2 className="w-6 h-6 text-rose-600" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold tracking-tight">Delete Campus Website?</h3>
                <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  Are you sure you want to delete <strong>{campusPendingDelete.name}</strong>?
                </p>
              </div>
            </div>

            <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
              isDarkMode ? 'bg-[#0A0E1A] border-slate-800 text-slate-300' : 'bg-rose-50/60 border-rose-100 text-slate-700'
            }`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-400">Canonical Bio Route:</span>
                <span className="font-mono font-bold text-rose-600 truncate">/ig/{campusPendingDelete.slug}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-400">Instagram Handle:</span>
                <span className="font-mono text-slate-700 dark:text-slate-300 truncate">{campusPendingDelete.instagramHandle}</span>
              </div>
              <p className="text-[11px] text-rose-500/90 leading-normal pt-1 border-t border-rose-200/50 dark:border-slate-800">
                This action immediately deletes the campus website and canonical link. This cannot be undone.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={isDeletingCampus}
                onClick={() => setCampusPendingDelete(null)}
                className={`px-4 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                  isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={isDeletingCampus}
                onClick={handleConfirmDeleteCampus}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-50 transition-colors"
              >
                {isDeletingCampus ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting Campus...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Yes, Delete Campus</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: CONFIGURE API KEYS & PRODUCTION INTEGRATION CREDENTIALS */}
      {editingIntegration && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in">
          <div className={`w-full max-w-xl rounded-3xl border shadow-2xl p-6 sm:p-8 space-y-6 max-h-[90vh] overflow-y-auto ${
            isDarkMode ? 'bg-[#101726] border-slate-700/80 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Key className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold tracking-tight">Configure API Credentials</h3>
                  <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    {editingIntegration.name} ({editingIntegration.category})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingIntegration(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveIntegrationKeys} className="space-y-4">
              <div className={`p-3 rounded-2xl border text-xs ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}>
                <div className="font-semibold text-blue-500 mb-0.5">Integration Security Note:</div>
                Credentials entered here are securely stored in the application database and used for production API operations and server-side verification.
              </div>

              {/* Dynamic Inputs based on Integration ID */}
              {editingIntegration.id === 'payment_stripe' && (
                <div className="space-y-3">
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Stripe Publishable Key
                    </label>
                    <input
                      type="text"
                      value={integrationKeysForm['publishableKey'] || ''}
                      onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, publishableKey: e.target.value })}
                      placeholder="pk_live_51P... or pk_test_51P..."
                      className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Stripe Secret Key
                    </label>
                    <input
                      type="password"
                      value={integrationKeysForm['secretKey'] || ''}
                      onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, secretKey: e.target.value })}
                      placeholder="sk_live_51P... or sk_test_51P..."
                      className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Stripe Webhook Signing Secret
                    </label>
                    <input
                      type="password"
                      value={integrationKeysForm['webhookSecret'] || ''}
                      onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, webhookSecret: e.target.value })}
                      placeholder="whsec_..."
                      className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>
                </div>
              )}

              {editingIntegration.id === 'email_transactional' && (
                <div className="space-y-4">
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Email Delivery Engine
                    </label>
                    <select
                      value={integrationKeysForm['provider'] || (integrationKeysForm['smtpHost'] && !integrationKeysForm['apiKey'] ? 'SMTP' : 'RESEND')}
                      onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, provider: e.target.value })}
                      className={`w-full rounded-xl px-3.5 py-2 text-xs font-medium focus:outline-none focus:border-blue-500 border ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                      }`}
                    >
                      <option value="RESEND">Resend Modern Email API (Recommended)</option>
                      <option value="SMTP">Custom SMTP Relay (Mailgun, SendGrid, SES, Postmark)</option>
                    </select>
                  </div>

                  {(integrationKeysForm['provider'] === 'RESEND' || (!integrationKeysForm['provider'] && Boolean(integrationKeysForm['apiKey'] || !integrationKeysForm['smtpHost']))) ? (
                    <div className="space-y-3 p-3.5 rounded-2xl bg-emerald-500/5 border border-emerald-500/20">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className={`block text-xs font-bold text-emerald-600 dark:text-emerald-400`}>
                            Resend API Key
                          </label>
                          <span className="text-[10px] text-slate-400 font-mono">Starts with re_</span>
                        </div>
                        <input
                          type="password"
                          value={integrationKeysForm['apiKey'] || integrationKeysForm['resendApiKey'] || ''}
                          onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, apiKey: e.target.value, resendApiKey: e.target.value })}
                          placeholder="re_••••••••••••••••••••••••"
                          className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-emerald-500 border ${
                            isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-white border-slate-200 text-slate-900 placeholder-slate-400'
                          }`}
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className={`block text-xs font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                            Webhook Signing Secret (Optional)
                          </label>
                          <span className="text-[10px] text-slate-400 font-mono">whsec_...</span>
                        </div>
                        <input
                          type="password"
                          value={integrationKeysForm['webhookSecret'] || integrationKeysForm['resendWebhookSecret'] || ''}
                          onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, webhookSecret: e.target.value, resendWebhookSecret: e.target.value })}
                          placeholder="whsec_••••••••••••••••••••"
                          className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-emerald-500 border ${
                            isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-white border-slate-200 text-slate-900 placeholder-slate-400'
                          }`}
                        />
                      </div>

                      <div className="p-2.5 rounded-xl bg-slate-900/50 border border-slate-800 text-[11px] space-y-1">
                        <div className="text-slate-300 font-semibold flex items-center justify-between">
                          <span>Inbound Webhook Endpoint:</span>
                          <span className="text-emerald-400 font-mono text-[10px]">Active</span>
                        </div>
                        <div className="font-mono text-[10px] text-emerald-400 bg-slate-950 px-2 py-1 rounded select-all break-all">
                          {typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/resend` : 'https://campusconnect.app/api/webhooks/resend'}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Listens for email.delivered, email.bounced, email.opened, and email.clicked events.
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                            SMTP Host Relay
                          </label>
                          <input
                            type="text"
                            value={integrationKeysForm['smtpHost'] || ''}
                            onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, smtpHost: e.target.value })}
                            placeholder="smtp.mailgun.org"
                            className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                              isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                            }`}
                          />
                        </div>
                        <div>
                          <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                            SMTP Port
                          </label>
                          <input
                            type="text"
                            value={integrationKeysForm['smtpPort'] || ''}
                            onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, smtpPort: e.target.value })}
                            placeholder="587"
                            className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                              isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                            }`}
                          />
                        </div>
                      </div>
                      <div>
                        <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                          SMTP Username / Email
                        </label>
                        <input
                          type="text"
                          value={integrationKeysForm['smtpUser'] || ''}
                          onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, smtpUser: e.target.value })}
                          placeholder="postmaster@campusconnect.app"
                          className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                            isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                          }`}
                        />
                      </div>
                      <div>
                        <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                          SMTP Password / Secret Key
                        </label>
                        <input
                          type="password"
                          value={integrationKeysForm['smtpPassword'] || ''}
                          onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, smtpPassword: e.target.value })}
                          placeholder="••••••••••••"
                          className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                            isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                          }`}
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                        Sender Email
                      </label>
                      <input
                        type="email"
                        value={integrationKeysForm['senderEmail'] || ''}
                        onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, senderEmail: e.target.value })}
                        placeholder="notifications@campusconnect.app"
                        className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                          isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                        }`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                        Sender Display Name
                      </label>
                      <input
                        type="text"
                        value={integrationKeysForm['senderName'] || ''}
                        onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, senderName: e.target.value })}
                        placeholder="CampusConnect Global"
                        className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                          isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {(editingIntegration.id === 'cloud_firestore' || editingIntegration.id === 'firebase_firestore') && (
                <div className="space-y-3">
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Firebase Project ID
                    </label>
                    <input
                      type="text"
                      value={integrationKeysForm['projectId'] || ''}
                      onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, projectId: e.target.value })}
                      placeholder="gen-lang-client-0414859306"
                      className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Firestore Database ID
                    </label>
                    <input
                      type="text"
                      value={integrationKeysForm['databaseId'] || ''}
                      onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, databaseId: e.target.value })}
                      placeholder="ai-studio-..."
                      className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                        Auth Domain
                      </label>
                      <input
                        type="text"
                        value={integrationKeysForm['authDomain'] || ''}
                        onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, authDomain: e.target.value })}
                        placeholder="project.firebaseapp.com"
                        className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                          isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                        }`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                        Storage Bucket
                      </label>
                      <input
                        type="text"
                        value={integrationKeysForm['storageBucket'] || ''}
                        onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, storageBucket: e.target.value })}
                        placeholder="project.firebasestorage.app"
                        className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                          isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                        }`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Web API Key
                    </label>
                    <input
                      type="text"
                      value={integrationKeysForm['apiKey'] || ''}
                      onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, apiKey: e.target.value })}
                      placeholder="AIza..."
                      className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>
                </div>
              )}

              {editingIntegration.id === 'meta_instagram' && (
                <div className="space-y-3">
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Meta App ID (META_APP_ID)
                    </label>
                    <input
                      type="text"
                      value={integrationKeysForm['appId'] || ''}
                      onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, appId: e.target.value })}
                      placeholder="123456789012345"
                      className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Meta App Secret (META_APP_SECRET)
                    </label>
                    <input
                      type="password"
                      value={integrationKeysForm['appSecret'] || ''}
                      onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, appSecret: e.target.value })}
                      placeholder="32-char Meta App Secret"
                      className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                        isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                        Webhook Verify Token (META_WEBHOOK_VERIFY_TOKEN)
                      </label>
                      <input
                        type="password"
                        value={integrationKeysForm['webhookVerifyToken'] || ''}
                        onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, webhookVerifyToken: e.target.value })}
                        placeholder="custom_webhook_verify_secret"
                        className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                          isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                        }`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                        Graph API Version
                      </label>
                      <input
                        type="text"
                        value={integrationKeysForm['graphApiVersion'] || 'v21.0'}
                        onChange={(e) => setIntegrationKeysForm({ ...integrationKeysForm, graphApiVersion: e.target.value })}
                        placeholder="v21.0"
                        className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                          isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className={`pt-3 border-t flex items-center justify-between gap-3 ${
                isDarkMode ? 'border-slate-800' : 'border-slate-100'
              }`}>
                {editingIntegration.configured && (
                  confirmClearIntegrationId === editingIntegration.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleClearIntegrationKeys(editingIntegration.id)}
                        disabled={savingIntegration}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        Confirm Clear Keys
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearIntegrationId(null)}
                        className="px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleClearIntegrationKeys(editingIntegration.id)}
                      disabled={savingIntegration}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 border border-rose-500/20 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      Clear Credentials
                    </button>
                  )
                )}
                
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearIntegrationId(null);
                      setEditingIntegration(null);
                    }}
                    className={`px-4 py-2.5 rounded-xl cursor-pointer text-xs font-semibold ${
                      isDarkMode ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingIntegration}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50 flex items-center gap-2 shadow-md shadow-blue-600/20"
                  >
                    {savingIntegration && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save API Credentials</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: PUBLISH TO UNIVERSITY INSTAGRAM MODAL */}
      {publishModalSub && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in">
          <div className={`w-full max-w-lg rounded-3xl border shadow-2xl p-6 sm:p-8 space-y-6 max-h-[90vh] overflow-y-auto ${
            isDarkMode ? 'bg-[#101726] border-slate-700/80 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-600 text-white flex items-center justify-center">
                  <Instagram className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold tracking-tight">Publish to University Instagram</h3>
                  <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    Post student profile to official campus account
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPublishModalSub(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target University Banner */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-blue-600/10 to-purple-600/10 border border-blue-500/20 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-blue-500 dark:text-blue-400">{publishModalSub.universityName}</span>
                <span className="px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-500 border border-pink-500/30 text-[10px] font-mono">
                  {publishModalSub.universityInstagramHandle}
                </span>
              </div>
              <p className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                Leave the URL field blank if {publishModalSub.universityInstagramHandle} is connected in your dashboard workspace or via Meta OAuth; otherwise paste the live Instagram post URL.
              </p>
            </div>

            {/* Post Photo & Caption Preview */}
            <div className="space-y-3">
              <div className="flex gap-3">
                <div className="w-24 h-24 rounded-xl overflow-hidden bg-black shrink-0 border border-slate-700 relative">
                  <img 
                    src={publishModalSub.watermarkedImagePath} 
                    alt="Submission Preview" 
                    className="w-full h-full object-cover" 
                  />
                  <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-bold text-white">
                    Watermarked
                  </span>
                </div>
                <div className="space-y-1 text-xs">
                  <div className="font-bold">{publishModalSub.studentDisplayName}</div>
                  <div className="text-slate-500 text-[11px]">{publishModalSub.studentEmail}</div>
                  <div className="italic text-slate-400 line-clamp-2 text-[11px] mt-1">"{publishModalSub.caption}"</div>
                </div>
              </div>

              {/* Generated Instagram Caption */}
              <div>
                <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  Instagram Caption & Tags
                </label>
                <div className={`p-3 rounded-xl border text-xs font-mono leading-relaxed select-all ${
                  isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}>
                  ✨ Meet {publishModalSub.studentDisplayName} joining {publishModalSub.universityName}!
                  <br /><br />
                  "{publishModalSub.caption}"
                  <br /><br />
                  <span className="text-blue-500">
                    #{(publishModalSub.universityName || 'University').replace(/[^a-zA-Z0-9]/g, '')} #Freshers2028 #CampusConnect #ClassOf2028
                  </span>
                </div>
              </div>

              {/* Optional Custom Post URL */}
              <div>
                <label className={`block text-xs font-semibold mb-1 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  Instagram Post URL (optional when connected in workspace)
                </label>
                <input
                  type="url"
                  value={customPublishUrl}
                  onChange={(e) => setCustomPublishUrl(e.target.value)}
                  placeholder={`https://www.instagram.com/p/... (blank publishes via connected account)`}
                  className={`w-full rounded-xl px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-blue-500 border ${
                    isDarkMode ? 'bg-[#0A0E1A] border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                  }`}
                />
              </div>
            </div>

            {/* Actions */}
            <div className={`pt-3 border-t flex items-center justify-end gap-3 ${
              isDarkMode ? 'border-slate-800' : 'border-slate-100'
            }`}>
              <button
                type="button"
                onClick={() => setPublishModalSub(null)}
                className={`px-4 py-2.5 rounded-xl cursor-pointer text-xs font-semibold ${
                  isDarkMode ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={publishingInstagram}
                onClick={() => handlePublishToUniversityInstagram(publishModalSub)}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-rose-500 hover:from-purple-500 hover:to-rose-400 text-white font-bold text-xs cursor-pointer disabled:opacity-50 flex items-center gap-2 shadow-md shadow-pink-600/20"
              >
                {publishingInstagram ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Publishing to Instagram...</span>
                  </>
                ) : (
                  <>
                    <Instagram className="w-3.5 h-3.5" />
                    <span>Publish to {publishModalSub.universityInstagramHandle}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* University Email Manager Modal */}
      {selectedCampusForEmailModal && (
        <UniversityEmailManagerModal
          university={selectedCampusForEmailModal}
          centralSenderDomain={centralEmailConfig?.senderDomain}
          verifiedDomains={resendDomainStatus?.verifiedDomains}
          onClose={() => setSelectedCampusForEmailModal(null)}
          onSuccessToast={(title, message) => addToast(title, message, 'success')}
          isDarkMode={isDarkMode}
        />
      )}

      {/* Email Log Inspection Modal */}
      {selectedLogForInspectModal && (
        <EmailLogDetailModal
          log={selectedLogForInspectModal}
          onClose={() => setSelectedLogForInspectModal(null)}
          onRetry={async (logId) => {
            try {
              const res = await retryEmailLog(logId);
              if (res.resendStatus) {
                setResendDomainStatus(res.resendStatus);
              }
              if (res.log) {
                setSelectedLogForInspectModal(res.log);
              }
              addToast(
                res.success ? 'Retry Dispatched' : 'Retry Notice',
                res.message || (res.success ? 'Email re-dispatched successfully.' : 'Retry did not complete delivery.'),
                res.success ? 'success' : 'error'
              );
              loadAllAdminData();
            } catch (err: any) {
              addToast('Retry Failed', err.message || 'Could not retry email delivery.', 'error');
            }
          }}
          isDarkMode={isDarkMode}
        />
      )}

    </div>
  );
};
