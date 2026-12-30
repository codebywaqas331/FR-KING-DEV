// @ts-nocheck -- imported original app code, kept unchanged
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense } from 'react';
import { BotProvider, useBot } from './context/BotContext';
import { ActivationView } from './components/ActivationView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RefreshCw } from 'lucide-react';

const HistoryView = lazy(() => import('./components/HistoryView').then((m) => ({ default: m.HistoryView })));
const PerformanceView = lazy(() => import('./components/PerformanceView').then((m) => ({ default: m.PerformanceView })));
const SupportView = lazy(() => import('./components/SupportView').then((m) => ({ default: m.SupportView })));
const MoreView = lazy(() => import('./components/MoreView').then((m) => ({ default: m.MoreView })));
const FutureSignalsView = lazy(() => import('./components/FutureSignalsView').then((m) => ({ default: m.FutureSignalsView })));
const AdminView = lazy(() => import('./components/AdminView').then((m) => ({ default: m.AdminView })));
const AuthSettingsModal = lazy(() =>
  import('./components/AuthSettingsModal').then((m) => ({ default: m.AuthSettingsModal })),
);

const AppContent: React.FC = () => {
  const { currentRoute, activeLicense, isVerifying, isAuthSettingsOpen } = useBot();

  // If user navigated directly to admin panel
  if (currentRoute === '/admin') {
    return (
      <Suspense fallback={<main className="bot-page" />}>
        <AdminView />
        {isAuthSettingsOpen && <AuthSettingsModal />}
      </Suspense>
    );
  }

  // Initial verification state
  if (isVerifying) {
    return (
      <main className="bot-page flex items-center justify-center p-6">
        <div className="text-center">
          <img
            src="/fr-jenu-bot.webp"
            alt="FR Jenu Bot"
            width="64"
            height="64"
            className="w-16 h-16 rounded-2xl mx-auto mb-4 object-contain shadow-[0_0_24px_rgba(45,212,191,0.3)] animate-pulse"
          />
          <RefreshCw className="animate-spin text-[var(--primary)] mx-auto mb-3" size={24} />
          <p className="font-mono text-xs tracking-wider text-[var(--text-muted)]">
            VERIFYING LICENSE & DATABASE...
          </p>
        </div>
      </main>
    );
  }

  // If not activated, show Activation / Registration view
  if (!activeLicense) {
    return (
      <>
        <ActivationView />
        {isAuthSettingsOpen && (
          <Suspense fallback={null}>
            <AuthSettingsModal />
          </Suspense>
        )}
      </>
    );
  }

  // Main Authenticated Terminal Views
  const renderView = () => {
    switch (currentRoute) {
      case '/history':
        return <HistoryView />;
      case '/performance':
        return <PerformanceView />;
      case '/support':
        return <SupportView />;
      case '/more':
        return <MoreView />;
      case '/future-signals':
        return <FutureSignalsView />;
      case '/dashboard':
      case '/':
      default:
        return <DashboardView />;
    }
  };

  return (
    <>
      <Suspense fallback={<main className="bot-page flex min-h-[50dvh] items-center justify-center" role="status">Loading…</main>}>
        {renderView()}
      </Suspense>
      {isAuthSettingsOpen && (
        <Suspense fallback={null}>
          <AuthSettingsModal />
        </Suspense>
      )}
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <BotProvider>
        <AppContent />
      </BotProvider>
    </ErrorBoundary>
  );
}
