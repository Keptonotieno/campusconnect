import React, { useState, useEffect, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Users,
  Eye,
  Heart,
  TrendingUp,
  Instagram,
  RefreshCw,
  BarChart2
} from 'lucide-react';
import { InsightsSnapshotPoint } from '../../types';

interface ApiInsightsSummary {
  accountId: string;
  rangeDays: number;
  followersCount: number | null;
  reach: number | null;
  impressions: number | null;
  profileViews: number | null;
  accountsEngaged: number | null;
  interactions: number | null;
  lastSyncedAt: string | null;
}

function formatNullableMetric(val: number | null | undefined): string {
  if (typeof val === 'number') return val.toLocaleString();
  return 'Unavailable';
}

export const InsightsPage: React.FC = () => {
  const {
    accounts,
    selectedAccount,
    selectedAccountId,
    posts,
    comments,
    conversations,
    setOAuthModalOpen,
    addToast,
    refreshAccounts
  } = useApp();

  const [dateRange, setDateRange] = useState<'7d' | '14d' | '28d' | '90d'>('28d');
  const [summary, setSummary] = useState<ApiInsightsSummary | null>(null);
  const [snapshots, setSnapshots] = useState<InsightsSnapshotPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const activeAccount = selectedAccountId !== 'all' ? selectedAccount : null;
  const queryAccountId = selectedAccountId === 'all' ? 'ALL' : activeAccount?.id || 'ALL';

  const loadInsights = useCallback(async () => {
    if (accounts.length === 0) {
      setSummary(null);
      setSnapshots([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(
        `/api/instagram/insights?accountId=${encodeURIComponent(queryAccountId)}&range=${encodeURIComponent(dateRange)}`,
        { credentials: 'include' }
      );
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.summary) setSummary(data.summary);
        if (Array.isArray(data?.snapshots)) setSnapshots(data.snapshots);
      }
    } finally {
      setLoading(false);
    }
  }, [accounts.length, queryAccountId, dateRange]);

  useEffect(() => {
    void loadInsights();
  }, [loadInsights]);

  const handleSyncInsights = async () => {
    const targetIds = activeAccount
      ? [activeAccount.id]
      : accounts.filter(a => a.status === 'CONNECTED' || a.status === 'EXPIRING_SOON').map(a => a.id);

    if (targetIds.length === 0) {
      addToast('No Account Selected', 'Connect an Instagram account first to sync insights.', 'info');
      return;
    }
    setSyncing(true);
    try {
      let firstError: string | null = null;
      for (const targetId of targetIds) {
        const res = await fetch('/api/instagram/insights/sync', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountId: targetId })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok && !firstError) {
          firstError = data.message || 'Could not retrieve insights.';
        }
      }
      await refreshAccounts();
      await loadInsights();
      if (firstError && targetIds.length === 1) {
        addToast('Sync Failed', firstError, 'error');
        return;
      }
      const singleAcct = targetIds.length === 1 ? accounts.find(a => a.id === targetIds[0]) : null;
      addToast(
        'Insights Synced',
        singleAcct?.authMode === 'MANUAL'
          ? 'Workspace snapshot recorded.'
          : targetIds.length > 1
            ? `Synced insights snapshots for ${targetIds.length} account(s).`
            : 'Latest Instagram Graph API metrics stored.',
        firstError ? 'info' : 'success'
      );
    } finally {
      setSyncing(false);
    }
  };

  const sumNullableAccounts = (getter: (a: typeof accounts[number]) => number | null | undefined): number | null => {
    const nums = accounts.map(getter).filter((v): v is number => typeof v === 'number');
    return nums.length > 0 ? nums.reduce((a, b) => a + b, 0) : null;
  };

  const followerMetric = summary
    ? summary.followersCount
    : activeAccount
      ? activeAccount.followersCount ?? null
      : sumNullableAccounts(a => a.followersCount);
  const reachMetric = summary
    ? summary.reach
    : activeAccount
      ? activeAccount.reach28d ?? null
      : sumNullableAccounts(a => a.reach28d);
  const impressionsMetric = summary
    ? summary.impressions
    : activeAccount
      ? activeAccount.impressions28d ?? null
      : sumNullableAccounts(a => a.impressions28d);
  const interactionsMetric = summary
    ? summary.interactions
    : activeAccount
      ? activeAccount.interactions28d ?? null
      : sumNullableAccounts(a => a.interactions28d);

  const engagementRate =
    typeof reachMetric === 'number' && reachMetric > 0 && typeof interactionsMetric === 'number'
      ? `${((interactionsMetric / reachMetric) * 100).toFixed(1)}%`
      : 'Unavailable';

  const accountScopedPosts =
    selectedAccountId !== 'all' && activeAccount
      ? posts.filter(p => p.accountId === activeAccount.id)
      : posts;
  const accountScopedComments =
    selectedAccountId !== 'all' && activeAccount
      ? comments.filter(c => c.accountId === activeAccount.id)
      : comments;
  const accountScopedConvs =
    selectedAccountId !== 'all' && activeAccount
      ? conversations.filter(c => c.accountId === activeAccount.id)
      : conversations;

  const totalCommentsCount = accountScopedComments.length;
  const repliedCommentsCount = accountScopedComments.filter(c => c.status === 'REPLIED').length;
  const totalConversations = accountScopedConvs.length;
  const unreadConversations = accountScopedConvs.filter(c => c.unreadCount > 0).length;
  const resolvedConversations = totalConversations - unreadConversations;
  const totalThreads = totalCommentsCount + totalConversations;
  const resolvedThreads = repliedCommentsCount + resolvedConversations;
  const responseRate = totalThreads > 0 ? Math.round((resolvedThreads / totalThreads) * 100) : 0;

  const maxReachSnap = snapshots.reduce((max, s) => {
    const val = typeof s.reach === 'number' ? s.reach : typeof s.impressions === 'number' ? s.impressions : 0;
    return val > max ? val : max;
  }, 0);

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-7xl mx-auto font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Instagram Insights &amp; Analytics</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Workspace reach, impressions, activity, and audience metrics
            {selectedAccountId === 'all'
              ? ' across all accounts'
              : activeAccount
                ? ` (@${activeAccount.username})`
                : ''}
            {summary?.lastSyncedAt && ` • Last synced ${new Date(summary.lastSyncedAt).toLocaleString()}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncInsights}
            disabled={syncing || accounts.length === 0}
            className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#1D64EC] ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync Insights'}</span>
          </button>

          {/* Date Range Picker */}
          <div className="flex items-center bg-slate-100 border border-slate-200 rounded-xl p-0.5">
            {(['7d', '14d', '28d', '90d'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setDateRange(r)}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer uppercase ${
                  dateRange === r ? 'bg-white text-[#1D64EC] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      {accounts.length === 0 && posts.length === 0 ? (
        <div className="p-12 rounded-3xl bg-white border border-slate-200/90 shadow-xs text-center max-w-md mx-auto space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 flex items-center justify-center text-white mx-auto shadow-md">
            <Instagram className="w-7 h-7" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">No Analytics Available</h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Connect an Instagram Business or Creator account to track publishing activity, engagement resolution, and insight snapshots.
          </p>
          <div className="pt-2">
            <button
              onClick={() => setOAuthModalOpen(true)}
              className="px-5 py-2.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 text-white font-bold text-xs shadow-xs cursor-pointer"
            >
              Connect Instagram Account
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 4 PRIMARY KPI METRIC CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Followers */}
            <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Total Followers</span>
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#1D64EC] flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className={`text-2xl font-extrabold tabular-nums ${typeof followerMetric === 'number' ? 'text-slate-900' : 'text-slate-400 text-lg'}`}>
                  {loading ? '...' : formatNullableMetric(followerMetric)}
                </div>
                <div className="flex items-center gap-1 text-[11px] text-slate-500 font-semibold mt-1">
                  <span>{activeAccount ? `@${activeAccount.username} · ${activeAccount.accountType}` : `${accounts.length} accounts`}</span>
                </div>
              </div>
            </div>

            {/* Reach */}
            <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Accounts Reached ({dateRange.toUpperCase()})</span>
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#1D64EC] flex items-center justify-center">
                  <Eye className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className={`text-2xl font-extrabold tabular-nums ${typeof reachMetric === 'number' ? 'text-slate-900' : 'text-slate-400 text-lg'}`}>
                  {loading ? '...' : formatNullableMetric(reachMetric)}
                </div>
                <div className="flex items-center gap-1 text-[11px] text-slate-500 font-semibold mt-1">
                  <span>{accountScopedPosts.filter(p => p.status === 'PUBLISHED').length} published post(s)</span>
                </div>
              </div>
            </div>

            {/* Impressions */}
            <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Total Impressions ({dateRange.toUpperCase()})</span>
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#1D64EC] flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className={`text-2xl font-extrabold tabular-nums ${typeof impressionsMetric === 'number' ? 'text-slate-900' : 'text-slate-400 text-lg'}`}>
                  {loading ? '...' : formatNullableMetric(impressionsMetric)}
                </div>
                <div className="flex items-center gap-1 text-[11px] text-slate-500 font-semibold mt-1">
                  <span>Profile views: {formatNullableMetric(summary?.profileViews)}</span>
                </div>
              </div>
            </div>

            {/* Interactions */}
            <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Content Interactions ({dateRange.toUpperCase()})</span>
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#1D64EC] flex items-center justify-center">
                  <Heart className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className={`text-2xl font-extrabold tabular-nums ${typeof interactionsMetric === 'number' ? 'text-slate-900' : 'text-slate-400 text-lg'}`}>
                  {loading ? '...' : formatNullableMetric(interactionsMetric)}
                </div>
                <div className="flex items-center gap-1 text-[11px] text-slate-600 font-bold mt-1">
                  <span>Engagement rate: {engagementRate}</span>
                </div>
              </div>
            </div>
          </div>

          {/* TWO COLUMN PERFORMANCE BREAKDOWN */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Daily Snapshot Trend (7 cols) */}
            <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Daily Reach &amp; Impressions Snapshots ({dateRange.toUpperCase()})</h3>
                  <p className="text-xs text-slate-500">Recorded from workspace and Graph API insight syncs</p>
                </div>
                <span className="text-[11px] font-mono text-[#1D64EC] bg-blue-50 px-2.5 py-0.5 rounded-full font-bold">
                  {snapshots.length} snapshot{snapshots.length === 1 ? '' : 's'}
                </span>
              </div>

              {snapshots.length === 0 ? (
                <div className="h-44 rounded-2xl bg-slate-50 border border-dashed border-slate-200 flex flex-col items-center justify-center text-center p-6 space-y-2">
                  <BarChart2 className="w-6 h-6 text-slate-300" />
                  <p className="text-xs font-semibold text-slate-600">
                    No daily insight snapshots recorded yet
                  </p>
                  <p className="text-[11px] text-slate-400 max-w-sm">
                    Click Sync Insights above to record an initial snapshot for your connected Instagram account.
                  </p>
                </div>
              ) : (
                <div className="pt-4 flex items-end justify-between h-44 gap-2 border-b border-slate-100 pb-2 overflow-x-auto">
                  {snapshots.slice(-14).map((snap) => {
                    const metric = typeof snap.reach === 'number' ? snap.reach : typeof snap.impressions === 'number' ? snap.impressions : 0;
                    const pct = maxReachSnap > 0 ? Math.max(8, Math.round((metric / maxReachSnap) * 100)) : 8;
                    return (
                      <div key={`${snap.accountId || ''}_${snap.date}`} className="flex-1 min-w-[28px] flex flex-col items-center gap-2 group">
                        <div className="text-[10px] text-slate-500 font-mono opacity-0 group-hover:opacity-100 transition-opacity">
                          {typeof snap.reach === 'number' ? snap.reach.toLocaleString() : 'N/A'}
                        </div>
                        <div
                          style={{ height: `${pct}%` }}
                          className="w-full rounded-t-xl bg-[#1D64EC] group-hover:bg-blue-700 transition-all"
                        />
                        <span className="text-[10px] font-mono font-medium text-slate-500 truncate max-w-full">
                          {snap.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Channel & Media Mix (5 cols) */}
            <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900">Workspace Channel Summary</h3>
              <div className="space-y-3 pt-1">
                {[
                  { label: 'Connected Accounts', value: accounts.filter(a => a.status === 'CONNECTED').length, total: accounts.length },
                  { label: 'Published Media (Workspace)', value: accountScopedPosts.filter(p => p.status === 'PUBLISHED').length, total: Math.max(1, accountScopedPosts.length) },
                  { label: 'Scheduled Posts Queue', value: accountScopedPosts.filter(p => p.status === 'SCHEDULED').length, total: Math.max(1, accountScopedPosts.length) },
                  { label: 'Accounts Engaged (API)', value: summary?.accountsEngaged ?? null, total: Math.max(1, summary?.accountsEngaged || 1) },
                ].map((item, idx) => {
                  const numVal = typeof item.value === 'number' ? item.value : 0;
                  const pct = typeof item.value === 'number' && item.total > 0 ? Math.min(100, Math.round((numVal / item.total) * 100)) : 0;
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">{item.label}</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {typeof item.value === 'number' ? item.value.toLocaleString() : 'Unavailable'}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className="h-full bg-[#1D64EC] rounded-full transition-all"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* COMMUNITY ENGAGEMENT & CONVERSATION METRICS */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Direct Message &amp; Comment Resolution Performance</h3>
                <p className="text-xs text-slate-500 mt-0.5">Measured strictly from synced Inbox threads and Comments moderation records</p>
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-200 self-start sm:self-auto">
                {totalThreads > 0 ? `${responseRate}% Response Rate` : '0 Threads Tracked'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                <div className="text-xs text-slate-500 font-medium">DM Threads Resolved</div>
                <div className="text-xl font-extrabold text-slate-900">{resolvedConversations} / {totalConversations}</div>
                <div className="text-[11px] text-slate-500 font-medium">Unread threads: {unreadConversations}</div>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                <div className="text-xs text-slate-500 font-medium">Comments Replied</div>
                <div className="text-xl font-extrabold text-slate-900">{repliedCommentsCount} / {totalCommentsCount}</div>
                <div className="text-[11px] text-slate-500">Public reply coverage</div>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                <div className="text-xs text-slate-500 font-medium">Account Status</div>
                <div className="text-xl font-extrabold text-slate-900">
                  {activeAccount ? activeAccount.status : `${accounts.length} Linked`}
                </div>
                <div className="text-[11px] text-slate-600 font-bold">
                  {activeAccount ? `@${activeAccount.username}` : 'Select an account to filter'}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
