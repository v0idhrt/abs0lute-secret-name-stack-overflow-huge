import {
  ALLOWED_DEAL_FORMAT_LABELS,
  type AllowedDealFormat,
  BUSINESS_PROCESS_DICTIONARY_OPTIONS,
  CATALOGUE_SORT_BY_LABELS,
  type CatalogueSortBy,
  COLLABORATION_PROPOSAL_STATUS_LABELS,
  CONTRACTOR_AVAILABILITY_LABELS,
  CONTRACTOR_ORGANIZATION_FORMAT_LABELS,
  CONTRACTOR_SERVICE_OPTIONS,
  CONTRACTOR_SOLUTION_TYPE_OPTIONS,
  CONTRACTOR_TECH_STACK_OPTIONS,
  CONTRACTOR_WORK_FORMAT_LABELS,
  type ContractorAvailabilityStatus,
  type ContractorOrganizationFormat,
  type ContractorWorkFormat,
  DESIRED_TIMELINE_LABELS,
  type DesiredTimeline,
  DesiredTimelineSchema,
  type DiagnosticSessionSummary,
  INDUSTRY_DICTIONARY_OPTIONS,
  MATCHING_CANDIDATE_CATEGORY_LABELS,
  type ManualInviteCompatibilityResponse,
  type MatchedContractorItem,
  type ProjectMatchingResponse,
} from '@app/shared';
import { useEffect, useState } from 'react';
import { FastTrackProjectModal } from '@/features/fast-track';
import { BADGE, BUTTON, ContractorInfo, ContractorProfile, PANEL } from './ContractorProfile';
import {
  clearPendingContractorInvite,
  type PendingContractorInvite,
  savePendingContractorInvite,
} from './pending-contractor-invite';
import {
  type ContractorCatalogueFilters,
  EMPTY_CATALOGUE_FILTERS,
  useContractorCatalogue,
} from './use-customer-collaboration';
import {
  useCustomerCompletedProjects,
  useManualInviteCompatibility,
  useSendCollaborationProposals,
} from './use-project-matching';

const INPUT = 'mt-1 block w-full rounded border border-slate-700 bg-slate-950 p-2 text-sm';

