import {
  type BusinessDocument,
  type BusinessProfile,
  type BusinessRequest,
  type BusinessSystem,
  CUSTOMER_TRACK_OPTIONS,
  DIAGNOSTIC_FUNCTION_L0_LABELS,
  DIAGNOSTIC_HYPOTHESIS_CONFIDENCE_LABELS,
  DIAGNOSTIC_WORK_TYPE_LABELS,
  type DiagnosticFactSource,
  type DiagnosticSession,
  type DiagnosticSessionStatus,
  type DiagnosticSessionSummary,
  EXPERT_REQUEST_STATUS_LABELS,
  type ExpertRequestOriginStage,
  type ExpertReturnFlowStage,
  type RequestType,
  SOLUTION_APPROACH_LABELS,
  type SubmitDiagnosticAnswerRequest,
} from '@app/shared';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { formatFileSize } from '@/features/customer-onboarding';
import { CustomerExpertSupportSection, useProjectExpertRequests } from '@/features/expert-support';
import {
  describeFastTrackError,
  useLaunchFastTrackCollaboration,
  useSubmitFastTrackClarification,
} from '@/features/fast-track';
import { CustomerProjectPartnerSection } from '@/features/partner-network';
import { ProjectMatchingWorkspace } from '@/features/project-matching';
import { MixedPains, RagPrecedents } from './DiagnosticPipeline';
import { DiagnosticQuestionInput } from './DiagnosticQuestionInput';
import { DiagnosticStage6Confirmation } from './DiagnosticStage6Confirmation';
import { DiagnosticStage7TechnicalSpec } from './DiagnosticStage7TechnicalSpec';
import {
  isFastTrackClarificationSession,
  isFastTrackReadyForLaunch,
  useDiagnosticApproval,
  useDiagnosticSession,
  useDiagnosticSessions,
  useStartDiagnosticSession,
  useSubmitDiagnosticAnswer,
} from './use-diagnostic';

export interface DiagnosticWorkspacePanelProps {
  token: string;
  profile: BusinessProfile;
  systems?: BusinessSystem[];
  requests: BusinessRequest[];
  documents: BusinessDocument[];
  initialActiveSessionId?: string | null;
  selectedRequest?: BusinessRequest | null;
  onClearSelectedRequest?: () => void;
}

const INPUT_CLASS =
  'mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';

const LABEL_CLASS = 'block text-xs font-medium text-slate-300';

const SESSION_STATUS_LABELS: Record<DiagnosticSessionStatus, string> = {
  questioning: 'Уточняющие вопросы',
  awaiting_confirmation: 'Ожидает подтверждения проблемы',
  completed: 'Диагностика завершена',
};

const FACT_SOURCE_LABELS: Record<DiagnosticFactSource, string> = {
  business_profile: 'Профиль',
  initial_query: 'Запрос',
  answer: 'Ответ',
  document: 'Документ S3',
  website: 'Сайт',
};

const EMPTY_SESSIONS: DiagnosticSessionSummary[] = [];

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Произошла ошибка диагностики';
}

function FastTrackClarificationCard({
  token,
  session,
}: {
  token: string;
  session: DiagnosticSession;
}) {
  const [answer, setAnswer] = useState('');
  const clarify = useSubmitFastTrackClarification(token, session.id);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await clarify.mutateAsync({ clarificationAnswer: answer.trim() });
    } catch {
      // The mutation error is rendered below.
    }
  };

  return (
    <form
      aria-label="Точечное уточнение Fast-Track проекта"
      className="space-y-3 rounded-md border border-slate-600 bg-slate-950/70 p-3.5 text-sm"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <h4 className="font-medium text-slate-100">Fast-Track: точечное уточнение задачи</h4>
      {session.substantialChangeReason && (
        <p className="rounded border border-slate-700 bg-slate-900/70 p-2 text-xs text-slate-300">
          {session.substantialChangeReason}
        </p>
      )}
      <p className="text-xs text-slate-200">
        {session.currentQuestion?.title ??
          'Опишите, что именно изменилось по сравнению с прошлым проектом.'}
      </p>
      <label className={LABEL_CLASS}>
        Ответ на уточняющий вопрос
        <textarea
          className={INPUT_CLASS}
          name="fastTrackClarificationAnswer"
          rows={3}
          required
          minLength={3}
          maxLength={2000}
          value={answer}
          onChange={(event) => setAnswer(event.target.value)}
        />
      </label>
      {clarify.error && (
        <p role="alert" className="rounded border border-slate-500 bg-slate-900 p-2 text-xs">
          {describeFastTrackError(clarify.error)}
        </p>
      )}
      <button
        type="submit"
        disabled={clarify.isPending}
        className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {clarify.isPending ? 'Формируем ТЗ…' : 'Отправить уточнение и сформировать ТЗ'}
      </button>
    </form>
  );
}

