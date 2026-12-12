import {
  ALLOWED_DEAL_FORMAT_LABELS,
  type AllowedDealFormat,
  COLLABORATION_PROPOSAL_STATUS_LABELS,
  CONTRACTOR_VERIFICATION_LABELS,
  type CollaborationProposal,
  DESIRED_TIMELINE_LABELS,
  DesiredTimelineSchema,
  MATCHING_CANDIDATE_CATEGORY_LABELS,
  MATCHING_OUTCOME_LABELS,
  MATCHING_RUN_STATUS_LABELS,
  type MatchedContractorItem,
  type ProjectMatchingResponse,
} from '@app/shared';
import { useRef, useState } from 'react';
import { ContractorCatalogue } from './ContractorCatalogue';
import { BADGE, BUTTON, ContractorInfo, ContractorProfile, PANEL } from './ContractorProfile';
import { CustomerBridge } from './CustomerBridge';
import { CustomerCollaborationFlow } from './CustomerCollaborationFlow';
import { PortfolioCaseDetail } from './PortfolioCaseDetail';
import {
  useProjectCollaborationOverview,
  useWithdrawCollaborationProposal,
} from './use-customer-collaboration';
import {
  resolveCandidateCategory,
  useContractorSelection,
  useProjectMatching,
  useTriggerProjectMatching,
} from './use-project-matching';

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

