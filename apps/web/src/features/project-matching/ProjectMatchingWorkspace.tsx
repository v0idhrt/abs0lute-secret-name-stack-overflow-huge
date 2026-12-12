import {
  ALLOWED_DEAL_FORMAT_LABELS,
  type AllowedDealFormat,
  COLLABORATION_PROPOSAL_STATUS_LABELS,
  CONTRACTOR_VERIFICATION_LABELS,
  type CollaborationProposal,
  DESIRED_TIMELINE_LABELS,
  DesiredTimelineSchema,
  type MatchedContractorItem,
  type ProjectMatchingResponse,
} from '@app/shared';
import { useState } from 'react';
import { ContractorCatalogue } from './ContractorCatalogue';
import { BADGE, BUTTON, ContractorInfo, ContractorProfile, PANEL } from './ContractorProfile';
import { CustomerBridge } from './CustomerBridge';
import { CustomerCollaborationFlow } from './CustomerCollaborationFlow';
import {
  useProjectCollaborationOverview,
  useWithdrawCollaborationProposal,
} from './use-customer-collaboration';
import { useContractorSelection, useProjectMatching } from './use-project-matching';

const INPUT = 'mt-1 block w-full rounded border border-slate-700 bg-slate-950 p-2';
const ACTIVE_TAB =
  'rounded border border-slate-400 bg-slate-700 px-3 py-2 text-sm font-medium text-slate-100';
type Selection = ReturnType<typeof useContractorSelection>;
type WorkspaceMode = 'recommendations' | 'catalogue' | 'collaboration';

const WITHDRAWABLE_STATUSES = new Set<CollaborationProposal['status']>([
  'sent',
  'viewed',
  'interested',
]);

