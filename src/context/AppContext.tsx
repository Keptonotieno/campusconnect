import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import {
  User,
  University,
  FeaturedSubmission,
  PaymentRecord,
  AuditLogItem,
  NotificationItem,
  BusinessAccount,
  InstagramAccount,
  InstagramPost,
  Comment,
  Conversation,
  UserPreferences
} from '../types';
import { VERIFIED_UNIVERSITIES, findUniversityBySlug, findUniversityById } from '../data/universities';
import { processSubmissionPayment } from '../lib/payment';
import { checkAdminSession } from '../lib/adminApi';
import { collection, doc, getDoc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  type?: 'success' | 'error' | 'info';
}

interface AppContextType {
  // Navigation & University Context
  currentRoute: string;
  navigateTo: (route: string) => void;
  universities: University[];
  selectedUniversity: University | null;
  setSelectedUniversity: (uni: University | null) => void;
  entryUniversityContext: University | null;
  setEntryUniversityContext: (uni: University | null) => void;
  getUniversityBySlug: (slug: string) => University | undefined;
  getUniversityById: (id: string) => University | undefined;
  fetchCampusBySlug: (slug: string) => Promise<University | undefined>;
  refreshCampuses: () => Promise<void>;
  addOrUpdateCampus: (campus: University) => void;
  removeCampus: (idOrSlug: string) => void;

  // Authentication & Profile
  isAuthenticated: boolean;
  currentUser: User | null;
  isAdmin: boolean;
  login: (email: string, pass: string) => Promise<boolean>;
  register: (name: string, email: string, pass: string, universitySlug?: string) => Promise<boolean>;
  logout: () => void;
  updateUserProfile: (updates: Partial<User>) => void;
  completeOnboarding: (updates: Partial<User>) => void;

  // Featured Submissions
  submissions: FeaturedSubmission[];
  mySubmissions: FeaturedSubmission[];
  getSubmissionById: (id: string) => FeaturedSubmission | undefined;
  addSubmission: (submission: FeaturedSubmission) => void;
  createSubmission: (params: {
    universityId: string;
    originalImagePath: string;
    watermarkedImagePath: string;
    caption: string;
    publicationConsent: boolean;
    rightsConfirmed: boolean;
    termsAgreed: boolean;
  }) => Promise<FeaturedSubmission>;
  payForSubmission: (submissionId: string, provider?: 'STRIPE_CARD' | 'CARD', paymentIntentId?: string) => Promise<boolean>;
  reviewSubmission: (submissionId: string, decision: 'APPROVE' | 'REJECT', reason?: string, options?: { silent?: boolean }) => Promise<void>;
  publishToInstagram: (submissionId: string, instagramPostUrl: string, options?: { silent?: boolean }) => Promise<void>;

  // Payments
  payments: PaymentRecord[];

  // Audit Logs & Notifications
  auditLogs: AuditLogItem[];
  notifications: NotificationItem[];
  unreadNotificationsCount: number;
  markNotificationRead: (id: string) => void;

  // UI Utilities
  toasts: ToastMessage[];
  addToast: (title: string, description?: string, type?: ToastMessage['type']) => void;
  removeToast: (id: string) => void;
  isSupportWidgetOpen: boolean;
  setSupportWidgetOpen: (open: boolean) => void;
  isCommandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  isMobileSidebarOpen: boolean;
  setMobileSidebarOpen: (open: boolean) => void;

  // Workspace Instagram & Meta Graph Integration
  business: BusinessAccount;
  updateBusiness: (updates: Partial<BusinessAccount>) => void;
  accounts: InstagramAccount[];
  refreshAccounts: () => Promise<InstagramAccount[]>;
  metaOAuthConfig: {
    configured: boolean;
    callbackUrl: string;
    webhookUrl: string;
    requiredScopes: string[];
    graphApiVersion: string;
  } | null;
  comments: Comment[];
  syncComments: (accountId?: string) => Promise<void>;
  conversations: Conversation[];
  syncConversations: (accountId?: string) => Promise<void>;
  posts: InstagramPost[];
  refreshPosts: () => Promise<void>;
  uploadMediaFile: (dataUrl: string) => Promise<{ url: string; previewUrl: string; mediaKind: 'IMAGE' | 'VIDEO' }>;
  createPost: (payload: {
    accountId: string;
    mediaType: InstagramPost['mediaType'];
    mediaUrls: string[];
    caption: string;
    hashtags?: string;
    status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED';
    scheduledFor?: string;
    publishNow?: boolean;
  }) => Promise<InstagramPost>;
  updatePost: (id: string, payload: Partial<InstagramPost>) => Promise<InstagramPost>;
  deletePost: (id: string) => Promise<void>;
  publishPostNow: (id: string) => Promise<InstagramPost>;
  selectedConversationId: string | null;
  setSelectedConversationId: (id: string | null) => void;
  markConversationRead: (id: string) => Promise<void>;
  toggleImportantConversation: (id: string) => Promise<void>;
  archiveConversation: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  selectedAccount: InstagramAccount | null;
  selectedAccountId: string;
  setSelectedAccountId: (id: string) => void;
  isOAuthModalOpen: boolean;
  setOAuthModalOpen: (open: boolean) => void;
  disconnectAccount: (id: string) => Promise<void>;
  connectAccount: (data: Partial<InstagramAccount>) => void;
  connectManualAccount: (payload: {
    username: string;
    displayName?: string;
    accountType: 'BUSINESS' | 'CREATOR';
    profilePictureUrl?: string;
    universityId?: string;
    universityName?: string;
    followersCount?: number | null;
  }) => Promise<InstagramAccount>;
  reconnectAccount: (id: string) => Promise<void>;
  refreshAccount: (id: string) => Promise<void>;
  createManualComment: (payload: {
    accountId: string;
    fromUsername: string;
    text: string;
    postId?: string;
  }) => Promise<Comment>;
  replyToComment: (id: string, text: string) => Promise<void>;
  hideComment: (id: string) => Promise<void>;
  deleteComment: (id: string) => Promise<void>;
  createManualConversation: (payload: {
    accountId: string;
    customerUsername: string;
    customerDisplayName?: string;
    initialMessage?: string;
  }) => Promise<Conversation>;
  sendMessage: (convId: string, text: string, attachment?: { url: string; type?: 'image' | 'video' | 'file' }) => Promise<void>;
  preferences: UserPreferences | null;
  savePreferences: (prefs: Partial<UserPreferences>) => Promise<void>;
  deleteUserAccount: (currentPassword: string) => Promise<void>;
  clearCampusDraft: (slug: string) => void;
  clearAllStudentDrafts: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. URL & University Context
  const [currentRoute, setCurrentRoute] = useState<string>(() => {
    return window.location.pathname || '/';
  });

  const normalizeCampus = useCallback((u: any): University | null => {
    if (!u || typeof u !== 'object') return null;
    const rawSlug = typeof u.slug === 'string' ? u.slug.trim() : '';
    const rawId = typeof u.id === 'string' ? u.id.trim() : '';
    if (!rawSlug && !rawId) return null;
    const slug = rawSlug || rawId.replace(/^uni_/, '');
    const id = rawId || `uni_${slug.replace(/[^a-z0-9]/gi, '').toLowerCase()}`;
    const name = (typeof u.name === 'string' && u.name.trim()) ? u.name.trim() : slug;
    const primaryColor = (typeof u.primaryColor === 'string' && u.primaryColor.trim()) ? u.primaryColor.trim() : '#004B87';
    const accentColor = (typeof u.accentColor === 'string' && u.accentColor.trim()) ? u.accentColor.trim() : '#0284C7';
    return {
      ...u,
      id,
      slug,
      name,
      logoUrl: u.logoUrl || '',
      description: u.description || '',
      location: u.location || '',
      officialWebsiteUrl: u.officialWebsiteUrl || '',
      instagramProfileUrl: u.instagramProfileUrl || '',
      instagramHandle: u.instagramHandle || `@${slug.replace(/[^a-z0-9_]/gi, '_')}`,
      communityEnabled: u.communityEnabled !== false,
      primaryColor,
      accentColor,
      secondaryColor: u.secondaryColor || accentColor,
      createdAt: u.createdAt || new Date().toISOString(),
      updatedAt: u.updatedAt || new Date().toISOString()
    };
  }, []);

