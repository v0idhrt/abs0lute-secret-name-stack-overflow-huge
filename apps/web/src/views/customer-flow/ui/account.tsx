// @role заказчик

import { UpdateCustomerCompanySchema } from '@app/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useContext, useState } from 'react';
import {
  CustomerApiError,
  customerApi,
  customerErrorMessage,
  type DemoState,
  hydrateContractorState,
  loadContractorWorkspace,
  setContractorSessionTokens,
  syncCustomerBusiness,
  syncCustomerUser,
  useDemo,
} from '@/entities/session';
import { NavigationMode, useNavigate, useScreenPath } from '@/shared/routing/navigation';
import { Link } from '@/shared/routing/next-compat';
import { Form, field, strings } from '@/shared/ui/form';
import {
  ArrowLeftRight,
  ArrowRight,
  Bell,
  Building2,
  FileText,
  Pencil,
  Settings,
} from '@/shared/ui/icons';
import { PendingLabel } from '@/shared/ui/kit/base';
import { industries } from '../model/diagnosis';
import { scales, text } from '../model/specification';
import s from './account.module.css';

const personal = [
  field('name', 'ФИО', { required: true, max: 120, autoComplete: 'name' }),
  field('position', 'Должность', { max: 100 }),
  field('email', 'Рабочая почта', { type: 'email', autoComplete: 'email' }),
];
const company = [
  field('company', 'Название компании', { required: true, max: 160 }),
  field('website', 'Сайт компании', { type: 'url' }),
  field('industry', 'Отрасль', { type: 'select', options: industries }),
  field('scale', 'Размер команды', { type: 'select', options: scales }),
  field('business', 'Чем занимается компания', { type: 'textarea', max: 1500 }),
  field('software', 'Используемые системы', { max: 200 }),
];
type Account = NonNullable<DemoState['customerAccounts']>[string];

