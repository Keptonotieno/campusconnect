import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Users,
  Eye,
  Heart,
  Instagram,
  Check,
  Grid,
  Search,
  CalendarClock,
  Send,
  Upload,
  Trash2,
  ExternalLink,
  Edit3,
  Plus,
  X,
  AlertCircle
} from 'lucide-react';
import { InstagramPost, University } from '../../types';
import { safeExternalHref } from '../../lib/urlSafety';

function formatMetric(val: number | null | undefined, compact = false): string {
  if (typeof val !== 'number') return 'Unavailable';
  if (compact && val >= 1000) return `${(val / 1000).toFixed(1)}K`;
  return val.toLocaleString();
}

export const DashboardPage: React.FC = () => {
  const {
    currentUser,
    accounts,
    posts,
    createPost,
    updatePost,
    deletePost,
    publishPostNow,
    uploadMediaFile,
    setOAuthModalOpen,
    navigateTo,
    disconnectAccount,
    reconnectAccount,
    setSelectedUniversity,
    selectedUniversity,
    entryUniversityContext,
    mySubmissions,
    notifications,
    universities,
    preferences,
    addToast
  } = useApp();

  const isConnected = accounts.length > 0;
  const primaryAccount = accounts[0];
  const displayAccounts = accounts;

  const hasFollowerData = accounts.some(a => typeof a.followersCount === 'number');
  const totalFollowers = hasFollowerData
    ? accounts.reduce((sum, a) => sum + (typeof a.followersCount === 'number' ? a.followersCount : 0), 0)
    : null;

  const hasReachData = accounts.some(a => typeof a.reach28d === 'number');
  const totalReach = hasReachData
    ? accounts.reduce((sum, a) => sum + (typeof a.reach28d === 'number' ? a.reach28d : 0), 0)
    : null;

  const hasInteractionsData = accounts.some(a => typeof a.interactions28d === 'number');
  const totalInteractions = hasInteractionsData
    ? accounts.reduce((sum, a) => sum + (typeof a.interactions28d === 'number' ? a.interactions28d : 0), 0)
    : null;

  const publishedWorkspacePostsCount = posts.filter(p => p.status === 'PUBLISHED').length;
  const totalPosts = accounts.some(a => typeof a.mediaCount === 'number')
    ? accounts.reduce((sum, a) => sum + (typeof a.mediaCount === 'number' ? a.mediaCount : 0), 0)
    : publishedWorkspacePostsCount;

  const userUni =
    selectedUniversity ||
    universities.find(u => u.id === currentUser?.universityId || u.slug === currentUser?.universitySlug) ||
    entryUniversityContext ||
    (universities.length > 0 ? universities[0] : null);

  // School Selector Modal State
  const [isSchoolModalOpen, setIsSchoolModalOpen] = useState(false);
  const [schoolSearchQuery, setSchoolSearchQuery] = useState('');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(userUni?.id || '');
  const [modalSourceAction, setModalSourceAction] = useState<'CONNECT' | 'POST'>('CONNECT');

  // Content Publisher Modal & Queue State
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [postAccountId, setPostAccountId] = useState<string>('');
  const [postMediaType, setPostMediaType] = useState<InstagramPost['mediaType']>('IMAGE');
  const [postMediaUrls, setPostMediaUrls] = useState<string[]>([]);
  const [postMediaUrlInput, setPostMediaUrlInput] = useState('');
  const [postCaption, setPostCaption] = useState('');
  const [postHashtags, setPostHashtags] = useState('');
  const [postScheduledFor, setPostScheduledFor] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [submittingPost, setSubmittingPost] = useState(false);
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'SCHEDULED' | 'DRAFT' | 'PUBLISHED' | 'FAILED'>('ALL');
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [uploadedVideoUrls, setUploadedVideoUrls] = useState<Set<string>>(() => new Set());

  const filteredUniversities = useMemo(() => {
    if (!schoolSearchQuery.trim()) return universities;
    const q = schoolSearchQuery.toLowerCase();
    return universities.filter(
      u =>
        u.name.toLowerCase().includes(q) ||
        u.slug.toLowerCase().includes(q) ||
        (u.instagramHandle && u.instagramHandle.toLowerCase().includes(q))
    );
  }, [universities, schoolSearchQuery]);

  const handleOpenSchoolModal = (source: 'CONNECT' | 'POST' = 'CONNECT') => {
    setModalSourceAction(source);
    if (!selectedSchoolId && universities.length > 0) {
      setSelectedSchoolId(universities[0].id);
    }
    setIsSchoolModalOpen(true);
  };

  const handleContinueToInstagram = () => {
    const chosen = universities.find(u => u.id === selectedSchoolId);
    if (chosen) {
      setSelectedUniversity(chosen);
    }
    setIsSchoolModalOpen(false);

    if (modalSourceAction === 'POST' && chosen) {
      navigateTo(`/submit/${chosen.slug}`);
    } else {
      setOAuthModalOpen(true);
    }
  };

  const openNewPostComposer = () => {
    const eligible = accounts.find(a => a.status === 'CONNECTED' || a.status === 'EXPIRING_SOON') || accounts[0];
    setEditingPostId(null);
    setPostAccountId(eligible?.id || '');
    setPostMediaType('IMAGE');
    setPostMediaUrls([]);
    setPostMediaUrlInput('');
    setPostCaption('');
    setPostHashtags('');
    setPostScheduledFor('');
    setIsComposerOpen(true);
  };

  const toLocalDateTimeInput = (iso?: string): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const openEditPostComposer = (post: InstagramPost) => {
    setEditingPostId(post.id);
    setPostAccountId(post.accountId);
    setPostMediaType(post.mediaType);
    setPostMediaUrls(post.mediaUrls || []);
    setPostMediaUrlInput('');
    setPostCaption(post.caption || '');
    setPostHashtags(post.hashtags || '');
    setPostScheduledFor(toLocalDateTimeInput(post.scheduledFor));
    setIsComposerOpen(true);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    try {
      for (const file of Array.from(files)) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read file.'));
          reader.readAsDataURL(file);
        });
        const uploaded = await uploadMediaFile(dataUrl);
        if (uploaded.mediaKind === 'VIDEO') {
          setUploadedVideoUrls(prev => {
            const next = new Set(prev);
            next.add(uploaded.url);
            return next;
          });
        }
        setPostMediaUrls(prev => {
          const next = [...prev, uploaded.url];
          if (next.length > 1) setPostMediaType('CAROUSEL');
          else if (uploaded.mediaKind === 'VIDEO' && postMediaType === 'IMAGE') setPostMediaType('VIDEO');
          return next;
        });
      }
      addToast('Media Uploaded', 'File validated and attached to your post.', 'success');
    } catch (err: any) {
      addToast('Upload Rejected', err?.message || 'Unsupported or oversized media file.', 'error');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleAddMediaUrl = () => {
    const raw = postMediaUrlInput.trim();
    if (!raw) return;
    if (!/^https:\/\//i.test(raw) && !raw.startsWith('/api/files/')) {
      addToast('Invalid URL', 'Provide a public HTTPS image/MP4 URL.', 'error');
      return;
    }
    setPostMediaUrls(prev => {
      const next = [...prev, raw];
      if (next.length > 1) setPostMediaType('CAROUSEL');
      return next;
    });
    setPostMediaUrlInput('');
  };

  const handleSubmitPost = async (action: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED') => {
    if (!postAccountId) {
      addToast('Account Required', 'Select a connected Instagram account.', 'error');
      return;
    }
    if (postMediaUrls.length === 0) {
      addToast('Media Required', 'Upload an image/MP4 video or add an HTTPS media URL first.', 'error');
      return;
    }
    if (action === 'SCHEDULED' && !postScheduledFor) {
      addToast('Schedule Time Required', 'Pick a future date and time for scheduled publishing.', 'error');
      return;
    }

    const scheduledIso = postScheduledFor ? new Date(postScheduledFor).toISOString() : undefined;
    if (action === 'SCHEDULED' && (!scheduledIso || Number.isNaN(new Date(scheduledIso).getTime()) || new Date(scheduledIso).getTime() <= Date.now())) {
      addToast('Invalid Schedule Time', 'Scheduled publishing time must be in the future.', 'error');
      return;
    }

    setSubmittingPost(true);
    try {
      if (editingPostId) {
        await updatePost(editingPostId, {
          mediaType: postMediaType,
          mediaUrls: postMediaUrls,
          caption: postCaption.trim(),
          hashtags: postHashtags.trim() || undefined,
          status: action === 'PUBLISHED' ? 'DRAFT' : action,
          scheduledFor: action === 'SCHEDULED' ? scheduledIso : undefined
        });
        if (action === 'PUBLISHED') {
          await publishPostNow(editingPostId);
        } else {
          addToast(
            action === 'SCHEDULED' ? 'Schedule Updated' : 'Draft Updated',
            action === 'SCHEDULED' ? 'Scheduled post saved.' : 'Draft saved.',
            'success'
          );
        }
      } else {
        await createPost({
          accountId: postAccountId,
          mediaType: postMediaType,
          mediaUrls: postMediaUrls,
          caption: postCaption.trim(),
          hashtags: postHashtags.trim() || undefined,
          status: action,
          scheduledFor: action === 'SCHEDULED' ? scheduledIso : undefined,
          publishNow: action === 'PUBLISHED'
        });
      }
      setIsComposerOpen(false);
    } catch {
      // toast shown by context method
    } finally {
      setSubmittingPost(false);
    }
  };

  const filteredPosts = useMemo(() => {
    if (queueFilter === 'ALL') return posts;
    return posts.filter(p => p.status === queueFilter);
  }, [posts, queueFilter]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const formattedDate = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });

  const rawName = currentUser?.name || 'there';
  const businessName = rawName.includes(' ') ? rawName.split(' ')[0] : rawName;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto font-sans selection:bg-blue-600 selection:text-white relative">
      {/* 1. TOP BLUE GREETING BANNER */}
      <div className="rounded-3xl bg-gradient-to-r from-[#1858D9] via-[#1D64EC] to-[#2565EE] p-6 sm:p-8 text-white shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
        <div className="space-y-1">
          <div className="text-xs text-blue-100 font-medium">
            {formattedDate}
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            {greeting}, {businessName}
          </h2>
          <p className="text-xs sm:text-sm text-blue-100/90 font-normal">
            {isConnected
              ? `Your Instagram account @${primaryAccount.username} (${primaryAccount.status}) is in your workspace.`
              : 'Connect your first Instagram account to get started.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
          {isConnected && (
            <button
              type="button"
              onClick={openNewPostComposer}
              className="px-4 py-2.5 rounded-xl bg-blue-500/30 border border-white/25 text-white font-bold text-xs hover:bg-blue-500/45 transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Post</span>
            </button>
          )}
          <button
            onClick={() => handleOpenSchoolModal('CONNECT')}
            className="px-5 py-2.5 rounded-xl bg-white text-[#1D64EC] font-bold text-xs hover:bg-slate-50 transition-colors shadow-sm cursor-pointer whitespace-nowrap"
          >
            {isConnected ? '+ Connect another account' : 'Connect Instagram'}
          </button>
        </div>
      </div>

      {/* 2. 4 METRIC CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Followers */}
        <button
          type="button"
          onClick={() => (isConnected ? navigateTo('/app/accounts') : handleOpenSchoolModal('CONNECT'))}
          className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-blue-400 active:scale-[0.98] transition-all cursor-pointer text-left flex flex-col justify-between group focus:outline-none"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium w-full">
            <span className="group-hover:text-blue-600 transition-colors">Followers</span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#1D64EC] flex items-center justify-center group-hover:scale-110 transition-transform">
              <Users className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-3">
            <div className={`text-xl sm:text-2xl font-extrabold group-hover:text-blue-600 transition-colors ${isConnected && totalFollowers === null ? 'text-slate-400 text-base' : 'text-slate-900'}`}>
              {isConnected ? formatMetric(totalFollowers) : '0'}
            </div>
            <div className="text-[10px] sm:text-[11px] text-slate-400 mt-1">
              <span>{isConnected ? `across ${accounts.length} account${accounts.length > 1 ? 's' : ''}` : 'across 0 accounts'}</span>
            </div>
          </div>
        </button>

        {/* Accounts reached */}
        <button
          type="button"
          onClick={() => navigateTo('/app/insights')}
          className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-blue-400 active:scale-[0.98] transition-all cursor-pointer text-left flex flex-col justify-between group focus:outline-none"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium w-full">
            <span className="group-hover:text-blue-600 transition-colors">Accounts reached</span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#1D64EC] flex items-center justify-center group-hover:scale-110 transition-transform">
              <Eye className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-3">
            <div className={`text-xl sm:text-2xl font-extrabold group-hover:text-blue-600 transition-colors ${isConnected && totalReach === null ? 'text-slate-400 text-base' : 'text-slate-900'}`}>
              {isConnected ? formatMetric(totalReach, true) : '—'}
            </div>
            <div className="text-[10px] sm:text-[11px] text-slate-400 mt-1">
              <span>last 28 days</span>
            </div>
          </div>
        </button>

        {/* Interactions */}
        <button
          type="button"
          onClick={() => navigateTo('/app/comments')}
          className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-blue-400 active:scale-[0.98] transition-all cursor-pointer text-left flex flex-col justify-between group focus:outline-none"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium w-full">
            <span className="group-hover:text-blue-600 transition-colors">Interactions</span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#1D64EC] flex items-center justify-center group-hover:scale-110 transition-transform">
              <Heart className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-3">
            <div className={`text-xl sm:text-2xl font-extrabold group-hover:text-blue-600 transition-colors ${isConnected && totalInteractions === null ? 'text-slate-400 text-base' : 'text-slate-900'}`}>
              {isConnected ? formatMetric(totalInteractions, true) : '—'}
            </div>
            <div className="text-[10px] sm:text-[11px] text-slate-400 mt-1">
              <span>likes, comments, shares, saves</span>
            </div>
          </div>
        </button>

        {/* Posts */}
        <button
          type="button"
          onClick={() => (isConnected ? openNewPostComposer() : handleOpenSchoolModal('POST'))}
          className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-blue-400 active:scale-[0.98] transition-all cursor-pointer text-left flex flex-col justify-between group focus:outline-none"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium w-full">
            <span className="group-hover:text-blue-600 transition-colors">Posts</span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#1D64EC] flex items-center justify-center group-hover:scale-110 transition-transform">
              <Grid className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl sm:text-2xl font-extrabold text-slate-900 group-hover:text-blue-600 transition-colors">
              {isConnected ? totalPosts.toLocaleString() : '0'}
            </div>
            <div className="text-[10px] sm:text-[11px] text-slate-400 mt-1">
              <span>{posts.filter(p => p.status === 'SCHEDULED').length} scheduled · click to create</span>
            </div>
          </div>
        </button>
      </div>

      {/* 3. MAIN SECTION: YOUR ACCOUNTS (LEFT) + GET SET UP & RECENT ACTIVITY (RIGHT) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        {/* Left Column: Your accounts */}
        <div className="lg:col-span-8 bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/90 shadow-2xs space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">Your accounts</h3>
            <button
              onClick={() => handleOpenSchoolModal('CONNECT')}
              className="text-xs font-semibold text-[#1D64EC] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>+ Connect</span>
            </button>
          </div>

          {!isConnected ? (
            <div className="py-12 sm:py-16 flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3.5">
              <div className="w-16 h-16 rounded-3xl bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 flex items-center justify-center text-white shadow-md">
                <Instagram className="w-9 h-9" />
              </div>

              <h4 className="text-base font-bold text-slate-950 pt-1">
                No accounts linked yet
              </h4>

              <p className="text-xs text-slate-500 leading-relaxed max-w-sm font-normal">
                Connect an Instagram Business or Creator account to publish posts, schedule queues, moderate comments, and manage direct messages.
              </p>

              <div className="pt-2">
                <button
                  onClick={() => handleOpenSchoolModal('CONNECT')}
                  className="px-6 py-3 rounded-xl bg-[#1D64EC] hover:bg-blue-600 text-white font-bold text-xs shadow-md shadow-blue-500/20 transition-all cursor-pointer flex items-center gap-2"
                >
                  <Instagram className="w-4 h-4" />
                  <span>Connect Instagram account</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {displayAccounts.map((acc) => {
                const isExpired = acc.status === 'EXPIRED' || acc.status === 'DISCONNECTED';
                return (
                  <div
                    key={acc.id}
                    className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-full border-2 border-fuchsia-500 p-0.5 flex items-center justify-center bg-white shadow-xs shrink-0 overflow-hidden">
                        {acc.profilePictureUrl ? (
                          <img
                            src={acc.profilePictureUrl}
                            alt={acc.username}
                            referrerPolicy="no-referrer"
                            className="w-full h-full rounded-full object-cover"
                          />
                        ) : (
                          <span className="w-full h-full rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 flex items-center justify-center text-white text-xs font-black">
                            {(acc.username || 'IG').slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-950">@{acc.username}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              acc.status === 'CONNECTED'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : acc.status === 'EXPIRING_SOON'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            {acc.status}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {formatMetric(acc.followersCount)} {typeof acc.followersCount === 'number' ? 'followers' : 'followers'} · {acc.accountType || 'BUSINESS'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 self-end sm:self-center">
                      {isExpired && (
                        <button
                          onClick={() => {
                            if (acc.authMode === 'MANUAL') {
                              void reconnectAccount(acc.id);
                            } else {
                              setOAuthModalOpen(true);
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-xs font-bold text-white transition-colors cursor-pointer"
                        >
                          {acc.authMode === 'MANUAL' ? 'Reconnect' : 'Reauthorize'}
                        </button>
                      )}
                      <button
                        onClick={() => navigateTo('/app/inbox')}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                      >
                        Open DMs
                      </button>
                      {acc.status !== 'DISCONNECTED' && (
                        <button
                          onClick={() => void disconnectAccount(acc.id)}
                          className="px-3 py-1.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Disconnect
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Get set up checklist + Recent activity */}
        <div className="lg:col-span-4 space-y-5">
          {(() => {
            const hasPublished = posts.some(p => p.status === 'PUBLISHED') || mySubmissions.length > 0;
            const alertsConfigured = Boolean(preferences?.updatedAt);
            const stepsDone = 1 + (isConnected ? 1 : 0) + (hasPublished ? 1 : 0) + (alertsConfigured ? 1 : 0);
            const dashOffset = 125.6 * (1 - stepsDone / 4);
            return (
              <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200/90 shadow-2xs space-y-5">
                <div className="flex items-center gap-4">
                  <div className="relative w-12 h-12 flex items-center justify-center shrink-0">
                    <svg className="w-12 h-12 -rotate-90">
                      <circle cx="24" cy="24" r="20" className="text-slate-100" strokeWidth="4" stroke="currentColor" fill="transparent" />
                      <circle
                        cx="24"
                        cy="24"
                        r="20"
                        className="text-blue-600 transition-all duration-300"
                        strokeWidth="4"
                        strokeDasharray={125.6}
                        strokeDashoffset={dashOffset}
                        strokeLinecap="round"
                        stroke="currentColor"
                        fill="transparent"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 leading-tight">Get set up</h3>
                    <p className="text-xs text-slate-500 mt-0.5 font-medium">{stepsDone} of 4 done</p>
                  </div>
                </div>

                <div className="space-y-3.5 pt-1">
                  <div className="flex items-center gap-3 text-xs sm:text-sm">
                    <div className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>
                    <del className="text-slate-400 font-medium">
                      Create your business account
                    </del>
                  </div>

                  <button
                    type="button"
                    onClick={() => (isConnected ? navigateTo('/app/accounts') : handleOpenSchoolModal('CONNECT'))}
                    className="w-full flex items-center justify-between text-xs sm:text-sm text-slate-800 font-medium hover:text-blue-600 cursor-pointer transition-colors group text-left"
                  >
                    <div className="flex items-center gap-3">
                      {isConnected ? (
                        <div className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>
                      ) : (
                        <div className="w-5 h-5 rounded-full border-2 border-slate-300 shrink-0 group-hover:border-blue-500 transition-colors" />
                      )}
                      <span className={isConnected ? 'line-through text-slate-400' : ''}>Connect an Instagram account</span>
                    </div>
                    <span className="text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all text-sm font-semibold">
                      &rarr;
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => (isConnected ? openNewPostComposer() : handleOpenSchoolModal('POST'))}
                    className="w-full flex items-center justify-between text-xs sm:text-sm text-slate-800 font-medium hover:text-blue-600 cursor-pointer transition-colors group text-left"
                  >
                    <div className="flex items-center gap-3">
                      {hasPublished ? (
                        <div className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>
                      ) : (
                        <div className="w-5 h-5 rounded-full border-2 border-slate-300 shrink-0 group-hover:border-blue-500 transition-colors" />
                      )}
                      <span className={hasPublished ? 'line-through text-slate-400' : ''}>Publish your first post</span>
                    </div>
                    <span className="text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all text-sm font-semibold">
                      &rarr;
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateTo('/app/settings?tab=notifications')}
                    className="w-full flex items-center justify-between text-xs sm:text-sm text-slate-800 font-medium hover:text-blue-600 cursor-pointer transition-colors group text-left"
                  >
                    <div className="flex items-center gap-3">
                      {alertsConfigured ? (
                        <div className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>
                      ) : (
                        <div className="w-5 h-5 rounded-full border-2 border-slate-300 shrink-0 group-hover:border-blue-500 transition-colors" />
                      )}
                      <span className={alertsConfigured ? 'line-through text-slate-400' : ''}>Choose your email alerts</span>
                    </div>
                    <span className="text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all text-sm font-semibold">
                      &rarr;
                    </span>
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Recent activity card */}
          <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200/90 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Recent activity</h3>
              <button
                type="button"
                onClick={() => navigateTo('/app/notifications')}
                className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
              >
                All
              </button>
            </div>

            {notifications && notifications.length > 0 ? (
              <div className="space-y-2.5">
                {notifications.slice(0, 3).map((n) => {
                  const d = new Date(n.createdAt);
                  const ts = Number.isNaN(d.getTime()) ? n.createdAt : d.toLocaleString();
                  return (
                    <div key={n.id} className="flex items-start gap-3.5 p-3 rounded-2xl bg-slate-50/70 border border-slate-100">
                      <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-4 h-4 stroke-[2.5]" />
                      </div>
                      <div className="text-xs min-w-0">
                        <div className="font-semibold text-slate-900 leading-snug truncate">
                          {n.title}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                          {ts}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-start gap-3.5 p-3 rounded-2xl bg-slate-50/70 border border-slate-100">
                <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-4 h-4 stroke-[2.5]" />
                </div>
                <div className="text-xs">
                  <div className="font-semibold text-slate-900 leading-snug">
                    No activity events yet
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Publishing, comments, and workspace events will log here
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. PUBLISHING QUEUE & CONTENT MANAGER SECTION */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/90 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">Content Publishing &amp; Scheduled Queue</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Create drafts, schedule background posts, and publish across your connected Instagram accounts
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'SCHEDULED', 'DRAFT', 'PUBLISHED', 'FAILED'] as const).map(tab => (
              <button
                key={tab}
                type="button"
                onClick={() => setQueueFilter(tab)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  queueFilter === tab
                    ? 'bg-blue-50 text-[#1D64EC] border border-blue-200/60'
                    : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                {tab === 'ALL' ? 'All' : tab.charAt(0) + tab.slice(1).toLowerCase()}
              </button>
            ))}
            <button
              type="button"
              onClick={openNewPostComposer}
              disabled={!isConnected}
              className="px-3.5 py-1.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 disabled:opacity-40 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Post</span>
            </button>
          </div>
        </div>

        {filteredPosts.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-50/70 border border-dashed border-slate-200 text-center text-xs text-slate-500 space-y-2">
            <div>No posts match this filter yet.</div>
            {isConnected && (
              <button
                type="button"
                onClick={openNewPostComposer}
                className="text-[#1D64EC] font-bold hover:underline cursor-pointer"
              >
                Create or schedule your first Instagram post
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredPosts.map(post => {
              const isBusy = busyPostId === post.id;
              return (
                <div key={post.id} className="p-4 rounded-2xl bg-slate-50/60 border border-slate-200 flex flex-col justify-between gap-3">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 truncate">@{post.accountUsername}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          post.status === 'PUBLISHED'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : post.status === 'SCHEDULED' || post.status === 'PUBLISHING'
                              ? 'bg-blue-50 text-[#1D64EC] border-blue-200'
                              : post.status === 'FAILED'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {post.status}
                      </span>
                    </div>

                    {post.mediaUrls?.[0] && (
                      <div className="aspect-video rounded-xl overflow-hidden bg-slate-900 border border-slate-200 relative">
                        {post.mediaType === 'VIDEO' || post.mediaType === 'REELS' || /\.mp4(\?|$)/i.test(post.mediaUrls[0]) || uploadedVideoUrls.has(post.mediaUrls[0]) ? (
                          <video src={post.mediaUrls[0]} className="w-full h-full object-cover" muted />
                        ) : (
                          <img src={post.mediaUrls[0]} alt="Post media" className="w-full h-full object-cover" />
                        )}
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-white text-[10px] font-mono">
                          {post.mediaType}
                        </span>
                      </div>
                    )}

                    <p className="text-xs text-slate-700 line-clamp-2">{post.caption || '(No caption)'}</p>
                    {post.hashtags && (
                      <p className="text-[11px] text-[#1D64EC] font-mono truncate">{post.hashtags}</p>
                    )}

                    {post.scheduledFor && post.status === 'SCHEDULED' && (
                      <div className="text-[11px] text-slate-500 flex items-center gap-1">
                        <CalendarClock className="w-3.5 h-3.5 text-[#1D64EC]" />
                        <span>Scheduled: {new Date(post.scheduledFor).toLocaleString()}</span>
                      </div>
                    )}
                    {post.publishedAt && post.status === 'PUBLISHED' && (
                      <div className="text-[11px] text-emerald-700">
                        Published: {new Date(post.publishedAt).toLocaleString()}
                        {post.igMediaId && <span className="block font-mono text-[10px] text-slate-400">IG ID: {post.igMediaId}</span>}
                      </div>
                    )}
                    {post.failureReason && (
                      <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-700 flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{post.failureReason}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                    {safeExternalHref(post.igPermalink) ? (
                      <a
                        href={safeExternalHref(post.igPermalink)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold text-[#1D64EC] hover:underline inline-flex items-center gap-1"
                      >
                        <span>View on Instagram</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        {(post.status === 'DRAFT' || post.status === 'SCHEDULED' || post.status === 'FAILED') && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditPostComposer(post)}
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyPostId(post.id);
                                try {
                                  await publishPostNow(post.id);
                                } catch {
                                  // toast handled in AppContext
                                } finally {
                                  setBusyPostId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#1D64EC] hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3 h-3" />
                              <span>{isBusy ? 'Publishing...' : 'Publish'}</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {post.status !== 'PUBLISHED' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyPostId(post.id);
                          try {
                            await deletePost(post.id);
                          } finally {
                            setBusyPostId(null);
                          }
                        }}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                        title="Delete post"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 5. POST COMPOSER MODAL */}
      {isComposerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-950">
                  {editingPostId ? 'Edit Instagram Post' : 'Create & Schedule Instagram Post'}
                </h3>
                <p className="text-xs text-slate-500">
                  Save drafts, schedule future releases, or publish directly to your selected Instagram account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsComposerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Instagram Account</label>
                <select
                  value={postAccountId}
                  onChange={e => setPostAccountId(e.target.value)}
                  disabled={Boolean(editingPostId)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                >
                  {accounts.map(a => (
                    <option key={a.id} value={a.id}>
                      @{a.username} ({a.status})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Format</label>
                <select
                  value={postMediaType}
                  onChange={e => setPostMediaType(e.target.value as InstagramPost['mediaType'])}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                >
                  <option value="IMAGE">Feed Image</option>
                  <option value="VIDEO">Video / Reel</option>
                  <option value="REELS">Instagram Reel</option>
                  <option value="CAROUSEL">Carousel</option>
                  <option value="STORY">Story</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">Media (JPEG / PNG / WebP &le; 8MB or MP4 &le; 35MB)</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <label className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingMedia ? 'Uploading...' : 'Upload Media File'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4"
                    multiple={postMediaType === 'CAROUSEL'}
                    onChange={handleFileSelected}
                    disabled={uploadingMedia}
                    className="hidden"
                  />
                </label>

                <div className="flex-1 flex gap-1.5">
                  <input
                    type="url"
                    value={postMediaUrlInput}
                    onChange={e => setPostMediaUrlInput(e.target.value)}
                    placeholder="Or paste public HTTPS media URL..."
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                  />
                  <button
                    type="button"
                    onClick={handleAddMediaUrl}
                    className="px-3 py-2 rounded-xl bg-blue-50 text-[#1D64EC] text-xs font-bold hover:bg-blue-100 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              {postMediaUrls.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {postMediaUrls.map((url, idx) => (
                    <div key={idx} className="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 bg-slate-900">
                      {/\.mp4(\?|$)/i.test(url) || uploadedVideoUrls.has(url) || (postMediaUrls.length === 1 && (postMediaType === 'VIDEO' || postMediaType === 'REELS')) ? (
                        <video src={url} className="w-full h-full object-cover" muted />
                      ) : (
                        <img src={url} alt={`Media ${idx + 1}`} className="w-full h-full object-cover" />
                      )}
                      <button
                        type="button"
                        onClick={() => setPostMediaUrls(prev => prev.filter((_, i) => i !== idx))}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center text-[10px] cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Caption</label>
                <textarea
                  rows={3}
                  value={postCaption}
                  onChange={e => setPostCaption(e.target.value)}
                  placeholder="Write your Instagram caption..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Hashtags (optional)</label>
                  <input
                    type="text"
                    value={postHashtags}
                    onChange={e => setPostHashtags(e.target.value)}
                    placeholder="#campusconnect #classof2031"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Schedule Time (for Scheduled Posts)</label>
                  <input
                    type="datetime-local"
                    value={postScheduledFor}
                    onChange={e => setPostScheduledFor(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsComposerOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingPost}
                onClick={() => void handleSubmitPost('DRAFT')}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-xs font-bold text-slate-800 cursor-pointer"
              >
                Save Draft
              </button>
              <button
                type="button"
                disabled={submittingPost || !postScheduledFor}
                onClick={() => void handleSubmitPost('SCHEDULED')}
                className="px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-xs font-bold text-[#1D64EC] cursor-pointer"
              >
                Schedule Post
              </button>
              <button
                type="button"
                disabled={submittingPost}
                onClick={() => void handleSubmitPost('PUBLISHED')}
                className="px-5 py-2 rounded-xl bg-[#1D64EC] hover:bg-blue-700 disabled:opacity-50 text-xs font-bold text-white shadow-xs cursor-pointer"
              >
                {submittingPost ? 'Submitting...' : 'Publish Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. SCHOOL SELECTOR MODAL */}
      {isSchoolModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl border border-slate-200 relative animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider mb-3">
              <span className="w-5 h-5 rounded-full bg-[#1D64EC] text-white flex items-center justify-center text-[10px]">
                1
              </span>
              <span className="text-[#1D64EC]">CHOOSE YOUR SCHOOL</span>
              <span className="text-slate-400 font-normal">&rarr;</span>
              <span className="text-slate-400 font-medium">2 CONNECT INSTAGRAM ACCOUNT</span>
            </div>

            <h3 className="text-xl font-bold text-slate-950 tracking-tight">
              Which school is this account for?
            </h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Search for your school, then connect its Instagram Business or Creator account in your dashboard.
            </p>

            <div className="relative mt-4 mb-4">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={schoolSearchQuery}
                onChange={(e) => setSchoolSearchQuery(e.target.value)}
                placeholder="Search your school..."
                className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D64EC] focus:ring-1 focus:ring-[#1D64EC] transition-all"
                autoFocus
              />
              {schoolSearchQuery && (
                <button
                  type="button"
                  onClick={() => setSchoolSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                >
                  ✕
                </button>
              )}
            </div>

            <div className="border border-slate-200 rounded-2xl overflow-hidden max-h-64 overflow-y-auto divide-y divide-slate-100 bg-white shadow-2xs">
              {filteredUniversities.length > 0 ? (
                filteredUniversities.map((uni: University) => {
                  const isSelected = selectedSchoolId === uni.id;
                  const initials = uni.name
                    .split(' ')
                    .map(word => word[0])
                    .filter(Boolean)
                    .slice(0, 4)
                    .join('')
                    .toUpperCase();

                  return (
                    <button
                      key={uni.id}
                      type="button"
                      onClick={() => setSelectedSchoolId(uni.id)}
                      className={`w-full p-3 sm:p-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/80 hover:bg-blue-50'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-full flex flex-col items-center justify-center shrink-0 border shadow-2xs text-center p-1"
                          style={{
                            backgroundColor: isSelected ? '#3B4988' : '#F8FAFC',
                            borderColor: isSelected ? '#3B4988' : '#E2E8F0',
                            color: isSelected ? '#FFFFFF' : '#1E293B'
                          }}
                        >
                          <span className="text-[9px] font-bold leading-none tracking-tight">
                            {initials || 'UNI'}
                          </span>
                          <span className="text-[8px] font-medium leading-none mt-0.5 opacity-80">
                            {uni.classYear || '2031'}
                          </span>
                        </div>

                        <div className="min-w-0 truncate">
                          <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                            {uni.name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono truncate mt-0.5">
                            {uni.instagramHandle || `@${uni.slug}`}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0">
                        <div className={`w-4 h-4 rounded-full border flex items-center justify-center transition-all ${
                          isSelected
                            ? 'border-[#1D64EC] bg-[#1D64EC] text-white'
                            : 'border-slate-300 bg-white'
                        }`}>
                          {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="p-8 text-center text-xs text-slate-400">
                  No schools match your search.
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsSchoolModalOpen(false)}
                className="px-5 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleContinueToInstagram}
                disabled={!selectedSchoolId}
                className="px-6 py-2.5 text-xs font-bold text-white bg-[#1D64EC] hover:bg-blue-600 active:scale-98 disabled:opacity-50 rounded-xl shadow-xs transition-all cursor-pointer"
              >
                Continue to Instagram
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
