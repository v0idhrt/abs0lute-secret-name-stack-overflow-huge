import { useState } from 'react';
import { AuthPortal, RoleSwitcherBar, useAuthSession } from '@/features/auth';
import { ContractorWorkspace } from '@/features/contractor';
import { CustomerBusinessWorkspace, CustomerGuestFlow } from '@/features/customer-onboarding';
import { ExpertWorkspace } from '@/features/expert-workspace';
import { PublicPartnershipProposalPanel } from '@/features/partner-network';
import { ProfileWorkspace } from '@/features/profile';
import { StandaloneContractorCatalogue } from '@/features/project-matching';
import { CuratorWorkspace, ManagerWorkspace } from '@/features/staff-operations';
import { SystemStatusCard } from '@/features/system-status';

type GuestScreen =
  | 'customer_onboarding'
  | 'direct_login'
  | 'executor_auth'
  | 'guest_catalogue'
  | 'partner_proposal';

export function App() {
  const { token, user, isLoading, logout } = useAuthSession();
  const [guestScreen, setGuestScreen] = useState<GuestScreen>('customer_onboarding');

  const handleLogout = () => {
    logout();
    setGuestScreen('customer_onboarding');
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-6 px-4 py-10">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-1.5">
          <p className="font-mono text-xs uppercase tracking-wider text-slate-400">
            Platform Prototype · Wireframe Mode
          </p>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl">
            Портал диагностики бизнеса и подбора ИИ-решений
          </h1>
          <p className="text-xs text-slate-400">
            Схематичный интерфейс онбординга заказчика, кабинета исполнителя и сопровождения сделок.
            Спецификация OpenAPI:{' '}
            <a
              href="/api/docs"
              className="font-mono text-slate-200 underline underline-offset-4 hover:text-white"
            >
              /api/docs
            </a>
          </p>
        </div>

        {!user && guestScreen !== 'customer_onboarding' && (
          <button
            type="button"
            onClick={() => setGuestScreen('customer_onboarding')}
            className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
          >
            ← К онбордингу заказчика
          </button>
        )}
      </header>

      {isLoading ? (
        <section
          aria-busy="true"
          className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-sm text-slate-400"
        >
          Проверка текущей сессии...
        </section>
      ) : user && token ? (
        user.role === 'customer' ? (
          <>
            <RoleSwitcherBar user={user} token={token} />
            <CustomerBusinessWorkspace user={user} token={token} onLogout={handleLogout} />
          </>
        ) : user.role === 'executor' ? (
          <>
            <RoleSwitcherBar user={user} token={token} />
            <ContractorWorkspace user={user} token={token} onLogout={handleLogout} />
          </>
        ) : user.role === 'manager' ? (
          <ManagerWorkspace user={user} token={token} onLogout={handleLogout} />
        ) : user.role === 'curator' ? (
          <CuratorWorkspace user={user} token={token} onLogout={handleLogout} />
        ) : user.role === 'expert' ? (
          <ExpertWorkspace user={user} token={token} onLogout={handleLogout} />
        ) : (
          <ProfileWorkspace user={user} onLogout={handleLogout} />
        )
      ) : guestScreen === 'customer_onboarding' ? (
        <CustomerGuestFlow
          onSwitchToDirectLogin={() => setGuestScreen('direct_login')}
          onSwitchToExecutor={() => setGuestScreen('executor_auth')}
          onSwitchToCatalogue={() => setGuestScreen('guest_catalogue')}
          onSwitchToPartnerProposal={() => setGuestScreen('partner_proposal')}
        />
      ) : guestScreen === 'guest_catalogue' ? (
        <StandaloneContractorCatalogue
          onGuestInviteRedirect={() => setGuestScreen('customer_onboarding')}
        />
      ) : guestScreen === 'partner_proposal' ? (
        <PublicPartnershipProposalPanel />
      ) : (
        <AuthPortal
          initialRole={guestScreen === 'executor_auth' ? 'executor' : 'customer'}
          initialMode="login"
        />
      )}

      <SystemStatusCard />
    </main>
  );
}
