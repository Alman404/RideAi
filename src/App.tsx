import React, { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/layout/Footer';
import { Navbar } from './components/layout/Navbar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ADMIN_EMAIL } from './lib/firestoreService';
import { AdminDashboard } from './pages/AdminPages';
import { DriverRegisterPage, LoginPage, RegisterPage } from './pages/AuthPages';
import { DriverDashboard } from './pages/DriverPages';
import { AboutPage, ContactPage, HowItWorksPage } from './pages/InfoPages';
import { LandingPage } from './pages/LandingPage';
import {
  BookRidePage,
  PassengerDashboard,
  PassengerHistoryPage,
  PassengerProfilePage,
} from './pages/PassengerPages';

function AuthLoadingGate() {
  return (
    <div className="max-w-[520px] mx-auto px-4 sm:px-8 py-16 text-center space-y-2">
      <p className="text-sm font-semibold text-[#111111]">Restoring Firebase session…</p>
      <p className="text-xs text-neutral-500">Connecting to Cloud Firestore</p>
    </div>
  );
}

function AppShell() {
  const {
    user,
    firebaseUser,
    authReady,
    publicConfig,
    sendVerificationEmailToCurrent,
    reloadFirebaseUser,
  } = useAuth();
  const [adminVerifyStatus, setAdminVerifyStatus] = useState<string | null>(null);
  const [currentPath, setCurrentPath] = useState<string>(() => {
    const p = window.location.pathname || '/';
    return p === '' ? '/' : p;
  });
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onPop = () => {
      setCurrentPath(window.location.pathname || '/');
    };
    const onQuota = () => {
      setQuotaExceeded(true);
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('gmp-quota-exceeded', onQuota);
    };
  }, []);

  const navigate = (path: string) => {
    if (path !== currentPath) {
      window.history.pushState({}, '', path);
      setCurrentPath(path);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const mapsApiKey =
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ||
    publicConfig?.mapsApiKey ||
    '';
  const mapsEnabled = Boolean(
    mapsApiKey && mapsApiKey !== 'MY_GOOGLE_MAPS_API_KEY' && !quotaExceeded
  );

  const renderPage = () => {
    // Public Routes
    if (currentPath === '/' || currentPath === '') {
      return <LandingPage onNavigate={navigate} />;
    }
    if (currentPath === '/about') {
      return <AboutPage onNavigate={navigate} />;
    }
    if (currentPath === '/how-it-works') {
      return <HowItWorksPage onNavigate={navigate} />;
    }
    if (currentPath === '/contact') {
      return <ContactPage />;
    }
    if (currentPath === '/login') {
      return <LoginPage onNavigate={navigate} />;
    }
    if (currentPath === '/register') {
      return <RegisterPage onNavigate={navigate} />;
    }
    if (currentPath === '/driver-register') {
      return <DriverRegisterPage onNavigate={navigate} />;
    }

    // Book Ride (previewable publicly, prompts email/password sign-in for AI & Firestore dispatch)
    if (currentPath === '/book') {
      return <BookRidePage mapsEnabled={mapsEnabled} onNavigate={navigate} />;
    }

    // Protected Passenger Routes
    if (currentPath === '/passenger') {
      if (!authReady) return <AuthLoadingGate />;
      if (!user) return <LoginPage onNavigate={navigate} />;
      if (user.role !== 'passenger' && user.role !== 'admin') {
        return <LandingPage onNavigate={navigate} />;
      }
      return <PassengerDashboard onNavigate={navigate} />;
    }
    if (currentPath === '/passenger/history') {
      if (!authReady) return <AuthLoadingGate />;
      if (!user) return <LoginPage onNavigate={navigate} />;
      if (user.role !== 'passenger' && user.role !== 'admin') {
        return <LandingPage onNavigate={navigate} />;
      }
      return <PassengerHistoryPage onNavigate={navigate} />;
    }
    if (currentPath === '/passenger/profile') {
      if (!authReady) return <AuthLoadingGate />;
      if (!user) return <LoginPage onNavigate={navigate} />;
      return <PassengerProfilePage />;
    }

    // Protected Driver Route
    if (currentPath === '/driver') {
      if (!authReady) return <AuthLoadingGate />;
      if (!user) return <LoginPage onNavigate={navigate} />;
      if (user.role !== 'driver') {
        return <LandingPage onNavigate={navigate} />;
      }
      return <DriverDashboard mapsEnabled={mapsEnabled} />;
    }

    // Protected Admin Route
    if (currentPath === '/admin') {
      if (!authReady) return <AuthLoadingGate />;
      if (!user) return <LoginPage onNavigate={navigate} defaultMode="admin" />;
      if (user.role !== 'admin') {
        const isUnverifiedAdminEmail =
          user.email.toLowerCase() === ADMIN_EMAIL && !firebaseUser?.emailVerified;

        return (
          <div className="max-w-[540px] mx-auto px-4 sm:px-8 py-16 text-center space-y-4">
            <h1 className="font-display text-2xl font-extrabold text-[#111111]">
              {isUnverifiedAdminEmail ? 'Verify Admin Email' : 'Admin Access Required'}
            </h1>
            <p className="text-sm text-neutral-600">
              {isUnverifiedAdminEmail
                ? `You are signed in as ${user.email}, but Firebase requires verifying your email once before granting Admin Console permissions.`
                : `You are currently signed in as a ${user.role} (${user.email}). Sign out to log into the authorized Admin account (${ADMIN_EMAIL}).`}
            </p>
            {adminVerifyStatus && (
              <p className="text-xs font-semibold text-emerald-700">{adminVerifyStatus}</p>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              {isUnverifiedAdminEmail && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      void sendVerificationEmailToCurrent()
                        .then(() =>
                          setAdminVerifyStatus(
                            `Verification link sent to ${user.email}. Click it and then press Refresh.`
                          )
                        )
                        .catch((e) =>
                          setAdminVerifyStatus(e instanceof Error ? e.message : 'Unable to send email.')
                        );
                    }}
                    className="px-4 py-2 rounded-xl bg-[#f5f5f7] text-[#111111] text-sm font-semibold cursor-pointer"
                  >
                    Send Verification Email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void reloadFirebaseUser().then((updated) => {
                        if (updated?.role !== 'admin') {
                          setAdminVerifyStatus('Email still unverified — please check your inbox.');
                        }
                      });
                    }}
                    className="px-4 py-2 rounded-xl bg-[#b8f34a] text-[#111111] text-sm font-semibold cursor-pointer"
                  >
                    I've Verified — Refresh
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => navigate('/')}
                className="px-4 py-2 rounded-xl bg-[#111111] text-white text-sm font-semibold cursor-pointer"
              >
                Return Home
              </button>
            </div>
          </div>
        );
      }
      return <AdminDashboard />;
    }

    return <LandingPage onNavigate={navigate} />;
  };

  const content = (
    <div className="min-h-screen flex flex-col bg-[#fcf9f8] text-[#111111]">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <Navbar currentPath={currentPath} onNavigate={navigate} />

      <main className="flex-1">{renderPage()}</main>

      <Footer onNavigate={navigate} />
    </div>
  );

  if (!mapsEnabled) {
    return content;
  }

  return (
    <APIProvider
      apiKey={mapsApiKey}
      language="en"
      region="PK"
      libraries={['places', 'routes', 'marker']}
    >
      {content}
    </APIProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
