import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Instagram,
  X,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
  Check
} from 'lucide-react';

export const InstagramOAuthModal: React.FC = () => {
  const {
    isOAuthModalOpen,
    setOAuthModalOpen,
    metaOAuthConfig,
    refreshAccounts,
    connectManualAccount,
    setSelectedAccountId,
    selectedUniversity,
    entryUniversityContext,
    addToast
  } = useApp();

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [accountType, setAccountType] = useState<'BUSINESS' | 'CREATOR'>('BUSINESS');
  const [followersInput, setFollowersInput] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isAuthorizing, setIsAuthorizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeUni = selectedUniversity || entryUniversityContext;

  useEffect(() => {
    if (isOAuthModalOpen) {
      setIsConnecting(false);
      setIsAuthorizing(false);
      setErrorMsg(null);
      setUsername(activeUni?.instagramHandle ? activeUni.instagramHandle.replace(/^@/, '') : '');
      setDisplayName(activeUni?.name ? `${activeUni.name} Campus` : '');
      setAccountType('BUSINESS');
      setFollowersInput('');
    }
  }, [isOAuthModalOpen, activeUni]);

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

  const isMetaConfigured = Boolean(metaOAuthConfig?.configured);

  const handleManualConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanHandle = username.trim().replace(/^@/, '');
    if (!cleanHandle || !/^[a-zA-Z0-9._]{2,40}$/.test(cleanHandle)) {
      setErrorMsg('Enter a valid Instagram @username (2–40 characters, letters, numbers, dots, or underscores).');
      return;
    }

    let followersCount: number | null = null;
    if (followersInput.trim()) {
      const parsed = Number(followersInput.replace(/,/g, '').trim());
      if (!Number.isFinite(parsed) || parsed < 0) {
        setErrorMsg('Followers count must be a positive number or left blank.');
        return;
      }
      followersCount = Math.floor(parsed);
    }

    setIsConnecting(true);
    try {
      await connectManualAccount({
        username: cleanHandle,
        displayName: displayName.trim() || undefined,
        accountType,
        followersCount,
        universityId: activeUni?.id,
        universityName: activeUni?.name
      });
      setOAuthModalOpen(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to connect Instagram account.');
    } finally {
      setIsConnecting(false);
    }
  };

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
                Connect Instagram Account
              </h3>
              <p className="text-[11px] text-slate-500">
                Add a Business or Creator profile directly to your dashboard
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

        <form onSubmit={handleManualConnect} className="p-6 space-y-4">
          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 flex items-start gap-2.5 text-[11px] text-slate-600 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[#1D64EC] shrink-0 mt-0.5" />
            <span>
              Connect any Instagram <strong>Business</strong> or <strong>Creator</strong> handle directly—no password or Meta developer setup required.
            </span>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Account Type Toggle */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700">
              Account Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['BUSINESS', 'CREATOR'] as const).map((type) => {
                const active = accountType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setAccountType(type)}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      active
                        ? 'bg-blue-50 border-[#1D64EC] text-[#1D64EC]'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" />}
                    <span>{type === 'BUSINESS' ? 'Business' : 'Creator'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Handle */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700">
              Instagram Username <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400">@</span>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="stanford2031"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3.5 py-2.5 text-xs font-mono text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D64EC] focus:bg-white transition-all"
                autoFocus
              />
            </div>
          </div>

          {/* Optional Display Name & Followers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Campus Official"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D64EC] focus:bg-white transition-all"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Followers (optional)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={followersInput}
                onChange={(e) => setFollowersInput(e.target.value)}
                placeholder="e.g. 12400"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D64EC] focus:bg-white transition-all"
              />
            </div>
          </div>

          {isMetaConfigured && (
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                Have Meta developer OAuth enabled?
              </span>
              <button
                type="button"
                disabled={isAuthorizing}
                onClick={handleStartOAuth}
                className="text-xs font-bold text-[#1D64EC] hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                {isAuthorizing ? (
                  <>
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    <span>Authorizing...</span>
                  </>
                ) : (
                  <>
                    <ExternalLink className="w-3 h-3" />
                    <span>Connect via Meta OAuth</span>
                  </>
                )}
              </button>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setOAuthModalOpen(false)}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isConnecting || !username.trim()}
              className="px-5 py-2.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
            >
              {isConnecting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Connecting...</span>
                </>
              ) : (
                <>
                  <Instagram className="w-3.5 h-3.5" />
                  <span>Connect Account</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

