import React from 'react';
import { useApp } from '../../context/AppContext';
import { Check, AlertTriangle, MessageSquare, MessageCircle, Bell } from 'lucide-react';

function formatTimestamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export const NotificationsPage: React.FC = () => {
  const {
    notifications,
    markAllNotificationsRead,
    markNotificationRead,
    navigateTo
  } = useApp();

  const renderIcon = (type: string) => {
    if (type === 'PUBLISH_FAILED' || type === 'ACTION_REQUIRED' || type === 'ACCOUNT_STATUS') {
      return (
        <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 mt-0.5">
          <AlertTriangle className="w-4 h-4" />
        </div>
      );
    }
    if (type === 'NEW_MESSAGE' || type === 'MESSAGE') {
      return (
        <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#1D64EC] flex items-center justify-center shrink-0 mt-0.5">
          <MessageSquare className="w-4 h-4" />
        </div>
      );
    }
    if (type === 'NEW_COMMENT' || type === 'COMMENT' || type === 'MENTION') {
      return (
        <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0 mt-0.5">
          <MessageCircle className="w-4 h-4" />
        </div>
      );
    }
    return (
      <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
        <Check className="w-4 h-4 stroke-[3]" />
      </div>
    );
  };

  return (
    <div className="p-8 max-w-5xl mx-auto font-sans space-y-6">
      <div className="flex items-center justify-between pb-2">
        <h2 className="text-base font-bold text-slate-900 tracking-tight">Notifications</h2>
        <button
          onClick={() => void markAllNotificationsRead()}
          disabled={notifications.length === 0}
          className="text-xs font-semibold text-[#1D64EC] hover:underline disabled:opacity-40 cursor-pointer"
        >
          Mark all read
        </button>
      </div>

      {/* Notifications list */}
      <div className="space-y-4 max-w-3xl mx-auto">
        {notifications.length === 0 ? (
          <div className="p-12 rounded-3xl bg-white border border-slate-200/90 shadow-xs text-center max-w-md mx-auto space-y-2">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-[#1D64EC] flex items-center justify-center mx-auto">
              <Bell className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">No notifications yet</h3>
            <p className="text-xs text-slate-500">You&apos;re all caught up! New publishing events, webhooks, and account alerts will appear here.</p>
          </div>
        ) : (
          notifications.map((item) => (
            <div
              key={item.id}
              onClick={() => {
                if (!item.read) void markNotificationRead(item.id);
                if (item.link) navigateTo(item.link);
              }}
              className={`p-5 rounded-2xl bg-white border shadow-xs flex items-start justify-between gap-4 transition-colors cursor-pointer ${
                item.read ? 'border-slate-200/80' : 'border-blue-200 bg-blue-50/20'
              }`}
            >
              <div className="flex items-start gap-4">
                {renderIcon(item.type)}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-950">{item.title}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                      {item.type}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed max-w-xl">
                    {item.message}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 pt-0.5">
                <span className="text-[11px] text-slate-400 font-mono">
                  {formatTimestamp(item.createdAt)}
                </span>
                {!item.read && (
                  <span className="w-2 h-2 rounded-full bg-[#1D64EC]" />
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
