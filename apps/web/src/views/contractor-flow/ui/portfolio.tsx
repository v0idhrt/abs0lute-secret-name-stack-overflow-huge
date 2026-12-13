// @role исполнитель

import { useContext, useState } from 'react';
import { providerCatalog, providerMarketOrders } from '@/entities/order';
import {
  type Account,
  clearContractorState,
  completed,
  contractorApi,
  contractorErrorMessage,
  contractorOrganizationFormat,
  contractorWorkFormat,
  publication,
  publicResult,
  reputation,
  useContractorConnection,
  useDemo,
  visibleCase,
} from '@/entities/session';

import { NavigationMode, useNavigate, useScreenPath } from '@/shared/routing/navigation';
import type { ContractorStep } from '@/shared/routing/routes';
import { Form, field, str, strings } from '@/shared/ui/form';
import { ArrowUpRight, ChevronDown } from '@/shared/ui/icons';
import { Illustration } from '@/shared/ui/illustration';
import { Button } from '@/shared/ui/kit';
import { statuses } from '../model/verification';
import { Action, Card, Frame } from './cabinet';
import ui from './cabinet.module.css';
import { CaseEditor } from './case-editor';
import { CaseList } from './case-list';
import { Logo, LogoEditor } from './logo';
import styles from './profile.module.css';
import { Verification } from './verification';

const catalogs = [
  field('services', 'Услуги', {
    type: 'choices',
    options: providerCatalog.services,
    required: true,
  }),
  field('solutions', 'Типы решений', {
    type: 'choices',
    options: providerCatalog.solutions,
    required: true,
  }),
  field('technologies', 'Технологии', {
    type: 'choices',
    options: providerCatalog.technologies,
    required: true,
  }),
  field('industries', 'Отрасли', {
    type: 'choices',
    options: providerCatalog.industries,
    required: true,
  }),
];
const profileFields = [
  field('company', 'Имя или название', { required: true }),
  field('format', 'Формат команды', {
    type: 'select',
    options: ['Индивидуальный специалист', 'Команда специалистов', 'ИТ-компания или студия'],
    required: true,
  }),
  field('about', 'О вашей работе', { type: 'textarea', required: true }),
  ...catalogs,
  field('suggestion', 'Предложить значение для справочника (необязательно)'),
  field('region', 'Город или регион', { required: true }),
  field('workMode', 'Режим работы', {
    type: 'select',
    options: ['Удалённо', 'Очно', 'Оба варианта'],
    required: true,
  }),
  field('teamSize', 'Размер команды (необязательно)', { type: 'number' }),
  field('minBudget', 'Минимальный бюджет, ₽ (необязательно)', {
    type: 'number',
  }),
  field('website', 'Сайт (необязательно)', { type: 'url' }),
  field('professionalLink', 'Профессиональный профиль (необязательно)', {
    type: 'url',
  }),
  field('portfolioLink', 'Ссылка на портфолио (необязательно)', {
    type: 'url',
  }),
  field('achievements', 'Достижения (необязательно)', { type: 'textarea' }),
];

