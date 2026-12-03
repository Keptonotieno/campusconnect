import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  MessageCircle,
  Search,
  Send,
  EyeOff,
  Trash2,
  Check,
  Instagram,
  RefreshCw,
  ExternalLink
} from 'lucide-react';
import { safeExternalHref } from '../../lib/urlSafety';

export const CommentsPage: React.FC = () => {
  const {
    comments,
    syncComments,
    createManualComment,
    replyToComment,
    deleteComment,
    hideComment,
    selectedAccount,
    selectedAccountId,
    accounts,
    posts,
    setOAuthModalOpen,
    addToast
  } = useApp();

  const [filter, setFilter] = useState<'ALL' | 'UNREPLIED' | 'REPLIED' | 'FLAGGED' | 'HIDDEN'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});
  const [syncing, setSyncing] = useState(false);
  const [busyCommentId, setBusyCommentId] = useState<string | null>(null);
  const [showAddComment, setShowAddComment] = useState(false);
  const [newFromUser, setNewFromUser] = useState('');
  const [newCommentText, setNewCommentText] = useState('');
  const [newCommentPostId, setNewCommentPostId] = useState('');
  const [addingComment, setAddingComment] = useState(false);

  const accountFiltered = comments.filter((c) => {
    if (selectedAccountId !== 'all' && selectedAccount && c.accountId !== selectedAccount.id) {
      return false;
    }
    return true;
  });

  const filteredComments = accountFiltered.filter((c) => {
    if (filter === 'UNREPLIED' && c.status !== 'UNREPLIED' && c.status !== 'UNANSWERED') return false;
    if (filter === 'REPLIED' && c.status !== 'REPLIED') return false;
    if (filter === 'FLAGGED' && c.status !== 'FLAGGED') return false;
    if (filter === 'HIDDEN' && c.status !== 'HIDDEN') return false;
    if (searchTerm) {
      return (
        c.text.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.fromUsername.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }
    return true;
  });

  const targetAccount = selectedAccount || accounts.find(a => a.status === 'CONNECTED') || accounts[0] || null;
  const targetAccountPosts = targetAccount ? posts.filter(p => p.accountId === targetAccount.id) : posts;

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncComments(selectedAccountId !== 'all' ? selectedAccount?.id : undefined);
    } finally {
      setSyncing(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetAccount) {
      addToast('Account Required', 'Connect an Instagram account first.', 'info');
      return;
    }
    if (!newFromUser.trim() || !newCommentText.trim()) return;
    setAddingComment(true);
    try {
      await createManualComment({
        accountId: targetAccount.id,
        fromUsername: newFromUser.trim().replace(/^@/, ''),
        text: newCommentText.trim(),
        postId: newCommentPostId || undefined
      });
      setNewFromUser('');
      setNewCommentText('');
      setNewCommentPostId('');
      setShowAddComment(false);
    } catch (err: any) {
      addToast('Error', err?.message || 'Could not log comment.', 'error');
    } finally {
      setAddingComment(false);
    }
  };

  const handleSendReply = async (commentId: string) => {
    const text = replyInputs[commentId]?.trim();
    if (!text) return;
    setBusyCommentId(commentId);
    try {
      await replyToComment(commentId, text);
      setReplyInputs((prev) => ({ ...prev, [commentId]: '' }));
    } catch {
      // keep input on error so user doesn't lose draft reply
    } finally {
      setBusyCommentId(null);
    }
  };

  const handleToggleHide = async (commentId: string) => {
    setBusyCommentId(commentId);
    try {
      await hideComment(commentId);
    } finally {
      setBusyCommentId(null);
    }
  };

  const handleDelete = async (commentId: string) => {
    setBusyCommentId(commentId);
    try {
      await deleteComment(commentId);
    } finally {
      setBusyCommentId(null);
    }
  };

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-5xl mx-auto font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Instagram Comments Moderation</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor, moderate, and reply to audience comments across your feed posts
            {selectedAccount && ` for @${selectedAccount.username}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddComment(v => !v)}
            disabled={accounts.length === 0}
            className="px-3.5 py-1.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 disabled:opacity-50 text-xs font-bold text-white flex items-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Add Comment</span>
          </button>
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing || accounts.length === 0}
            className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#1D64EC] ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync Comments'}</span>
          </button>
          <span className="px-3 py-1.5 rounded-xl bg-blue-50 text-[#1D64EC] border border-blue-200/60 text-xs font-bold font-mono">
            {accountFiltered.length} total comments
          </span>
        </div>
      </div>

      {/* Add Comment Panel */}
      {showAddComment && targetAccount && (
        <form onSubmit={handleAddComment} className="p-4 rounded-2xl bg-white border border-blue-200 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900">
              Log Comment for @{targetAccount.username}
            </span>
            <button
              type="button"
              onClick={() => setShowAddComment(false)}
              className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={newFromUser}
              onChange={(e) => setNewFromUser(e.target.value)}
              placeholder="Commenter @username"
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#1D64EC]"
            />
            <select
              value={newCommentPostId}
              onChange={(e) => setNewCommentPostId(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC]"
            >
              <option value="">General account comment (optional post link)</option>
              {targetAccountPosts.map(p => (
                <option key={p.id} value={p.id}>
                  {(p.caption || 'Untitled post').slice(0, 48)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              required
              value={newCommentText}
              onChange={(e) => setNewCommentText(e.target.value)}
              placeholder="Enter comment text to moderate & reply to..."
              className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC]"
            />
            <button
              type="submit"
              disabled={addingComment || !newFromUser.trim() || !newCommentText.trim()}
              className="px-4 py-2 rounded-xl bg-[#1D64EC] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {addingComment ? 'Saving...' : 'Save Comment'}
            </button>
          </div>
        </form>
      )}

      {/* Filter and Search Bar */}
      <div className="p-3.5 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-1 w-full sm:w-auto overflow-x-auto">
          {(['ALL', 'UNREPLIED', 'REPLIED', 'FLAGGED', 'HIDDEN'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                filter === tab
                  ? 'bg-blue-50 text-[#1D64EC] border border-blue-200/60'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {tab === 'ALL' ? 'All Comments' : tab.charAt(0) + tab.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by username or comment..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
          />
        </div>
      </div>

      {/* Comments List */}
      {filteredComments.length === 0 ? (
        <div className="p-12 rounded-3xl bg-white border border-slate-200/90 shadow-xs text-center max-w-md mx-auto space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-500 mx-auto">
            <MessageCircle className="w-6 h-6 text-slate-400" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">No Comments Found</h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            {accounts.length === 0
              ? 'Connect an Instagram Business or Creator account to manage and reply to comments.'
              : 'Add a comment, click "Sync Comments", or adjust your filters.'}
          </p>
          {accounts.length === 0 && (
            <div className="pt-2">
              <button
                onClick={() => setOAuthModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-[#1D64EC] hover:bg-blue-700 text-white font-bold text-xs shadow-xs cursor-pointer"
              >
                Connect Instagram
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredComments.map((comment) => {
            const rawTs = comment.timestamp || comment.createdAt || '';
            const tsDate = rawTs ? new Date(rawTs) : null;
            const displayDate = tsDate && !Number.isNaN(tsDate.getTime()) ? tsDate.toLocaleString() : '—';
            const isUnreplied = comment.status === 'UNREPLIED' || comment.status === 'UNANSWERED';
            const isBusy = busyCommentId === comment.id;

            return (
              <div
                key={comment.id}
                className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    {comment.postThumbnail ? (
                      <img
                        src={comment.postThumbnail}
                        alt="Post"
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-xl object-cover ring-1 ring-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-slate-100 ring-1 ring-slate-200 shrink-0 flex items-center justify-center text-slate-400">
                        <Instagram className="w-5 h-5" />
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-xs text-slate-900">
                          @{comment.fromUsername}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isUnreplied
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : comment.status === 'REPLIED'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : comment.status === 'HIDDEN'
                                  ? 'bg-slate-100 text-slate-600 border border-slate-200'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {comment.status}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {displayDate}
                        </span>
                        {safeExternalHref(comment.postPermalink) && (
                          <a
                            href={safeExternalHref(comment.postPermalink)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#1D64EC] hover:underline"
                          >
                            <span>View Post</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>

                      <p className="text-xs text-slate-800 leading-relaxed font-medium">
                        &ldquo;{comment.text}&rdquo;
                      </p>
                    </div>
                  </div>

                  {/* Moderation Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => handleToggleHide(comment.id)}
                      disabled={isBusy}
                      className={`p-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                        comment.status === 'HIDDEN'
                          ? 'border-blue-200 bg-blue-50 text-[#1D64EC] hover:bg-blue-100'
                          : 'border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                      }`}
                      title={comment.status === 'HIDDEN' ? 'Unhide comment' : 'Hide comment on Instagram'}
                    >
                      {comment.status === 'HIDDEN' ? <Check className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      onClick={() => handleDelete(comment.id)}
                      disabled={isBusy}
                      className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 transition-colors cursor-pointer disabled:opacity-50"
                      title="Delete comment"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Replies Thread */}
                {comment.replies && comment.replies.length > 0 && (
                  <div className="pl-12 space-y-2 pt-2 border-t border-slate-100">
                    {comment.replies.map((reply) => {
                      const replyTs = reply.timestamp || reply.createdAt || '';
                      const replyDate = replyTs ? new Date(replyTs) : null;
                      return (
                        <div key={reply.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[#1D64EC]">
                              @{reply.authorUsername || reply.fromAccount || 'account'}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">
                              {replyDate && !Number.isNaN(replyDate.getTime())
                                ? replyDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                : '—'}
                            </span>
                          </div>
                          <p className="text-slate-700 leading-relaxed">{reply.text}</p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Inline Reply Input */}
                <div className="pl-12 pt-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={replyInputs[comment.id] || ''}
                    onChange={(e) => setReplyInputs((prev) => ({ ...prev, [comment.id]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSendReply(comment.id);
                      }
                    }}
                    placeholder={`Reply publicly to @${comment.fromUsername}...`}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
                  />
                  <button
                    onClick={() => void handleSendReply(comment.id)}
                    disabled={isBusy || !replyInputs[comment.id]?.trim()}
                    className="px-3.5 py-1.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                  >
                    <Send className="w-3 h-3" />
                    <span>{isBusy ? 'Sending...' : 'Reply'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