function MatchingAnalytics({
  analytics,
}: {
  analytics: NonNullable<MatchedContractorItem['coreMatcherAnalytics']>;
}) {
  const percent = (value: number | null) =>
    value == null ? 'Нет данных' : `${(value * 100).toFixed(1)}%`;
  const groups = [
    ['task_case', 'Задача ↔ Кейс'],
    ['task_contractor', 'Задача ↔ Специалист'],
    ['business_case', 'Бизнес ↔ Кейс'],
    ['business_contractor', 'Бизнес ↔ Специалист'],
  ] as const;
  return (
    <details className="space-y-2 rounded border border-slate-700 p-2 text-xs">
      <summary className="cursor-pointer">
        Алгоритм матчинга: сходство {percent(analytics.similarity)} · покрытие данными{' '}
        {percent(analytics.coverage)} · кейс «
        {analytics.matchedCaseTitle ?? analytics.matchedCaseId}»
      </summary>
      <dl>
        {groups.map(([key, label]) => (
          <div className="flex justify-between gap-2" key={key}>
            <dt>{label}</dt>
            <dd className="tabular-nums">{percent(analytics.components[key].score)}</dd>
          </div>
        ))}
      </dl>
      {analytics.rerank?.rationale && (
        <p>
          {analytics.rerank.applied ? 'Реранкер' : 'Пояснение'} · {analytics.rerank.rationale}
        </p>
      )}
    </details>
  );
}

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
  const [openCaseId, setOpenCaseId] = useState<string | null>(null);
  const { contractor, relevantCases } = item;
  const { id } = contractor;
  const selected = selection.selectedContractorIds.includes(id);
  const status =
    project.proposals.find((p) => p.contractorId === id)?.status ?? item.existingProposalStatus;
  const category = resolveCandidateCategory(item);
  const explanations = item.explanations ?? [];
  const missingInformation = item.missingInformation ?? [];
  const riskWarnings = item.riskWarnings ?? [];
  const findCase = (caseId: string) =>
    relevantCases.find((c) => c.id === caseId) ??
    contractor.cases.find((c) => c.id === caseId) ??
    null;

  return (
    <article aria-label={contractor.name} className={PANEL}>
      <div className="flex flex-wrap gap-2">
        <span className={BADGE}>{MATCHING_CANDIDATE_CATEGORY_LABELS[category]}</span>
        {item.budgetNeedsClarification && (
          <span className={BADGE}>Минимальный бюджет требует уточнения</span>
        )}
        {status && (
          <span className={BADGE}>
            Предложение отправлено · {COLLABORATION_PROPOSAL_STATUS_LABELS[status]}
          </span>
        )}
      </div>

      <ContractorInfo
        contractor={contractor}
        budgetNeedsClarification={item.budgetNeedsClarification}
      />

      {riskWarnings.length > 0 && (
        <div role="alert" className="space-y-1 rounded border border-slate-600 bg-slate-950 p-2">
          <h6 className="font-medium text-slate-100">Разрешённое предупреждение о риске</h6>
          <ul className="list-disc pl-5 text-xs text-slate-200">
            {riskWarnings.map((warning) => (
              <li key={warning.id}>{warning.summary}</li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h6 className="font-medium">Релевантные кейсы</h6>
        {relevantCases.length === 0 && <p>Нет совпадений по кейсам</p>}
        {relevantCases.map((c) => (
          <div key={c.id} className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <p>
              {c.title} · {c.clientIndustry}
            </p>
            <button
              type="button"
              className="text-xs underline underline-offset-4 hover:text-white"
              onClick={() => setOpenCaseId((current) => (current === c.id ? null : c.id))}
            >
              Открыть кейс
            </button>
          </div>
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
        {explanations.length > 0 ? (
          <ul className="list-disc space-y-1 pl-5">
            {explanations.map((exp) => (
              <li key={`${exp.type}-${exp.text}`}>
                {exp.text}{' '}
                {exp.isDeclaredOnly && <span className="text-xs text-slate-400">[заявлено]</span>}
                {exp.caseId && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="text-xs underline underline-offset-4 hover:text-white"
                      onClick={() =>
                        setOpenCaseId((current) => (current === exp.caseId ? null : exp.caseId))
                      }
                    >
                      Открыть кейс
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <ul className="list-disc pl-5">
            {item.matchArguments.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
      </div>

      {item.coreMatcherAnalytics && <MatchingAnalytics analytics={item.coreMatcherAnalytics} />}

      {missingInformation.length > 0 && (
        <div className="space-y-1 rounded border border-slate-700 bg-slate-950 p-2 text-xs">
          <h6 className="font-medium text-slate-100">Что требуется уточнить</h6>
          <ul className="list-disc pl-5 text-slate-300">
            {missingInformation.map((info) => (
              <li key={info}>{info}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          className={BUTTON}
          type="button"
          aria-expanded={selection.profileId === id}
          onClick={() => selection.setProfileId(selection.profileId === id ? null : id)}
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

      {openCaseId && (
        <PortfolioCaseDetail
          token={token}
          caseId={openCaseId}
          sessionId={project.sessionId}
          fallbackCase={findCase(openCaseId)}
          contractorName={contractor.name}
          onClose={() => setOpenCaseId(null)}
        />
      )}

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
  allCandidates,
  selection,
}: {
  project: ProjectMatchingResponse;
  allCandidates: MatchedContractorItem[];
  selection: Selection;
}) {
  const recipients = allCandidates.filter((item) =>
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
  const [showOtherSuitable, setShowOtherSuitable] = useState(false);
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const conditionalRef = useRef<HTMLElement | null>(null);
  const bridgeRef = useRef<HTMLDivElement | null>(null);

  const selection = useContractorSelection(token, project);
  const triggerMatching = useTriggerProjectMatching(token, project.sessionId);
  const overview = useProjectCollaborationOverview(
    token,
    project.sessionId,
    collaborationVisited || mode === 'collaboration',
  );
  const attentionCount = overview.data?.attentionCount ?? 0;

  const hasV2Buckets =
    project.topRecommendations !== undefined ||
    project.otherSuitableCandidates !== undefined ||
    project.conditionalCandidates !== undefined ||
    project.riskSeparatedCandidates !== undefined;

  const topRecommendations = hasV2Buckets
    ? (project.topRecommendations ?? [])
    : project.recommendedContractors.slice(0, 3);
  const otherSuitableCandidates = hasV2Buckets
    ? (project.otherSuitableCandidates ?? [])
    : project.recommendedContractors.slice(3);
  const conditionalCandidates = hasV2Buckets ? (project.conditionalCandidates ?? []) : [];
  const riskSeparatedCandidates = hasV2Buckets ? (project.riskSeparatedCandidates ?? []) : [];

  const allCandidates = Array.from(
    new Map(
      [
        ...topRecommendations,
        ...otherSuitableCandidates,
        ...conditionalCandidates,
        ...riskSeparatedCandidates,
        ...project.recommendedContractors,
      ].map((item) => [item.contractor.id, item]),
    ).values(),
  );

  const run = project.latestMatchingRun ?? null;
  const rejectionSummary = run?.rejectionSummary ?? null;
  const isNoMatches =
    topRecommendations.length === 0 &&
    otherSuitableCandidates.length === 0 &&
    (run?.outcome === 'NO_MATCHES' ||
      run?.outcome === 'CONDITIONAL_ONLY' ||
      project.recommendedContractors.length === 0);

  const handleOpenMarketplace = () => {
    setMarketplaceOpen(true);
    if (typeof bridgeRef.current?.scrollIntoView === 'function') {
      bridgeRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleJumpToConditional = () => {
    if (typeof conditionalRef.current?.scrollIntoView === 'function') {
      conditionalRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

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
          <section className="space-y-4" aria-label="Подбор подрядчиков">
            <h4 className="font-medium">Этап 8. Подбор подрядчиков</h4>

            <header className={PANEL}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h5 className="font-medium text-slate-100">{project.projectTitle}</h5>
                    {run && <span className={BADGE}>{MATCHING_RUN_STATUS_LABELS[run.status]}</span>}
                    {run && <span className={BADGE}>{MATCHING_OUTCOME_LABELS[run.outcome]}</span>}
                  </div>
                  <p>
                    Утверждённое ТЗ v{project.approvedTz.version} ·{' '}
                    {DESIRED_TIMELINE_LABELS[project.desiredTimeline]}
                  </p>
                  <p>Рыночная стоимость: {project.estimatedBudgetRange.formattedLabel}</p>
                  {project.definedBudgetRub !== null && (
                    <p>Бюджет: {project.definedBudgetRub.toLocaleString('ru-RU')} ₽</p>
                  )}
                  <p className="text-xs text-slate-400">
                    Основные рекомендации: {topRecommendations.length} · Остальные подходящие:{' '}
                    {otherSuitableCandidates.length} · Требуется уточнение:{' '}
                    {conditionalCandidates.length}
                    {riskSeparatedCandidates.length > 0
                      ? ` · С предупреждениями о риске: ${riskSeparatedCandidates.length}`
                      : ''}
                  </p>
                </div>

                <button
                  type="button"
                  className={BUTTON}
                  disabled={triggerMatching.isPending}
                  onClick={() => triggerMatching.mutate({ forceRecalculate: true })}
                >
                  {triggerMatching.isPending
                    ? 'Обновление подбора…'
                    : 'Повторить / обновить подбор'}
                </button>
              </div>

              {triggerMatching.error && <p role="alert">{triggerMatching.error.message}</p>}
              {triggerMatching.isSuccess && (
                <p role="status">Подбор исполнителей обновлён по актуальному ТЗ.</p>
              )}
            </header>

            {run?.status === 'OUTDATED' && (
              <div
                role="status"
                aria-label="Устаревший результат подбора"
                className="space-y-2 rounded border border-slate-500 bg-slate-900 p-4 text-sm"
              >
                <p className="font-medium text-slate-100">
                  Результат подбора устарел — рекомендуется обновить рекомендации
                </p>
                {run.outdatedReason && <p className="text-slate-300">{run.outdatedReason}</p>}
                <button
                  type="button"
                  className={BUTTON}
                  disabled={triggerMatching.isPending}
                  onClick={() => triggerMatching.mutate({ forceRecalculate: true })}
                >
                  Обновить подбор сейчас
                </button>
              </div>
            )}

            {isNoMatches && (
              <section
                aria-label="Нет совпадений по обязательным условиям"
                className={`${PANEL} bg-slate-900/60`}
              >
                <h5 className="font-medium text-slate-100">
                  Подходящие кандидаты по обязательным условиям не найдены
                </h5>
                {rejectionSummary?.hasContradictoryRequirements &&
                  rejectionSummary.contradictionNote && (
                    <p
                      role="alert"
                      className="rounded border border-slate-600 bg-slate-950 p-2 text-xs text-slate-100"
                    >
                      Противоречие в требованиях: {rejectionSummary.contradictionNote}
                    </p>
                  )}
                {rejectionSummary && rejectionSummary.ineligibleReasons.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-slate-300">
                      Причины несоответствия обязательным условиям (оценено кандидатов:{' '}
                      {rejectionSummary.totalEvaluated})
                    </p>
                    <ul className="list-disc pl-5 text-xs text-slate-200">
                      {rejectionSummary.ineligibleReasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {rejectionSummary && rejectionSummary.unknownConditions.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-slate-300">Неуточнённые условия</p>
                    <ul className="list-disc pl-5 text-xs text-slate-300">
                      {rejectionSummary.unknownConditions.map((cond) => (
                        <li key={cond}>{cond}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {rejectionSummary && rejectionSummary.suggestedActions.length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-slate-400">
                    {rejectionSummary.suggestedActions.map((act) => (
                      <li key={act}>{act}</li>
                    ))}
                  </ul>
                )}
                {!rejectionSummary && (
                  <p className="text-slate-300">Пока нет подходящих подрядчиков.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {conditionalCandidates.length > 0 && (
                    <button type="button" className={BUTTON} onClick={handleJumpToConditional}>
                      Просмотреть условно подходящих ({conditionalCandidates.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className={BUTTON}
                    disabled={triggerMatching.isPending}
                    onClick={() => triggerMatching.mutate({ forceRecalculate: true })}
                  >
                    Повторить подбор
                  </button>
                  <button type="button" className={BUTTON} onClick={() => setMode('catalogue')}>
                    Открыть общий каталог
                  </button>
                  <button type="button" className={BUTTON} onClick={handleOpenMarketplace}>
                    Перейти к публикации на бирже
                  </button>
                </div>
              </section>
            )}

            {topRecommendations.length > 0 && (
              <div className="space-y-3">
                <h5 className="font-medium text-slate-100">
                  Основные рекомендации (до 3 исполнителей)
                </h5>
                <div className="grid items-start gap-4 lg:grid-cols-2">
                  {topRecommendations.map((item) => (
                    <ContractorCard
                      key={item.contractor.id}
                      token={token}
                      item={item}
                      project={project}
                      selection={selection}
                    />
                  ))}
                </div>
              </div>
            )}

            {otherSuitableCandidates.length > 0 && (
              <div className="space-y-3">
                <button
                  type="button"
                  className={BUTTON}
                  aria-expanded={showOtherSuitable}
                  onClick={() => setShowOtherSuitable((prev) => !prev)}
                >
                  {showOtherSuitable
                    ? 'Скрыть остальные подходящие варианты'
                    : `Показать остальные подходящие варианты (${otherSuitableCandidates.length})`}
                </button>
                {showOtherSuitable && (
                  <section
                    aria-label="Остальные подходящие варианты"
                    className="grid items-start gap-4 lg:grid-cols-2"
                  >
                    {otherSuitableCandidates.map((item) => (
                      <ContractorCard
                        key={item.contractor.id}
                        token={token}
                        item={item}
                        project={project}
                        selection={selection}
                      />
                    ))}
                  </section>
                )}
              </div>
            )}

            {conditionalCandidates.length > 0 && (
              <section
                ref={conditionalRef}
                aria-label="Требуется уточнение"
                className="space-y-3 border-t border-slate-800 pt-4"
              >
                <div className="space-y-1">
                  <h5 className="font-medium text-slate-100">
                    Требуется уточнение ({conditionalCandidates.length})
                  </h5>
                  <p className="text-xs text-slate-400">
                    Кандидаты с релевантным опытом, по которым часть обязательных условий проекта
                    нуждается в дополнительной проверке до старта.
                  </p>
                </div>
                <div className="grid items-start gap-4 lg:grid-cols-2">
                  {conditionalCandidates.map((item) => (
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
            )}

            {riskSeparatedCandidates.length > 0 && (
              <section
                aria-label="Кандидаты с предупреждениями о риске"
                className="space-y-3 border-t border-slate-800 pt-4"
              >
                <div className="space-y-1">
                  <h5 className="font-medium text-slate-100">
                    Исполнители с разрешённым предупреждением о риске (
                    {riskSeparatedCandidates.length})
                  </h5>
                  <p className="text-xs text-slate-400">
                    Выведены отдельно от основных рекомендаций без смешивания с чистой выборкой.
                  </p>
                </div>
                <div className="grid items-start gap-4 lg:grid-cols-2">
                  {riskSeparatedCandidates.map((item) => (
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
            )}
          </section>

          <section className="space-y-3 text-sm" aria-label="Этап 9. Предложение сотрудничества">
            <h4 className="font-medium">Этап 9. Предложение сотрудничества</h4>
            {selection.isSuccess && <p role="status">Предложения отправлены.</p>}
            {selection.selectedContractorIds.length > 0 ? (
              <ProposalComposer
                selection={selection}
                project={project}
                allCandidates={allCandidates}
              />
            ) : (
              <p>Выберите до 10 подрядчиков для отправки предложения.</p>
            )}
            <ProposalHistory
              token={token}
              sessionId={project.sessionId}
              proposals={project.proposals}
            />
          </section>

          <div ref={bridgeRef}>
            <CustomerBridge
              token={token}
              sessionId={project.sessionId}
              externalOpen={marketplaceOpen}
              onExternalOpenChange={setMarketplaceOpen}
            />
          </div>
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
