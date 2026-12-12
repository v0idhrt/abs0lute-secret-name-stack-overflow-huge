import {
  type ExperienceLevel,
  ORGANIZATION_MEMBER_ROLE_LABELS,
  type SwitchableAccountRole,
} from '@app/shared';
import { useId } from 'react';
import { type SwitchableAccountUser, useRoleSwitcher } from './use-role-switcher';

export interface RoleSwitcherBarProps {
  user: SwitchableAccountUser;
  token: string;
}

const EXPERIENCE_LEVEL_OPTIONS: ReadonlyArray<{ value: ExperienceLevel; label: string }> = [
  { value: 'junior', label: 'Junior (молодой специалист)' },
  { value: 'middle', label: 'Middle' },
  { value: 'senior', label: 'Senior' },
  { value: 'studio', label: 'ИТ-студия / команда' },
];

const ROLE_BUTTON_OPTIONS: ReadonlyArray<{ role: SwitchableAccountRole; label: string }> = [
  { role: 'customer', label: 'Заказчик' },
  { role: 'executor', label: 'Исполнитель' },
];

const INPUT_CLASS =
  'mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';

const LABEL_CLASS = 'block text-xs font-medium text-slate-300';

export function RoleSwitcherBar({ user, token }: RoleSwitcherBarProps) {
  const idPrefix = useId();
  const {
    activeOrganization,
    activeOrganizationId,
    onboardingRole,
    errorMessage,
    isBusy,
    executorDraft,
    setExecutorDraft,
    customerDraft,
    setCustomerDraft,
    handleSelectRole,
    handleActivateExecutor,
    handleActivateCustomer,
    cancelOnboarding,
  } = useRoleSwitcher(user, token);

  const organizationSummary = activeOrganization
    ? `${activeOrganization.organization.displayName} (${ORGANIZATION_MEMBER_ROLE_LABELS[activeOrganization.membership.role]})`
    : activeOrganizationId
      ? `Организация ${activeOrganizationId}`
      : null;

  return (
    <section
      aria-label="Переключатель роли профиля"
      className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/70 p-4 text-sm text-slate-200"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-100">{user.fullName}</span>
            {organizationSummary && (
              <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-slate-300">
                {organizationSummary}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Профили, активные проекты и репутация заказчика и исполнителя разделены
          </p>
        </div>

        <fieldset
          aria-label="Заказчик / Исполнитель"
          className="inline-flex rounded-md border border-slate-700 bg-slate-950 p-1"
        >
          {ROLE_BUTTON_OPTIONS.map((item) => {
            const isActive = user.role === item.role;
            return (
              <button
                key={item.role}
                type="button"
                aria-pressed={isActive}
                disabled={isBusy}
                onClick={() => void handleSelectRole(item.role)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  isActive
                    ? 'bg-slate-100 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </fieldset>
      </div>

      {user.hasActiveAccountRestriction === true && (
        <div
          role="alert"
          className="rounded-md border border-amber-700/70 bg-amber-950/50 px-3 py-2 text-xs text-amber-200"
        >
          {user.accountRestrictionSummary ??
            'На аккаунте действуют ограничения: переключение роли не отменяет активные ограничения'}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-rose-700/70 bg-rose-950/50 px-3 py-2 text-xs text-rose-200"
        >
          {errorMessage}
        </div>
      )}

      {onboardingRole === 'executor' && (
        <form
          aria-label="Первичное заполнение профиля исполнителя"
          onSubmit={(event) => void handleActivateExecutor(event)}
          className="space-y-3 rounded-md border border-slate-700 bg-slate-950/70 p-4"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-100">
              Создание профиля исполнителя для этого аккаунта
            </h2>
            <p className="rounded border border-slate-700 bg-slate-900 p-2.5 text-xs text-slate-300">
              Верификация нового профиля исполнителя наследуется из FLOW 01 (начальный статус —
              черновик до проверки менеджером). Сделки и приглашения с самим собой или собственной
              организацией запрещены.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label htmlFor={`${idPrefix}-exec-spec`} className={LABEL_CLASS}>
              Специализация
              <input
                id={`${idPrefix}-exec-spec`}
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={executorDraft.specialization}
                onChange={(event) =>
                  setExecutorDraft((prev) => ({ ...prev, specialization: event.target.value }))
                }
                placeholder="Например, ML / LLM-инженер"
                className={INPUT_CLASS}
              />
            </label>

            <label htmlFor={`${idPrefix}-exec-level`} className={LABEL_CLASS}>
              Уровень опыта
              <select
                id={`${idPrefix}-exec-level`}
                value={executorDraft.experienceLevel}
                onChange={(event) =>
                  setExecutorDraft((prev) => ({
                    ...prev,
                    experienceLevel: event.target.value as ExperienceLevel,
                  }))
                }
                className={INPUT_CLASS}
              >
                {EXPERIENCE_LEVEL_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor={`${idPrefix}-exec-skills`} className={`${LABEL_CLASS} sm:col-span-2`}>
              Ключевые навыки (через запятую)
              <input
                id={`${idPrefix}-exec-skills`}
                type="text"
                required
                value={executorDraft.skillsRaw}
                onChange={(event) =>
                  setExecutorDraft((prev) => ({ ...prev, skillsRaw: event.target.value }))
                }
                placeholder="Python, RAG, PostgreSQL"
                className={INPUT_CLASS}
              />
            </label>

            <label htmlFor={`${idPrefix}-exec-display-name`} className={LABEL_CLASS}>
              Название профиля / студии (необязательно)
              <input
                id={`${idPrefix}-exec-display-name`}
                type="text"
                maxLength={160}
                value={executorDraft.displayName}
                onChange={(event) =>
                  setExecutorDraft((prev) => ({ ...prev, displayName: event.target.value }))
                }
                className={INPUT_CLASS}
              />
            </label>

            <label htmlFor={`${idPrefix}-exec-city`} className={LABEL_CLASS}>
              Город (необязательно)
              <input
                id={`${idPrefix}-exec-city`}
                type="text"
                maxLength={120}
                value={executorDraft.city}
                onChange={(event) =>
                  setExecutorDraft((prev) => ({ ...prev, city: event.target.value }))
                }
                className={INPUT_CLASS}
              />
            </label>

            <label htmlFor={`${idPrefix}-exec-inn`} className={LABEL_CLASS}>
              ИНН (необязательно)
              <input
                id={`${idPrefix}-exec-inn`}
                type="text"
                inputMode="numeric"
                maxLength={16}
                value={executorDraft.inn}
                onChange={(event) =>
                  setExecutorDraft((prev) => ({ ...prev, inn: event.target.value }))
                }
                className={INPUT_CLASS}
              />
            </label>

            <label htmlFor={`${idPrefix}-exec-bio`} className={`${LABEL_CLASS} sm:col-span-2`}>
              О себе (необязательно)
              <textarea
                id={`${idPrefix}-exec-bio`}
                rows={2}
                maxLength={500}
                value={executorDraft.bio}
                onChange={(event) =>
                  setExecutorDraft((prev) => ({ ...prev, bio: event.target.value }))
                }
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={isBusy}
              className="rounded-md border border-slate-500 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isBusy ? 'Создание профиля…' : 'Активировать профиль исполнителя'}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={cancelOnboarding}
              className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Отмена
            </button>
          </div>
        </form>
      )}

      {onboardingRole === 'customer' && (
        <form
          aria-label="Первичное заполнение профиля заказчика"
          onSubmit={(event) => void handleActivateCustomer(event)}
          className="space-y-3 rounded-md border border-slate-700 bg-slate-950/70 p-4"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-100">
              Создание профиля заказчика для этого аккаунта
            </h2>
            <p className="text-xs text-slate-400">
              Профиль компании заказчика будет создан отдельно от профиля исполнителя. Сделки с
              самим собой или собственной организацией запрещены.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label htmlFor={`${idPrefix}-cust-company`} className={LABEL_CLASS}>
              Название компании
              <input
                id={`${idPrefix}-cust-company`}
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={customerDraft.companyName}
                onChange={(event) =>
                  setCustomerDraft((prev) => ({ ...prev, companyName: event.target.value }))
                }
                placeholder="ООО «Вектор»"
                className={INPUT_CLASS}
              />
            </label>

            <label htmlFor={`${idPrefix}-cust-website`} className={LABEL_CLASS}>
              Сайт компании (необязательно)
              <input
                id={`${idPrefix}-cust-website`}
                type="text"
                maxLength={255}
                value={customerDraft.companyWebsite}
                onChange={(event) =>
                  setCustomerDraft((prev) => ({ ...prev, companyWebsite: event.target.value }))
                }
                placeholder="https://example.ru"
                className={INPUT_CLASS}
              />
            </label>

            <label htmlFor={`${idPrefix}-cust-inn`} className={LABEL_CLASS}>
              ИНН (необязательно)
              <input
                id={`${idPrefix}-cust-inn`}
                type="text"
                inputMode="numeric"
                maxLength={16}
                value={customerDraft.inn}
                onChange={(event) =>
                  setCustomerDraft((prev) => ({ ...prev, inn: event.target.value }))
                }
                className={INPUT_CLASS}
              />
            </label>

            <label htmlFor={`${idPrefix}-cust-industry`} className={LABEL_CLASS}>
              Отрасль (необязательно)
              <input
                id={`${idPrefix}-cust-industry`}
                type="text"
                maxLength={120}
                value={customerDraft.industry}
                onChange={(event) =>
                  setCustomerDraft((prev) => ({ ...prev, industry: event.target.value }))
                }
                className={INPUT_CLASS}
              />
            </label>

            <label htmlFor={`${idPrefix}-cust-position`} className={LABEL_CLASS}>
              Должность (необязательно)
              <input
                id={`${idPrefix}-cust-position`}
                type="text"
                maxLength={120}
                value={customerDraft.position}
                onChange={(event) =>
                  setCustomerDraft((prev) => ({ ...prev, position: event.target.value }))
                }
                className={INPUT_CLASS}
              />
            </label>

            <label
              htmlFor={`${idPrefix}-cust-description`}
              className={`${LABEL_CLASS} sm:col-span-2`}
            >
              Описание деятельности (необязательно)
              <textarea
                id={`${idPrefix}-cust-description`}
                rows={2}
                maxLength={500}
                value={customerDraft.businessDescription}
                onChange={(event) =>
                  setCustomerDraft((prev) => ({
                    ...prev,
                    businessDescription: event.target.value,
                  }))
                }
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={isBusy}
              className="rounded-md border border-slate-500 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isBusy ? 'Создание профиля…' : 'Активировать профиль заказчика'}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={cancelOnboarding}
              className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Отмена
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
