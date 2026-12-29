// @ts-check
import {
  AppServicesProvider,
  useConfig,
  useFlags,
  useOnboarding,
  useSession,
  useServices,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Skeleton } from '@vouch/ui-web';
import { QueryClientProvider } from '@tanstack/react-query';
import { idle } from '@vouch/realtime';
import { Component, lazy, Suspense, useEffect, useState } from 'react';
import { createBrowserRouter, Navigate, Outlet, RouterProvider } from 'react-router';
import { HomeTab, StudentOnly } from './HomeTab.jsx';
import { reportError } from './monitoring.js';
import { NotFoundPage } from '../pages/not-found/NotFoundPage.jsx';
import { SignInPage } from '../pages/sign-in/SignInPage.jsx';
import { AppShell } from '../widgets/app-shell/AppShell.jsx';
import {
  AppealPage,
  ChatPage,
  ClubAccessPage,
  ClubGuidelinesPage,
  ClubPage,
  ClubPostingPage,
  FeedPage,
  GossipPage,
  RadarPage,
  EventsPage,
  CollegeHubPage,
  SearchPage,
  PostPage,
  SavedPage,
  FaceLinkPage,
  GrievancePage,
  NotMePage,
  OnboardingPage,
  PREFETCH_ON_IDLE,
  PrivacyPage,
  SafetyCentrePage,
  SettingsPage,
  VerifyPage,
  VerifyRequestPage,
  VictimHelpPage,
} from './lazy-pages.jsx';

const UiKitPage = lazy(() => import('../pages/ui-kit/UiKitPage.jsx'));

/** Catches render errors anywhere below and shows a recoverable screen. */
export class ErrorBoundary extends Component {
  /** @param {{ children: import('react').ReactNode }} props */
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  /** @param {unknown} error @param {{ componentStack?: string | null }} info */
  componentDidCatch(error, info) {
    reportError(error, info);
  }
  render() {
    if (this.state.failed) {
      return (
        <main className="w-page">
          <EmptyState
            title={t('error.title')}
            body={t('error.body')}
            action={
              <Button onClick={() => globalThis.location.reload()}>{t('common.retry')}</Button>
            }
          />
        </main>
      );
    }
    return /** @type {any} */ (this.props).children;
  }
}

/**
 * Restores the session once at start-up from the refresh cookie (a silent refresh), so a
 * signed-in user does not see the sign-in screen flash.
 * @param {{ children: import('react').ReactNode }} props
 */
function SessionRestore({ children }) {
  const { session } = useServices();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    session
      .refresh()
      .catch(() => {})
      .finally(() => setReady(true));
  }, [session]);
  if (!ready) {
    return (
      <main className="w-page" aria-busy="true" aria-label={t('common.loading')}>
        <Skeleton height={32} />
      </main>
    );
  }
  return <>{children}</>;
}

/** Signed-in routes. */
function RequireSession() {
  const { signedIn } = useSession();
  return signedIn ? <Outlet /> : <Navigate to="/sign-in" replace />;
}

/** The home shell, once onboarding is done (otherwise onboarding resumes). */
function RequireOnboarded() {
  const onboarding = useOnboarding();
  const config = useConfig();
  const flags = useFlags();
  if (
    onboarding.isLoading ||
    (!onboarding.step && !onboarding.isError) ||
    (config.isLoading && onboarding.step !== 'done')
  ) {
    return (
      <main className="w-page" aria-busy="true" aria-label={t('common.loading')}>
        <Skeleton height={32} />
      </main>
    );
  }
  if (
    /** @type {{ code?: string } | null} */ (onboarding.error)?.code === 'ACCOUNT_PENDING_REVIEW'
  ) {
    return <Navigate to="/verify" replace />;
  }
  if (onboarding.isError) {
    return (
      <main className="w-page">
        <EmptyState
          title={t('common.error')}
          action={<Button onClick={() => globalThis.location.reload()}>{t('common.retry')}</Button>}
        />
      </main>
    );
  }
  if (onboarding.step === 'done') return <AppShell />;
  // Phase 24 (D6, ADR 0117): with onboarding.v2 a pending profile may use the app; Discover
  // shows the completion hub and the server refuses deck cards, swipes, Search, Radar, Gossip
  // posts and event joins. The older "upgrade" path still goes through onboarding.
  if (flags['onboarding.v2'] === true && onboarding.step !== 'upgrade') return <AppShell />;
  return <Navigate to="/onboarding" replace />;
}

/** The sign-in route (signed-in users go home). */
function SignInRoute() {
  const { signedIn } = useSession();
  return signedIn ? <Navigate to="/" replace /> : <SignInPage />;
}

