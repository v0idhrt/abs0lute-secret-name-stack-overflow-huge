import {
  CONTRACTOR_AVAILABILITY_LABELS,
  CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS,
  type ExecutorUser,
  TRANSACTIONAL_RELIABILITY_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { button, Navigation, QueryState } from './controls';
import { Messages } from './Messages';
import { Orders } from './Orders';
import { Profile } from './Profile';
import { Projects } from './Projects';
import { Settings } from './Settings';
import { useProfile } from './use-contractor';

export type ContractorWorkspaceProps = { user: ExecutorUser; token: string; onLogout: () => void };
const sections = [
  'Заказы',
  'Мои проекты',
  'Сообщения',
  'Профиль и портфолио',
  'Настройки',
] as const;

export function ContractorWorkspace({ user, token, onLogout }: ContractorWorkspaceProps) {
  const [section, setSection] = useState<(typeof sections)[number]>('Заказы');
  const query = useProfile(token);
  const profile = query.data;
  return (
    <section
      aria-label="Кабинет исполнителя"
      className="mx-auto w-full max-w-6xl space-y-5 break-words p-3 text-sm text-slate-200 sm:p-6 [&_h2]:text-lg [&_h2]:font-medium [&_h3]:text-base [&_h3]:font-medium [&_summary]:cursor-pointer"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <h1 className="text-xl">{profile?.displayName || user.fullName}</h1>
          <div className="flex flex-wrap gap-2 text-xs [&>span]:rounded [&>span]:border [&>span]:border-slate-600 [&>span]:px-2 [&>span]:py-1">
            {profile && (
              <>
                <span>{CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS[profile.verificationStatus]}</span>
                <span>
                  {TRANSACTIONAL_RELIABILITY_LABELS[profile.transactionalReputation.level]}
                </span>
                {profile.availability && (
                  <span>
                    Доступность: {CONTRACTOR_AVAILABILITY_LABELS[profile.availability.status]}
                  </span>
                )}
              </>
            )}
            {user.isDemo && <span>Демо</span>}
          </div>
        </div>
        <button type="button" className={button} onClick={onLogout}>
          Выйти
        </button>
      </header>
      <Navigation
        label="Разделы кабинета"
        options={sections}
        active={section}
        select={setSection}
      />
      <QueryState query={query} />
      {section === 'Заказы' && (
        <Orders token={token} cases={profile?.cases ?? []} verify={() => setSection('Настройки')} />
      )}
      {section === 'Мои проекты' && <Projects token={token} />}
      {section === 'Сообщения' && <Messages token={token} />}
      {profile && section === 'Профиль и портфолио' && (
        <Profile token={token} profile={profile} onOpenProjects={() => setSection('Мои проекты')} />
      )}
      {profile && section === 'Настройки' && (
        <Settings token={token} profile={profile} user={user} />
      )}
    </section>
  );
}