interface ActiveSessionViewProps {
  token: string;
  session: DiagnosticSession;
  profile: BusinessProfile;
  systems?: BusinessSystem[];
  documents: BusinessDocument[];
  isSubmittingAnswer: boolean;
  onSubmitAnswer: (input: SubmitDiagnosticAnswerRequest) => Promise<void>;
}

function ActiveSessionView({
  token,
  session,
  profile,
  systems,
  documents,
  isSubmittingAnswer,
  onSubmitAnswer,
}: ActiveSessionViewProps) {
  const approval = useDiagnosticApproval(token, session);
  const expertRequestsQuery = useProjectExpertRequests(token, session.id);
  const fastTrackLaunch = useLaunchFastTrackCollaboration(token, session.id);
  const [expertOriginStage, setExpertOriginStage] = useState<ExpertRequestOriginStage | null>(null);
  const sufficiencyPercent = Math.round(session.sufficiencyScore * 100);
  const approved = session.result?.technicalSpec?.approvedAt;
  const isFastTrack = session.isFastTrack === true;
  const showFastTrackClarification = isFastTrackClarificationSession(session);
  const activeExpertRequest = expertRequestsQuery.data?.activeRequest ?? null;
  const showExpertSupport = expertOriginStage !== null;
  const showMatchingTab = approval.showMatching && !showExpertSupport;

  const projectTitle =
    session.result?.technicalSpec?.title ??
    session.problemProposal?.problemTitle ??
    session.rawQuery.slice(0, 120);
  const industry = session.classification.industry || profile.industry.value || 'Не указана';

  const openExpertSupport = (originStage: ExpertRequestOriginStage) => {
    setExpertOriginStage(originStage);
  };

  const handleReturnToMainFlow = (returnStage: ExpertReturnFlowStage) => {
    setExpertOriginStage(null);
    if (returnStage === 'technical_spec_review') {
      approval.setViewSpec(true);
    } else if (returnStage === 'contractor_matching') {
      approval.setViewSpec(false);
    }
  };

  const expertTabLabel =
    activeExpertRequest && activeExpertRequest.status !== 'DRAFT'
      ? `Экспертное сопровождение (${EXPERT_REQUEST_STATUS_LABELS[activeExpertRequest.status]})`
      : 'Экспертное сопровождение';

  return (
    <div className="space-y-4">
      {isFastTrack && (
        <section
          aria-label="Fast-Track проект"
          className="space-y-1 rounded-md border border-slate-600 bg-slate-900/70 p-3 text-xs text-slate-200"
        >
          <p className="font-medium text-slate-100">Fast-Track проект</p>
          {session.preselectedContractorId && (
            <p>
              Предвыбранный исполнитель:{' '}
              <span className="font-mono">{session.preselectedContractorId}</span>
            </p>
          )}
          {session.sourceProjectId && (
            <p>
              На основе предыдущего проекта:{' '}
              <span className="font-mono">{session.sourceProjectId}</span>
            </p>
          )}
          {session.usePreviousContext && (
            <p>Использован бизнес-контекст прошлого проекта (старые цены и сроки не перенесены).</p>
          )}
        </section>
      )}
      {session.status === 'completed' && session.result && (
        <nav aria-label="Разделы проекта" className="flex flex-wrap gap-2 text-sm">
          {approved && (
            <button
              type="button"
              className="rounded border border-slate-600 px-3 py-2 aria-pressed:bg-slate-700"
              disabled={approval.isPending}
              aria-pressed={showMatchingTab}
              onClick={() => {
                setExpertOriginStage(null);
                approval.setViewSpec(false);
              }}
            >
              Этапы 8–9. Подбор подрядчиков и предложения
            </button>
          )}
          <button
            type="button"
            className="rounded border border-slate-600 px-3 py-2 aria-pressed:bg-slate-700"
            aria-pressed={!showMatchingTab && !showExpertSupport}
            onClick={() => {
              setExpertOriginStage(null);
              approval.setViewSpec(true);
            }}
          >
            {approved ? 'Этап 7. Утверждённое ТЗ' : 'Этап 7. Техническое задание'}
          </button>
          <button
            type="button"
            className="rounded border border-slate-600 px-3 py-2 aria-pressed:bg-slate-700"
            aria-pressed={showExpertSupport}
            onClick={() => openExpertSupport('project_page')}
          >
            {expertTabLabel}
          </button>
        </nav>
      )}

      {isFastTrackReadyForLaunch(session) && (
        <section
          aria-label="Согласование с выбранным исполнителем"
          className="space-y-2 rounded-md border border-slate-600 bg-slate-950/70 p-3 text-xs text-slate-200"
        >
          <p>
            ТЗ утверждено. Предвыбранный исполнитель:{' '}
            <span className="font-mono">{session.preselectedContractorId}</span>
          </p>
          {fastTrackLaunch.isSuccess ? (
            <p role="status">
              Предложение отправлено. Переговорный тред FLOW 02:{' '}
              <span className="font-mono">{fastTrackLaunch.data?.threadId}</span>
            </p>
          ) : (
            <button
              type="button"
              disabled={fastTrackLaunch.isPending}
              className="rounded border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50"
              onClick={() =>
                fastTrackLaunch.mutate({
                  contractorId: session.preselectedContractorId ?? undefined,
                })
              }
            >
              {fastTrackLaunch.isPending
                ? 'Отправляем предложение…'
                : 'Перейти к согласованию с выбранным исполнителем (FLOW 02)'}
            </button>
          )}
          {fastTrackLaunch.error && (
            <p role="alert" className="rounded border border-slate-500 bg-slate-900 p-2">
              {describeFastTrackError(fastTrackLaunch.error)}
            </p>
          )}
        </section>
      )}

      {showExpertSupport && expertOriginStage && (
        <CustomerExpertSupportSection
          token={token}
          sessionId={session.id}
          businessRequestId={session.businessRequestId}
          projectTitle={projectTitle}
          companyName={profile.companyName}
          industry={industry}
          originStage={expertOriginStage}
          documents={documents}
          onReturnToMainFlow={handleReturnToMainFlow}
          onContinueIndependently={() => setExpertOriginStage(null)}
        />
      )}

      {!showExpertSupport && <CustomerProjectPartnerSection token={token} sessionId={session.id} />}

      {!showExpertSupport &&
        session.status === 'awaiting_confirmation' &&
        session.problemProposal && (
          <DiagnosticStage6Confirmation
            token={token}
            session={session}
            proposal={session.problemProposal}
            profile={profile}
            systems={systems}
            approval={approval}
            activeExpertRequest={activeExpertRequest}
            onOpenExpertSupport={() => openExpertSupport('diagnostic')}
          />
        )}
      {session.status === 'completed' && session.result && (
        <>
          {approved && (
            <div hidden={!showMatchingTab}>
              <ProjectMatchingWorkspace token={token} sessionId={session.id} />
            </div>
          )}
          {!showMatchingTab && !showExpertSupport && (
            <DiagnosticStage7TechnicalSpec
              result={session.result}
              review={session.expertReview}
              approval={approval}
              ragCoverage={session.ragRetrieval?.coverage}
              activeExpertRequest={activeExpertRequest}
              onOpenExpertSupport={() => openExpertSupport('technical_spec')}
            />
          )}
        </>
      )}
      {!showExpertSupport && session.status === 'questioning' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-medium">Этап 5. Интеллектуальная диагностика</h4>
            <button
              type="button"
              onClick={() => openExpertSupport('diagnostic')}
              className="rounded border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
            >
              {activeExpertRequest && activeExpertRequest.status !== 'DRAFT'
                ? `Экспертное сопровождение (FLOW 07 · ${EXPERT_REQUEST_STATUS_LABELS[activeExpertRequest.status]})`
                : 'Экспертное сопровождение (FLOW 07)'}
            </button>
          </div>
          <div className="space-y-3 rounded-md border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded border border-slate-600 bg-slate-800 px-2 py-0.5 font-medium text-slate-100">
                  {SESSION_STATUS_LABELS[session.status]}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  База знаний: {session.kbVersion}
                </span>
              </div>
              <span className="font-mono text-xs text-slate-200">
                Достаточность данных: {sufficiencyPercent}%
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Достаточность диагностических данных"
              aria-valuenow={sufficiencyPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 w-full overflow-hidden rounded bg-slate-800"
            >
              <div
                className="h-full bg-slate-400 transition-all"
                style={{ width: `${Math.min(100, Math.max(0, sufficiencyPercent))}%` }}
              />
            </div>

            <p className="text-xs text-slate-300">
              <span className="text-slate-400">Исходный запрос:</span> {session.rawQuery}
            </p>

            {session.prepopulatedSlotKeys.length > 0 && (
              <p className="rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1.5 text-xs text-slate-200">
                Учтены данные из профиля компании и документов (
                {session.prepopulatedSlotKeys.length}) — известные факты повторно не запрашиваются.
              </p>
            )}
          </div>

          {session.detectedPains && session.detectedPains.length >= 2 && !session.focusedPainId && (
            <MixedPains token={token} sessionId={session.id} pains={session.detectedPains} />
          )}
          {session.focusedPainId &&
            session.deferredRequestIds &&
            session.deferredRequestIds.length > 0 && (
              <p role="status" className="text-xs text-slate-300">
                Выбрана приоритетная задача для пилота; остальные задачи сохранены в черновики
                обращений ({session.deferredRequestIds.length})
              </p>
            )}

          {/* Stage A: Adaptive Questioning */}
          {showFastTrackClarification && (
            <FastTrackClarificationCard token={token} session={session} />
          )}
          {session.currentQuestion &&
            !showFastTrackClarification &&
            !session.prepopulatedSlotKeys.includes(session.currentQuestion.slotKey) && (
              <DiagnosticQuestionInput
                key={session.currentQuestion.id}
                token={token}
                businessRequestId={session.businessRequestId}
                question={session.currentQuestion}
                stepNumber={session.turns.length + 1}
                documents={documents}
                isSubmitting={isSubmittingAnswer}
                onSubmitAnswer={onSubmitAnswer}
              />
            )}
          {/* Live Classification (L0 / L1 / L2) & Active Scenarios */}
          <section
            aria-label="Текущая классификация задачи L0/L1/L2"
            className="space-y-3 rounded-md border border-slate-800 bg-slate-950/50 p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-medium uppercase tracking-wide text-slate-300">
                Классификация процесса (L0 → L1 → L2)
              </h4>
              <span className="font-mono text-[11px] text-slate-400">
                Уверенность: {Math.round(session.classification.confidence * 100)}%
              </span>
            </div>

            <dl className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded border border-slate-800 bg-slate-900/50 p-2">
                <dt className="text-[11px] text-slate-400">Отрасль</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  {session.classification.industry}
                </dd>
              </div>
              <div className="rounded border border-slate-800 bg-slate-900/50 p-2">
                <dt className="text-[11px] text-slate-400">Бизнес-функция (L0)</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  {DIAGNOSTIC_FUNCTION_L0_LABELS[session.classification.businessFunctionL0]}
                </dd>
              </div>
              <div className="rounded border border-slate-800 bg-slate-900/50 p-2">
                <dt className="text-[11px] text-slate-400">Семейство процессов (L1)</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  {session.classification.processFamilyL1}
                </dd>
              </div>
              <div className="rounded border border-slate-800 bg-slate-900/50 p-2">
                <dt className="text-[11px] text-slate-400">Конкретный процесс (L2)</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  {session.classification.specificProcessL2}
                </dd>
              </div>
              <div className="rounded border border-slate-800 bg-slate-900/50 p-2">
                <dt className="text-[11px] text-slate-400">Тип работы</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  {DIAGNOSTIC_WORK_TYPE_LABELS[session.classification.workType]}
                </dd>
              </div>
              <div className="rounded border border-slate-800 bg-slate-900/50 p-2">
                <dt className="text-[11px] text-slate-400">Бизнес-объект</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  {session.classification.businessObject}
                </dd>
              </div>
            </dl>

            <p className="text-xs text-slate-300">
              <span className="text-slate-400">Предполагаемая цель:</span>{' '}
              {session.classification.assumedGoal}
            </p>

            {session.activeScenarios.length > 0 && (
              <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                <p className="text-[11px] font-medium text-slate-400">
                  Активные сценарии диагностики
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  {session.activeScenarios.map((scenario) => (
                    <li
                      key={scenario.id}
                      title={scenario.matchedReason}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
                    >
                      {scenario.title} ({Math.round(scenario.score * 100)}%)
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Knowledge Tri-Split: Symptoms / Facts / Hypotheses */}
          <div className="grid gap-3 lg:grid-cols-3">
            <section
              aria-label="Симптомы"
              className="space-y-2 rounded-md border border-slate-800 bg-slate-950/50 p-3"
            >
              <h4 className="text-xs font-medium text-slate-200">
                Симптомы ({session.symptoms.length})
              </h4>
              {session.symptoms.length > 0 ? (
                <ul className="space-y-1.5 text-xs">
                  {session.symptoms.map((symptom) => (
                    <li
                      key={symptom.id}
                      className="space-y-1 rounded border border-slate-800 bg-slate-900/50 p-2"
                    >
                      <p className="text-slate-100">{symptom.description}</p>
                      <span className="inline-block rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-400">
                        {FACT_SOURCE_LABELS[symptom.source]}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400">Симптомы уточняются.</p>
              )}
            </section>

            <section
              aria-label="Выявленные факты"
              className="space-y-2 rounded-md border border-slate-800 bg-slate-950/50 p-3"
            >
              <h4 className="text-xs font-medium text-slate-200">
                Выявленные факты ({session.facts.length})
              </h4>
              {session.facts.length > 0 ? (
                <ul className="space-y-1.5 text-xs">
                  {session.facts.map((fact) => (
                    <li
                      key={`${fact.key}-${fact.source}`}
                      className="space-y-1 rounded border border-slate-800 bg-slate-900/50 p-2"
                    >
                      <p className="text-slate-100">
                        <span className="text-slate-400">{fact.label}:</span> {fact.value}
                      </p>
                      <span className="inline-block rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {FACT_SOURCE_LABELS[fact.source]}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400">Факты пока не зафиксированы.</p>
              )}
            </section>

            <section
              aria-label="Гипотезы причин"
              className="space-y-2 rounded-md border border-slate-800 bg-slate-950/50 p-3"
            >
              <h4 className="text-xs font-medium text-slate-200">
                Гипотезы причин ({session.hypotheses.length})
              </h4>
              {session.hypotheses.length > 0 ? (
                <ul className="space-y-1.5 text-xs">
                  {session.hypotheses.map((hypothesis) => (
                    <li
                      key={hypothesis.id}
                      className="space-y-1 rounded border border-slate-800 bg-slate-900/50 p-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-1">
                        <p className="font-medium text-slate-100">{hypothesis.title}</p>
                        <span className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {DIAGNOSTIC_HYPOTHESIS_CONFIDENCE_LABELS[hypothesis.confidence]}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300">{hypothesis.description}</p>
                      {hypothesis.missingVerification && (
                        <p className="text-[11px] text-slate-400">
                          Проверить: {hypothesis.missingVerification}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400">Гипотезы формируются по мере ответов.</p>
              )}
            </section>
          </div>
        </>
      )}
      {!showMatchingTab && !showExpertSupport && session.ragRetrieval && (
        <RagPrecedents
          retrieval={session.ragRetrieval}
          onOpenExpertSupport={() =>
            openExpertSupport(session.status === 'completed' ? 'technical_spec' : 'diagnostic')
          }
        />
      )}

      {/* Collapsible Turn History */}
      {session.turns.length > 0 && (
        <details className="rounded-md border border-slate-800 bg-slate-950/40 p-3 text-xs">
          <summary className="cursor-pointer font-medium text-slate-300 hover:text-slate-100">
            История ответов ({session.turns.length})
          </summary>
          <ol className="mt-2.5 space-y-2">
            {session.turns.map((turn) => (
              <li
                key={turn.id}
                className="space-y-1 rounded border border-slate-800 bg-slate-900/50 p-2.5"
              >
                <p className="font-medium text-slate-200">
                  Шаг {turn.stepNumber}: {turn.question.title}
                </p>
                <p className="text-slate-300">
                  {turn.skipped ? 'Вопрос пропущен' : turn.answerDisplay}
                </p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

function useDiagnosticWorkspace({
  token,
  profile,
  requests,
  documents,
  initialActiveSessionId = null,
  selectedRequest = null,
  onClearSelectedRequest,
}: DiagnosticWorkspacePanelProps) {
  const [activeSessionId, setActiveSessionId] = useState(initialActiveSessionId);
  const [showStartForm, setShowStartForm] = useState(!initialActiveSessionId);
  const [actionError, setActionError] = useState<string | null>(null);

  const [requestType, setRequestType] = useState<RequestType>(profile.customerTrack);
  const [rawQuery, setRawQuery] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState(profile.website ?? '');
  const [boundRequestId, setBoundRequestId] = useState<string | null>(null);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);

  const sessionsQuery = useDiagnosticSessions(token);
  const sessionQuery = useDiagnosticSession(token, activeSessionId);
  const startMutation = useStartDiagnosticSession(token);
  const submitAnswerMutation = useSubmitDiagnosticAnswer(token, activeSessionId);

  const sessions = sessionsQuery.data?.sessions ?? EMPTY_SESSIONS;
  const lastSelectedRequestRef = useRef<BusinessRequest | null>(null);

  useEffect(() => {
    if (!selectedRequest || lastSelectedRequestRef.current === selectedRequest) {
      if (!selectedRequest) {
        lastSelectedRequestRef.current = null;
      }
      return;
    }

    lastSelectedRequestRef.current = selectedRequest;

    const existingSession = sessions.find(
      (sessionSummary) => sessionSummary.businessRequestId === selectedRequest.id,
    );

    if (existingSession) {
      setActiveSessionId(existingSession.id);
      setShowStartForm(false);
      setActionError(null);
      return;
    }

    setActiveSessionId(null);
    setShowStartForm(true);
    setBoundRequestId(selectedRequest.id);
    setRequestType(selectedRequest.requestType);
    setRawQuery(selectedRequest.rawQuery);
    setWebsiteUrl(profile.website ?? '');
    setSelectedDocumentIds(
      documents.filter((doc) => doc.businessRequestId === selectedRequest.id).map((doc) => doc.id),
    );
    setActionError(null);
  }, [selectedRequest, sessions, documents, profile.website]);

  useEffect(() => {
    if (!initialActiveSessionId) return;
    setActiveSessionId(initialActiveSessionId);
    setShowStartForm(false);
    setActionError(null);
  }, [initialActiveSessionId]);

  const toggleDocumentSelection = (docId: string) => {
    setSelectedDocumentIds((prev) =>
      prev.includes(docId) ? prev.filter((item) => item !== docId) : [...prev, docId],
    );
  };

  const handleOpenNewDiagnosticForm = () => {
    setActiveSessionId(null);
    setShowStartForm(true);
    setBoundRequestId(null);
    setRequestType(profile.customerTrack);
    setRawQuery('');
    setWebsiteUrl(profile.website ?? '');
    setSelectedDocumentIds([]);
    setActionError(null);
    onClearSelectedRequest?.();
  };

  const handleStartSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActionError(null);

    const trimmedQuery = rawQuery.trim();
    if (trimmedQuery.length < 5) {
      setActionError('Опишите бизнес-задачу подробнее (минимум 5 символов)');
      return;
    }

    const trimmedWebsite = websiteUrl.trim();

    try {
      const createdSession = await startMutation.mutateAsync({
        ...(boundRequestId ? { businessRequestId: boundRequestId } : {}),
        requestType,
        rawQuery: trimmedQuery,
        ...(trimmedWebsite.length > 0 ? { websiteUrl: trimmedWebsite } : {}),
        ...(selectedDocumentIds.length > 0 ? { documentIds: selectedDocumentIds } : {}),
      });
      setActiveSessionId(createdSession.id);
      setShowStartForm(false);
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const handleSubmitAnswer = async (input: SubmitDiagnosticAnswerRequest) => {
    setActionError(null);
    try {
      await submitAnswerMutation.mutateAsync(input);
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const boundRequest = boundRequestId
    ? (requests.find((item) => item.id === boundRequestId) ?? null)
    : null;

  const openSession = (id: string) => {
    setActiveSessionId(id);
    setShowStartForm(false);
    setActionError(null);
  };
  const clearBinding = () => {
    setBoundRequestId(null);
    onClearSelectedRequest?.();
  };
  return {
    activeSessionId,
    showStartForm,
    actionError,
    requestType,
    setRequestType,
    rawQuery,
    setRawQuery,
    websiteUrl,
    setWebsiteUrl,
    selectedDocumentIds,
    sessionQuery,
    sessions,
    startMutation,
    submitAnswerMutation,
    toggleDocumentSelection,
    handleOpenNewDiagnosticForm,
    handleStartSubmit,
    handleSubmitAnswer,
    boundRequest,
    openSession,
    clearBinding,
  };
}

export function DiagnosticWorkspacePanel(props: DiagnosticWorkspacePanelProps) {
  const idPrefix = useId();
  const { token, profile, systems, documents } = props;
  const {
    activeSessionId,
    showStartForm,
    actionError,
    requestType,
    setRequestType,
    rawQuery,
    setRawQuery,
    websiteUrl,
    setWebsiteUrl,
    selectedDocumentIds,
    sessionQuery,
    sessions,
    startMutation,
    submitAnswerMutation,
    toggleDocumentSelection,
    handleOpenNewDiagnosticForm,
    handleStartSubmit,
    handleSubmitAnswer,
    boundRequest,
    openSession,
    clearBinding,
  } = useDiagnosticWorkspace(props);

  return (
    <section
      aria-label="AI-диагностика бизнес-задачи"
      className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="space-y-1">
          <h3 className="text-base font-medium text-slate-100">AI-диагностика бизнес-задачи</h3>
          <p className="text-xs text-slate-400">
            Отделяет симптомы от корневой проблемы, формирует карточку задачи (10 блоков) и честно
            оценивает, нужен ли ИИ.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenNewDiagnosticForm}
          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
        >
          Новая диагностика
        </button>
      </header>

      {actionError && (
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        >
          {actionError}
        </p>
      )}

      {/* Existing Diagnostic Sessions List */}
      {sessions.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-300">
            Сессии диагностики ({sessions.length})
          </p>
          <ul className="space-y-2">
            {sessions.map((summary) => {
              const isSelected = activeSessionId === summary.id && !showStartForm;
              return (
                <li
                  key={summary.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs ${
                    isSelected
                      ? 'border-slate-500 bg-slate-800/70'
                      : 'border-slate-800 bg-slate-950/50'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-200">
                        {SESSION_STATUS_LABELS[summary.status]}
                      </span>
                      <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
                        {DIAGNOSTIC_FUNCTION_L0_LABELS[summary.businessFunctionL0]}
                      </span>
                      <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-slate-300">
                        {Math.round(summary.sufficiencyScore * 100)}%
                      </span>
                      {summary.recommendedApproach && (
                        <span className="rounded border border-slate-600 bg-slate-900 px-2 py-0.5 text-slate-200">
                          {SOLUTION_APPROACH_LABELS[summary.recommendedApproach]}
                        </span>
                      )}
                      {summary.isFastTrack && (
                        <span className="rounded border border-slate-400 bg-slate-900 px-2 py-0.5 font-medium text-slate-100">
                          Fast-Track
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-100">{summary.rawQuery}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => openSession(summary.id)}
                    className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
                  >
                    {isSelected ? 'Открыта' : 'Открыть сессию'}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Start New Diagnostic Form */}
      {showStartForm && (
        <form
          onSubmit={(event) => void handleStartSubmit(event)}
          aria-label="Запуск новой AI-диагностики"
          className="space-y-4 rounded-md border border-slate-800 bg-slate-950/50 p-4"
        >
          {boundRequest && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs">
              <span className="text-slate-200">
                Привязано к обращению: {boundRequest.rawQuery.slice(0, 80)}
              </span>
              <button
                type="button"
                onClick={clearBinding}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                Отвязать
              </button>
            </div>
          )}

          <fieldset className="space-y-2">
            <legend className={LABEL_CLASS}>Входной сценарий диагностики</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {CUSTOMER_TRACK_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={requestType === option.id}
                  onClick={() => setRequestType(option.id)}
                  className={`rounded-md border p-2.5 text-left transition-colors ${
                    requestType === option.id
                      ? 'border-slate-400 bg-slate-800 text-slate-100'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <span className="block text-xs font-medium">{option.title}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-400">
                    {option.shortLabel}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          <div>
            <label htmlFor={`${idPrefix}-diag-query`} className={LABEL_CLASS}>
              Запрос для AI-диагностики
            </label>
            <textarea
              id={`${idPrefix}-diag-query`}
              name="diagnosticRawQuery"
              rows={3}
              value={rawQuery}
              onChange={(event) => setRawQuery(event.target.value)}
              placeholder="Опишите узкое место, идею внедрения или процесс, который нужно продиагностировать"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-diag-website`} className={LABEL_CLASS}>
              Сайт или раздел компании для контекста (необязательно)
            </label>
            <input
              id={`${idPrefix}-diag-website`}
              name="diagnosticWebsiteUrl"
              type="text"
              value={websiteUrl}
              onChange={(event) => setWebsiteUrl(event.target.value)}
              placeholder="https://example.ru"
              className={INPUT_CLASS}
            />
          </div>

          {documents.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className={LABEL_CLASS}>
                Прикрепить загруженные документы S3 к диагностике
              </legend>
              <div className="space-y-1.5">
                {documents.map((doc) => {
                  const checkboxId = `${idPrefix}-start-doc-${doc.id}`;
                  const checked = selectedDocumentIds.includes(doc.id);
                  return (
                    <label
                      key={doc.id}
                      htmlFor={checkboxId}
                      className="flex cursor-pointer items-center gap-2 rounded border border-slate-800 bg-slate-900/50 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800/60"
                    >
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDocumentSelection(doc.id)}
                        className="accent-slate-300"
                      />
                      <span>
                        {doc.originalName} ({formatFileSize(doc.sizeBytes)})
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}

          <button
            type="submit"
            disabled={startMutation.isPending}
            className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {startMutation.isPending ? 'Запуск AI-диагностики...' : 'Запустить AI-диагностику'}
          </button>
        </form>
      )}

      {/* Active Diagnostic Session */}
      {!showStartForm && activeSessionId && sessionQuery.isLoading && (
        <p className="text-xs text-slate-400">Загрузка сессии диагностики...</p>
      )}

      {!showStartForm && activeSessionId && sessionQuery.isError && (
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-xs text-slate-100"
        >
          {toErrorMessage(sessionQuery.error)}
        </p>
      )}

      {!showStartForm && sessionQuery.data && (
        <ActiveSessionView
          key={`${sessionQuery.data.id}:${sessionQuery.data.status}`}
          token={token}
          session={sessionQuery.data}
          profile={profile}
          systems={systems}
          documents={documents}
          isSubmittingAnswer={submitAnswerMutation.isPending}
          onSubmitAnswer={handleSubmitAnswer}
        />
      )}
    </section>
  );
}