/** @param {import('./services.js').WebServices} services */
export function createRouter(services) {
  const tabs = services.registry.itemsFor('home.tabs', {});
  return createBrowserRouter([
    {
      element: <Outlet />,
      errorElement: <NotFoundPage />,
      children: [
        { path: '/sign-in', element: <SignInRoute /> },
        // The privacy notice is public: it is read before an account exists (Phase 14).
        { path: '/privacy', element: <PrivacyPage backTo="/sign-in" /> },
        // The login-alert email's "this wasn't me" link (Phase 15A): public, works signed out.
        { path: '/security/not-me', element: <NotMePage /> },
        // Phase 15A: the web fallback of the app's face check (single-use link, signed out).
        { path: '/verify/face', element: <FaceLinkPage /> },
        // Phase 15A (ADR 0035): a ban appeal, signed out, with the appeal-only token.
        { path: '/appeal', element: <AppealPage /> },
        // Phase 15A: victim help is public too (someone may be signed out or blocked).
        { path: '/safety/help', element: <VictimHelpPage /> },
        // Phase 15A (ADR 0037): the public grievance and takedown form.
        { path: '/grievance', element: <GrievancePage /> },
        // Phase 15B: the club posting guidelines are public (read before asking for access).
        { path: '/club-guidelines', element: <ClubGuidelinesPage /> },
        {
          path: '/ui-kit',
          element: (
            <Suspense fallback={<Skeleton height={32} />}>
              <UiKitPage />
            </Suspense>
          ),
        },
        {
          element: <RequireSession />,
          children: [
            { path: '/onboarding', element: <OnboardingPage /> },
            // Phase 15A, Path 2: an account waiting for review finishes its steps here.
            { path: '/verify', element: <VerifyPage /> },
            {
              element: <RequireOnboarded />,
              children: [
                ...tabs.map((tab) => ({
                  path: /** @type {string} */ (tab.props?.path),
                  element: <HomeTab item={tab} />,
                })),
                { path: '/chats/:conversationId', element: <ChatPage /> },
                // Phase 15B: the club feed. The pages show "not found" while the flag is off.
                ...(tabs.some((tab) => tab.id === 'feed')
                  ? []
                  : [
                      {
                        path: '/feed',
                        element: (
                          <StudentOnly>
                            <FeedPage />
                          </StudentOnly>
                        ),
                      },
                    ]),
                // Phase 18: Radar (flag-gated: the page says "not available" while radar.v1 is off).
                ...(tabs.some((tab) => tab.id === 'radar')
                  ? []
                  : [
                      {
                        path: '/radar',
                        element: (
                          <StudentOnly>
                            <RadarPage />
                          </StudentOnly>
                        ),
                      },
                    ]),
                // Phase 19: Gossip (flag-gated: the page says "not available" while gossip.v1 is off).
                ...(tabs.some((tab) => tab.id === 'gossip')
                  ? []
                  : [
                      {
                        path: '/gossip',
                        element: (
                          <StudentOnly>
                            <GossipPage />
                          </StudentOnly>
                        ),
                      },
                    ]),
                // Phase 21: People Search (flag-gated: the page says "not available" while search.v1 is off).
                ...(tabs.some((tab) => tab.id === 'search')
                  ? []
                  : [
                      {
                        path: '/search',
                        element: (
                          <StudentOnly>
                            <SearchPage />
                          </StudentOnly>
                        ),
                      },
                    ]),
                // Phase 23: Events (flag-gated: the page says "not available" while events.v1 is off).
                ...(tabs.some((tab) => tab.id === 'events')
                  ? []
                  : [
                      {
                        path: '/events',
                        element: (
                          <StudentOnly>
                            <EventsPage />
                          </StudentOnly>
                        ),
                      },
                    ]),
                // Phase 26: the College Hub (says "not available" while college_hub.v1 is off).
                {
                  path: '/college',
                  element: (
                    <StudentOnly>
                      <CollegeHubPage />
                    </StudentOnly>
                  ),
                },
                {
                  path: '/feed/saved',
                  element: (
                    <StudentOnly>
                      <SavedPage />
                    </StudentOnly>
                  ),
                },
                {
                  path: '/feed/posts/:postId',
                  element: (
                    <StudentOnly>
                      <PostPage />
                    </StudentOnly>
                  ),
                },
                {
                  path: '/clubs/:clubId',
                  element: (
                    <StudentOnly>
                      <ClubPage />
                    </StudentOnly>
                  ),
                },
                {
                  path: '/club-access',
                  element: (
                    <StudentOnly>
                      <ClubAccessPage />
                    </StudentOnly>
                  ),
                },
                {
                  path: '/club-posting/:clubId',
                  element: (
                    <StudentOnly>
                      <ClubPostingPage />
                    </StudentOnly>
                  ),
                },
                { path: '/verify/request', element: <VerifyRequestPage /> },
                { path: '/settings', element: <SettingsPage /> },
                { path: '/settings/safety', element: <SafetyCentrePage /> },
                { path: '/settings/privacy', element: <PrivacyPage /> },
              ],
            },
          ],
        },
        { path: '*', element: <NotFoundPage /> },
      ],
    },
  ]);
}

/**
 * Owner decision D5 (Phase 15B): right after the first render, when the browser is idle, load
 * the chat and onboarding chunks and the realtime client (and connect it when signed in), so
 * opening Chats never waits.
 * @param {import('./services.js').WebServices} services
 */
function usePrefetchOnIdle(services) {
  useEffect(() => {
    let cancelled = false;
    void idle().then(() => {
      if (cancelled) return;
      for (const lazyPage of PREFETCH_ON_IDLE) void lazyPage.preload().catch(() => {});
      services.realtime.prefetch();
    });
    return () => {
      cancelled = true;
    };
  }, [services]);
}

/** @param {{ services: import('./services.js').WebServices }} props */
export function App({ services }) {
  const [router] = useState(() => createRouter(services));
  usePrefetchOnIdle(services);
  return (
    <ErrorBoundary>
      <QueryClientProvider client={services.queryClient}>
        <AppServicesProvider services={services}>
          <SessionRestore>
            <RouterProvider router={router} />
          </SessionRestore>
        </AppServicesProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
