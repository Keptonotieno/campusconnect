import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { User, Lock, Bell, Trash2, AlertTriangle } from 'lucide-react';

export const SettingsPage: React.FC = () => {
  const {
    business,
    currentUser,
    updateBusiness,
    updateUserProfile,
    preferences,
    savePreferences,
    deleteUserAccount,
    navigateTo,
    addToast
  } = useApp();

  const [activeTab, setActiveTab] = useState<'PROFILE' | 'SECURITY' | 'NOTIFICATIONS' | 'ACCOUNT'>(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const tabParam = sp.get('tab')?.toUpperCase();
      if (tabParam === 'NOTIFICATIONS') return 'NOTIFICATIONS';
      if (tabParam === 'SECURITY') return 'SECURITY';
      if (tabParam === 'ACCOUNT') return 'ACCOUNT';
    }
    return 'PROFILE';
  });

  useEffect(() => {
    const handleUrlChange = () => {
      const sp = new URLSearchParams(window.location.search);
      const tabParam = sp.get('tab')?.toUpperCase();
      if (tabParam === 'NOTIFICATIONS') setActiveTab('NOTIFICATIONS');
      else if (tabParam === 'SECURITY') setActiveTab('SECURITY');
      else if (tabParam === 'ACCOUNT') setActiveTab('ACCOUNT');
      else if (tabParam === 'PROFILE') setActiveTab('PROFILE');
    };

    window.addEventListener('popstate', handleUrlChange);
    return () => window.removeEventListener('popstate', handleUrlChange);
  }, []);

  // Form states
  const [bizName, setBizName] = useState(business?.name || 'CampusConnect Workspace');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [isSendingReset, setIsSendingReset] = useState(false);

  // Password Change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Notifications preference toggles (strictly persisted in SQLite via /api/users/preferences)
  const [accountAlerts, setAccountAlerts] = useState<boolean>(preferences?.accountAlerts ?? true);
  const [publishingAlerts, setPublishingAlerts] = useState<boolean>(preferences?.publishingAlerts ?? true);
  const [isSavingNotifications, setIsSavingNotifications] = useState(false);

  // Account Deletion state
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (business?.name) setBizName(business.name);
    if (currentUser?.email) setEmail(currentUser.email);
    if (currentUser?.phone !== undefined) setPhone(currentUser.phone || '');
  }, [business?.name, currentUser?.email, currentUser?.phone]);

  useEffect(() => {
    if (preferences) {
      setAccountAlerts(preferences.accountAlerts);
      setPublishingAlerts(preferences.publishingAlerts);
    }
  }, [preferences]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateBusiness({ name: bizName });
    updateUserProfile({ name: bizName, email, phone });
  };

  const handleSaveNotifications = async () => {
    setIsSavingNotifications(true);
    try {
      await savePreferences({ accountAlerts, publishingAlerts });
    } catch {
      // toast emitted by savePreferences
    } finally {
      setIsSavingNotifications(false);
    }
  };

  const handleSendResetEmail = async () => {
    const targetEmail = (currentUser?.email || email || '').trim();
    if (!targetEmail) {
      addToast('Email Missing', 'Please save an email address on your profile first.', 'error');
      return;
    }
    setIsSendingReset(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: targetEmail,
          universityId: currentUser?.universityId || currentUser?.universitySlug
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        addToast('Dispatch Failed', data.message || 'Could not dispatch reset email.', 'error');
      } else {
        addToast('Reset Link Sent', data.message || `Password reset email sent to ${targetEmail}.`, 'info');
      }
    } catch {
      addToast('Network Issue', 'Could not reach password reset service.', 'error');
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (!currentPassword || !newPassword) {
      setPasswordError('Current password and new password are required.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    setIsChangingPassword(true);
    try {
      const res = await fetch('/api/users/change-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPasswordError(data.message || 'Could not update password.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      addToast('Password Updated', data.message || 'Please sign in with your new password.', 'success');
      navigateTo('/login');
    } catch {
      setPasswordError('Network error while updating password.');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleDeleteWorkspaceAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePassword.trim()) {
      setDeleteError('Please enter your current password to confirm permanent deletion.');
      return;
    }
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteUserAccount(deletePassword);
    } catch (err: any) {
      setDeleteError(err?.message || 'Account deletion failed.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="p-6 sm:p-8 max-w-6xl mx-auto font-sans space-y-6 relative">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
          Settings
        </h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-start">
        {/* Left Sub-nav */}
        <div className="md:col-span-4 space-y-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('PROFILE')}
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'PROFILE'
                ? 'bg-white shadow-xs text-[#1D64EC] border border-slate-200/90'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
            }`}
          >
            <User className="w-4 h-4 text-slate-500" />
            <span>Profile</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('SECURITY')}
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'SECURITY'
                ? 'bg-white shadow-xs text-[#1D64EC] border border-slate-200/90'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
            }`}
          >
            <Lock className="w-4 h-4 text-slate-500" />
            <span>Security</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('NOTIFICATIONS')}
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'NOTIFICATIONS'
                ? 'bg-white shadow-xs text-[#1D64EC] border border-slate-200/90 font-bold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
            }`}
          >
            <Bell className="w-4 h-4 text-[#1D64EC]" />
            <span>Notifications</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ACCOUNT')}
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'ACCOUNT'
                ? 'bg-white shadow-xs text-[#1D64EC] border border-slate-200/90'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
            }`}
          >
            <Trash2 className="w-4 h-4 text-slate-500" />
            <span>Account</span>
          </button>
        </div>

        {/* Right Content Card */}
        <div className="md:col-span-8 bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/90 shadow-2xs">
          {/* ================= NOTIFICATIONS TAB ================= */}
          {activeTab === 'NOTIFICATIONS' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div>
                <h2 className="text-xl font-bold text-slate-950 tracking-tight">
                  Email notifications
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Everything also appears under Notifications in your dashboard. Choose what to get by email to{' '}
                  <strong className="text-slate-800 font-semibold">{currentUser?.email || 'your account email'}</strong>.
                </p>
              </div>

              <div className="border border-slate-200/90 rounded-2xl divide-y divide-slate-100 overflow-hidden bg-white">
                {/* 1. Account alerts */}
                <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Account alerts
                    </h3>
                    <p className="text-xs text-slate-500">
                      When an Instagram account is connected, disconnected or needs reconnecting.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAccountAlerts(!accountAlerts)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      accountAlerts ? 'bg-[#1D64EC]' : 'bg-slate-200'
                    }`}
                    role="switch"
                    aria-checked={accountAlerts}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        accountAlerts ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 2. Publishing */}
                <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Publishing
                    </h3>
                    <p className="text-xs text-slate-500">
                      When a scheduled or live post goes live or requires attention.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPublishingAlerts(!publishingAlerts)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      publishingAlerts ? 'bg-[#1D64EC]' : 'bg-slate-200'
                    }`}
                    role="switch"
                    aria-checked={publishingAlerts}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        publishingAlerts ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 3. Security (Always on) */}
                <div className="p-4 sm:p-5 flex items-center justify-between gap-4 bg-slate-50/30">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Security
                    </h3>
                    <p className="text-xs text-slate-500">
                      Password and sign-in email changes. Always sent, to keep your account safe.
                    </p>
                  </div>
                  <div className="shrink-0">
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                      Always on
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={isSavingNotifications}
                  onClick={handleSaveNotifications}
                  className="px-6 py-2.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 active:scale-98 text-white font-semibold text-xs shadow-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSavingNotifications ? 'Saving...' : 'Save preferences'}
                </button>
              </div>
            </div>
          )}

          {/* ================= PROFILE TAB ================= */}
          {activeTab === 'PROFILE' && (
            <form onSubmit={handleSaveProfile} className="space-y-6 animate-in fade-in duration-150">
              <div>
                <h2 className="text-xl font-bold text-slate-950">Profile</h2>
                <p className="text-xs text-slate-500 mt-1">
                  The name and contact details for your business account.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Business name
                </label>
                <input
                  type="text"
                  required
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC] focus:ring-1 focus:ring-[#1D64EC]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Sign-in email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC] focus:ring-1 focus:ring-[#1D64EC]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Phone <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder=""
                    className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC] focus:ring-1 focus:ring-[#1D64EC]"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-[#1D64EC] hover:bg-blue-700 text-white font-semibold text-xs shadow-sm transition-colors cursor-pointer"
                >
                  Save changes
                </button>
              </div>
            </form>
          )}

          {/* ================= SECURITY TAB ================= */}
          {activeTab === 'SECURITY' && (
            <div className="space-y-6 text-xs animate-in fade-in duration-150">
              <div>
                <h2 className="text-xl font-bold text-slate-950">Security</h2>
                <p className="text-slate-500 mt-1">Manage passwords and login methods.</p>
              </div>

              <form onSubmit={handleChangePassword} className="space-y-4 p-4 rounded-2xl border border-slate-200 bg-slate-50/50">
                <div>
                  <div className="font-bold text-slate-900">Change password</div>
                  <div className="text-slate-500 text-[11px] mt-0.5">
                    Update your password directly. Updating your password signs out existing sessions.
                  </div>
                </div>
                {passwordError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                    {passwordError}
                  </div>
                )}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Current password</label>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                      className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">New password</label>
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm new password</label>
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                        className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#1D64EC]"
                      />
                    </div>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isChangingPassword}
                    className="px-5 py-2 rounded-xl bg-[#1D64EC] hover:bg-blue-700 text-white font-semibold text-xs shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isChangingPassword ? 'Updating...' : 'Update password'}
                  </button>
                </div>
              </form>

              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSendingReset}
                  onClick={handleSendResetEmail}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSendingReset ? 'Sending reset email...' : 'Send password reset email'}
                </button>
              </div>
            </div>
          )}

          {/* ================= ACCOUNT TAB ================= */}
          {activeTab === 'ACCOUNT' && (
            <div className="space-y-4 text-xs animate-in fade-in duration-150">
              <div>
                <h2 className="text-xl font-bold text-slate-950">Account</h2>
                <p className="text-slate-500 mt-1">Workspace account and permanent data deletion.</p>
              </div>
              <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/50 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-bold text-rose-900">Delete workspace &amp; account</div>
                    <div className="text-slate-600 text-[11px]">
                      Permanently deletes your account, preferences, connected Instagram tokens, scheduled posts, comments, and conversations.
                    </div>
                  </div>
                  {!showDeleteConfirm && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteConfirm(true);
                        setDeleteError(null);
                      }}
                      className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs cursor-pointer shrink-0"
                    >
                      Delete Account
                    </button>
                  )}
                </div>

                {showDeleteConfirm && (
                  <form onSubmit={handleDeleteWorkspaceAccount} className="pt-3 border-t border-rose-200 space-y-3">
                    <div className="flex items-center gap-2 text-rose-800 font-bold">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Confirm permanent account deletion</span>
                    </div>
                    {deleteError && (
                      <div className="p-2.5 rounded-lg bg-rose-100 border border-rose-300 text-rose-800 font-semibold">
                        {deleteError}
                      </div>
                    )}
                    <input
                      type="password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Enter your current password to confirm..."
                      required
                      className="w-full bg-white border border-rose-300 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowDeleteConfirm(false);
                          setDeletePassword('');
                          setDeleteError(null);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isDeleting}
                        className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                      >
                        {isDeleting ? 'Deleting...' : 'Permanently Delete'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