export function CustomerAccount({ settings = false }: { settings?: boolean }) {
  const { state, update, customerHydrating } = useDemo();
  const mode = useContext(NavigationMode);
  const real = mode === 'product';
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const path = useScreenPath();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [edit, setEdit] = useState<'person' | 'company'>();
  const [notice, notify] = useState('');
  const [error, setError] = useState('');
  const phone = state.phone.client;
  const { mutateAsync: updateAccount, isPending: savingAccount } = useMutation({
    mutationFn: customerApi.updateAccount,
  });
  const { mutateAsync: updateBusiness, isPending: savingBusiness } = useMutation({
    mutationFn: customerApi.updateBusinessProfile,
  });
  const { mutateAsync: logoutAccount, isPending: loggingOut } = useMutation({
    mutationFn: async () => {
      if (real) await customerApi.logout();
      queryClient.removeQueries({ queryKey: ['customer-flow'] });
      update((draft) => {
        delete draft.phone.client;
        draft.customer = {};
        delete draft.customerProject;
        delete draft.pendingRequest;
        delete draft.challenges?.client;
        delete draft.confirmed.client;
        delete draft.customerVerificationToken;
      });
      navigate('client-login');
    },
  });
  const { mutateAsync: switchToExecutor, isPending: switchingRole } = useMutation({
    mutationFn: async () => {
      if (!real) {
        navigate('provider-login');
        return;
      }
      try {
        const session = await customerApi.switchRole('executor');
        setContractorSessionTokens(
          session.refreshToken
            ? { token: session.token, refreshToken: session.refreshToken }
            : { token: session.token },
        );
        const workspace = await loadContractorWorkspace();
        update((draft) => {
          hydrateContractorState(draft, workspace);
        });
        const needsProfile =
          !workspace.profile.displayName ||
          (workspace.profile.verificationStatus === 'draft' &&
            (!workspace.profile.shortDescription?.trim() || !workspace.profile.services.length));
        navigate(needsProfile ? 'provider-profile' : 'provider-market');
      } catch (issue) {
        if (
          issue instanceof CustomerApiError &&
          (issue.code === 'ROLE_PROFILE_ONBOARDING_REQUIRED' || issue.status === 409)
        ) {
          navigate('provider-login');
          return;
        }
        throw issue;
      }
    },
  });
  const busy = customerHydrating || savingAccount || savingBusiness || loggingOut || switchingRole;
  if (real && customerHydrating) return <PendingLabel>Загружаем профиль…</PendingLabel>;
  if (!phone || !state.clients[phone])
    return (
      <div className={s.card}>
        <h2>Войдите в аккаунт заказчика</h2>
        <Link href={path('client-login')}>Войти по телефону</Link>
      </div>
    );
  const account = state.customerAccounts?.[phone];
  const name = state.clients[phone];
  const number = phone.replace(/^7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 ($1) $2-$3-$4');
  const business: Record<string, string> =
    account?.business ??
    Object.fromEntries(company.map((f) => [f.name, text(state.customer, f.name)]));
  async function save(patch: Account, newName?: string) {
    if (real) {
      if (patch.business) {
        const company = UpdateCustomerCompanySchema.parse(patch.business);
        const workspace = await updateBusiness(company);
        update((draft) => syncCustomerBusiness(draft, workspace));
      } else {
        const user = await updateAccount({
          fullName: newName,
          email: patch.email,
          position: patch.position,
          notificationsMuted: patch.muted,
          prefillCompany: patch.prefill,
        });
        if (user.role !== 'customer') throw new Error('Войдите в аккаунт заказчика');
        update((draft) => syncCustomerUser(draft, user));
      }
    } else
      update((d) => {
        if (!phone || d.phone.client !== phone) return;
        d.customerAccounts ??= {};
        d.customerAccounts[phone] = { ...d.customerAccounts[phone], ...patch };
        if (newName) d.clients[phone] = newName;
      });
    setEdit(undefined);
    notify('Изменения сохранены');
  }
  const cancel = (
    <button type="button" disabled={busy} onClick={() => setEdit(undefined)}>
      Отмена
    </button>
  );
  const editButton = (part: 'person' | 'company', label: string) => (
    <button
      type="button"
      disabled={!!edit || busy}
      onClick={() => {
        notify('');
        setEdit(part);
      }}
    >
      <Pencil size={17} />
      {label}
    </button>
  );
  const preferences = [
    {
      key: 'muted',
      icon: Bell,
      label: 'Счётчик уведомлений',
      hint: 'Показывать количество непрочитанных уведомлений на колокольчике.',
      checked: !(account?.muted ?? state.customer.muted === 'yes'),
    },
    {
      key: 'prefill',
      icon: FileText,
      label: 'Автозаполнение заявок',
      hint: 'Подставлять сохранённые данные компании в новые проекты.',
      checked: account?.prefill !== false,
    },
  ] as const;
  return (
    <div className={s.layout}>
      <section className={s.card}>
        <div className={s.identity}>
          <span aria-hidden="true">
            {name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((word) => word[0])
              .join('')
              .toUpperCase()}
          </span>
          <div>
            <h2>{name}</h2>
            <p>{account?.position || 'Заказчик'}</p>
          </div>
        </div>
        {edit === 'person' ? (
          <Form
            fields={personal}
            defaults={{
              name,
              position: account?.position,
              email: account?.email,
            }}
            label="Сохранить данные"
            submit={async (values) => {
              const { name, email, position } = strings(values);
              try {
                await save({ email, position }, name);
              } catch (issue) {
                return customerErrorMessage(issue);
              }
            }}
          >
            {cancel}
          </Form>
        ) : (
          <>
            <dl>
              <div>
                <dt>Телефон для входа</dt>
                <dd>{number}</dd>
              </div>
              <div>
                <dt>Рабочая почта</dt>
                <dd>
                  {account?.email || (
                    <button
                      type="button"
                      disabled={!!edit || busy}
                      onClick={() => setEdit('person')}
                    >
                      Добавить почту
                    </button>
                  )}
                </dd>
              </div>
            </dl>
            {settings ? (
              <Link href={path('client-profile')}>
                Открыть профиль <ArrowRight size={18} />
              </Link>
            ) : (
              editButton('person', 'Изменить личные данные')
            )}
          </>
        )}
      </section>
      <div className={s.stack}>
        {settings ? (
          <>
            <section className={s.card}>
              <h2>Настройки аккаунта</h2>
              {savingAccount && <PendingLabel>Сохраняем настройки…</PendingLabel>}
              {preferences.map(({ key, icon: Icon, label, hint, checked }) => (
                <label key={key} className={s.preference}>
                  <Icon size={22} />
                  <span>
                    <strong>{label}</strong>
                    <small>{hint}</small>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={label}
                    aria-checked={checked}
                    checked={checked}
                    disabled={busy}
                    onChange={() =>
                      void save({ [key]: key === 'muted' ? checked : !checked }).catch((issue) =>
                        notify(customerErrorMessage(issue)),
                      )
                    }
                  />
                </label>
              ))}
            </section>
            <section className={s.card}>
              <h2>Аккаунт и роли</h2>
              <p>Переключитесь в кабинет исполнителя или завершите текущую сессию заказчика.</p>
              <div className={s.links}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    notify('');
                    void switchToExecutor().catch((issue) => setError(customerErrorMessage(issue)));
                  }}
                >
                  {switchingRole ? (
                    <PendingLabel>Открываем кабинет…</PendingLabel>
                  ) : (
                    <>
                      <ArrowLeftRight size={18} /> Кабинет исполнителя
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    notify('');
                    void logoutAccount().catch((issue) => setError(customerErrorMessage(issue)));
                  }}
                >
                  {loggingOut ? <PendingLabel>Выходим…</PendingLabel> : 'Выйти из аккаунта'}
                </button>
              </div>
            </section>
            {isDemoUi && (
              <section className={s.card}>
                <h2>Деморежим</h2>
                <p>
                  {state.showcaseProjects
                    ? 'Вы работаете с примерами проектов. При выходе откроется ваша обычная сессия.'
                    : 'Попробуйте работу с 12 примерами проектов. Данные вашей заявки сохранятся отдельно.'}
                </p>
                <a
                  href={path('client-dashboard') + (state.showcaseProjects ? '?demo=0' : '?demo=1')}
                >
                  {state.showcaseProjects ? 'Выйти из деморежима' : 'Открыть деморежим'}{' '}
                  <ArrowRight size={18} />
                </a>
              </section>
            )}
          </>
        ) : (
          <>
            <section className={s.card}>
              <div className={s.heading}>
                <h2>
                  <Building2 size={24} />
                  Компания
                </h2>
                {edit !== 'company' &&
                  editButton(
                    'company',
                    business.company ? 'Изменить компанию' : 'Добавить компанию',
                  )}
              </div>
              {edit === 'company' ? (
                <>
                  <p>
                    Изменения сохранятся в профиле. Данные текущего проекта и отправленные ТЗ
                    останутся прежними.
                  </p>
                  <Form
                    fields={company.map((input) =>
                      input.name === 'industry' &&
                      business.industry &&
                      !industries.includes(business.industry)
                        ? { ...input, options: [...industries, business.industry] }
                        : input,
                    )}
                    defaults={business}
                    label="Сохранить компанию"
                    submit={async (values) => {
                      try {
                        await save({ business: strings(values) });
                      } catch (issue) {
                        return customerErrorMessage(issue);
                      }
                    }}
                  >
                    {cancel}
                  </Form>
                </>
              ) : (
                <>
                  <dl className={s.facts}>
                    {company.map((f) => (
                      <div key={f.name}>
                        <dt>{f.label}</dt>
                        <dd>
                          {business[f.name] || (
                            <button
                              type="button"
                              disabled={!!edit || busy}
                              aria-label={'Заполнить · ' + f.label}
                              onClick={() => setEdit('company')}
                            >
                              Заполнить
                            </button>
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {!account?.business && (
                    <p>
                      Здесь показаны данные текущей заявки. Сохраните компанию в профиле для
                      следующих проектов.
                    </p>
                  )}
                </>
              )}
            </section>
            <div className={s.links}>
              <Link href={path('client-settings')}>
                <Settings size={18} />
                Настройки аккаунта
              </Link>
              {state.customer.problem && (
                <Link href={path('client-review')}>
                  Профиль бизнеса в проекте <ArrowRight size={18} />
                </Link>
              )}
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <span role="status">{notice}</span>
      </div>
    </div>
  );
}