  const [universities, setUniversities] = useState<University[]>(() => {
    const map = new Map<string, University>();
    // Always start with VERIFIED_UNIVERSITIES as ground truth base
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
            if (u && (u.slug || u.id)) {
              const key = String(u.slug || u.id).toLowerCase();
              const merged = { ...(map.get(key) || {}), ...u };
              if (merged.slug || merged.id) {
                map.set(key, {
                  ...merged,
                  id: merged.id || key,
                  slug: merged.slug || key,
                  name: merged.name || merged.slug || key,
                  primaryColor: merged.primaryColor || '#004B87',
                  accentColor: merged.accentColor || '#0284C7',
                  communityEnabled: merged.communityEnabled !== false
                });
              }
            }
          });
        }
      }
    } catch {
      // ignore
    }
    const initialList = Array.from(map.values());
    try {
      localStorage.setItem('campusconnect_campuses', JSON.stringify(initialList));
    } catch {}
    return initialList;
  });

  const [_selectedUniversity, _setSelectedUniversity] = useState<University | null>(null);
  const [_entryUniversityContext, _setEntryUniversityContext] = useState<University | null>(null);

  const setSelectedUniversity = useCallback((uni: University | null) => {
    const clean = uni ? normalizeCampus(uni) : null;
    _setSelectedUniversity(clean);
    try {
      if (clean?.slug) {
        localStorage.setItem('campusconnect_selected_uni', clean.slug);
      } else {
        localStorage.removeItem('campusconnect_selected_uni');
      }
    } catch {}
  }, [normalizeCampus]);

  const setEntryUniversityContext = useCallback((uni: University | null) => {
    const clean = uni ? normalizeCampus(uni) : null;
    _setEntryUniversityContext(clean);
    try {
      if (clean?.slug) {
        localStorage.setItem('campusconnect_entry_uni', clean.slug);
      } else {
        localStorage.removeItem('campusconnect_entry_uni');
      }
    } catch {}
  }, [normalizeCampus]);

  const selectedUniversity = _selectedUniversity;
  const entryUniversityContext = _entryUniversityContext;

  // Helper to merge campuses preserving core verified universities
  const mergeCampuses = useCallback((base: University[], incoming: University[]): University[] => {
    const map = new Map<string, University>();
    // 1. Core ground truth verified universities
    VERIFIED_UNIVERSITIES.forEach(u => {
      if (u && (u.slug || u.id)) {
        map.set((u.slug || u.id).toLowerCase(), u);
      }
    });
    // 2. Previous state
    (base || []).forEach(u => {
      const normalized = normalizeCampus(u);
      if (!normalized) return;
      const key = (normalized.slug || normalized.id).toLowerCase();
      map.set(key, { ...(map.get(key) || {}), ...normalized });
    });
    // 3. Incoming
    (incoming || []).forEach(u => {
      const normalized = normalizeCampus(u);
      if (!normalized) return;
      const key = (normalized.slug || normalized.id).toLowerCase();
      map.set(key, { ...(map.get(key) || {}), ...normalized });
    });
    return Array.from(map.values());
  }, [normalizeCampus]);

  // Synchronize campuses with server database safely
  const refreshCampuses = useCallback(async () => {
    try {
      const res = await fetch('/api/campuses', { headers: { 'Cache-Control': 'no-cache' } });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.campuses) && data.campuses.length > 0) {
          const merged = mergeCampuses([], data.campuses);
          setUniversities(merged);
          try {
            localStorage.setItem('campusconnect_campuses', JSON.stringify(merged));
          } catch {}
        }
      }
    } catch (err) {
      console.warn('Could not fetch server campuses, using cache:', err);
    }
  }, [mergeCampuses]);

  useEffect(() => {
    refreshCampuses();

    // Synchronize dynamic campuses with Firestore
    const unsub = onSnapshot(
      query(collection(db, 'universities'), where('communityEnabled', '==', true), limit(200)),
      (snap) => {
        const firestoreList: University[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as University | undefined;
          if (!data) return;
          const normalized = normalizeCampus({
            ...data,
            id: docSnap.id,
            slug: data.slug || docSnap.id
          });
          if (normalized) {
            firestoreList.push(normalized);
          }
        });
        if (firestoreList.length > 0) {
          setUniversities(prev => {
            const merged = mergeCampuses(prev, firestoreList);
            try {
              localStorage.setItem('campusconnect_campuses', JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }
      },
      (err) => {
        if (err?.code !== 'unavailable' && err?.code !== 'failed-precondition') {
          console.warn('AppContext Firestore sync notice:', err);
        }
      }
    );

    return () => unsub();
  }, [refreshCampuses, mergeCampuses, normalizeCampus]);

  // Synchronous upsert for campuses (used by Admin creation & updates)
  const addOrUpdateCampus = useCallback((campus: University) => {
    const clean = normalizeCampus(campus);
    if (!clean) return;
    setUniversities(prev => {
      const idx = prev.findIndex(u => u && (u.id === clean.id || u.slug === clean.slug));
      let next: University[];
      if (idx !== -1) {
        next = [...prev];
        next[idx] = { ...next[idx], ...clean };
      } else {
        next = [clean, ...prev];
      }
      try {
        localStorage.setItem('campusconnect_campuses', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [normalizeCampus]);

  // Remove campus (used when deleted by Admin)
  const removeCampus = useCallback((idOrSlug: string) => {
    if (!idOrSlug) return;
    setUniversities(prev => {
      const next = prev.filter(u => u && u.id !== idOrSlug && u.slug !== idOrSlug);
      try {
        localStorage.setItem('campusconnect_campuses', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    _setSelectedUniversity(prev => {
      if (prev?.id === idOrSlug || prev?.slug === idOrSlug) {
        try { localStorage.removeItem('campusconnect_selected_uni'); } catch {}
        return null;
      }
      return prev;
    });
    _setEntryUniversityContext(prev => {
      if (prev?.id === idOrSlug || prev?.slug === idOrSlug) {
        try { localStorage.removeItem('campusconnect_entry_uni'); } catch {}
        return null;
      }
      return prev;
    });
  }, []);

  // Dynamic resolver for universities / campuses
  const getUniversityBySlug = useCallback((slug: string): University | undefined => {
    if (!slug || typeof slug !== 'string') return undefined;
    const normalized = slug
      .toLowerCase()
      .trim()
      .replace(/^@/, '')
      .replace(/^\/ig\//, '')
      .replace(/^\/u\//, '')
      .replace(/^\/university\//, '')
      .replace(/^\/submit\//, '')
      .split('/')[0]
      .split('?')[0];

    if (!normalized) return undefined;
    const noSpecial = normalized.replace(/[^a-z0-9]/g, '');

    // 1. Check live state first (includes any newly created campus)
    const found = universities.find(u => {
      if (!u) return false;
      const uSlug = (u.slug || '').toLowerCase();
      const uId = (u.id || '').toLowerCase();
      const uName = (u.name || '').toLowerCase();
      const uHandle = (u.instagramHandle || '').toLowerCase();
      return (
        uSlug === normalized ||
        (noSpecial && uSlug.replace(/[^a-z0-9]/g, '') === noSpecial) ||
        uId === normalized ||
        uId.replace('uni_', '') === normalized ||
        (noSpecial && uId.replace('uni_', '').replace(/[^a-z0-9]/g, '') === noSpecial) ||
        uName === normalized ||
        (noSpecial && uName.replace(/[^a-z0-9]/g, '') === noSpecial) ||
        uHandle.replace('@', '') === normalized ||
        (noSpecial && uHandle.replace(/[^a-z0-9]/g, '') === noSpecial)
      );
    });
    if (found) return found;

    // 2. Keyword matching on live state (e.g., "Michigan University" matches "University of Michigan")
    const keywords = normalized.split(/[\s-_]+/).filter(w => w.length > 2 && w !== 'university' && w !== 'college' && w !== 'class' && w !== 'the');
    if (keywords.length > 0) {
      const keywordMatch = universities.find(u => {
        if (!u) return false;
        const uText = `${u.name || ''} ${u.slug || ''} ${u.instagramHandle || ''}`.toLowerCase();
        return keywords.every(kw => uText.includes(kw));
      });
      if (keywordMatch) return keywordMatch;
    }

    // 3. Check localStorage cache if not yet hydrated into memory
    try {
      const stored = localStorage.getItem('campusconnect_campuses');
      if (stored) {
        const parsed: University[] = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          const match = parsed.find(u => {
            if (!u) return false;
            const uSlug = (u.slug || '').toLowerCase();
            const uId = (u.id || '').toLowerCase();
            const uName = (u.name || '').toLowerCase();
            const uHandle = (u.instagramHandle || '').toLowerCase();
            return (
              uSlug === normalized ||
              (noSpecial && uSlug.replace(/[^a-z0-9]/g, '') === noSpecial) ||
              uId === normalized ||
              uId.replace('uni_', '') === normalized ||
              (noSpecial && uName.replace(/[^a-z0-9]/g, '') === noSpecial) ||
              uHandle.replace('@', '') === normalized
            );
          });
          if (match) return normalizeCampus(match) || match;
        }
      }
    } catch {}

    // 4. Check alias mappings & verified universities (strictly returns undefined if no match)
    return findUniversityBySlug(normalized);
  }, [universities, normalizeCampus]);

  const getUniversityById = useCallback((id: string): University | undefined => {
    if (!id) return undefined;
    return universities.find(u => u.id === id) || findUniversityById(id);
  }, [universities]);


  // Asynchronous remote campus resolver for direct links
  const fetchCampusBySlug = useCallback(async (slug: string): Promise<University | undefined> => {
    if (!slug) return undefined;
    const existing = getUniversityBySlug(slug);
    if (existing) return existing;

    const clean = slug.replace(/^@/, '').replace(/^\/ig\//, '').replace(/^\/u\//, '').replace(/^\/university\//, '').trim();
    const isValidDocId = /^[a-zA-Z0-9_-]{2,128}$/.test(clean);
    const compactSuffix = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    const prefixedDocId = compactSuffix.length >= 2 ? `uni_${compactSuffix}` : '';

    // 1. Check Firestore directly (only for valid Firestore document IDs)
    if (isValidDocId) {
      try {
        const directSnap = await getDoc(doc(db, 'universities', clean));
        if (directSnap.exists()) {
          const uni = normalizeCampus({
            ...directSnap.data(),
            id: directSnap.id,
            slug: (directSnap.data() as any).slug || directSnap.id
          });
          if (uni) {
            addOrUpdateCampus(uni);
            return uni;
          }
        }
        if (prefixedDocId && prefixedDocId !== clean) {
          const directSnapPrefixed = await getDoc(doc(db, 'universities', prefixedDocId));
          if (directSnapPrefixed.exists()) {
            const uni = normalizeCampus({
              ...directSnapPrefixed.data(),
              id: directSnapPrefixed.id,
              slug: (directSnapPrefixed.data() as any).slug || directSnapPrefixed.id
            });
            if (uni) {
              addOrUpdateCampus(uni);
              return uni;
            }
          }
        }
      } catch (fsErr) {
        console.warn('Firestore direct fetch notice:', fsErr);
      }
    }

    // 2. Fall back to backend route
    try {
      const res = await fetch(`/api/campuses/${encodeURIComponent(clean)}`, {
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.campus) {
          const uni = normalizeCampus(data.campus);
          if (uni) {
            addOrUpdateCampus(uni);
            return uni;
          }
        }
      }
    } catch (err) {
      console.warn(`Could not remote-fetch campus for slug "${slug}":`, err);
    }
    return undefined;
  }, [getUniversityBySlug, addOrUpdateCampus, normalizeCampus]);

  // Detect and preserve university context from Instagram link, URL path, redirect target, or prior selection
  useEffect(() => {
    const queryStr = currentRoute.includes('?') ? currentRoute.split('?')[1] : window.location.search;
    const searchParams = new URLSearchParams(queryStr);
    const uniParam = searchParams.get('uni') || searchParams.get('university') || searchParams.get('slug') || searchParams.get('campus');
    const redirectParam = searchParams.get('redirect') || '';
    const isInstagramEntry = searchParams.get('ref') === 'instagram';

    const extractSlugFromPath = (path: string): string | null => {
      if (!path) return null;
      const cleanPath = path.split('?')[0];
      if (cleanPath.startsWith('/university/')) return cleanPath.replace('/university/', '').split('/')[0];
      if (cleanPath.startsWith('/u/')) return cleanPath.replace('/u/', '').split('/')[0];
      if (cleanPath.startsWith('/ig/')) return cleanPath.replace('/ig/', '').split('/')[0];
      if (cleanPath.startsWith('/submit/')) return cleanPath.replace('/submit/', '').split('/')[0];
      return null;
    };

    let resolvedUni: University | undefined;

    if (uniParam) {
      resolvedUni = getUniversityBySlug(uniParam);
    } else {
      const routeSlug = extractSlugFromPath(currentRoute) || extractSlugFromPath(redirectParam);
      if (routeSlug) {
        resolvedUni = getUniversityBySlug(routeSlug);
      }
    }

    if (resolvedUni) {
      const uniToSet = resolvedUni;
      _setSelectedUniversity(prev => (prev?.id === uniToSet.id ? prev : uniToSet));
      try {
        localStorage.setItem('campusconnect_selected_uni', uniToSet.slug);
      } catch {}
      if (isInstagramEntry || !entryUniversityContext || entryUniversityContext.id !== uniToSet.id) {
        _setEntryUniversityContext(prev => (prev?.id === uniToSet.id ? prev : uniToSet));
        try {
          localStorage.setItem('campusconnect_entry_uni', uniToSet.slug);
        } catch {}
      }
    } else {
      // Check previously selected university or active draft in localStorage
      try {
        let storedSlug =
          localStorage.getItem('campusconnect_selected_uni') ||
          localStorage.getItem('campusconnect_entry_uni');

        if (!storedSlug) {
          const activeDraftRaw = localStorage.getItem('campusconnect_active_draft');
          if (activeDraftRaw) {
            const parsed = JSON.parse(activeDraftRaw);
            if (parsed?.universitySlug) {
              storedSlug = parsed.universitySlug;
            }
          }
        }

        if (storedSlug) {
          const found = getUniversityBySlug(storedSlug);
          if (found) {
            _setEntryUniversityContext(prev => (prev?.id === found.id ? prev : found));
            _setSelectedUniversity(prev => (prev?.id === found.id ? prev : found));
          }
        }
      } catch {}
    }
  }, [currentRoute, entryUniversityContext, getUniversityBySlug]);

  // 2. Authentication & Student Profile (Server-verified via HttpOnly cookies)
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [verifiedAdminSession, setVerifiedAdminSession] = useState<boolean>(false);

  const isAdmin = verifiedAdminSession;

  // Hydrate student & admin auth states strictly from backend session cookies on mount
  useEffect(() => {
    let active = true;
    fetch('/api/users/me', {
      credentials: 'include',
      headers: { 'Cache-Control': 'no-store' }
    })
      .then(async (res) => {
        if (!active) return;
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.authenticated && data?.user) {
            setIsAuthenticated(true);
            setCurrentUser(data.user);
            return;
          }
        }
        setIsAuthenticated(false);
        setCurrentUser(null);
        try {
          localStorage.removeItem('campusconnect_auth');
          localStorage.removeItem('campusconnect_user');
        } catch {}
      })
      .catch(() => {});

    checkAdminSession()
      .then((res) => {
        if (!active) return;
        setVerifiedAdminSession(Boolean(res?.authenticated));
      })
      .catch(() => {
        if (active) setVerifiedAdminSession(false);
      });

    return () => {
      active = false;
    };
  }, [currentRoute]);

  // 3. Submissions State
  const [submissions, setSubmissions] = useState<FeaturedSubmission[]>([]);

  // Sync public published submissions + authenticated user's own submissions from server
  const syncSubmissionsFromServer = useCallback(async (authenticatedUser: boolean) => {
    try {
      const pubRes = await fetch('/api/submissions', { credentials: 'include' });
      const pubData = pubRes.ok ? await pubRes.json().catch(() => null) : null;
      const publicSubs: FeaturedSubmission[] = Array.isArray(pubData?.submissions) ? pubData.submissions : [];

      let mySubs: FeaturedSubmission[] = [];
      if (authenticatedUser) {
        const mineRes = await fetch('/api/submissions/mine', { credentials: 'include' });
        if (mineRes.ok) {
          const mineData = await mineRes.json().catch(() => null);
          if (Array.isArray(mineData?.submissions)) {
            mySubs = mineData.submissions;
          }
        }
      }

      const mergedMap = new Map<string, FeaturedSubmission>();
      publicSubs.forEach((s) => {
        if (s && s.id) mergedMap.set(s.id, s);
      });
      mySubs.forEach((s) => {
        if (s && s.id) mergedMap.set(s.id, s);
      });
      setSubmissions(Array.from(mergedMap.values()));
    } catch {
      // ignore network notice
    }
  }, []);

  useEffect(() => {
    syncSubmissionsFromServer(isAuthenticated);
  }, [isAuthenticated, syncSubmissionsFromServer]);

  // 4. Payments State
  const [payments, setPayments] = useState<PaymentRecord[]>(() => {
    try {
      const stored = localStorage.getItem('campusconnect_payments');
      if (stored) {
        const parsed: PaymentRecord[] = JSON.parse(stored);
        const cleaned = parsed.filter(p => !['pay_tm_001', 'pay_sp_002', 'pay_cb_003', 'pay_0589034319b0'].includes(p.id));
        return cleaned;
      }
    } catch {
      // ignore
    }
    return [];
  });

  // Save payments to local storage whenever updated
  useEffect(() => {
    try {
      localStorage.setItem('campusconnect_payments', JSON.stringify(payments));
    } catch {
      // ignore
    }
  }, [payments]);

  // 5. Audit Logs
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>(() => {
    try {
      const stored = localStorage.getItem('campusconnect_audit_logs');
      if (stored) return JSON.parse(stored);
    } catch {
      // ignore
    }
    return [];
  });

  // Save audit logs to local storage
  useEffect(() => {
    try {
      localStorage.setItem('campusconnect_audit_logs', JSON.stringify(auditLogs));
    } catch {
      // ignore
    }
  }, [auditLogs]);

  // 6. Notifications
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => {
    try {
      const stored = localStorage.getItem('campusconnect_notifications');
      if (stored) return JSON.parse(stored);
    } catch {
      // ignore
    }
    return [];
  });

  // Save notifications to local storage
  useEffect(() => {
    try {
      localStorage.setItem('campusconnect_notifications', JSON.stringify(notifications));
    } catch {
      // ignore
    }
  }, [notifications]);

  // UI state
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isSupportWidgetOpen, setSupportWidgetOpen] = useState(false);
  const [isCommandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [isOAuthModalOpen, setOAuthModalOpen] = useState(false);

  // Navigation handlers
  const navigateTo = useCallback((route: string) => {
    setCurrentRoute(route);
    if (typeof window !== 'undefined' && window.location.pathname !== route) {
      window.history.pushState({}, '', route);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentRoute(window.location.pathname || '/');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((title: string, description?: string, type: ToastMessage['type'] = 'info') => {
    const id = 'toast_' + Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, title, description, type }]);
    setTimeout(() => {
      removeToast(id);
    }, 4500);
  }, [removeToast]);

  const logAudit = (action: string, targetType: AuditLogItem['targetType'], targetId: string, details?: string) => {
    const newLog: AuditLogItem = {
      id: 'log_' + Date.now(),
      actorUid: currentUser?.id || 'sys_admin',
      actorEmail: currentUser?.email,
      actorRole: currentUser?.role || 'Admin',
      action,
      targetType,
      targetId,
      details,
      timestamp: new Date().toISOString()
    };
    setAuditLogs((prev) => [newLog, ...prev]);
  };

  // Auth methods (Strictly server-authenticated)
  const login = async (email: string, pass: string): Promise<boolean> => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = (pass || '').trim();

    const res = await fetch('/api/users/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password: cleanPass })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.user) {
      const msg = data.message || 'Incorrect email or password.';
      addToast('Authentication Failed', msg, 'error');
      throw new Error(msg);
    }

    const serverUser: User = data.user;
    let storedSelectedSlug: string | null = null;
    try {
      storedSelectedSlug =
        localStorage.getItem('campusconnect_selected_uni') ||
        localStorage.getItem('campusconnect_entry_uni');
    } catch {}
    const associatedUni =
      selectedUniversity ||
      entryUniversityContext ||
      (serverUser.universitySlug ? getUniversityBySlug(serverUser.universitySlug) : undefined) ||
      (storedSelectedSlug ? getUniversityBySlug(storedSelectedSlug) : undefined) ||
      null;

    setIsAuthenticated(true);
    setCurrentUser(serverUser);
    syncSubmissionsFromServer(true);

    addToast('Signed In', `Welcome back, ${serverUser.name || cleanEmail}!`, 'success');

    const redirectUrl = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('redirect') : null;
    if (redirectUrl && redirectUrl.startsWith('/') && !redirectUrl.startsWith('//')) {
      navigateTo(redirectUrl);
    } else {
      let hasActivePhotos = false;
      try {
        const raw = localStorage.getItem('campusconnect_active_draft');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && ((parsed.photos && parsed.photos.length > 0) || parsed.photoUrl)) {
            hasActivePhotos = true;
          }
        }
      } catch {}
      if (hasActivePhotos || associatedUni) {
        navigateTo('/student');
      } else {
        navigateTo('/app/dashboard');
      }
    }
    return true;
  };

  const register = async (name: string, email: string, pass: string, universitySlug?: string): Promise<boolean> => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();

    let storedSelectedSlug: string | null = null;
    try {
      storedSelectedSlug =
        localStorage.getItem('campusconnect_selected_uni') ||
        localStorage.getItem('campusconnect_entry_uni');
    } catch {}
    const targetUni =
      (universitySlug ? (getUniversityBySlug(universitySlug) || findUniversityBySlug(universitySlug)) : null) ||
      selectedUniversity ||
      entryUniversityContext ||
      (storedSelectedSlug ? getUniversityBySlug(storedSelectedSlug) : null) ||
      null;

    const res = await fetch('/api/users/register', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: cleanName,
        email: cleanEmail,
        password: (pass || '').trim(),
        universityId: targetUni?.id,
        universityName: targetUni?.name,
        universitySlug: targetUni?.slug
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.user) {
      const msg = data.message || 'Could not create student account.';
      addToast('Registration Failed', msg, 'error');
      throw new Error(msg);
    }

    clearAllStudentDrafts();
    setAccounts([]);
    setNotifications([]);
    setSubmissions([]);
    setPayments([]);
    setAuditLogs([]);

    const registeredUser: User = data.user;
    setIsAuthenticated(true);
    setCurrentUser(registeredUser);

    addToast('Account Created', `Welcome to CampusConnect, ${registeredUser.name}!`, 'success');
    const redirectUrl = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('redirect') : null;
    if (redirectUrl && redirectUrl.startsWith('/') && !redirectUrl.startsWith('//')) {
      navigateTo(redirectUrl);
    } else if (targetUni) {
      navigateTo('/student');
    } else {
      navigateTo('/app/dashboard');
    }
    return true;
  };

  const clearCampusDraft = useCallback((slug: string) => {
    try {
      localStorage.removeItem(`campusconnect_draft_${slug}`);
      const active = localStorage.getItem('campusconnect_active_draft');
      if (active) {
        const parsed = JSON.parse(active);
        if (parsed?.universitySlug === slug) {
          localStorage.removeItem('campusconnect_active_draft');
        }
      }
    } catch {}
  }, []);

  const clearAllStudentDrafts = useCallback(() => {
    try {
      localStorage.removeItem('campusconnect_active_draft');
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('campusconnect_draft_')) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k));
    } catch {}
  }, []);

  const logout = () => {
    fetch('/api/users/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    setIsAuthenticated(false);
    setCurrentUser(null);
    setBusinessNameOverride('');
    setAccounts([]);
    setPosts([]);
    setComments([]);
    setConversations([]);
    setPreferences(null);
    setSelectedAccountId('all');
    setSelectedConversationId(null);
    setNotifications([]);
    setPayments([]);
    setAuditLogs([]);
    clearAllStudentDrafts();
    void syncSubmissionsFromServer(false);
    try {
      localStorage.removeItem('campusconnect_auth');
      localStorage.removeItem('campusconnect_user');
      localStorage.removeItem('campusconnect_instagram_accounts');
      localStorage.removeItem('campusconnect_notifications');
      localStorage.removeItem('campusconnect_wallet_balance');
      localStorage.removeItem('campusconnect_wallet_transactions');
    } catch {
      // ignore
    }
    addToast('Signed Out', 'You have been safely signed out.', 'info');
    navigateTo('/login');
  };

  const updateUserProfile = async (updates: Partial<User>) => {
    if (!currentUser) return;
    try {
      const res = await fetch('/api/users/profile', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.user) {
        addToast('Update Failed', data.message || 'Could not update profile.', 'error');
        return;
      }
      setCurrentUser(data.user);
      addToast('Profile Updated', 'Your student details have been saved.', 'success');
    } catch {
      addToast('Network Issue', 'Could not reach profile update service.', 'error');
    }
  };

  const completeOnboarding = async (updates: Partial<User>) => {
    if (!currentUser) return;
    try {
      const res = await fetch('/api/users/profile', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...updates,
          onboardingStep: 4,
          onboardingCompleted: true
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.user) {
        addToast('Save Failed', data.message || 'Could not complete onboarding.', 'error');
        return;
      }
      const updated: User = data.user;
      setCurrentUser(updated);
      addToast('Onboarding Complete!', 'Welcome to your university student community.', 'success');
      if (updated.universitySlug) {
        navigateTo(`/university/${updated.universitySlug}`);
      } else {
        navigateTo('/student');
      }
    } catch {
      addToast('Network Issue', 'Could not reach profile service.', 'error');
    }
  };

  // Submissions workflow
  const mySubmissions = useMemo(() => {
    if (!currentUser) return [];
    return submissions.filter((s) => s.studentUid === currentUser.id || s.studentEmail === currentUser.email);
  }, [submissions, currentUser]);

  const getSubmissionById = (id: string) => {
    return submissions.find((s) => s.id === id);
  };

  const createSubmission = async (params: {
    universityId: string;
    originalImagePath: string;
    watermarkedImagePath: string;
    caption: string;
    publicationConsent: boolean;
    rightsConfirmed: boolean;
    termsAgreed: boolean;
  }): Promise<FeaturedSubmission> => {
    if (!currentUser) throw new Error('You must be signed in to submit a photo.');
    const uni = getUniversityById(params.universityId) || findUniversityById(params.universityId) || selectedUniversity || entryUniversityContext;
    if (!uni) {
      throw new Error('Please select your university before creating a submission.');
    }

    const res = await fetch('/api/submissions', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        universityId: uni.id,
        universitySlug: uni.slug,
        originalImagePath: params.originalImagePath,
        watermarkedImagePath: params.watermarkedImagePath,
        caption: params.caption,
        publicationConsent: params.publicationConsent,
        rightsConfirmed: params.rightsConfirmed,
        termsAgreed: params.termsAgreed
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.submission) {
      throw new Error(data.message || 'Could not save submission.');
    }

    const saved: FeaturedSubmission = data.submission;
    setSubmissions((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
    addToast('Submission Created', 'Now complete the one-time $6 payment to submit for review.', 'info');
    return saved;
  };

  const addSubmission = useCallback((newSub: FeaturedSubmission) => {
    setSubmissions((prev) => {
      const filtered = prev.filter((s) => s.id !== newSub.id);
      return [newSub, ...filtered];
    });
  }, []);

  const payForSubmission = async (
    submissionId: string,
    _provider: 'STRIPE_CARD' | 'CARD' = 'STRIPE_CARD',
    paymentIntentId?: string
  ): Promise<boolean> => {
    const sub = submissions.find((s) => s.id === submissionId);
    if (!sub || !currentUser) {
      throw new Error('Submission or user not found');
    }

    setSubmissions((prev) =>
      prev.map((s) => (s.id === submissionId ? { ...s, paymentStatus: 'PAYMENT_PENDING' } : s))
    );

    try {
      const result = await processSubmissionPayment({
        submissionId,
        studentUid: currentUser.id,
        studentName: currentUser.name,
        universityId: sub.universityId,
        provider: 'STRIPE_CARD',
        paymentIntentId
      });

      if (result.success) {
        setPayments((prev) => [result.paymentRecord, ...prev]);
        setSubmissions((prev) =>
          prev.map((s) =>
            s.id === submissionId
              ? {
                  ...s,
                  paymentStatus: 'PAYMENT_CONFIRMED',
                  moderationStatus: 'PENDING',
                  publishingStatus: 'NOT_READY',
                  updatedAt: new Date().toISOString()
                }
              : s
          )
        );

        const newNotif: NotificationItem = {
          id: 'notif_' + Date.now(),
          recipientUid: currentUser.id,
          type: 'PAYMENT_CONFIRMED',
          title: 'Stripe Payment Confirmed ($6.00 USD)',
          message: 'Your payment of $6.00 USD has been verified via Stripe. Your submission is now queued for administrator review.',
          relatedSubmissionId: submissionId,
          read: false,
          createdAt: 'Just now'
        };
        setNotifications((prev) => [newNotif, ...prev]);

        logAudit('PAYMENT_CONFIRMED', 'PAYMENT', result.paymentRecord.id, result.message);
        addToast('Stripe Payment Confirmed', result.message, 'success');
        return true;
      }
      return false;
    } catch (err: any) {
      setSubmissions((prev) =>
        prev.map((s) => (s.id === submissionId ? { ...s, paymentStatus: 'PAYMENT_FAILED' } : s))
      );
      addToast('Payment Failed', err.message || 'Payment could not be processed.', 'error');
      throw err;
    }
  };

  const reviewSubmission = async (
    submissionId: string,
    decision: 'APPROVE' | 'REJECT',
    reason?: string,
    options?: { silent?: boolean }
  ) => {
    const sessionValid = isAdmin || (await checkAdminSession().then(r => Boolean(r?.authenticated)).catch(() => false));
    if (!sessionValid) {
      addToast('Unauthorized', 'Administrator role required to review submissions.', 'error');
      return;
    }

    const sub = submissions.find((s) => s.id === submissionId);
    if (!sub) return;

    if (!options?.silent && sub.paymentStatus !== 'PAYMENT_CONFIRMED') {
      addToast('Payment Required', 'Cannot approve a submission that has not completed verified payment.', 'error');
      return;
    }

    const isApproved = decision === 'APPROVE';

    setSubmissions((prev) =>
      prev.map((s) =>
        s.id === submissionId
          ? {
              ...s,
              moderationStatus: isApproved ? 'APPROVED' : 'REJECTED',
              publishingStatus: isApproved ? 'READY_TO_PUBLISH' : 'NOT_READY',
              rejectionReason: isApproved ? undefined : reason || 'Does not meet community guidelines.',
              updatedAt: new Date().toISOString()
            }
          : s
      )
    );

    const studentNotif: NotificationItem = {
      id: 'notif_' + Date.now(),
      recipientUid: sub.studentUid,
      type: 'SUBMISSION_STATUS',
      title: isApproved ? 'Submission Approved!' : 'Submission Needs Changes',
      message: isApproved
        ? `Your photo submission has been approved and is queued for official publication to ${sub.universityInstagramHandle}.`
        : `Your submission was not approved: ${reason || 'Please review community requirements.'}`,
      relatedSubmissionId: submissionId,
      read: false,
      createdAt: 'Just now'
    };
    setNotifications((prev) => [studentNotif, ...prev]);

    logAudit(
      isApproved ? 'SUBMISSION_APPROVED' : 'SUBMISSION_REJECTED',
      'SUBMISSION',
      submissionId,
      isApproved ? 'Approved by admin' : `Rejected: ${reason}`
    );

    if (!options?.silent) {
      addToast(
        isApproved ? 'Submission Approved' : 'Submission Rejected',
        `Status updated for ${sub.studentDisplayName}.`,
        isApproved ? 'success' : 'info'
      );
    }
  };

  const publishToInstagram = async (
    submissionId: string,
    instagramPostUrl: string,
    options?: { silent?: boolean }
  ) => {
    const sessionValid = isAdmin || (await checkAdminSession().then(r => Boolean(r?.authenticated)).catch(() => false));
    if (!sessionValid) {
      addToast('Unauthorized', 'Administrator role required.', 'error');
      return;
    }

    const finalUrl = (instagramPostUrl || '').trim();
    if (!finalUrl) {
      addToast('Missing URL', 'A verified Instagram post URL is required.', 'error');
      return;
    }

    const sub = submissions.find((s) => s.id === submissionId);
    if (!sub) return;

    setSubmissions((prev) =>
      prev.map((s) =>
        s.id === submissionId
          ? {
              ...s,
              publishingStatus: 'PUBLISHED',
              instagramPostUrl: finalUrl,
              publishedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            }
          : s
      )
    );

    // Student notification
    const studentNotif: NotificationItem = {
      id: 'notif_' + Date.now(),
      recipientUid: sub.studentUid,
      type: 'POST_PUBLISHED',
      title: '🎉 You are Live on Instagram!',
      message: `Your featured post is published on ${sub.universityInstagramHandle}! Tap to view on Instagram.`,
      relatedSubmissionId: submissionId,
      link: finalUrl,
      read: false,
      createdAt: 'Just now'
    };
    setNotifications((prev) => [studentNotif, ...prev]);

    logAudit('SUBMISSION_PUBLISHED', 'INSTAGRAM_POST', submissionId, `Published URL: ${finalUrl}`);
    if (!options?.silent) {
      addToast('Post Confirmed & Published', 'Instagram publication recorded and student notified.', 'success');
    }
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      credentials: 'include'
    }).catch(() => {});
  };

  const unreadNotificationsCount = useMemo(() => {
    return notifications.filter((n) => !n.read).length;
  }, [notifications]);

  // Workspace state backed by SQLite + Meta Graph API
  const [isMobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [accounts, setAccounts] = useState<InstagramAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('all');
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [posts, setPosts] = useState<InstagramPost[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [metaOAuthConfig, setMetaOAuthConfig] = useState<AppContextType['metaOAuthConfig']>(null);

  const refreshAccounts = useCallback(async (): Promise<InstagramAccount[]> => {
    try {
      const r = await fetch('/api/instagram/accounts', { credentials: 'include' });
      if (!r.ok) return [];
      const d = await r.json();
      const list = Array.isArray(d.accounts) ? (d.accounts as InstagramAccount[]) : [];
      setAccounts(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const refreshPosts = useCallback(async () => {
    try {
      const qs = selectedAccountId && selectedAccountId !== 'all'
        ? `?accountId=${encodeURIComponent(selectedAccountId)}`
        : '';
      const r = await fetch(`/api/instagram/posts${qs}`, { credentials: 'include' });
      if (!r.ok) return;
      const d = await r.json();
      if (Array.isArray(d.posts)) {
        setPosts(d.posts);
      }
    } catch {}
  }, [selectedAccountId]);

  const refreshWorkspaceData = useCallback(async () => {
    const qs = selectedAccountId && selectedAccountId !== 'all'
      ? `?accountId=${encodeURIComponent(selectedAccountId)}`
      : '';
    try {
      const [cmtRes, convRes, notifRes, prefRes] = await Promise.all([
        fetch(`/api/instagram/comments${qs}`, { credentials: 'include' }),
        fetch(`/api/instagram/conversations${qs}`, { credentials: 'include' }),
        fetch(`/api/notifications${qs}`, { credentials: 'include' }),
        fetch('/api/users/preferences', { credentials: 'include' })
      ]);
      if (cmtRes.ok) {
        const d = await cmtRes.json();
        if (Array.isArray(d.comments)) setComments(d.comments);
      }
      if (convRes.ok) {
        const d = await convRes.json();
        if (Array.isArray(d.conversations)) setConversations(d.conversations);
      }
      if (notifRes.ok) {
        const d = await notifRes.json();
        if (Array.isArray(d.notifications)) {
          setNotifications(prev => {
            const subNotifs = prev.filter(n => Boolean(n.relatedSubmissionId));
            const mergedMap = new Map<string, NotificationItem>();
            [...d.notifications, ...subNotifs].forEach((n: NotificationItem) => mergedMap.set(n.id, n));
            return Array.from(mergedMap.values());
          });
        }
      }
      if (prefRes.ok) {
        const d = await prefRes.json();
        if (d.preferences) setPreferences(d.preferences);
      }
    } catch {}
  }, [selectedAccountId]);

  useEffect(() => {
    fetch('/api/instagram/oauth/config', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (d) {
          setMetaOAuthConfig({
            configured: Boolean(d.configured),
            callbackUrl: String(d.callbackUrl || ''),
            webhookUrl: String(d.webhookUrl || ''),
            requiredScopes: Array.isArray(d.requiredScopes) ? d.requiredScopes : [],
            graphApiVersion: String(d.graphApiVersion || 'v21.0')
          });
        }
      })
      .catch(() => {});
  }, []);

  // Load authenticated user/admin Instagram workspace data from server
  useEffect(() => {
    if (!isAuthenticated && !verifiedAdminSession) {
      setAccounts([]);
      setPosts([]);
      setComments([]);
      setConversations([]);
      return;
    }
    void refreshAccounts();
    void refreshPosts();
    void refreshWorkspaceData();
  }, [isAuthenticated, verifiedAdminSession, refreshAccounts, refreshPosts, refreshWorkspaceData]);

  // Clear legacy client-side IG caches if present
  useEffect(() => {
    try {
      localStorage.removeItem('campusconnect_instagram_accounts');
      localStorage.removeItem('campusconnect_instagram_comments');
      localStorage.removeItem('campusconnect_instagram_conversations');
    } catch {}
  }, []);

  const uploadMediaFile = async (dataUrl: string) => {
    const res = await fetch('/api/instagram/posts/upload', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.message || 'Media upload failed.');
    }
    return {
      url: String(data.url),
      previewUrl: String(data.previewUrl || data.url),
      mediaKind: (data.mediaKind === 'VIDEO' ? 'VIDEO' : 'IMAGE') as 'IMAGE' | 'VIDEO'
    };
  };

  const createPost = async (payload: {
    accountId: string;
    mediaType: InstagramPost['mediaType'];
    mediaUrls: string[];
    caption: string;
    hashtags?: string;
    status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED';
    scheduledFor?: string;
    publishNow?: boolean;
  }): Promise<InstagramPost> => {
    const res = await fetch('/api/instagram/posts', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (data.post) {
      setPosts(prev => [data.post, ...prev.filter(p => p.id !== data.post.id)]);
    }
    if (!res.ok) {
      throw new Error(data.message || 'Failed to save or publish post.');
    }
    const targetAcct = accounts.find(a => a.id === payload.accountId);
    const isManual = targetAcct?.authMode === 'MANUAL';
    addToast(
      data.post.status === 'PUBLISHED'
        ? (isManual ? 'Post Published' : 'Published to Instagram')
        : data.post.status === 'SCHEDULED'
          ? 'Post Scheduled'
          : 'Draft Saved',
      data.post.status === 'PUBLISHED'
        ? (isManual
          ? `Published in @${data.post.accountUsername} dashboard workspace.`
          : `Confirmed on @${data.post.accountUsername} (ID: ${data.post.igMediaId || 'recorded'}).`)
        : data.post.status === 'SCHEDULED'
          ? `Scheduled for ${new Date(data.post.scheduledFor).toLocaleString()}.`
          : 'Post draft saved securely to database.',
      'success'
    );
    return data.post;
  };

  const updatePost = async (id: string, payload: Partial<InstagramPost>): Promise<InstagramPost> => {
    const res = await fetch(`/api/instagram/posts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Failed to update post.');
    setPosts(prev => prev.map(p => (p.id === id ? data.post : p)));
    addToast('Post Updated', 'Changes saved.', 'success');
    return data.post;
  };

  const deletePost = async (id: string) => {
    const res = await fetch(`/api/instagram/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      addToast('Delete Failed', data.message || 'Could not delete post.', 'error');
      throw new Error(data.message || 'Could not delete post.');
    }
    setPosts(prev => prev.filter(p => p.id !== id));
    addToast('Post Deleted', 'Removed from your queue.', 'info');
  };

  const publishPostNow = async (id: string): Promise<InstagramPost> => {
    const res = await fetch(`/api/instagram/posts/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      credentials: 'include'
    });
    const data = await res.json().catch(() => ({}));
    if (data.post) {
      setPosts(prev => prev.map(p => (p.id === id ? data.post : p)));
    }
    if (!res.ok) {
      addToast('Publishing Failed', data.message || 'Could not publish post.', 'error');
      throw new Error(data.message || 'Publishing failed.');
    }
    const targetAcct = accounts.find(a => a.id === data.post?.accountId);
    addToast(
      targetAcct?.authMode === 'MANUAL' ? 'Post Published' : 'Published to Instagram',
      targetAcct?.authMode === 'MANUAL'
        ? `Published in @${data.post.accountUsername} workspace.`
        : `Confirmed on @${data.post.accountUsername}.`,
      'success'
    );
    void refreshAccounts();
    return data.post;
  };

  const connectAccount = (_data: Partial<InstagramAccount>) => {
    setOAuthModalOpen(true);
  };

  const connectManualAccount = async (payload: {
    username: string;
    displayName?: string;
    accountType: 'BUSINESS' | 'CREATOR';
    profilePictureUrl?: string;
    universityId?: string;
    universityName?: string;
    followersCount?: number | null;
  }): Promise<InstagramAccount> => {
    const res = await fetch('/api/instagram/accounts', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.account) {
      throw new Error(data.message || 'Could not connect Instagram account.');
    }
    const connected = data.account as InstagramAccount;
    setAccounts(prev => [connected, ...prev.filter(a => a.id !== connected.id)]);
    setSelectedAccountId(connected.id);
    addToast(
      'Instagram Account Connected',
      `@${connected.username} (${connected.accountType}) added to your workspace.`,
      'success'
    );
    return connected;
  };

  const reconnectAccount = async (id: string) => {
    const res = await fetch(`/api/instagram/accounts/${encodeURIComponent(id)}/reconnect`, {
      method: 'POST',
      credentials: 'include'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.account) {
      addToast('Reconnect Failed', data.message || 'Unable to reconnect account.', 'error');
      return;
    }
    setAccounts(prev => prev.map(a => (a.id === id ? data.account : a)));
    addToast('Account Reconnected', `@${data.account.username} is active in your workspace.`, 'success');
  };

  const refreshAccount = async (id: string) => {
    const res = await fetch(`/api/instagram/accounts/${encodeURIComponent(id)}/refresh`, {
      method: 'POST',
      credentials: 'include'
    });
    const data = await res.json().catch(() => ({}));
    if (data.account) {
      setAccounts(prev => prev.map(a => (a.id === id ? data.account : a)));
    }
    if (!res.ok) {
      addToast('Sync Issue', data.message || 'Could not verify account connection.', 'error');
      return;
    }
    const isManual = data.account?.authMode === 'MANUAL';
    addToast(
      'Account Synced',
      isManual
        ? `@${data.account.username} workspace connection verified.`
        : `@${data.account.username} health & token verified.`,
      'success'
    );
  };

  const disconnectAccount = async (id: string) => {
    const res = await fetch(`/api/instagram/accounts/${encodeURIComponent(id)}/disconnect`, {
      method: 'POST',
      credentials: 'include'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      addToast('Disconnect Failed', data.message || 'Unable to disconnect account.', 'error');
      return;
    }
    setAccounts(prev => prev.map(a => (a.id === id ? data.account : a)));
    addToast('Account Disconnected', `@${data.account?.username || 'Account'} disconnected from workspace.`, 'info');
  };

  const createManualComment = async (payload: {
    accountId: string;
    fromUsername: string;
    text: string;
    postId?: string;
  }): Promise<Comment> => {
    const res = await fetch('/api/instagram/comments', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.comment) {
      throw new Error(data.message || 'Could not add comment.');
    }
    setComments(prev => [data.comment, ...prev]);
    addToast('Comment Logged', `Comment from @${data.comment.fromUsername} added to moderation queue.`, 'success');
    return data.comment;
  };

  const syncComments = async (accountId?: string) => {
    const targetIds = accountId
      ? [accountId]
      : selectedAccountId !== 'all'
        ? [selectedAccountId]
        : accounts
            .filter(a => a.status === 'CONNECTED' || a.status === 'EXPIRING_SOON')
            .map(a => a.id);

    if (targetIds.length === 0) {
      addToast('Select Account', 'Choose or connect an Instagram account to sync comments.', 'info');
      return;
    }

    let totalSynced = 0;
    let firstError: string | null = null;
    for (const id of targetIds) {
      const res = await fetch('/api/instagram/comments/sync', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: id })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!firstError) firstError = data.message || 'Could not sync comments.';
      } else {
        totalSynced += Number(data.count || 0);
      }
    }

    await refreshWorkspaceData();
    if (firstError && targetIds.length === 1) {
      addToast('Sync Failed', firstError, 'error');
      return;
    }
    const singleAcct = targetIds.length === 1 ? accounts.find(a => a.id === targetIds[0]) : null;
    addToast(
      'Comments Synced',
      singleAcct?.authMode === 'MANUAL'
        ? `Loaded ${totalSynced} comment(s) in workspace.`
        : targetIds.length > 1
          ? `Synchronized ${totalSynced} comment(s) across ${targetIds.length} account(s).`
          : `Synchronized ${totalSynced} comment(s) from Instagram.`,
      firstError ? 'info' : 'success'
    );
  };

  const createManualConversation = async (payload: {
    accountId: string;
    customerUsername: string;
    customerDisplayName?: string;
    initialMessage?: string;
  }): Promise<Conversation> => {
    const res = await fetch('/api/instagram/conversations', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.conversation) {
      throw new Error(data.message || 'Could not create conversation thread.');
    }
    const conv = data.conversation as Conversation;
    setConversations(prev => [conv, ...prev.filter(c => c.id !== conv.id)]);
    setSelectedConversationId(conv.id);
    addToast('Thread Created', `Conversation with @${conv.customerUsername} ready.`, 'success');
    return conv;
  };

  const syncConversations = async (accountId?: string) => {
    const targetIds = accountId
      ? [accountId]
      : selectedAccountId !== 'all'
        ? [selectedAccountId]
        : accounts
            .filter(a => a.status === 'CONNECTED' || a.status === 'EXPIRING_SOON')
            .map(a => a.id);

    if (targetIds.length === 0) {
      addToast('Select Account', 'Choose or connect an Instagram account to sync messages.', 'info');
      return;
    }

    let totalSynced = 0;
    let firstError: string | null = null;
    for (const id of targetIds) {
      const res = await fetch('/api/instagram/conversations/sync', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: id })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!firstError) firstError = data.message || 'Could not sync conversations.';
      } else {
        totalSynced += Number(data.count || 0);
      }
    }

    await refreshWorkspaceData();
    if (firstError && targetIds.length === 1) {
      addToast('Sync Failed', firstError, 'error');
      return;
    }
    const singleAcct = targetIds.length === 1 ? accounts.find(a => a.id === targetIds[0]) : null;
    addToast(
      'Inbox Synced',
      singleAcct?.authMode === 'MANUAL'
        ? `Loaded ${totalSynced} conversation(s) in workspace.`
        : targetIds.length > 1
          ? `Synchronized ${totalSynced} conversation(s) across ${targetIds.length} account(s).`
          : `Synchronized ${totalSynced} conversation(s) from Instagram.`,
      firstError ? 'info' : 'success'
    );
  };

  const markConversationRead = async (id: string) => {
    setConversations(prev => prev.map(c => (c.id === id ? { ...c, unreadCount: 0 } : c)));
    await fetch(`/api/instagram/conversations/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      credentials: 'include'
    }).catch(() => {});
  };

  const toggleImportantConversation = async (id: string) => {
    const target = conversations.find(c => c.id === id);
    if (!target) return;
    const nextVal = !target.isImportant;
    setConversations(prev => prev.map(c => (c.id === id ? { ...c, isImportant: nextVal } : c)));
    await fetch(`/api/instagram/conversations/${encodeURIComponent(id)}/flags`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isImportant: nextVal })
    }).catch(() => {});
  };

  const archiveConversation = async (id: string) => {
    const target = conversations.find(c => c.id === id);
    if (!target) return;
    const nextVal = !target.isArchived;
    setConversations(prev => prev.map(c => (c.id === id ? { ...c, isArchived: nextVal } : c)));
    await fetch(`/api/instagram/conversations/${encodeURIComponent(id)}/flags`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isArchived: nextVal })
    }).catch(() => {});
  };

  const replyToComment = async (id: string, text: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    const res = await fetch(`/api/instagram/comments/${encodeURIComponent(id)}/reply`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      addToast('Reply Failed', data.message || 'Could not post comment reply.', 'error');
      throw new Error(data.message || 'Reply failed');
    }
    if (data.comment) {
      setComments(prev => prev.map(c => (c.id === id ? data.comment : c)));
    }
    const targetAcct = accounts.find(a => a.id === data.comment?.accountId);
    addToast(
      'Reply Published',
      targetAcct?.authMode === 'MANUAL'
        ? 'Your reply was saved to this comment thread.'
        : 'Your comment reply is live on Instagram.',
      'success'
    );
  };

  const hideComment = async (id: string) => {
    const target = comments.find(c => c.id === id);
    const hide = target ? target.status !== 'HIDDEN' : true;
    const res = await fetch(`/api/instagram/comments/${encodeURIComponent(id)}/hide`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hide })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      addToast('Action Failed', data.message || 'Could not update comment visibility.', 'error');
      return;
    }
    if (data.comment) {
      setComments(prev => prev.map(c => (c.id === id ? data.comment : c)));
    }
    addToast(hide ? 'Comment Hidden' : 'Comment Restored', 'Comment visibility updated.', 'info');
  };

  const deleteComment = async (id: string) => {
    const res = await fetch(`/api/instagram/comments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      addToast('Delete Failed', data.message || 'Could not delete comment.', 'error');
      return;
    }
    setComments(prev => prev.filter(c => c.id !== id));
    addToast('Comment Deleted', 'Comment removed from moderation queue.', 'info');
  };

  const sendMessage = async (
    convId: string,
    text: string,
    attachment?: { url: string; type?: 'image' | 'video' | 'file' }
  ) => {
    const cleanText = text.trim();
    if (!cleanText && !attachment?.url) return;
    const res = await fetch(`/api/instagram/conversations/${encodeURIComponent(convId)}/messages`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: cleanText,
        ...(attachment?.url ? { attachmentUrl: attachment.url, attachmentType: attachment.type || 'image' } : {})
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      await refreshWorkspaceData();
      addToast('Delivery Failed', data.message || 'Could not send Direct Message.', 'error');
      throw new Error(data.message || 'Failed to send message.');
    }
    await refreshWorkspaceData();
  };

  const markAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await fetch('/api/notifications/read-all', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: selectedAccountId !== 'all' ? selectedAccountId : undefined })
    }).catch(() => {});
  };

  const savePreferences = async (prefs: Partial<UserPreferences>) => {
    const res = await fetch('/api/users/preferences', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(prefs)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      addToast('Save Failed', data.message || 'Could not save preferences.', 'error');
      throw new Error(data.message || 'Failed to save preferences');
    }
    setPreferences(data.preferences);
    addToast('Preferences Saved', 'Notification preferences saved to database.', 'success');
  };

  const deleteUserAccount = async (currentPassword: string) => {
    const res = await fetch('/api/users/account', {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.message || 'Could not delete account.');
    }
    setCurrentUser(null);
    setAccounts([]);
    setPosts([]);
    setComments([]);
    setConversations([]);
    navigateTo('/');
    addToast('Account Deleted', 'Your account and workspace data were permanently removed.', 'info');
  };

  const [businessNameOverride, setBusinessNameOverride] = useState<string>('');

  const updateBusiness = (updates: Partial<BusinessAccount>) => {
    if (updates.name !== undefined) {
      setBusinessNameOverride(updates.name);
      if (currentUser) {
        updateUserProfile({ name: updates.name });
      }
    }
  };

  const business: BusinessAccount = {
    id: 'biz_01',
    name: businessNameOverride || currentUser?.name || 'CampusConnect Workspace',
    email: currentUser?.email || 'admin@campusconnect.app',
    industry: 'Education & Student Life',
    createdAt: new Date().toISOString(),
    onboardingStep: 3,
    onboardingCompleted: true
  };

  const activeAccount =
    selectedAccountId === 'all'
      ? null
      : accounts.find(a => a.id === selectedAccountId) || accounts[0] || null;

  const contextValue = useMemo<AppContextType>(() => ({
    currentRoute,
    navigateTo,
    universities,
    selectedUniversity,
    setSelectedUniversity,
    entryUniversityContext,
    setEntryUniversityContext,
    getUniversityBySlug,
    getUniversityById,
    fetchCampusBySlug,
    refreshCampuses,
    addOrUpdateCampus,
    removeCampus,

    isAuthenticated,
    currentUser,
    isAdmin,
    login,
    register,
    logout,
    updateUserProfile,
    completeOnboarding,

    submissions,
    mySubmissions,
    getSubmissionById,
    addSubmission,
    createSubmission,
    payForSubmission,
    reviewSubmission,
    publishToInstagram,

    payments,
    auditLogs,
    notifications,
    unreadNotificationsCount,
    markNotificationRead,

    toasts,
    addToast,
    removeToast,
    isSupportWidgetOpen,
    setSupportWidgetOpen,
    isCommandPaletteOpen,
    setCommandPaletteOpen,
    isMobileSidebarOpen,
    setMobileSidebarOpen,

    business,
    updateBusiness,
    accounts,
    refreshAccounts,
    metaOAuthConfig,
    comments,
    syncComments,
    conversations,
    syncConversations,
    posts,
    refreshPosts,
    uploadMediaFile,
    createPost,
    updatePost,
    deletePost,
    publishPostNow,
    selectedConversationId,
    setSelectedConversationId,
    markConversationRead,
    toggleImportantConversation,
    archiveConversation,
    markAllNotificationsRead,
    selectedAccount: activeAccount,
    selectedAccountId,
    setSelectedAccountId,
    isOAuthModalOpen,
    setOAuthModalOpen,
    disconnectAccount,
    connectAccount,
    connectManualAccount,
    reconnectAccount,
    refreshAccount,
    createManualComment,
    replyToComment,
    hideComment,
    deleteComment,
    createManualConversation,
    sendMessage,
    preferences,
    savePreferences,
    deleteUserAccount,
    clearCampusDraft,
    clearAllStudentDrafts
  }), [
    currentRoute,
    navigateTo,
    universities,
    selectedUniversity,
    entryUniversityContext,
    getUniversityBySlug,
    getUniversityById,
    fetchCampusBySlug,
    refreshCampuses,
    addOrUpdateCampus,
    removeCampus,
    isAuthenticated,
    currentUser,
    isAdmin,
    login,
    register,
    logout,
    updateUserProfile,
    completeOnboarding,
    submissions,
    mySubmissions,
    payments,
    auditLogs,
    notifications,
    unreadNotificationsCount,
    toasts,
    addToast,
    removeToast,
    isSupportWidgetOpen,
    isCommandPaletteOpen,
    isMobileSidebarOpen,
    business,
    accounts,
    refreshAccounts,
    metaOAuthConfig,
    comments,
    conversations,
    posts,
    refreshPosts,
    selectedConversationId,
    activeAccount,
    selectedAccountId,
    isOAuthModalOpen,
    preferences,
    businessNameOverride,
    clearCampusDraft,
    clearAllStudentDrafts
  ]);

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
