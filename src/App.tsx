import React, { Suspense, lazy, useState, useEffect } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { AppSidebar } from './components/layout/AppSidebar';
import { AppHeader } from './components/layout/AppHeader';
import { MobileNav } from './components/layout/MobileNav';
import { ToastContainer } from './components/common/ToastContainer';
import { CommandPalette } from './components/common/CommandPalette';
import { InstagramOAuthModal } from './components/common/InstagramOAuthModal';
import { SupportWidget } from './components/common/SupportWidget';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { Building2, ExternalLink } from 'lucide-react';
import { University } from './types';
import { applyRouteMeta } from './services/metaTagsService';

// Lightweight Eager Pages
import { LandingPage } from './pages/public/LandingPage';
import {
  TermsPage,
  PrivacyPage,
  ForgotPasswordPage,
  DataDeletionPage,
  VerifyEmailPage,
  ResetPasswordPage
} from './pages/public/StaticPages';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';

// Lazy-loaded Heavy Portal & Workspace Pages (Code Splitting)
const UniversityCommunityPage = lazy(() =>
  import('./pages/public/UniversityCommunityPage').then(m => ({ default: m.UniversityCommunityPage }))
);
const CampusesDirectoryPage = lazy(() =>
  import('./pages/public/CampusesDirectoryPage').then(m => ({ default: m.CampusesDirectoryPage }))
);
const StudentDashboardPage = lazy(() =>
  import('./pages/student/StudentDashboardPage').then(m => ({ default: m.StudentDashboardPage }))
);
const SubmitPhotoPage = lazy(() =>
  import('./pages/student/SubmitPhotoPage').then(m => ({ default: m.SubmitPhotoPage }))
);
const OnboardingPage = lazy(() =>
  import('./pages/student/OnboardingPage').then(m => ({ default: m.OnboardingPage }))
);
const AdminPortalPage = lazy(() =>
  import('./pages/admin/AdminPortalPage').then(m => ({ default: m.AdminPortalPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/app/DashboardPage').then(m => ({ default: m.DashboardPage }))
);
const InboxPage = lazy(() =>
  import('./pages/app/InboxPage').then(m => ({ default: m.InboxPage }))
);
const CommentsPage = lazy(() =>
  import('./pages/app/CommentsPage').then(m => ({ default: m.CommentsPage }))
);
const InsightsPage = lazy(() =>
  import('./pages/app/InsightsPage').then(m => ({ default: m.InsightsPage }))
);
const AccountsPage = lazy(() =>
  import('./pages/app/AccountsPage').then(m => ({ default: m.AccountsPage }))
);
const NotificationsPage = lazy(() =>
  import('./pages/app/NotificationsPage').then(m => ({ default: m.NotificationsPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/app/SettingsPage').then(m => ({ default: m.SettingsPage }))
);

const PageLoader: React.FC = () => (
  <div className="min-h-[60vh] flex items-center justify-center p-6">
    <div className="flex items-center gap-3 text-slate-500 text-xs font-semibold">
      <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
      <span>Loading...</span>
    </div>
  </div>
);

const AppContent: React.FC = () => {
  const {
    currentRoute,
    navigateTo,
    isAuthenticated,
    getUniversityBySlug,
    fetchCampusBySlug,
    universities
  } = useApp();

  // 1. Identify if the current URL explicitly requests a specific campus portal
  const requestedCampusSlug = (() => {
    const pathOnly = (currentRoute || (typeof window !== 'undefined' ? window.location.pathname : '/')).split('?')[0];
    const firstSegment = pathOnly.replace(/^\//, '').split('/')[0];
    const reservedRoutes = ['admin', 'login', 'register', 'terms', 'privacy', 'data-deletion', 'forgot-password', 'verify', 'reset-password', 'app', 'business', 'student', 'campuses', 'schools', 'my-submissions'];

    // Dedicated auth, admin, and app routes take precedence - never render community landing page over them
    if (reservedRoutes.includes(firstSegment)) {
      return null;
    }

    const sanitizeSlug = (val: string | null | undefined): string | null => {
      if (!val) return null;
      let s = val.trim();
      try {
        s = decodeURIComponent(s);
      } catch {}
      if (s.includes('/ig/')) {
        s = s.split('/ig/')[1];
      } else if (s.includes('/u/')) {
        s = s.split('/u/')[1];
      } else if (s.includes('/university/')) {
        s = s.split('/university/')[1];
      } else if (s.includes('/submit/')) {
        s = s.split('/submit/')[1];
      }
      return s.split('/')[0].split('?')[0].split('#')[0].replace(/^@/, '').trim() || null;
    };

    if (currentRoute.startsWith('/ig/')) {
      return sanitizeSlug(currentRoute.replace('/ig/', ''));
    }
    if (currentRoute.startsWith('/u/')) {
      return sanitizeSlug(currentRoute.replace('/u/', ''));
    }
    if (currentRoute.startsWith('/university/')) {
      return sanitizeSlug(currentRoute.replace('/university/', ''));
    }
    if (currentRoute.startsWith('/submit/')) {
      return sanitizeSlug(currentRoute.replace('/submit/', ''));
    }

    const sp = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const rawParam = sp?.get('uni') || sp?.get('university') || sp?.get('campus') || sp?.get('slug') || sp?.get('url');
    if (rawParam) {
      const extracted = sanitizeSlug(rawParam);
      if (extracted) return extracted;
    }

    if (pathOnly === '/' || pathOnly === '') {
      return null;
    }

    // Ignore static asset / metadata paths like /favicon.ico, /robots.txt, /manifest.json
    if (/\.[a-z0-9]{1,8}$/i.test(firstSegment)) {
      return null;
    }

    return sanitizeSlug(firstSegment);
  })();

  // Asynchronous remote resolution state for direct university links
  const [asyncResolvedCampus, setAsyncResolvedCampus] = useState<University | null>(null);
  const [isResolvingRemote, setIsResolvingRemote] = useState<boolean>(false);
  const [hasAttemptedFetch, setHasAttemptedFetch] = useState<boolean>(false);

  // Synchronously check local state
  const localMatchedUniversity = requestedCampusSlug ? getUniversityBySlug(requestedCampusSlug) : undefined;

  useEffect(() => {
    if (!requestedCampusSlug) {
      setAsyncResolvedCampus(null);
      setIsResolvingRemote(false);
      setHasAttemptedFetch(false);
      return;
    }

    const local = getUniversityBySlug(requestedCampusSlug);
    if (local) {
      setAsyncResolvedCampus(local);
      setIsResolvingRemote(false);
      setHasAttemptedFetch(true);
      return;
    }

    // If not found in current memory, query server endpoint /api/campuses/:slug
    let isCancelled = false;
    setIsResolvingRemote(true);
    setHasAttemptedFetch(false);

    fetchCampusBySlug(requestedCampusSlug)
      .then((remoteCampus) => {
        if (!isCancelled) {
          setAsyncResolvedCampus(remoteCampus || null);
          setIsResolvingRemote(false);
          setHasAttemptedFetch(true);
        }
      })
      .catch(() => {
        if (!isCancelled) {
          setIsResolvingRemote(false);
          setHasAttemptedFetch(true);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [requestedCampusSlug, getUniversityBySlug, fetchCampusBySlug]);

  // Determine active matched university (STRICT - never fallback to EKU for a requested slug)
  const activeCampus = localMatchedUniversity || asyncResolvedCampus;

  // Dynamically update document title, meta description, OpenGraph, Twitter Card, and JSON-LD per route
  useEffect(() => {
    applyRouteMeta(currentRoute, {
      activeCampus,
      requestedCampusSlug,
      isResolvingCampus: isResolvingRemote,
      campusCount: universities.length
    });
  }, [currentRoute, activeCampus, requestedCampusSlug, isResolvingRemote, universities.length]);

  // Render campus route if a campus slug was requested
  if (requestedCampusSlug) {
    if (isResolvingRemote && !activeCampus) {
      return (
        <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-6 text-center">
          <div className="w-12 h-12 border-3 border-blue-500 border-t-transparent animate-spin rounded-full mb-4" />
          <h2 className="text-lg font-bold">Connecting to Campus Community...</h2>
          <p className="text-xs text-slate-400 mt-1 font-mono">/ig/{requestedCampusSlug}</p>
        </div>
      );
    }

    // If campus found, display that specific university with its branding and colors
    if (activeCampus) {
      return (
        <div className="min-h-screen bg-white text-slate-900 flex flex-col antialiased font-sans">
          <main className="flex-1">
            <ErrorBoundary
              key={`eb-${activeCampus.id || activeCampus.slug}`}
              fallbackTitle={`${activeCampus.name || 'Campus'} Portal Recovery`}
            >
              <Suspense fallback={<PageLoader />}>
                <UniversityCommunityPage
                  key={activeCampus.id || activeCampus.slug}
                  university={activeCampus}
                  initialView={currentRoute.startsWith('/submit/') ? 'BUILDER' : undefined}
                />
              </Suspense>
            </ErrorBoundary>
          </main>
          <ToastContainer />
          <SupportWidget />
          <CommandPalette />
        </div>
      );
    }

    // If not found after search, show a clear University Not Found page
    if (hasAttemptedFetch && !activeCampus) {
      return (
        <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col antialiased font-sans">
          <header className="border-b border-slate-200 bg-white px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-sm">
                CC
              </div>
              <span className="font-extrabold text-slate-900 tracking-tight">CampusConnect</span>
            </div>
            <button
              onClick={() => navigateTo('/admin')}
              className="text-xs font-bold text-slate-600 hover:text-blue-600 cursor-pointer"
            >
              Admin Portal
            </button>
          </header>

          <main className="flex-1 max-w-xl mx-auto px-6 py-16 flex flex-col items-center justify-center text-center space-y-6">
            <div className="w-16 h-16 rounded-3xl bg-amber-100 text-amber-700 flex items-center justify-center shadow-xs">
              <Building2 className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <span className="px-3 py-1 rounded-full bg-slate-200/70 text-slate-700 text-xs font-mono font-bold">
                Route: /ig/{requestedCampusSlug}
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
                University Not Found
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
                No university with the identifier <strong>"{requestedCampusSlug}"</strong> has been registered in the system yet.
              </p>
            </div>

            {universities.length > 0 ? (
              <div className="w-full bg-white rounded-2xl border border-slate-200 p-4 text-left space-y-3">
                <div className="text-xs font-bold text-slate-800">Registered Universities ({universities.length}):</div>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {universities.filter((u): u is NonNullable<typeof u> => Boolean(u && (u.id || u.slug))).map(u => (
                    <button
                      key={u.id || u.slug}
                      type="button"
                      onClick={() => navigateTo(`/ig/${u.slug}`)}
                      className="w-full p-2.5 rounded-xl border border-slate-100 hover:border-blue-500 hover:bg-blue-50/50 flex items-center justify-between transition-all cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: u?.primaryColor || '#004B87' }}
                        />
                        <div>
                          <div className="text-xs font-bold text-slate-900">{u.name}</div>
                          <div className="text-[10px] text-slate-400 font-mono">/ig/{u.slug}</div>
                        </div>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-4 bg-white rounded-2xl border border-slate-200 text-xs text-slate-500">
                No universities have been registered yet by an administrator.
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center gap-3 w-full">
              <button
                type="button"
                onClick={() => navigateTo('/admin')}
                className="w-full sm:w-auto flex-1 py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md transition-colors cursor-pointer"
              >
                Register University in Admin
              </button>
              <button
                type="button"
                onClick={() => navigateTo('/')}
                className="w-full sm:w-auto py-3 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                Return to Home
              </button>
            </div>
          </main>

          <Footer />
        </div>
      );
    }
  }

  // 2. Hidden Dedicated Admin Operations Portal (/admin and /admin/*)
  if (currentRoute.startsWith('/admin')) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col antialiased font-sans">
        <main className="flex-1">
          <ErrorBoundary fallbackTitle="Admin Portal Recovery">
            <Suspense fallback={<PageLoader />}>
              <AdminPortalPage />
            </Suspense>
          </ErrorBoundary>
        </main>
        <ToastContainer />
      </div>
    );
  }

  // 3. Student Photo Submission Page (/app/submit)
  if (currentRoute === '/app/submit') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col antialiased font-sans">
        <Navbar />
        <main className="flex-1">
          <Suspense fallback={<PageLoader />}>
            <SubmitPhotoPage />
          </Suspense>
        </main>
        <Footer />
        <ToastContainer />
        <SupportWidget />
        <CommandPalette />
      </div>
    );
  }

  // 4. Student Onboarding Page (/app/onboarding)
  if (currentRoute === '/app/onboarding') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col antialiased font-sans">
        <Navbar />
        <main className="flex-1">
          <Suspense fallback={<PageLoader />}>
            <OnboardingPage />
          </Suspense>
        </main>
        <Footer />
        <ToastContainer />
      </div>
    );
  }

  // 4b. Dedicated Student Dashboard & My Submissions Portal
  if (currentRoute === '/student' || currentRoute.startsWith('/student') || currentRoute === '/my-submissions' || currentRoute === '/app/student') {
    return (
      <div className="min-h-screen bg-[#FBFBFA] text-slate-900 flex flex-col antialiased font-sans">
        <Suspense fallback={<PageLoader />}>
          <StudentDashboardPage />
        </Suspense>
        <SupportWidget />
        <ToastContainer />
      </div>
    );
  }

  // 5. Protected workspace routes: Retains the original AppSidebar + AppHeader dashboard layout
  const isAppRoute = (currentRoute.startsWith('/app') && currentRoute !== '/app/student') || currentRoute.startsWith('/business/dashboard');

  if (isAppRoute && !isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col antialiased font-sans">
        <Navbar />
        <main className="flex-1">
          <LoginPage />
        </main>
        <Footer />
        <ToastContainer />
      </div>
    );
  }

  if (isAppRoute && isAuthenticated) {
    let PageComponent: React.ComponentType = DashboardPage;

    if (currentRoute.startsWith('/app/inbox')) PageComponent = InboxPage;
    else if (currentRoute.startsWith('/app/comments')) PageComponent = CommentsPage;
    else if (currentRoute.startsWith('/app/insights')) PageComponent = InsightsPage;
    else if (currentRoute.startsWith('/app/accounts')) PageComponent = AccountsPage;
    else if (currentRoute.startsWith('/app/notifications')) PageComponent = NotificationsPage;
    else if (currentRoute.startsWith('/app/settings')) PageComponent = SettingsPage;
    else if (currentRoute.startsWith('/app/student') || currentRoute.startsWith('/student')) PageComponent = StudentDashboardPage;
    else PageComponent = DashboardPage;

    return (
      <div className="flex h-screen bg-[#F8FAFC] overflow-hidden font-sans">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <AppHeader />
          <main className="flex-1 overflow-y-auto pb-16 md:pb-0">
            <Suspense fallback={<PageLoader />}>
              <PageComponent />
            </Suspense>
          </main>
        </div>
        <MobileNav />
        <InstagramOAuthModal />
        <SupportWidget />
        <ToastContainer />
        <CommandPalette />
      </div>
    );
  }

  // 6. Public Pages Router
  const pathOnly = currentRoute.split('?')[0];
  let PublicComponent: React.ComponentType = LandingPage;

  if (pathOnly === '/terms') PublicComponent = TermsPage;
  else if (pathOnly === '/privacy') PublicComponent = PrivacyPage;
  else if (pathOnly === '/data-deletion') PublicComponent = DataDeletionPage;
  else if (pathOnly === '/campuses' || pathOnly === '/schools') PublicComponent = CampusesDirectoryPage;
  else if (pathOnly === '/login' || pathOnly === '/business/login') PublicComponent = LoginPage;
  else if (pathOnly === '/register' || pathOnly === '/business/register') PublicComponent = RegisterPage;
  else if (pathOnly === '/forgot-password') PublicComponent = ForgotPasswordPage;
  else if (pathOnly === '/verify') PublicComponent = VerifyEmailPage;
  else if (pathOnly === '/reset-password') PublicComponent = ResetPasswordPage;

  const isAuthOrStaticPage = pathOnly === '/login' || pathOnly === '/register' || pathOnly === '/forgot-password' || pathOnly === '/verify' || pathOnly === '/reset-password';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col antialiased font-sans">
      {!isAuthOrStaticPage && (
        <Navbar />
      )}

      <main className="flex-1">
        <ErrorBoundary key={`eb-${pathOnly}`} fallbackTitle="CampusConnect Recovery">
          <Suspense fallback={<PageLoader />}>
            <PublicComponent />
          </Suspense>
        </ErrorBoundary>
      </main>

      {!isAuthOrStaticPage && (
        <Footer />
      )}

      <InstagramOAuthModal />
      <SupportWidget />
      <ToastContainer />
      <CommandPalette />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary fallbackTitle="CampusConnect Recovery">
      <AppProvider>
        <AppContent />
      </AppProvider>
    </ErrorBoundary>
  );
}
