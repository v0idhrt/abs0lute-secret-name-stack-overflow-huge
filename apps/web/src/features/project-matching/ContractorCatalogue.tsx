import {
  ALLOWED_DEAL_FORMAT_LABELS,
  type AllowedDealFormat,
  COLLABORATION_PROPOSAL_STATUS_LABELS,
  CONTRACTOR_SERVICE_OPTIONS,
  CONTRACTOR_SOLUTION_TYPE_OPTIONS,
  CONTRACTOR_TECH_STACK_OPTIONS,
  CONTRACTOR_WORK_FORMAT_LABELS,
  type ContractorWorkFormat,
  DESIRED_TIMELINE_LABELS,
  type DesiredTimeline,
  DesiredTimelineSchema,
  type MatchedContractorItem,
  type ProjectMatchingResponse,
} from '@app/shared';
import { useState } from 'react';
import { BADGE, BUTTON, ContractorInfo, ContractorProfile, PANEL } from './ContractorProfile';
import {
  type ContractorCatalogueFilters,
  EMPTY_CATALOGUE_FILTERS,
  useContractorCatalogue,
} from './use-customer-collaboration';
import { useSendCollaborationProposals } from './use-project-matching';

const INPUT = 'mt-1 block w-full rounded border border-slate-700 bg-slate-950 p-2 text-sm';

function CatalogueInviteForm({
  token,
  project,
  item,
  onClose,
}: {
  token: string;
  project: ProjectMatchingResponse;
  item: MatchedContractorItem;
  onClose: () => void;
}) {
  const send = useSendCollaborationProposals(token, project.sessionId);
  const [desiredTimeline, setDesiredTimeline] = useState<DesiredTimeline>(project.desiredTimeline);
  const [budget, setBudget] = useState(project.definedBudgetRub?.toString() ?? '');
  const [coverLetter, setCoverLetter] = useState('');
  const [allowedDealFormat, setAllowedDealFormat] = useState<AllowedDealFormat>('any');
  const [grantFullTzAccess, setGrantFullTzAccess] = useState(false);

  return (
    <form
      aria-label={`Персональное приглашение для ${item.contractor.name}`}
      className={PANEL}
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate(
          {
            contractorIds: [item.contractor.id],
            desiredTimeline,
            definedBudgetRub: budget === '' ? null : Number(budget),
            ...(coverLetter.trim() ? { coverLetter: coverLetter.trim() } : {}),
            allowedDealFormat,
            grantFullTzAccess,
          },
          {
            onSuccess: () => {
              onClose();
            },
          },
        );
      }}
    >
      <fieldset disabled={send.isPending} className="space-y-3">
        <legend className="font-medium">Персональное приглашение: {item.contractor.name}</legend>
        <p className="text-slate-400">
          Проект: {project.projectTitle} · ТЗ v{project.approvedTz.version}
        </p>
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
          <button type="submit" className={BUTTON}>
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

export function ContractorCatalogue({
  token,
  project,
}: {
  token: string;
  project: ProjectMatchingResponse;
}) {
  const [filters, setFilters] = useState<ContractorCatalogueFilters>(EMPTY_CATALOGUE_FILTERS);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [inviteId, setInviteId] = useState<string | null>(null);
  const [invitedNotice, setInvitedNotice] = useState<string | null>(null);

  const catalogue = useContractorCatalogue(token, project.sessionId, filters, true);
  const items = catalogue.data?.contractors ?? [];

  const updateFilter = <K extends keyof ContractorCatalogueFilters>(
    key: K,
    value: ContractorCatalogueFilters[K],
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <section aria-label="Общий каталог подрядчиков" className="space-y-4 text-sm text-slate-200">
      <header className={PANEL}>
        <h4 className="font-medium">Общий каталог подрядчиков</h4>
        <p className="text-slate-400">
          Самостоятельный поиск и фильтрация верифицированных исполнителей с учётом релевантности
          проекту «{project.projectTitle}».
        </p>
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
            Отрасль
            <input
              type="text"
              className={INPUT}
              placeholder="Например, Логистика"
              value={filters.industry}
              onChange={(event) => updateFilter('industry', event.target.value)}
            />
          </label>
          <label className="block">
            Услуга
            <select
              className={INPUT}
              value={filters.service}
              onChange={(event) => updateFilter('service', event.target.value)}
            >
              <option value="">Любая услуга</option>
              {CONTRACTOR_SERVICE_OPTIONS.map((service) => (
                <option key={service} value={service}>
                  {service}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Тип решения
            <select
              className={INPUT}
              value={filters.solutionType}
              onChange={(event) => updateFilter('solutionType', event.target.value)}
            >
              <option value="">Любой тип решения</option>
              {CONTRACTOR_SOLUTION_TYPE_OPTIONS.map((solutionType) => (
                <option key={solutionType} value={solutionType}>
                  {solutionType}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Технология / стек
            <input
              type="text"
              list="catalogue-tech-options"
              className={INPUT}
              placeholder="Например, Bitrix24 или 1С"
              value={filters.technology}
              onChange={(event) => updateFilter('technology', event.target.value)}
            />
            <datalist id="catalogue-tech-options">
              {CONTRACTOR_TECH_STACK_OPTIONS.map((tech) => (
                <option key={tech} value={tech} />
              ))}
            </datalist>
          </label>
          <label className="block">
            Формат работы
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
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={BUTTON}
            onClick={() => setFilters(EMPTY_CATALOGUE_FILTERS)}
          >
            Сбросить фильтры
          </button>
          <span className="text-slate-400">Найдено исполнителей: {items.length}</span>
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
            project.proposals.find((proposal) => proposal.contractorId === contractor.id)?.status ??
            item.existingProposalStatus;
          return (
            <article key={contractor.id} aria-label={contractor.name} className={PANEL}>
              <div className="flex flex-wrap gap-2">
                <span className={BADGE}>Релевантность {item.relevanceScore}%</span>
                {contractor.workFormat && (
                  <span className={BADGE}>
                    {CONTRACTOR_WORK_FORMAT_LABELS[contractor.workFormat]}
                  </span>
                )}
                {status && (
                  <span className={BADGE}>
                    Приглашение · {COLLABORATION_PROPOSAL_STATUS_LABELS[status]}
                  </span>
                )}
              </div>
              <ContractorInfo contractor={contractor} />
              {item.matchArguments.length > 0 && (
                <div>
                  <h6 className="font-medium">Совпадения с проектом</h6>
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
                  onClick={() => {
                    setInvitedNotice(null);
                    setInviteId((current) => (current === contractor.id ? null : contractor.id));
                  }}
                >
                  Пригласить в проект
                </button>
              </div>
              {profileId === contractor.id && (
                <ContractorProfile
                  token={token}
                  sessionId={project.sessionId}
                  contractorId={contractor.id}
                  selected={inviteId === contractor.id}
                  disabled={false}
                  onClose={() => setProfileId(null)}
                  onSelect={() => {
                    setInviteId(contractor.id);
                    setProfileId(null);
                  }}
                />
              )}
              {inviteId === contractor.id && (
                <CatalogueInviteForm
                  token={token}
                  project={project}
                  item={item}
                  onClose={() => {
                    setInviteId(null);
                    setInvitedNotice(`Приглашение отправлено исполнителю «${contractor.name}».`);
                  }}
                />
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
