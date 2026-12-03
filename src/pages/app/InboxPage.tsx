import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Search,
  Send,
  Star,
  CheckCheck,
  Archive,
  MessageSquare,
  RefreshCw,
  AlertCircle,
  Paperclip
} from 'lucide-react';
import { safeExternalHref } from '../../lib/urlSafety';

function formatShortTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const InboxPage: React.FC = () => {
  const {
    accounts,
    selectedAccount,
    selectedAccountId,
    conversations,
    syncConversations,
    createManualConversation,
    selectedConversationId,
    setSelectedConversationId,
    sendMessage,
    markConversationRead,
    toggleImportantConversation,
    archiveConversation,
    addToast
  } = useApp();

  const [activeFilter, setActiveFilter] = useState<'ALL' | 'UNREAD' | 'IMPORTANT' | 'ARCHIVED'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [draftMessage, setDraftMessage] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [showAttachmentInput, setShowAttachmentInput] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [sending, setSending] = useState(false);
  const [showNewThread, setShowNewThread] = useState(false);
  const [newRecipientHandle, setNewRecipientHandle] = useState('');
  const [newInitialMessage, setNewInitialMessage] = useState('');
  const [creatingThread, setCreatingThread] = useState(false);

  const accountScoped = conversations.filter((c) => {
    if (selectedAccountId !== 'all' && selectedAccount && c.accountId !== selectedAccount.id) {
      return false;
    }
    return true;
  });

  const filteredConversations = accountScoped.filter((c) => {
    if (activeFilter === 'ARCHIVED') {
      if (!c.isArchived) return false;
    } else {
      if (c.isArchived) return false;
    }
    if (activeFilter === 'UNREAD' && c.unreadCount === 0) return false;
    if (activeFilter === 'IMPORTANT' && !c.isImportant) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return (
        c.customerUsername.toLowerCase().includes(q) ||
        (c.customerDisplayName || '').toLowerCase().includes(q) ||
        c.lastMessage.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const activeConv =
    filteredConversations.find((c) => c.id === selectedConversationId) ||
    filteredConversations[0] ||
    null;

  const activeConvAccount = activeConv ? accounts.find(a => a.id === activeConv.accountId) : null;
  const isManualConv = activeConvAccount?.authMode === 'MANUAL';
  const targetAccountForCreate = selectedAccount || accounts.find(a => a.status === 'CONNECTED') || accounts[0] || null;

  const isWindowExpired = (() => {
    if (isManualConv || !activeConv?.lastCustomerMessageAt) return false;
    const ms = Date.now() - new Date(activeConv.lastCustomerMessageAt).getTime();
    return Number.isFinite(ms) && ms > 24 * 3600 * 1000;
  })();

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncConversations(selectedAccountId !== 'all' ? selectedAccount?.id : undefined);
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetAccountForCreate || !newRecipientHandle.trim()) return;
    setCreatingThread(true);
    try {
      await createManualConversation({
        accountId: targetAccountForCreate.id,
        customerUsername: newRecipientHandle.trim().replace(/^@/, ''),
        initialMessage: newInitialMessage.trim() || undefined
      });
      setNewRecipientHandle('');
      setNewInitialMessage('');
      setShowNewThread(false);
    } catch (err: any) {
      addToast('Error', err?.message || 'Could not start thread.', 'error');
    } finally {
      setCreatingThread(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!draftMessage.trim() && !attachmentUrl.trim()) || !activeConv) return;
    setSending(true);
    try {
      await sendMessage(
        activeConv.id,
        draftMessage.trim(),
        attachmentUrl.trim()
          ? {
              url: attachmentUrl.trim(),
              type: /\.mp4(\?|$)/i.test(attachmentUrl.trim()) ? 'video' : 'image'
            }
          : undefined
      );
      setDraftMessage('');
      setAttachmentUrl('');
      setShowAttachmentInput(false);
    } catch {
      // Failed message persists with FAILED status in backend and is refreshed into thread; keep draft intact
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col md:flex-row overflow-hidden bg-slate-50 font-sans">
      {/* 1. CONVERSATIONS LIST (COLUMN 1) */}
      <div className="w-full md:w-80 lg:w-96 border-r border-slate-200 flex flex-col shrink-0 bg-white">
        {/* Inbox Header */}
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#1D64EC]" />
              <span>Direct Messages</span>
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowNewThread(v => !v)}
                disabled={accounts.length === 0}
                className="px-2.5 py-1 rounded-lg bg-[#1D64EC] hover:bg-blue-700 disabled:opacity-50 text-[11px] font-bold text-white cursor-pointer"
              >
                + Thread
              </button>
              <button
                type="button"
                onClick={handleSync}
                disabled={syncing || accounts.length === 0}
                className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 disabled:opacity-50 text-[11px] font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 text-[#1D64EC] ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing' : 'Sync'}</span>
              </button>
              <span className="text-[11px] text-slate-400 font-mono">
                {accountScoped.length}
              </span>
            </div>
          </div>

          {showNewThread && targetAccountForCreate && (
            <form onSubmit={handleCreateThread} className="p-2.5 rounded-xl bg-slate-50 border border-blue-200 space-y-2">
              <input
                type="text"
                required
                value={newRecipientHandle}
                onChange={(e) => setNewRecipientHandle(e.target.value)}
                placeholder="Recipient @username"
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#1D64EC]"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newInitialMessage}
                  onChange={(e) => setNewInitialMessage(e.target.value)}
                  placeholder="Initial message (optional)"
                  className="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                />
                <button
                  type="submit"
                  disabled={creatingThread || !newRecipientHandle.trim()}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1D64EC] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  {creatingThread ? '...' : 'Start'}
                </button>
              </div>
            </form>
          )}

          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search conversations..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
            />
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1 text-xs">
            {(['ALL', 'UNREAD', 'IMPORTANT', 'ARCHIVED'] as const).map((filter) => (
              <button
                key={filter}
                onClick={() => setActiveFilter(filter)}
                className={`flex-1 py-1.5 text-center rounded-xl font-bold text-[11px] transition-colors cursor-pointer ${
                  activeFilter === filter
                    ? 'bg-blue-50 text-[#1D64EC] border border-blue-200/60'
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                {filter === 'ALL' ? 'All' : filter.charAt(0) + filter.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Conversation Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {filteredConversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 space-y-2">
              <div>No direct messages found.</div>
              {accounts.length > 0 && (
                <button
                  type="button"
                  onClick={handleSync}
                  className="text-[#1D64EC] font-semibold hover:underline cursor-pointer"
                >
                  Sync from Instagram
                </button>
              )}
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isSelected = activeConv?.id === conv.id;
              const displayName = conv.customerDisplayName || conv.customerUsername;
              return (
                <div
                  key={conv.id}
                  onClick={() => {
                    setSelectedConversationId(conv.id);
                    if (conv.unreadCount > 0) void markConversationRead(conv.id);
                  }}
                  className={`p-3.5 flex items-start gap-3 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-blue-50/70 border-l-4 border-l-[#1D64EC]'
                      : 'hover:bg-slate-50/80 bg-white'
                  }`}
                >
                  <div className="relative shrink-0">
                    {conv.customerAvatar ? (
                      <img
                        src={conv.customerAvatar}
                        alt={displayName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover ring-1 ring-slate-200"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-bold text-xs flex items-center justify-center ring-1 ring-slate-200">
                        {conv.customerUsername.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    {conv.unreadCount > 0 && (
                      <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#1D64EC] ring-2 ring-white" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {displayName}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono shrink-0">
                        {formatShortTime(conv.lastMessageAt || conv.lastMessageTime)}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-400 font-mono truncate">
                      @{conv.customerUsername}
                    </div>

                    <p className={`text-xs truncate ${conv.unreadCount > 0 ? 'text-slate-950 font-bold' : 'text-slate-500'}`}>
                      {conv.lastMessage}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 2. CHAT THREAD (COLUMN 2) */}
      <div className="flex-1 flex flex-col bg-white overflow-hidden border-r border-slate-200">
        {activeConv ? (
          <>
            {/* Chat Header */}
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-white">
              <div className="flex items-center gap-3">
                {activeConv.customerAvatar ? (
                  <img
                    src={activeConv.customerAvatar}
                    alt={activeConv.customerDisplayName || activeConv.customerUsername}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full object-cover ring-1 ring-slate-200"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-bold text-xs flex items-center justify-center ring-1 ring-slate-200">
                    {activeConv.customerUsername.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-bold text-slate-900">
                      {activeConv.customerDisplayName || activeConv.customerUsername}
                    </h3>
                    <span className="text-[11px] text-slate-400 font-mono">@{activeConv.customerUsername}</span>
                  </div>
                  <div className={`text-[10px] font-medium flex items-center gap-1 ${isWindowExpired ? 'text-amber-600' : 'text-emerald-600'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${isWindowExpired ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                    <span>
                      {isManualConv
                        ? 'Manual Workspace Thread • Direct Inbox Active'
                        : isWindowExpired
                          ? 'Meta 24h response window expired — awaiting customer reply'
                          : 'Instagram Direct • Within 24h response window'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void toggleImportantConversation(activeConv.id);
                    addToast(
                      activeConv.isImportant ? 'Removed Important' : 'Marked Important',
                      `Conversation with @${activeConv.customerUsername} updated.`,
                      'info'
                    );
                  }}
                  title={activeConv.isImportant ? 'Remove from Important' : 'Mark as Important'}
                  className={`p-2 rounded-lg transition-colors cursor-pointer ${
                    activeConv.isImportant
                      ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                      : 'text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Star className={`w-4 h-4 ${activeConv.isImportant ? 'fill-amber-400' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void archiveConversation(activeConv.id);
                    addToast(
                      activeConv.isArchived ? 'Unarchived' : 'Conversation Archived',
                      `@${activeConv.customerUsername} thread updated.`,
                      'info'
                    );
                  }}
                  title={activeConv.isArchived ? 'Unarchive conversation' : 'Archive conversation'}
                  className={`p-2 rounded-lg transition-colors cursor-pointer ${
                    activeConv.isArchived
                      ? 'text-[#1D64EC] bg-blue-50 hover:bg-blue-100'
                      : 'text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Archive className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Messages Scroll Area */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/40">
              <div className="text-center my-3">
                <span className="px-3 py-1 rounded-full bg-white border border-slate-200 text-[10px] text-slate-400 font-mono shadow-2xs">
                  Connected with @{activeConv.customerUsername} via Instagram Direct
                </span>
              </div>

              {activeConv.messages.map((msg) => {
                const isBusiness = msg.sender === 'BUSINESS';
                const isFailed = msg.status === 'FAILED';
                const msgTs = msg.timestamp || msg.createdAt;

                return (
                  <div
                    key={msg.id}
                    className={`flex ${isBusiness ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-md p-3.5 rounded-2xl text-xs space-y-1.5 ${
                        isFailed
                          ? 'bg-rose-50 text-rose-900 border border-rose-200 rounded-br-xs shadow-2xs'
                          : isBusiness
                            ? 'bg-[#1D64EC] text-white rounded-br-xs shadow-xs'
                            : 'bg-white text-slate-800 border border-slate-200/90 rounded-bl-xs shadow-2xs'
                      }`}
                    >
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="space-y-1.5">
                          {msg.attachments.map((att, idx) => {
                            const safeHref = safeExternalHref(att.url, { allowRelativeApiFiles: true });
                            if (!safeHref) return null;
                            return att.type === 'image' ? (
                              <img
                                key={idx}
                                src={safeHref}
                                alt="Attachment"
                                className="rounded-xl max-h-48 object-cover border border-black/10"
                              />
                            ) : (
                              <a
                                key={idx}
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`block underline text-[11px] font-mono ${isBusiness && !isFailed ? 'text-blue-100' : 'text-[#1D64EC]'}`}
                              >
                                [{att.type.toUpperCase()} attachment]
                              </a>
                            );
                          })}
                        </div>
                      )}

                      {msg.text && <p className="leading-relaxed whitespace-pre-line">{msg.text}</p>}

                      {isFailed && (
                        <div className="flex items-center gap-1 text-[10px] font-bold text-rose-700 pt-0.5">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          <span>Delivery failed: {msg.errorMessage || 'Meta rejected this message'}</span>
                        </div>
                      )}

                      <div
                        className={`text-[10px] flex items-center justify-end gap-1 ${
                          isFailed
                            ? 'text-rose-500'
                            : isBusiness
                              ? 'text-blue-100'
                              : 'text-slate-400'
                        }`}
                      >
                        <span>{formatShortTime(msgTs)}</span>
                        {isBusiness && !isFailed && <CheckCheck className="w-3.5 h-3.5 stroke-[2.5]" />}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Optional attachment URL input */}
            {showAttachmentInput && (
              <div className="px-3.5 py-2 border-t border-slate-100 bg-slate-50 flex items-center gap-2">
                <input
                  type="url"
                  value={attachmentUrl}
                  onChange={(e) => setAttachmentUrl(e.target.value)}
                  placeholder="HTTPS image or MP4 attachment URL..."
                  className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => {
                    setAttachmentUrl('');
                    setShowAttachmentInput(false);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}

            {/* Input Box */}
            <form onSubmit={handleSend} className="p-3.5 border-t border-slate-200 bg-white flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAttachmentInput(!showAttachmentInput)}
                title="Attach image or video URL"
                className={`p-2.5 rounded-xl border transition-colors cursor-pointer ${
                  showAttachmentInput || attachmentUrl
                    ? 'bg-blue-50 border-blue-200 text-[#1D64EC]'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-800'
                }`}
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={draftMessage}
                onChange={(e) => setDraftMessage(e.target.value)}
                placeholder={
                  isManualConv
                    ? 'Send message in Instagram Direct workspace...'
                    : isWindowExpired
                      ? '24h window expired — Meta restricts replies until customer messages again'
                      : 'Reply to customer on Instagram Direct...'
                }
                className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
              />
              <button
                type="submit"
                disabled={sending || (!draftMessage.trim() && !attachmentUrl.trim())}
                className="p-2.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 disabled:opacity-50 text-white transition-colors cursor-pointer shadow-xs"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-xs">
            <MessageSquare className="w-8 h-8 text-slate-300 mb-2" />
            <span>Select a conversation to view customer messages</span>
          </div>
        )}
      </div>

      {/* 3. CUSTOMER DETAILS SIDEBAR (COLUMN 3) */}
      {activeConv && (
        <div className="hidden xl:block w-72 bg-white p-5 border-l border-slate-200 space-y-5 overflow-y-auto">
          <div className="text-center space-y-2 pb-4 border-b border-slate-100">
            {activeConv.customerAvatar ? (
              <img
                src={activeConv.customerAvatar}
                alt={activeConv.customerDisplayName || activeConv.customerUsername}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover mx-auto ring-2 ring-slate-200 shadow-xs"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-bold text-base flex items-center justify-center mx-auto ring-2 ring-slate-200 shadow-xs">
                {activeConv.customerUsername.slice(0, 2).toUpperCase()}
              </div>
            )}
            <h4 className="text-sm font-bold text-slate-900">
              {activeConv.customerDisplayName || activeConv.customerUsername}
            </h4>
            <div className="text-xs text-slate-500 font-mono">@{activeConv.customerUsername}</div>
          </div>

          <div className="space-y-3 text-xs">
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
              Thread Details
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-slate-600 gap-2">
                <span>Recipient ID:</span>
                <span className="font-mono text-slate-800 truncate">{activeConv.recipientIgId || '—'}</span>
              </div>
              <div className="flex items-center justify-between text-slate-600 gap-2">
                <span>Last Customer Msg:</span>
                <span className="font-mono text-slate-800">
                  {activeConv.lastCustomerMessageAt ? formatShortTime(activeConv.lastCustomerMessageAt) : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600 gap-2">
                <span>{isManualConv ? 'Workspace Mode:' : '24h Policy Window:'}</span>
                <span className={`font-bold ${isWindowExpired ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {isManualConv ? 'Manual Active' : isWindowExpired ? 'Expired' : 'Open'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