function createRotationSeed(): string {
  const day = new Date().toISOString().slice(0, 10);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${day}-${rand}`;
}

function toggleArrayValue<T extends string>(items: ReadonlyArray<T>, value: T): T[] {
  return items.includes(value) ? items.filter((item) => item !== value) : [...items, value];
}

function MultiSelectFilterGroup<T extends string>({
  legend,
  options,
  selected,
  onToggle,
}: {
  legend: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  selected: ReadonlyArray<T>;
  onToggle: (value: T) => void;
}) {
  return (
    <details className="rounded border border-slate-800 bg-slate-950/60 p-2">
      <summary className="cursor-pointer text-xs font-medium text-slate-200">
        {legend}
        {selected.length > 0 ? ` (выбрано: ${selected.length})` : ''}
      </summary>
      <fieldset className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="sr-only">{legend}</legend>
        {options.map((opt) => (
          <label key={opt.value} className="flex items-start gap-2 text-xs text-slate-200">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={selected.includes(opt.value)}
              onChange={() => onToggle(opt.value)}
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </fieldset>
    </details>
  );
}

function CompatibilityFeedback({
  compatibility,
  isPending,
}: {
  compatibility: ManualInviteCompatibilityResponse | null | undefined;
  isPending: boolean;
}) {
  if (isPending) {
    return (
      <p role="status" className="text-xs text-slate-400">
        Проверка совместимости с ТЗ…
      </p>
    );
  }
  if (!compatibility) return null;

  return (
    <div className="space-y-2 text-xs">
      <p className="text-slate-300">
        Проверка по утверждённому ТЗ v{compatibility.specificationVersion}:{' '}
        {compatibility.isEligible
          ? 'исполнитель допущен к приглашению'
          : 'обнаружены ограничения или несоответствия'}
      </p>
      {compatibility.isSelfConflict && (
        <div role="alert" className="space-y-1 rounded border-2 border-slate-400 bg-slate-950 p-2">
          <p className="font-medium text-slate-100">
            Заблокировано: самоторговля (SELF_DEALING_FORBIDDEN)
          </p>
          <p className="text-slate-300">
            Нельзя предложить проект самому себе или своей организации. Выберите другого
            исполнителя.
          </p>
        </div>
      )}
      {compatibility.blockingReasons.length > 0 && (
        <div role="alert" className="space-y-1 rounded border border-slate-500 bg-slate-950 p-2">
          <p className="font-medium text-slate-100">Приглашение заблокировано</p>
          <ul className="list-disc pl-5 text-slate-200">
            {compatibility.blockingReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
      {compatibility.warnings.length > 0 && (
        <div role="alert" className="space-y-1 rounded border border-slate-600 bg-slate-950 p-2">
          <p className="font-medium text-slate-100">
            Предупреждения о совместимости при ручном приглашении (п. 18.2)
          </p>
          <ul className="list-disc pl-5 text-slate-200">
            {compatibility.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
      {compatibility.unknownConditions.length > 0 && (
        <div className="space-y-1 rounded border border-slate-700 bg-slate-950 p-2">
          <p className="font-medium text-slate-200">Неуточнённые условия</p>
          <ul className="list-disc pl-5 text-slate-300">
            {compatibility.unknownConditions.map((cond) => (
              <li key={cond}>{cond}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CatalogueInviteForm({
  token,
  sessionId,
  projectTitle,
  tzVersion,
  defaultTimeline = '1_2_months',
  defaultBudgetRub = null,
  contractorId,
  contractorName,
  onSuccess,
  onClose,
}: {
  token: string;
  sessionId: string;
  projectTitle: string;
  tzVersion?: number;
  defaultTimeline?: DesiredTimeline;
  defaultBudgetRub?: number | null;
  contractorId: string;
  contractorName: string;
  onSuccess: () => void;
  onClose: () => void;
}) {
  const send = useSendCollaborationProposals(token, sessionId);
  const compatibility = useManualInviteCompatibility(token, sessionId, contractorId);
  const [desiredTimeline, setDesiredTimeline] = useState<DesiredTimeline>(defaultTimeline);
  const [budget, setBudget] = useState(defaultBudgetRub?.toString() ?? '');
  const [coverLetter, setCoverLetter] = useState('');
  const [allowedDealFormat, setAllowedDealFormat] = useState<AllowedDealFormat>('any');
  const [grantFullTzAccess, setGrantFullTzAccess] = useState(false);

  const isBlocked = (compatibility.data?.blockingReasons.length ?? 0) > 0;
  const resolvedTzVersion = tzVersion ?? compatibility.data?.specificationVersion;

  return (
    <form
      aria-label={`Персональное приглашение для ${contractorName}`}
      className={PANEL}
      onSubmit={(event) => {
        event.preventDefault();
        if (isBlocked) return;
        send.mutate(
          {
            contractorIds: [contractorId],
            desiredTimeline,
            definedBudgetRub: budget === '' ? null : Number(budget),
            ...(coverLetter.trim() ? { coverLetter: coverLetter.trim() } : {}),
            allowedDealFormat,
            grantFullTzAccess,
          },
          {
            onSuccess: () => {
              clearPendingContractorInvite();
              onSuccess();
            },
          },
        );
      }}
    >
      <fieldset disabled={send.isPending} className="space-y-3">
        <legend className="font-medium">Персональное приглашение: {contractorName}</legend>
        <p className="text-slate-400">
          Проект: {projectTitle}
          {resolvedTzVersion ? ` · ТЗ v${resolvedTzVersion}` : ''}
        </p>

        <CompatibilityFeedback
          compatibility={compatibility.data}
          isPending={compatibility.isPending}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            Желаемые сроки
            <select
              className={INPUT}
              value={desiredTimeline}
              onChange={(event) =>
                setDesiredTimeline(DesiredTimelineSchema.parse(event.target.value))
              }
            >
              {DesiredTimelineSchema.options.map((key) => (
                <option key={key} value={key}>
                  {DESIRED_TIMELINE_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Бюджет, ₽ (необязательно)
            <input
              type="number"
              className={INPUT}
              min={0}
              step={1}
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
            />
          </label>
        </div>
        <label className="block">
          Допустимый формат сделки
          <select
            className={INPUT}
            value={allowedDealFormat}
            onChange={(event) => setAllowedDealFormat(event.target.value as AllowedDealFormat)}
          >
            {Object.entries(ALLOWED_DEAL_FORMAT_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={grantFullTzAccess}
            onChange={(event) => setGrantFullTzAccess(event.target.checked)}
          />
          Открыть доступ к полному ТЗ этому исполнителю
        </label>
        <label className="block">
          Сопроводительное письмо (опционально)
          <textarea
            className={INPUT}
            rows={3}
            maxLength={2000}
            value={coverLetter}
            onChange={(event) => setCoverLetter(event.target.value)}
          />
        </label>
        {send.error && <p role="alert">{send.error.message}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={BUTTON} disabled={isBlocked}>
            Отправить приглашение
          </button>
          <button type="button" className={BUTTON} onClick={onClose}>
            Отмена
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function StandaloneProjectInvitePanel({
  token,
  contractorId,
  contractorName,
  completedProjects,
  isLoadingProjects,
  onNavigateToCreateProject,
  onSuccess,
  onClose,
}: {
  token: string;
  contractorId: string;
  contractorName: string;
  completedProjects: DiagnosticSessionSummary[];
  isLoadingProjects: boolean;
  onNavigateToCreateProject?: () => void;
  onSuccess: (projectTitle: string) => void;
  onClose: () => void;
}) {
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    () => completedProjects[0]?.id ?? '',
  );

  useEffect(() => {
    if (!selectedSessionId && completedProjects[0]?.id) {
      setSelectedSessionId(completedProjects[0].id);
    }
  }, [completedProjects, selectedSessionId]);

  useEffect(() => {
    if (!isLoadingProjects && completedProjects.length === 0) {
      savePendingContractorInvite({ contractorId, contractorName });
    }
  }, [isLoadingProjects, completedProjects.length, contractorId, contractorName]);

  if (isLoadingProjects) {
    return <p role="status">Проверка проектов с утверждённым ТЗ…</p>;
  }

  // Section 18.2: No approved project yet
  if (completedProjects.length === 0) {
    return (
      <section aria-label="Отложенное приглашение исполнителя" className={`${PANEL} bg-slate-950`}>
        <h6 className="font-medium text-slate-100">Пока нет проекта с утверждённым ТЗ (п. 18.2)</h6>
        <p className="text-slate-300">
          Мы сохранили выбранного исполнителя «{contractorName}». Создайте новый проект или
          завершите диагностику черновика, чтобы утвердить ТЗ и сразу отправить приглашение.
        </p>
        <div className="flex flex-wrap gap-2">
          {onNavigateToCreateProject && (
            <button
              type="button"
              className={BUTTON}
              onClick={() => {
                savePendingContractorInvite({ contractorId, contractorName });
                onNavigateToCreateProject();
              }}
            >
              Создать новый проект / завершить диагностику черновика
            </button>
          )}
          <button type="button" className={BUTTON} onClick={onClose}>
            Закрыть
          </button>
        </div>
      </section>
    );
  }

  // Section 18.1: Has 1+ completed projects with approved ТЗ
  const activeProject =
    completedProjects.find((item) => item.id === selectedSessionId) ?? completedProjects[0];
  const activeTitle = activeProject
    ? activeProject.confirmedProblem || activeProject.rawQuery
    : 'Выбранный проект';

  return (
    <section aria-label="Выбор проекта для приглашения" className={`${PANEL} bg-slate-950`}>
      <label className="block">
        Выберите проект с утверждённым ТЗ (п. 18.1)
        <select
          className={INPUT}
          value={activeProject?.id ?? ''}
          onChange={(event) => setSelectedSessionId(event.target.value)}
        >
          {completedProjects.map((session) => (
            <option key={session.id} value={session.id}>
              {session.confirmedProblem || session.rawQuery}
            </option>
          ))}
        </select>
      </label>

      {activeProject && (
        <CatalogueInviteForm
          key={activeProject.id}
          token={token}
          sessionId={activeProject.id}
          projectTitle={activeTitle}
          contractorId={contractorId}
          contractorName={contractorName}
          onSuccess={() => onSuccess(activeTitle)}
          onClose={onClose}
        />
      )}
    </section>
  );
}

export interface ContractorCatalogueProps {
  token?: string | null;
  project?: ProjectMatchingResponse | null;
  initialInviteContractorId?: string | null;
  onGuestInviteRedirect?: (invite: PendingContractorInvite) => void;
  onNavigateToCreateProject?: () => void;
  onPendingInviteChange?: (invite: PendingContractorInvite | null) => void;
}

const SERVICE_FILTER_OPTIONS = CONTRACTOR_SERVICE_OPTIONS.map((v) => ({ value: v, label: v }));
const SOLUTION_FILTER_OPTIONS = CONTRACTOR_SOLUTION_TYPE_OPTIONS.map((v) => ({
  value: v,
  label: v,
}));
const TECH_FILTER_OPTIONS = CONTRACTOR_TECH_STACK_OPTIONS.map((v) => ({ value: v, label: v }));
const INDUSTRY_FILTER_OPTIONS = INDUSTRY_DICTIONARY_OPTIONS.map((v) => ({ value: v, label: v }));
const PROCESS_FILTER_OPTIONS = BUSINESS_PROCESS_DICTIONARY_OPTIONS.map((v) => ({
  value: v,
  label: v,
}));
const ORG_FORMAT_OPTIONS = (
  Object.entries(CONTRACTOR_ORGANIZATION_FORMAT_LABELS) as [ContractorOrganizationFormat, string][]
).map(([value, label]) => ({ value, label }));
const AVAILABILITY_OPTIONS = (
  Object.entries(CONTRACTOR_AVAILABILITY_LABELS) as [ContractorAvailabilityStatus, string][]
).map(([value, label]) => ({ value, label }));

/**
 * Screen 06.02 — Independent General Catalogue & Project-Bound Catalogue (FLOW 06 v2.0).
 * Supports guest read-only browsing, multiselect filters, stable neutral rotation,
 * and Section 18.1 / 18.2 manual invitation flows.
 */
export function ContractorCatalogue({
  token = null,
  project = null,
  initialInviteContractorId = null,
  onGuestInviteRedirect,
  onNavigateToCreateProject,
  onPendingInviteChange,
}: ContractorCatalogueProps) {
  const [filters, setFilters] = useState<ContractorCatalogueFilters>(EMPTY_CATALOGUE_FILTERS);
  const [rotationSeed, setRotationSeed] = useState<string>(createRotationSeed);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [inviteId, setInviteId] = useState<string | null>(initialInviteContractorId);
  const [invitedNotice, setInvitedNotice] = useState<string | null>(null);
  const [fastTrackContractor, setFastTrackContractor] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const isGuest = !token;
  const isStandaloneAuth = Boolean(token) && !project;
  const completedProjectsQuery = useCustomerCompletedProjects(token, isStandaloneAuth);
  const completedProjects = completedProjectsQuery.data ?? [];

  const catalogue = useContractorCatalogue(
    token,
    project?.sessionId ?? null,
    filters,
    rotationSeed,
    true,
  );
  const items = catalogue.data?.contractors ?? [];
  const totalCount = catalogue.data?.totalCount ?? items.length;
  const appliedSortBy =
    catalogue.data?.appliedSortBy ??
    (filters.sortBy || (filters.q.trim() ? 'relevance' : 'neutral_rotation'));
  const totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize));

  const updateFilter = <K extends keyof ContractorCatalogueFilters>(
    key: K,
    value: ContractorCatalogueFilters[K],
  ) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      ...(key === 'page' ? {} : { page: 1 }),
    }));
  };

  const handleOfferCollaboration = (item: MatchedContractorItem) => {
    const { contractor } = item;
    setInvitedNotice(null);

    if (isGuest) {
      const invite: PendingContractorInvite = {
        contractorId: contractor.id,
        contractorName: contractor.name,
      };
      savePendingContractorInvite(invite);
      onPendingInviteChange?.(invite);
      if (onGuestInviteRedirect) {
        onGuestInviteRedirect(invite);
      } else {
        setInvitedNotice(
          `Выбран исполнитель «${contractor.name}» — войдите или создайте проект, чтобы отправить приглашение.`,
        );
      }
      return;
    }

    if (isStandaloneAuth && !completedProjectsQuery.isPending && completedProjects.length === 0) {
      const invite: PendingContractorInvite = {
        contractorId: contractor.id,
        contractorName: contractor.name,
      };
      savePendingContractorInvite(invite);
      onPendingInviteChange?.(invite);
    }

    setInviteId((current) => (current === contractor.id ? null : contractor.id));
  };

  return (
    <section aria-label="Общий каталог подрядчиков" className="space-y-4 text-sm text-slate-200">
      <header className={PANEL}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <h4 className="font-medium text-slate-100">Общий каталог подрядчиков (Экран 06.02)</h4>
            <p className="text-slate-400">
              {project
                ? `Самостоятельный поиск и фильтрация верифицированных исполнителей с учётом проекта «${project.projectTitle}».`
                : isGuest
                  ? 'Гостевой просмотр верифицированных исполнителей и их подтверждённых кейсов. Для приглашения выберите исполнителя и перейдите ко входу или созданию проекта.'
                  : 'Независимый каталог верифицированных исполнителей: подбирайте подрядчиков по услугам, технологиям, отраслям и доступности.'}
            </p>
          </div>
          <span className={BADGE}>Сортировка: {CATALOGUE_SORT_BY_LABELS[appliedSortBy]}</span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            Поиск по каталогу
            <input
              type="search"
              className={INPUT}
              placeholder="Название, компетенции, кейсы…"
              value={filters.q}
              onChange={(event) => updateFilter('q', event.target.value)}
            />
          </label>
          <label className="block">
            Город
            <input
              type="text"
              className={INPUT}
              placeholder="Например, Казань или Москва"
              value={filters.city}
              onChange={(event) => updateFilter('city', event.target.value)}
            />
          </label>
          <label className="block">
            Формат взаимодействия
            <select
              className={INPUT}
              value={filters.workFormat}
              onChange={(event) =>
                updateFilter('workFormat', event.target.value as ContractorWorkFormat | '')
              }
            >
              <option value="">Любой формат</option>
              {Object.entries(CONTRACTOR_WORK_FORMAT_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Бюджет проекта (₽)
            <input
              type="number"
              min={0}
              step={10000}
              className={INPUT}
              placeholder="Например, 300000"
              value={filters.projectBudgetRub}
              onChange={(event) => updateFilter('projectBudgetRub', event.target.value)}
            />
          </label>
          <label className="block">
            Сортировка выдачи
            <select
              className={INPUT}
              value={filters.sortBy}
              onChange={(event) =>
                updateFilter('sortBy', event.target.value as CatalogueSortBy | '')
              }
            >
              <option value="">
                Авто ({filters.q.trim() ? 'по релевантности' : 'нейтральная ротация'})
              </option>
              {(Object.entries(CATALOGUE_SORT_BY_LABELS) as [CatalogueSortBy, string][]).map(
                ([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>

        <div className="space-y-2">
          <MultiSelectFilterGroup
            legend="Услуги"
            options={SERVICE_FILTER_OPTIONS}
            selected={filters.services}
            onToggle={(value) =>
              updateFilter('services', toggleArrayValue(filters.services, value))
            }
          />
          <MultiSelectFilterGroup
            legend="Типы решений"
            options={SOLUTION_FILTER_OPTIONS}
            selected={filters.solutionTypes}
            onToggle={(value) =>
              updateFilter('solutionTypes', toggleArrayValue(filters.solutionTypes, value))
            }
          />
          <MultiSelectFilterGroup
            legend="Технологии"
            options={TECH_FILTER_OPTIONS}
            selected={filters.technologies}
            onToggle={(value) =>
              updateFilter('technologies', toggleArrayValue(filters.technologies, value))
            }
          />
          <MultiSelectFilterGroup
            legend="Отрасли"
            options={INDUSTRY_FILTER_OPTIONS}
            selected={filters.industries}
            onToggle={(value) =>
              updateFilter('industries', toggleArrayValue(filters.industries, value))
            }
          />
          <MultiSelectFilterGroup
            legend="Бизнес-процессы"
            options={PROCESS_FILTER_OPTIONS}
            selected={filters.businessProcesses}
            onToggle={(value) =>
              updateFilter('businessProcesses', toggleArrayValue(filters.businessProcesses, value))
            }
          />
          <MultiSelectFilterGroup
            legend="Формат исполнителя"
            options={ORG_FORMAT_OPTIONS}
            selected={filters.organizationFormats}
            onToggle={(value) =>
              updateFilter(
                'organizationFormats',
                toggleArrayValue(filters.organizationFormats, value),
              )
            }
          />
          <MultiSelectFilterGroup
            legend="Доступность"
            options={AVAILABILITY_OPTIONS}
            selected={filters.availabilityStatuses}
            onToggle={(value) =>
              updateFilter(
                'availabilityStatuses',
                toggleArrayValue(filters.availabilityStatuses, value),
              )
            }
          />
        </div>

        <div className="flex flex-wrap gap-4 text-xs">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={filters.hasVerifiedCases}
              onChange={(event) => updateFilter('hasVerifiedCases', event.target.checked)}
            />
            Есть подтверждённые кейсы
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={filters.hasSafeDeals}
              onChange={(event) => updateFilter('hasSafeDeals', event.target.checked)}
            />
            Есть безопасные сделки
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={filters.hasVerifiedMetrics}
              onChange={(event) => updateFilter('hasVerifiedMetrics', event.target.checked)}
            />
            Есть проверенные метрики
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={BUTTON}
            onClick={() => setFilters(EMPTY_CATALOGUE_FILTERS)}
          >
            Сбросить фильтры
          </button>
          <button
            type="button"
            className={BUTTON}
            onClick={() => {
              setRotationSeed(createRotationSeed());
              updateFilter('page', 1);
            }}
          >
            Обновить ротацию
          </button>
          <span className="text-slate-400">Найдено исполнителей: {totalCount}</span>
        </div>
      </header>

      {invitedNotice && <p role="status">{invitedNotice}</p>}
      {catalogue.isPending && <p role="status">Загрузка каталога подрядчиков…</p>}
      {catalogue.error && <p role="alert">{catalogue.error.message}</p>}
      {!catalogue.isPending && !catalogue.error && items.length === 0 && (
        <p>По выбранным фильтрам подрядчики не найдены.</p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {items.map((item) => {
          const { contractor } = item;
          const status =
            project?.proposals.find((proposal) => proposal.contractorId === contractor.id)
              ?.status ?? item.existingProposalStatus;
          return (
            <article key={contractor.id} aria-label={contractor.name} className={PANEL}>
              <div className="flex flex-wrap gap-2">
                {item.category && (
                  <span className={BADGE}>{MATCHING_CANDIDATE_CATEGORY_LABELS[item.category]}</span>
                )}
                {item.budgetNeedsClarification && (
                  <span className={BADGE}>Минимальный бюджет требует уточнения</span>
                )}
                {status && (
                  <span className={BADGE}>
                    Приглашение · {COLLABORATION_PROPOSAL_STATUS_LABELS[status]}
                  </span>
                )}
              </div>

              <ContractorInfo
                contractor={contractor}
                budgetNeedsClarification={item.budgetNeedsClarification}
              />

              {item.matchArguments.length > 0 && (
                <div>
                  <h6 className="font-medium">
                    {project ? 'Совпадения с проектом' : 'Ключевые факты и опыт'}
                  </h6>
                  <ul className="list-disc pl-5">
                    {item.matchArguments.map((arg) => (
                      <li key={arg}>{arg}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={BUTTON}
                  aria-expanded={profileId === contractor.id}
                  onClick={() =>
                    setProfileId((current) => (current === contractor.id ? null : contractor.id))
                  }
                >
                  Открыть профиль и кейсы
                </button>
                <button
                  type="button"
                  className={BUTTON}
                  aria-expanded={inviteId === contractor.id}
                  onClick={() => handleOfferCollaboration(item)}
                >
                  {project ? 'Пригласить в проект' : 'Предложить сотрудничество'}
                </button>
                {token && (
                  <button
                    type="button"
                    className={BUTTON}
                    aria-expanded={fastTrackContractor?.id === contractor.id}
                    onClick={() =>
                      setFastTrackContractor({ id: contractor.id, name: contractor.name })
                    }
                  >
                    Предложить новый проект (Fast-Track)
                  </button>
                )}
              </div>

              {profileId === contractor.id && (
                <ContractorProfile
                  token={token}
                  sessionId={project?.sessionId ?? null}
                  contractorId={contractor.id}
                  selected={inviteId === contractor.id}
                  disabled={false}
                  actionLabel={project ? 'Пригласить в проект' : 'Предложить сотрудничество'}
                  onClose={() => setProfileId(null)}
                  onSelect={() => {
                    setProfileId(null);
                    handleOfferCollaboration(item);
                  }}
                  onFastTrackPropose={
                    token
                      ? () => {
                          setProfileId(null);
                          setFastTrackContractor({ id: contractor.id, name: contractor.name });
                        }
                      : undefined
                  }
                />
              )}

              {inviteId === contractor.id && project && token && (
                <CatalogueInviteForm
                  token={token}
                  sessionId={project.sessionId}
                  projectTitle={project.projectTitle}
                  tzVersion={project.approvedTz.version}
                  defaultTimeline={project.desiredTimeline}
                  defaultBudgetRub={project.definedBudgetRub}
                  contractorId={contractor.id}
                  contractorName={contractor.name}
                  onSuccess={() => {
                    setInviteId(null);
                    setInvitedNotice(`Приглашение отправлено исполнителю «${contractor.name}».`);
                  }}
                  onClose={() => setInviteId(null)}
                />
              )}

              {inviteId === contractor.id && isStandaloneAuth && token && (
                <StandaloneProjectInvitePanel
                  token={token}
                  contractorId={contractor.id}
                  contractorName={contractor.name}
                  completedProjects={completedProjects}
                  isLoadingProjects={completedProjectsQuery.isPending}
                  onNavigateToCreateProject={onNavigateToCreateProject}
                  onSuccess={(selectedProjectTitle) => {
                    setInviteId(null);
                    onPendingInviteChange?.(null);
                    setInvitedNotice(
                      `Приглашение отправлено исполнителю «${contractor.name}» по проекту «${selectedProjectTitle}».`,
                    );
                  }}
                  onClose={() => setInviteId(null)}
                />
              )}
            </article>
          );
        })}
      </div>

      {totalPages > 1 && (
        <nav aria-label="Страницы каталога" className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={BUTTON}
            disabled={filters.page <= 1}
            onClick={() => updateFilter('page', Math.max(1, filters.page - 1))}
          >
            Назад
          </button>
          <span className="text-xs text-slate-400">
            Страница {filters.page} из {totalPages}
          </span>
          <button
            type="button"
            className={BUTTON}
            disabled={filters.page >= totalPages}
            onClick={() => updateFilter('page', Math.min(totalPages, filters.page + 1))}
          >
            Вперёд
          </button>
        </nav>
      )}

      {fastTrackContractor && token && (
        <FastTrackProjectModal
          token={token}
          contractorId={fastTrackContractor.id}
          contractorName={fastTrackContractor.name}
          sessions={completedProjects}
          onClose={() => setFastTrackContractor(null)}
        />
      )}
    </section>
  );
}

export const StandaloneContractorCatalogue = ContractorCatalogue;