export function Portfolio({ screen, account }: { screen: string; account: Account }) {
  const { state, update, refreshContractor } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const backend = useContractorConnection();
  const published = publication(state);
  const selectedOrder =
    published && published.id === state.orderId
      ? published
      : isDemoUi
        ? providerMarketOrders.find((order) => order.id === state.orderId)
        : undefined;
  const navigate = useNavigate();
  const path = useScreenPath();
  const [saved, setSaved] = useState(false);
  const save = (change: (target: Account) => void) =>
    update((draft) => {
      if (draft.active) change(draft.accounts[draft.active]);
    });
  const go = (id: ContractorStep) => navigate(`provider-${id}`);
  const frame = (title: string, body: React.ReactNode) => <Frame title={title}>{body}</Frame>;
  switch (screen) {
    case 'provider-profile':
      return frame(
        'Профессиональный профиль',
        <>
          <Card title={statuses[account.verification]}>
            {!account.company && <Illustration subject="identity" size={88} />}
            <p>
              Формат команды видят заказчики. Юридический статус и реквизиты указываются отдельно в
              настройках.
            </p>
            <div className={ui.actions}>
              <Action to="provider-settings">Настройки проверки</Action>
              <Action to="provider-portfolio">Профиль и портфолио</Action>
            </div>
          </Card>
          <Card title="Представление команды">
            <LogoEditor />
            <p>
              Заполните основные поля и выберите хотя бы один вариант в каждом справочнике. Черновик
              останется в этой вкладке.
            </p>
          </Card>
          <div className={styles.editor}>
            <Form
              draftKey={account.identity + ':profile'}
              fields={profileFields}
              defaults={{
                ...account.profile,
                company: account.company || account.name,
              }}
              label="Сохранить профиль"
              submit={async (v) => {
                if (backend) {
                  try {
                    const list = (name: string) => (Array.isArray(v[name]) ? v[name] : []);
                    const headline =
                      typeof account.profile.headline === 'string' && account.profile.headline
                        ? account.profile.headline
                        : str(v, 'company');
                    const website = str(v, 'website');
                    const professionalLink = str(v, 'professionalLink');
                    const portfolioLink = str(v, 'portfolioLink');
                    await contractorApi.updateBasicProfile({
                      displayName: str(v, 'company'),
                      headline: headline.slice(0, 220),
                      organizationFormat: contractorOrganizationFormat(str(v, 'format')),
                      shortDescription: str(v, 'about'),
                      services: list('services'),
                      solutionTypes: list('solutions'),
                      technologies: list('technologies'),
                      industries: list('industries'),
                      teamSize: Number(v.teamSize) > 0 ? Number(v.teamSize) : null,
                      city: str(v, 'region'),
                      workFormat: contractorWorkFormat(str(v, 'workMode')),
                      website: website || portfolioLink || null,
                      githubUrl:
                        professionalLink || (website && portfolioLink ? portfolioLink : null),
                      minBudgetRub: Number(v.minBudget) > 0 ? Number(v.minBudget) : null,
                    });
                    const suggestion = str(v, 'suggestion');
                    if (suggestion.trim())
                      await contractorApi
                        .proposeDictionary('service', suggestion.trim())
                        .catch(() => null);
                    await refreshContractor();
                  } catch (error) {
                    return contractorErrorMessage(error);
                  }
                } else {
                  save((target) => {
                    target.company = str(v, 'company');
                    Object.assign(target.profile, strings(v));
                    for (const { name } of catalogs)
                      if (Array.isArray(v[name])) target.profile[name] = v[name];
                  });
                }
                if (account.company) go('portfolio');
                else if (!selectedOrder) go('market');
                else go(account.verification === 'approved' ? 'response' : 'verification');
              }}
            />
          </div>
        </>,
      );
    case 'provider-settings':
      return frame(
        'Настройки',
        <>
          <Card title="Допуск к заказам">
            <p>{statuses[account.verification]}</p>
            <p>
              Юридический статус — {account.legal.type || 'не указан'}. Реквизиты доступны только
              для проверки.
            </p>
            <div className={ui.actions}>
              <Action to="provider-verification">Юридические данные</Action>
              <Action to="provider-profile">
                {account.company ? 'Редактировать профиль' : 'Продолжить заполнение профиля'}
              </Action>
            </div>
          </Card>
          <div onChange={() => setSaved(false)}>
            <Form
              fields={[
                field('name', 'ФИО', { required: true }),
                field('email', 'Электронная почта', { type: 'email' }),
                field('mail', 'Уведомлять по почте', { type: 'check' }),
                field('hideTeamSize', 'Скрыть точный размер команды в публичном профиле', {
                  type: 'check',
                }),
              ]}
              defaults={{
                name: account.name,
                email: account.profile.email,
                mail: account.profile.mail === 'yes',
                hideTeamSize: account.profile.hideTeamSize === 'yes',
              }}
              label="Сохранить"
              submit={async (v) => {
                if (v.mail && !v.email)
                  return { fields: { email: 'Укажите почту для уведомлений' } };
                if (backend) {
                  try {
                    await contractorApi.updateSettings({
                      fullName: str(v, 'name'),
                      email: str(v, 'email') || null,
                      emailNotifications: !!v.mail,
                      hideExactTeamSizePublicly: !!v.hideTeamSize,
                    });
                    await refreshContractor();
                  } catch (error) {
                    return contractorErrorMessage(error);
                  }
                } else {
                  save((target) => {
                    target.name = str(v, 'name');
                    Object.assign(target.profile, {
                      email: str(v, 'email'),
                      mail: v.mail ? 'yes' : '',
                      hideTeamSize: v.hideTeamSize ? 'yes' : '',
                    });
                  });
                }
                setSaved(true);
              }}
            />
            {saved && <p role="status">Настройки сохранены</p>}
          </div>
          {state.showcaseProjects ? (
            <a className={ui.link} href={path('provider-profile') + '?demo=0'}>
              Выйти из деморежима
            </a>
          ) : (
            <Button
              variant="outline"
              onClick={async () => {
                if (backend) await contractorApi.logout();
                update((draft) => {
                  if (backend) clearContractorState(draft);
                  else delete draft.active;
                  delete draft.orderId;
                  delete draft.editCase;
                });
                go('login');
              }}
            >
              Выйти
            </Button>
          )}
        </>,
      );
    case 'provider-verification': {
      const canRespond =
        selectedOrder &&
        !account.projects[selectedOrder.id] &&
        (!account.responses[selectedOrder.id] ||
          account.responses[selectedOrder.id].status === 'Отозван');
      return (
        <Verification
          key={account.verification}
          account={account}
          order={canRespond ? selectedOrder.title : undefined}
        />
      );
    }
    case 'provider-case': {
      const existing = account.cases.find((item) => item.id === state.editCase);
      return <CaseEditor key={existing?.id ?? 'new'} item={existing} />;
    }
    default: {
      const publicMode = screen === 'provider-public';
      const stats = reputation(account, publicMode);
      const projects = completed(account).filter(
        (project) =>
          project.kind === 'safe' &&
          project.status === 'Принят' &&
          (!publicMode || publicResult(project)),
      );
      const verified = projects.filter((project) => project.metricsStatus === 'Проверено');
      return frame(
        publicMode ? 'Публичный профиль' : 'Профиль и портфолио',
        <>
          <div className={styles.identity}>
            <Card title={account.company || account.name}>
              <Logo value={account.profile.logo} />
              <p>
                {[
                  account.profile.format,
                  account.profile.workMode,
                  (!publicMode || account.profile.hideTeamSize !== 'yes') &&
                    account.profile.teamSize &&
                    'Человек в команде — ' + account.profile.teamSize,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p>{statuses[account.verification]}</p>
              <p>{account.profile.about}</p>
              {(!publicMode || account.profile.hideRegion !== 'yes') && (
                <p>{account.profile.region}</p>
              )}
              <details className={styles.expertise}>
                <summary>
                  <ChevronDown size={16} />
                  Специализация и технологии
                </summary>
                {catalogs.map(
                  ({ name, label }) =>
                    Array.isArray(account.profile[name]) && (
                      <p key={name}>
                        <strong>{label} </strong>
                        {account.profile[name].join(', ')}
                      </p>
                    ),
                )}
              </details>
              {account.profile.minBudget && (
                <p>Проекты от {Number(account.profile.minBudget).toLocaleString('ru-RU')} ₽</p>
              )}
              {account.profile.achievements && (
                <p className="preserve-lines">
                  <strong>Достижения </strong>
                  {account.profile.achievements}
                </p>
              )}
              <div className={ui.actions}>
                {(() => {
                  const seen = new Set<string>();
                  return Object.entries({
                    website: 'Сайт',
                    professionalLink: 'Профессиональный профиль',
                    portfolioLink: 'Портфолио команды',
                  }).map(([key, label]) => {
                    const url = account.profile[key];
                    if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || seen.has(url)) {
                      return null;
                    }
                    seen.add(url);
                    return (
                      <a key={key} href={url} target="_blank" rel="noopener noreferrer">
                        {label} <ArrowUpRight size={18} />
                      </a>
                    );
                  });
                })()}
              </div>
              <div className={ui.actions}>
                {publicMode ? (
                  <Action to="provider-portfolio">К портфолио</Action>
                ) : (
                  <>
                    <Action to="provider-profile">Редактировать профиль</Action>
                    <Action to="provider-public">Публичный профиль</Action>
                    <Button
                      onClick={() => {
                        update((draft) => {
                          delete draft.editCase;
                        });
                        go('case');
                      }}
                    >
                      Добавить кейс
                    </Button>
                  </>
                )}
              </div>
            </Card>
            <Card title="Репутация">
              <p>
                Подтверждённые коммерческие кейсы:{' '}
                {
                  account.cases.filter(
                    (item) =>
                      (publicMode ? visibleCase(item) : item.status === 'Подтверждён') &&
                      item.fields.type === 'Коммерческий',
                  ).length
                }
              </p>
              <p>
                Принято безопасных сделок: {projects.length}. С проверенными метриками:{' '}
                {verified.length}.
              </p>
              <strong>{stats.level}</strong>
              <p>
                Просрочки · {stats.late} · Споры · {stats.disputes} · Возвраты · {stats.refunds}
              </p>
              <small>
                {publicMode ? 'Только опубликованные кейсы.' : 'Учтены завершённые сделки.'}{' '}
                {isDemoUi
                  ? 'Уровень в демо учитывает сроки, приёмку, расчёт и проверку. Продвижение на него не влияет.'
                  : 'Уровень учитывает сроки, приёмку, расчёт и проверку. Продвижение на него не влияет.'}
              </small>
              {!publicMode && !!stats.history.length && (
                <details>
                  <summary>
                    <ChevronDown size={16} />
                    История уровня
                  </summary>
                  {stats.history.map((row) => (
                    <p key={row.at + row.title}>
                      {row.at && new Date(row.at).toLocaleDateString('ru-RU')} · {row.title} ·{' '}
                      {row.status} · {row.timing} · {row.disputed ? 'Был спор' : 'Без споров'} ·{' '}
                      {row.level}
                    </p>
                  ))}
                </details>
              )}
            </Card>
          </div>
          <CaseList account={account} publicMode={publicMode} />
          {verified.length > 0 ? (
            <h2>Безопасные сделки</h2>
          ) : (
            !publicMode && (
              <Card title="Безопасные сделки">
                <p>Здесь появятся результаты сделок после проверки замеров.</p>
              </Card>
            )
          )}
          {verified
            .filter((item) => !publicMode || publicResult(item))
            .map((item) => (
              <Card
                key={item.terms.scope + item.terms.amount}
                title="Подтверждённый результат безопасной сделки"
              >
                <p>
                  {item.terms.metric} · {item.terms.baseline ? item.terms.baseline + ' → ' : ''}
                  {item.metrics?.measured} {item.terms.unit}
                </p>
                {!publicMode && item.terms.metric2 && (
                  <p>
                    {item.terms.metric2} ·{' '}
                    {item.terms.baseline2 ? item.terms.baseline2 + ' → ' : ''}
                    {item.metrics?.measured2} {item.terms.unit2}
                  </p>
                )}
              </Card>
            ))}
        </>,
      );
    }
  }
}
