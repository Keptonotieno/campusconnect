import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Instagram,
  Plus,
  RefreshCw,
  Unlink,
  AlertTriangle,
  MessageSquare,
  ShieldAlert
} from 'lucide-react';
import { InstagramAccount } from '../../types';

function formatMetric(val: number | null | undefined): string {
  return typeof val === 'number' ? val.toLocaleString() : 'Unavailable';
}

function formatDateTime(iso?: string): string {
  if (!iso) return 'Not synced yet';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export const AccountsPage: React.FC = () => {
  const { accounts, disconnectAccount, reconnectAccount, refreshAccount, setOAuthModalOpen, navigateTo } = useApp();
  const [disconnectCandidate, setDisconnectCandidate] = useState<InstagramAccount | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  const displayAccounts = accounts;

  const handleRefresh = async (id: string) => {
    setRefreshingId(id);
    try {
      await refreshAccount(id);
    } finally {
      setRefreshingId(null);
    }
  };

  const confirmDisconnect = async () => {
    if (!disconnectCandidate) return;
    const targetId = disconnectCandidate.id;
    setDisconnectCandidate(null);
    await disconnectAccount(targetId);
  };

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-5xl mx-auto font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Connected Instagram Accounts</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage your connected Instagram Business &amp; Creator accounts, workspace capabilities, and account status
          </p>
        </div>

        <button
          onClick={() => setOAuthModalOpen(true)}
          className="px-4 py-2 rounded-xl bg-[#1D64EC] hover:bg-blue-700 text-white font-bold text-xs shadow-xs flex items-center gap-2 transition-all cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Connect Instagram Account</span>
        </button>
      </div>

      {/* Empty State */}
      {displayAccounts.length === 0 ? (
        <div className="p-12 rounded-3xl bg-white border border-slate-200/90 shadow-xs flex flex-col items-center text-center max-w-lg mx-auto space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 flex items-center justify-center text-white shadow-md">
            <Instagram className="w-9 h-9" />
          </div>

          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900">
              No Instagram Accounts Linked
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Connect your Instagram Business or Creator account to manage publishing, scheduled queues, comment moderation, direct messages, and insights.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center gap-2.5">
            <button
              onClick={() => setOAuthModalOpen(true)}
              className="px-6 py-2.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-500/20 transition-all cursor-pointer flex items-center gap-2"
            >
              <Instagram className="w-4 h-4" />
              <span>Connect Instagram Account</span>
            </button>
          </div>
        </div>
      ) : (
        /* Accounts List */
        <div className="space-y-4">
          {displayAccounts.map((acct) => {
            const isManual = acct.authMode === 'MANUAL';
            const isExpired = acct.status === 'EXPIRED';
            const isDisconnected = acct.status === 'DISCONNECTED';
            const needsOAuth = !isManual && (isExpired || isDisconnected || !acct.igUserId || acct.authMode !== 'META_OAUTH');

            return (
              <div
                key={acct.id}
                className="p-6 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-5"
              >
                {/* Top row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
                  <div className="flex items-center gap-4">
                    <div className="relative">
                      {acct.profilePictureUrl ? (
                        <img
                          src={acct.profilePictureUrl}
                          alt={acct.username}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                          className="w-14 h-14 rounded-full object-cover ring-2 ring-blue-500/20 shadow-xs bg-slate-100"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 flex items-center justify-center text-white font-black text-base ring-2 ring-blue-500/20 shadow-xs">
                          {(acct.username || 'IG').slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 flex items-center justify-center text-white shadow-2xs">
                        <Instagram className="w-3 h-3" />
                      </div>
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-extrabold text-slate-900">@{acct.username}</h3>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-50 text-[#1D64EC] border border-blue-200 font-bold">
                          {acct.accountType || 'BUSINESS'}
                        </span>
                        <span
                          className={`flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            acct.status === 'CONNECTED'
                              ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                              : acct.status === 'EXPIRING_SOON'
                                ? 'text-amber-700 bg-amber-50 border-amber-200'
                                : 'text-rose-700 bg-rose-50 border-rose-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              acct.status === 'CONNECTED'
                                ? 'bg-emerald-500'
                                : acct.status === 'EXPIRING_SOON'
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500'
                            }`}
                          />
                          <span>{acct.status}</span>
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {acct.displayName || acct.username} ·{' '}
                        <span className="tabular-nums text-slate-800 font-bold">{formatMetric(acct.followersCount)}</span>{' '}
                        {typeof acct.followersCount === 'number' ? 'followers' : isManual ? 'followers (not set)' : 'followers (API pending)'} ·{' '}
                        <span className="tabular-nums text-slate-800 font-bold">{formatMetric(acct.mediaCount)}</span>{' '}
                        posts
                      </p>
                    </div>
                  </div>

                  {/* Status and Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    {isManual && isDisconnected && (
                      <button
                        onClick={() => void reconnectAccount(acct.id)}
                        className="px-3 py-1.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reconnect</span>
                      </button>
                    )}

                    {needsOAuth && (
                      <button
                        onClick={() => setOAuthModalOpen(true)}
                        className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Reauthorize via Meta</span>
                      </button>
                    )}

                    <button
                      onClick={() => handleRefresh(acct.id)}
                      disabled={refreshingId === acct.id}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs text-slate-700 font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${refreshingId === acct.id ? 'animate-spin' : ''}`} />
                      <span>{refreshingId === acct.id ? 'Checking...' : 'Check Health'}</span>
                    </button>

                    <button
                      onClick={() => navigateTo('/app/inbox')}
                      className="px-3 py-1.5 rounded-xl bg-blue-50 text-[#1D64EC] hover:bg-blue-100/80 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Messages</span>
                    </button>

                    {!isDisconnected && (
                      <button
                        onClick={() => setDisconnectCandidate(acct)}
                        className="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50/60 hover:bg-rose-100/80 text-xs text-rose-700 font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        <span>Disconnect</span>
                      </button>
                    )}
                  </div>
                </div>

                {acct.syncError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">Sync Notice: </span>
                      <span>{acct.syncError}</span>
                    </div>
                  </div>
                )}

                {/* Session details and capabilities */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                      Connection &amp; Token Health
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Connection Mode:</span>
                      <span className="text-slate-900 font-mono font-bold">
                        {acct.authMode === 'META_OAUTH'
                          ? 'Meta Graph OAuth 2.0'
                          : acct.authMode === 'MANUAL'
                            ? 'Manual Workspace Account'
                            : 'Not Authenticated'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>IG User ID:</span>
                      <span className="text-slate-900 font-mono font-semibold">
                        {acct.igUserId || (isManual ? 'Dashboard Profile' : 'Awaiting OAuth')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Last Synced:</span>
                      <span className="text-slate-900 font-medium tabular-nums">
                        {formatDateTime(acct.lastSyncedAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Token Expires:</span>
                      <span className="text-slate-900 font-bold tabular-nums">
                        {acct.tokenExpiresAt
                          ? formatDateTime(acct.tokenExpiresAt)
                          : isManual
                            ? 'Not Required (Manual)'
                            : 'Not Authorized'}
                      </span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                      {isManual ? 'Enabled Workspace Capabilities' : 'Granted Meta Permissions'}
                    </div>
                    {acct.permissions && acct.permissions.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {acct.permissions.map((perm) => (
                          <span
                            key={perm}
                            className="text-[10px] px-2 py-0.5 rounded-md bg-white text-slate-700 border border-slate-200 font-mono font-medium shadow-2xs"
                          >
                            {perm}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-600 bg-white border border-slate-200/80 rounded-xl p-3">
                        Workspace publishing, scheduling, comments moderation, and direct message inbox active.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Disconnect Warning Modal */}
      {disconnectCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl text-left space-y-4 animate-in zoom-in-95 duration-150">
            <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>

            <div>
              <h3 className="text-base font-bold text-slate-900">
                Disconnect @{disconnectCandidate.username}?
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Disconnecting marks this account inactive in your workspace and pauses automated publishing.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                <span>Direct message synchronization will stop</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                <span>Scheduled posts for this account will not publish</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                <span>Audience reach &amp; interaction sync will pause</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                onClick={() => setDisconnectCandidate(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Keep Connected
              </button>
              <button
                onClick={confirmDisconnect}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors cursor-pointer"
              >
                Yes, Disconnect Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