function ContractorCard({
  token,
  item,
  project,
  selection,
}: {
  token: string;
  item: MatchedContractorItem;
  project: ProjectMatchingResponse;
  selection: Selection;
}) {
  const { contractor, relevantCases } = item;
  const { id } = contractor;
  const selected = selection.selectedContractorIds.includes(id);
  const status =
    project.proposals.find((p) => p.contractorId === id)?.status ?? item.existingProposalStatus;
  return (
    <article aria-label={contractor.name} className={PANEL}>
      <div className="flex flex-wrap gap-2">
        <span className={BADGE}>Релевантность {item.relevanceScore}%</span>
        {status && (
          <span className={BADGE}>
            Предложение отправлено · {COLLABORATION_PROPOSAL_STATUS_LABELS[status]}
          </span>
        )}
      </div>
      <ContractorInfo contractor={contractor} />
      <div>
        <h6 className="font-medium">Релевантные кейсы</h6>
        {relevantCases.length === 0 && <p>Нет совпадений по кейсам</p>}
        {relevantCases.map((c) => (
          <p key={c.id}>
            {c.title} · {c.clientIndustry}
          </p>
        ))}
      </div>
      <div>
        <h6 className="font-medium">Подтверждённые результаты</h6>
        {contractor.verifiedResultsSummary.map((result) => (
          <p key={result}>{result}</p>
        ))}
        {relevantCases.map((c) => (
          <p key={c.id}>{c.verifiedResultKpi}</p>
        ))}
      </div>
      <div>
        <h6 className="font-medium">Почему подходит для вашей задачи</h6>
        <ul className="list-disc pl-5">
          {item.matchArguments.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          className={BUTTON}
          type="button"
          aria-expanded={selection.profileId === id}
          onClick={() => selection.setProfileId(id)}
        >
          Открыть профиль и кейсы
        </button>
        <label>
          <input
            type="checkbox"
            checked={selected}
            disabled={!selection.canSelect(id)}
            onChange={() => selection.toggle(id)}
          />{' '}
          Выбрать для предложения
        </label>
      </div>
      {selection.profileId === id && (
        <ContractorProfile
          token={token}
          sessionId={project.sessionId}
          contractorId={id}
          selected={selected}
          disabled={!selection.canSelect(id)}
          onClose={() => selection.setProfileId(null)}
          onSelect={() => {
            selection.toggle(id);
            selection.setProfileId(null);
          }}
        />
      )}
    </article>
  );
}

function ProposalComposer({
  project,
  selection,
}: {
  project: ProjectMatchingResponse;
  selection: Selection;
}) {
  const recipients = project.recommendedContractors.filter((item) =>
    selection.selectedContractorIds.includes(item.contractor.id),
  );
  return (
    <form
      aria-label="Предложение сотрудничества"
      onSubmit={(event) => {
        event.preventDefault();
        selection.submit();
      }}
    >
      <fieldset disabled={selection.isPending} className={PANEL}>
        <legend>Получатели: {recipients.map((item) => item.contractor.name).join(', ')}</legend>
        <p>
          Утверждённое ТЗ: {project.approvedTz.title} · v{project.approvedTz.version}
        </p>
        <p className="whitespace-pre-wrap">
          Примечания заказчика: {project.customerNote || 'Без дополнительных примечаний'}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Желаемые сроки
            <select
              className={INPUT}
              value={selection.desiredTimeline}
              onChange={(event) =>
                selection.setTimeline(DesiredTimelineSchema.parse(event.target.value))
              }
            >
              {DesiredTimelineSchema.options.map((key) => (
                <option key={key} value={key}>
                  {DESIRED_TIMELINE_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Бюджет, ₽ (необязательно)
            <input
              type="number"
              className={INPUT}
              min={0}
              step={1}
              value={selection.budget}
              onChange={(event) => selection.setBudget(event.target.value)}
            />
          </label>
        </div>
        {!selection.budget && (
          <p>Ориентировочная стоимость: {project.estimatedBudgetRange.formattedLabel}</p>
        )}
        <label className="block">
          Сопроводительное письмо (опционально)
          <textarea
            className={INPUT}
            rows={4}
            maxLength={2000}
            value={selection.coverLetter}
            onChange={(event) => selection.setCoverLetter(event.target.value)}
          />
        </label>
        <details className="rounded border border-slate-800 bg-slate-950 p-3">
          <summary className="cursor-pointer font-medium">
            Дополнительные параметры приглашения (формат сделки, доступ к полному ТЗ)
          </summary>
          <div className="mt-3 space-y-3">
            <label className="block">
              Допустимый формат сделки
              <select
                className={INPUT}
                value={selection.allowedDealFormat}
                onChange={(event) =>
                  selection.setAllowedDealFormat(event.target.value as AllowedDealFormat | '')
                }
              >
                <option value="">По умолчанию</option>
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
                checked={selection.grantFullTzAccess ?? false}
                onChange={(event) => selection.setGrantFullTzAccess(event.target.checked)}
              />
              Открыть доступ к полному ТЗ выбранным исполнителям
            </label>
          </div>
        </details>
        {selection.error && <p role="alert">{selection.error.message}</p>}
        <button className={BUTTON} type="submit">
          Отправить предложение сотрудничества выбранным подрядчикам
        </button>
      </fieldset>
    </form>
  );
}

function ProposalHistory({
  token,
  sessionId,
  proposals,
}: {
  token: string;
  sessionId: string;
  proposals: CollaborationProposal[];
}) {
  const withdraw = useWithdrawCollaborationProposal(token, sessionId);
  return (
    <section className="space-y-3" aria-label="Отправленные предложения">
      <h5>Отслеживание статуса отправленных предложений</h5>
      {withdraw.error && <p role="alert">{withdraw.error.message}</p>}
      {withdraw.isSuccess && <p role="status">Приглашение отозвано.</p>}
      {!proposals.length && <p>Предложений пока нет.</p>}
      {proposals.map((p) => (
        <article className={PANEL} key={p.id}>
          <header className="flex flex-wrap items-center gap-2">
            <h6>{p.contractorName}</h6>
            <span className={BADGE}>
              {CONTRACTOR_VERIFICATION_LABELS[p.contractorVerificationStatus]}
            </span>
            <span className={BADGE}>{COLLABORATION_PROPOSAL_STATUS_LABELS[p.status]}</span>
            {p.allowedDealFormat && (
              <span className={BADGE}>{ALLOWED_DEAL_FORMAT_LABELS[p.allowedDealFormat]}</span>
            )}
          </header>
          <p>
            {p.approvedTzSnapshot.title} · ТЗ v{p.approvedTzSnapshot.version} ·{' '}
            {p.desiredTimelineLabel} · {p.budgetLabel}
          </p>
          {p.coverLetter && <p className="whitespace-pre-wrap">{p.coverLetter}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <time dateTime={p.sentAt}>{new Date(p.sentAt).toLocaleString('ru-RU')}</time>
            {WITHDRAWABLE_STATUSES.has(p.status) && (
              <button
                type="button"
                className={BUTTON}
                disabled={withdraw.isPending}
                onClick={() => withdraw.mutate({ proposalId: p.id })}
              >
                Отозвать приглашение
              </button>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}

function Project({ token, project }: { token: string; project: ProjectMatchingResponse }) {
  const [mode, setMode] = useState<WorkspaceMode>('recommendations');
  const [collaborationVisited, setCollaborationVisited] = useState(false);
  const selection = useContractorSelection(token, project);
  const overview = useProjectCollaborationOverview(
    token,
    project.sessionId,
    collaborationVisited || mode === 'collaboration',
  );
  const attentionCount = overview.data?.attentionCount ?? 0;

  return (
    <div className="space-y-5 text-slate-200">
      <nav aria-label="Режимы работы по проекту" className="flex flex-wrap gap-2">
        <button
          type="button"
          className={mode === 'recommendations' ? ACTIVE_TAB : BUTTON}
          aria-pressed={mode === 'recommendations'}
          onClick={() => setMode('recommendations')}
        >
          Подбор и рекомендации
        </button>
        <button
          type="button"
          className={mode === 'catalogue' ? ACTIVE_TAB : BUTTON}
          aria-pressed={mode === 'catalogue'}
          onClick={() => setMode('catalogue')}
        >
          Общий каталог подрядчиков
        </button>
        <button
          type="button"
          className={mode === 'collaboration' ? ACTIVE_TAB : BUTTON}
          aria-pressed={mode === 'collaboration'}
          onClick={() => {
            setCollaborationVisited(true);
            setMode('collaboration');
          }}
        >
          Предложения и КП (FLOW 02)
          {attentionCount > 0 ? ` (${attentionCount})` : ''}
        </button>
      </nav>

      {mode === 'recommendations' && (
        <>
          <section className="space-y-3" aria-label="Подбор подрядчиков">
            <h4 className="font-medium">Этап 8. Подбор подрядчиков</h4>
            <header className={PANEL}>
              <h5>{project.projectTitle}</h5>
              <p>
                Утверждённое ТЗ v{project.approvedTz.version} ·{' '}
                {DESIRED_TIMELINE_LABELS[project.desiredTimeline]}
              </p>
              <p>Рыночная стоимость: {project.estimatedBudgetRange.formattedLabel}</p>
              {project.definedBudgetRub !== null && (
                <p>Бюджет: {project.definedBudgetRub.toLocaleString('ru-RU')} ₽</p>
              )}
            </header>
            {!project.recommendedContractors.length && <p>Пока нет подходящих подрядчиков.</p>}
            <div className="grid items-start gap-4 lg:grid-cols-2">
              {project.recommendedContractors.map((item) => (
                <ContractorCard
                  key={item.contractor.id}
                  token={token}
                  item={item}
                  project={project}
                  selection={selection}
                />
              ))}
            </div>
          </section>
          <section className="space-y-3 text-sm" aria-label="Этап 9. Предложение сотрудничества">
            <h4 className="font-medium">Этап 9. Предложение сотрудничества</h4>
            {selection.isSuccess && <p role="status">Предложения отправлены.</p>}
            {selection.selectedContractorIds.length > 0 ? (
              <ProposalComposer selection={selection} project={project} />
            ) : (
              <p>Выберите до 10 подрядчиков для отправки предложения.</p>
            )}
            <ProposalHistory
              token={token}
              sessionId={project.sessionId}
              proposals={project.proposals}
            />
          </section>
          <CustomerBridge token={token} sessionId={project.sessionId} />
        </>
      )}

      {mode === 'catalogue' && <ContractorCatalogue token={token} project={project} />}

      {mode === 'collaboration' && (
        <CustomerCollaborationFlow token={token} sessionId={project.sessionId} />
      )}
    </div>
  );
}

export function ProjectMatchingWorkspace({
  token,
  sessionId,
}: {
  token: string;
  sessionId: string;
}) {
  const { data, error, isPending, refetch } = useProjectMatching(token, sessionId);
  if (isPending) return <p role="status">Подбираем подрядчиков…</p>;
  return (
    <>
      {error && (
        <p role="alert">
          {error.message}{' '}
          <button type="button" onClick={() => void refetch()} className={BUTTON}>
            Повторить
          </button>
        </p>
      )}
      {data && <Project key={data.sessionId} token={token} project={data} />}
    </>
  );
}
