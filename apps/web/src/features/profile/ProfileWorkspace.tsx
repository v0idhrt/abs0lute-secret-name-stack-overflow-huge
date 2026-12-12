import type { AuthUser, ExperienceLevel } from '@app/shared';

export interface ProfileWorkspaceProps {
  user: AuthUser;
  onLogout: () => void;
  isLoggingOut?: boolean;
}

const EXPERIENCE_LEVEL_LABELS: Record<ExperienceLevel, string> = {
  junior: 'Junior (молодой специалист)',
  middle: 'Middle',
  senior: 'Senior',
  studio: 'ИТ-студия / команда',
};

export function ProfileWorkspace({ user, onLogout, isLoggingOut = false }: ProfileWorkspaceProps) {
  const roleLabel =
    user.role === 'customer'
      ? 'Профиль заказчика'
      : user.role === 'executor'
        ? 'Профиль исполнителя'
        : user.role === 'manager'
          ? 'Кабинет менеджера верификации'
          : 'Кабинет куратора сделок';

  return (
    <section
      aria-label={roleLabel}
      className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-medium text-slate-100">{roleLabel}</h2>
            {user.isDemo && (
              <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-300">
                ДЕМО-ПРОФИЛЬ
              </span>
            )}
          </div>
          <p className="text-sm text-slate-200">{user.fullName}</p>
          <p className="font-mono text-xs text-slate-400">{user.email}</p>
        </div>

        <button
          type="button"
          onClick={onLogout}
          disabled={isLoggingOut}
          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoggingOut ? 'Выход...' : 'Выйти'}
        </button>
      </header>

      {user.role === 'customer' ? (
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">Компания</dt>
            <dd className="mt-1 text-slate-100">{user.customerProfile.companyName}</dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">Сайт компании</dt>
            <dd className="mt-1 font-mono text-slate-100">
              {user.customerProfile.companyWebsite?.trim() || 'Не указан'}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">Должность представителя</dt>
            <dd className="mt-1 text-slate-100">
              {user.customerProfile.position?.trim() || 'Не указана'}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">Отрасль</dt>
            <dd className="mt-1 text-slate-100">
              {user.customerProfile.industry?.trim() || 'Определяется автоматически'}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3 sm:col-span-2">
            <dt className="text-xs text-slate-400">Краткое описание деятельности</dt>
            <dd className="mt-1 text-slate-100">
              {user.customerProfile.businessDescription?.trim() ||
                'Будет заполнено при диагностике'}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3 sm:col-span-2">
            <dt className="text-xs text-slate-400">Первоначальный запрос / цель</dt>
            <dd className="mt-1 text-slate-100">
              {user.customerProfile.businessGoal?.trim() || 'Не указана'}
            </dd>
          </div>
        </dl>
      ) : user.role === 'executor' ? (
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">Специализация</dt>
            <dd className="mt-1 text-slate-100">{user.executorProfile.specialization}</dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">Уровень</dt>
            <dd className="mt-1 text-slate-100">
              {EXPERIENCE_LEVEL_LABELS[user.executorProfile.experienceLevel]}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">Готовность к пилотам с куратором</dt>
            <dd className="mt-1 text-slate-100">
              {user.executorProfile.mentorReady ? 'Да' : 'Нет'}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">Подтверждённые пилоты</dt>
            <dd className="mt-1 font-mono text-slate-100">
              {String(user.executorProfile.verifiedCasesCount)}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3 sm:col-span-2">
            <dt className="text-xs text-slate-400">Навыки / стек</dt>
            <dd className="mt-2">
              <ul className="flex flex-wrap gap-1.5">
                {user.executorProfile.skills.map((skill) => (
                  <li
                    key={skill}
                    className="rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-xs text-slate-200"
                  >
                    {skill}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3 sm:col-span-2">
            <dt className="text-xs text-slate-400">О себе</dt>
            <dd className="mt-1 text-slate-100">
              {user.executorProfile.bio?.trim() || 'Не указано'}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="mt-4 text-sm text-slate-300">Роль сотрудника платформы: {roleLabel}</p>
      )}
    </section>
  );
}
