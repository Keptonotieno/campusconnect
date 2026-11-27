import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Instagram,
  X,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
  Copy,
  Check
} from 'lucide-react';

export const InstagramOAuthModal: React.FC = () => {
  const {
    isOAuthModalOpen,
    setOAuthModalOpen,
    metaOAuthConfig,
    refreshAccounts,
    setSelectedAccountId,
    selectedUniversity,
    entryUniversityContext,
    addToast
  } = useApp();

  const [isAuthorizing, setIsAuthorizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const activeUni = selectedUniversity || entryUniversityContext;

  useEffect(() => {
    if (isOAuthModalOpen) {
      setIsAuthorizing(false);
      setErrorMsg(null);
    }
  }, [isOAuthModalOpen]);

  useEffect(() => {
    if (!isOAuthModalOpen) return;

    const handleOAuthMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!event.data || event.data.type !== 'META_OAUTH_RESULT') return;

      setIsAuthorizing(false);
      if (event.data.success) {
        const updatedList = await refreshAccounts();
        const firstNew = Array.isArray(event.data.accounts) ? event.data.accounts[0] : null;
        if (firstNew?.id) {
          setSelectedAccountId(firstNew.id);
        } else if (updatedList.length > 0) {
          setSelectedAccountId(updatedList[0].id);
        }
        addToast(
          'Instagram Connected',
          firstNew?.username
            ? `@${firstNew.username} connected via official Meta OAuth.`
            : 'Instagram Business account connected successfully.',
          'success'
        );
        setOAuthModalOpen(false);
      } else {
        const err = String(event.data.error || 'Meta OAuth authorization failed.');
        setErrorMsg(err);
        addToast('Connection Failed', err, 'error');
      }
    };

    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [isOAuthModalOpen, refreshAccounts, setSelectedAccountId, addToast, setOAuthModalOpen]);

  if (!isOAuthModalOpen) return null;

  const isConfigured = Boolean(metaOAuthConfig?.configured);
  const callbackUrl = metaOAuthConfig?.callbackUrl || `${window.location.origin}/api/instagram/oauth/callback`;
  const requiredScopes = metaOAuthConfig?.requiredScopes || [
    'instagram_basic',
    'instagram_content_publish',
    'instagram_manage_comments',
    'instagram_manage_insights',
    'instagram_manage_messages',
    'pages_show_list'
  ];

  const handleStartOAuth = async () => {
    setErrorMsg(null);
    setIsAuthorizing(true);

    try {
      const params = new URLSearchParams();
      if (activeUni?.id) params.set('universityId', activeUni.id);
      if (activeUni?.name) params.set('universityName', activeUni.name);

      const res = await fetch(`/api/instagram/oauth/url?${params.toString()}`, {
        credentials: 'include'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.authUrl) {
        setIsAuthorizing(false);
        setErrorMsg(data.message || 'Meta OAuth could not be initialized.');
        return;
      }

      const w = 620;
      const h = 720;
      const left = Math.max(0, window.screenX + (window.outerWidth - w) / 2);
      const top = Math.max(0, window.screenY + (window.outerHeight - h) / 2);

      const popup = window.open(
        data.authUrl,
        'meta_instagram_oauth',
        `width=${w},height=${h},left=${left},top=${top},noopener=no`
      );
      if (!popup || popup.closed) {
        window.location.assign(data.authUrl);
      }
    } catch (err: any) {
      setIsAuthorizing(false);
      setErrorMsg(err?.message || 'Unable to start Meta OAuth flow.');
    }
  };

  const handleCopyCallback = () => {
    try {
      void navigator.clipboard.writeText(callbackUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150 font-sans">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col text-slate-800 animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 flex items-center justify-center text-white shadow-xs">
              <Instagram className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-950 leading-tight">
                Connect Instagram Business Account
              </h3>
              <p className="text-[11px] text-slate-500">
                Official Meta OAuth 2.0 Graph API Authorization
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOAuthModalOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 flex items-start gap-2.5 text-[11px] text-slate-600 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[#1D64EC] shrink-0 mt-0.5" />
            <span>
              CampusConnect never requests or stores your Instagram password. Tokens are exchanged server-side with Meta, encrypted at rest, and scoped exclusively to your workspace.
            </span>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!isConfigured ? (
            <div className="p-4 rounded-2xl bg-amber-50/90 border border-amber-200 space-y-3 text-xs text-amber-900">
              <div className="flex items-start gap-2 font-bold">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>Meta App Credentials Required on Hosting Environment</span>
              </div>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                Live Instagram OAuth connection activates as soon as <code>META_APP_ID</code> and <code>META_APP_SECRET</code> are configured in your hosting environment variables or Admin Portal → Integrations.
              </p>
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
                  Authorized OAuth Redirect URI
                </div>
                <div className="flex items-center gap-1.5 bg-white border border-amber-200 rounded-lg px-2.5 py-1.5">
                  <code className="text-[10px] text-slate-700 truncate flex-1">{callbackUrl}</code>
                  <button
                    type="button"
                    onClick={handleCopyCallback}
                    className="p-1 rounded hover:bg-amber-100 text-amber-700 cursor-pointer"
                    title="Copy Redirect URI"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                Requested Meta Permissions
              </div>
              <div className="flex flex-wrap gap-1.5">
                {requiredScopes.map((scope) => (
                  <span
                    key={scope}
                    className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-700"
                  >
                    {scope}
                  </span>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Ensure your Instagram account is switched to a <strong>Business</strong> or <strong>Creator</strong> profile and linked to a Facebook Page you manage.
              </p>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setOAuthModalOpen(false)}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!isConfigured || isAuthorizing}
              onClick={handleStartOAuth}
              className="px-5 py-2.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
            >
              {isAuthorizing ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Waiting for Meta...</span>
                </>
              ) : (
                <>
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Authorize with Meta</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
