import {
  type BusinessDocument,
  type BusinessProfile,
  type BusinessRequest,
  type ConfirmDiagnosticProblemRequest,
  CUSTOMER_TRACK_OPTIONS,
  DIAGNOSTIC_FUNCTION_L0_LABELS,
  DIAGNOSTIC_HYPOTHESIS_CONFIDENCE_LABELS,
  DIAGNOSTIC_WORK_TYPE_LABELS,
  type DiagnosticFactSource,
  type DiagnosticSession,
  type DiagnosticSessionStatus,
  type DiagnosticSessionSummary,
  type RequestType,
  SOLUTION_APPROACH_LABELS,
  type SubmitDiagnosticAnswerRequest,
} from '@app/shared';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { formatFileSize } from '@/features/customer-onboarding';
import {
  CustomerNoteEditor,
  ExpertReviewSection,
  MixedPains,
  RagPrecedents,
} from './DiagnosticPipeline';
import { DiagnosticQuestionInput } from './DiagnosticQuestionInput';
import { DiagnosticResultCard } from './DiagnosticResultCard';
import {
  useConfirmDiagnosticProblem,
  useDiagnosticApproval,
  useDiagnosticSession,
  useDiagnosticSessions,
  useStartDiagnosticSession,
  useSubmitDiagnosticAnswer,
} from './use-diagnostic';

export interface DiagnosticWorkspacePanelProps {
  token: string;
  profile: BusinessProfile;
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

interface ActiveSessionViewProps {
  token: string;
  session: DiagnosticSession;
  documents: BusinessDocument[];
  isSubmittingAnswer: boolean;
  isConfirming: boolean;
  onSubmitAnswer: (input: SubmitDiagnosticAnswerRequest) => Promise<void>;
  onConfirmProblem: (input: ConfirmDiagnosticProblemRequest) => Promise<void>;
}

function ActiveSessionView({
  token,
  session,
  documents,
  isSubmittingAnswer,
  isConfirming,
  onSubmitAnswer,
  onConfirmProblem,
}: ActiveSessionViewProps) {
  const idPrefix = useId();
  const approval = useDiagnosticApproval(token, session);
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);
  const [correctionNote, setCorrectionNote] = useState('');
  const [confirmationError, setConfirmationError] = useState<string | null>(null);

  const proposalRevision = session.problemProposal?.revision ?? 0;
  const resetKey = `${session.id}:${session.status}:${proposalRevision}`;
  const prevResetKeyRef = useRef(resetKey);

  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) {
      return;
    }
    prevResetKeyRef.current = resetKey;
    setShowCorrectionForm(false);
    setCorrectionNote('');
    setConfirmationError(null);
  }, [resetKey]);

  const sufficiencyPercent = Math.round(session.sufficiencyScore * 100);

  const handleConfirmClick = async () => {
    setConfirmationError(null);
    await onConfirmProblem(approval.confirmInput);
  };

  const handleCorrectionSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setConfirmationError(null);
    const trimmed = correctionNote.trim();
    if (trimmed.length === 0) {
      setConfirmationError('Укажите, что именно понято неточно и как скорректировать проблему');
      return;
    }
    await onConfirmProblem({ decision: 'correct', correctionNote: trimmed });
  };

  return (
    <div className="space-y-4">
      {/* Status, Sufficiency Progress & Pre-population Banner */}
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
            Учтены данные из профиля компании и документов ({session.prepopulatedSlotKeys.length}) —
            известные факты повторно не запрашиваются.
          </p>
        )}
      </div>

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
            <dd className="mt-0.5 font-medium text-slate-100">{session.classification.industry}</dd>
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
            <p className="text-[11px] font-medium text-slate-400">Активные сценарии диагностики</p>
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

      {session.detectedPains && session.detectedPains.length >= 2 && !session.focusedPainId && (
        <MixedPains token={token} sessionId={session.id} pains={session.detectedPains} />
      )}
      {session.focusedPainId &&
        session.deferredRequestIds &&
        session.deferredRequestIds.length > 0 && (
          <p role="status" className="text-xs text-slate-300">
            Выбрана приоритетная задача для пилота; остальные задачи сохранены в черновики обращений
            ({session.deferredRequestIds.length})
          </p>
        )}

      {/* Stage A: Adaptive Questioning */}
      {session.status === 'questioning' && session.currentQuestion && (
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

      {session.ragRetrieval && <RagPrecedents retrieval={session.ragRetrieval} />}

      {/* Stage B: Problem confirmation */}
      {session.status === 'awaiting_confirmation' && session.problemProposal && (
        <section
          aria-label="Подтверждение сформулированной проблемы"
          className="space-y-4 rounded-md border border-slate-600 bg-slate-950/80 p-4"
        >
          <header className="space-y-1.5 border-b border-slate-800 pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-medium text-slate-100">
                Этап подтверждения проблемы: {session.problemProposal.problemTitle}
              </h4>
              <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                Редакция #{session.problemProposal.revision}
              </span>
            </div>
            <p className="text-xs text-slate-300">
              Проверьте, правильно ли система отделила симптомы от реальной проблемы. До вашего
              подтверждения итоговые рекомендации не формируются.
            </p>
          </header>

          <div className="space-y-3 text-xs">
            <div className="rounded border border-slate-800 bg-slate-900/50 p-3">
              <p className="font-medium text-slate-400">Формулировка корневой проблемы</p>
              <p className="mt-1 text-sm text-slate-100">
                {session.problemProposal.problemStatement}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-2.5">
                <p className="font-medium text-slate-300">Затронутые процессы</p>
                <ul className="list-disc space-y-0.5 pl-4 text-slate-200">
                  {session.problemProposal.affectedProcesses.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-2.5">
                <p className="font-medium text-slate-300">Отделённые симптомы</p>
                <ul className="list-disc space-y-0.5 pl-4 text-slate-200">
                  {session.problemProposal.separatedSymptoms.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-2.5">
                <p className="font-medium text-slate-300">Проверенные факты</p>
                <ul className="list-disc space-y-0.5 pl-4 text-slate-200">
                  {session.problemProposal.verifiedFacts.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-2.5">
                <p className="font-medium text-slate-300">Последствия для бизнеса</p>
                <ul className="list-disc space-y-0.5 pl-4 text-slate-200">
                  {session.problemProposal.businessConsequences.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>

            {session.problemProposal.primaryCauses.length > 0 && (
              <div className="space-y-1.5 rounded border border-slate-800 bg-slate-900/40 p-2.5">
                <p className="font-medium text-slate-300">Ключевые причины</p>
                <ul className="space-y-1.5">
                  {session.problemProposal.primaryCauses.map((cause) => (
                    <li
                      key={cause.title}
                      className="rounded border border-slate-800 bg-slate-950/60 p-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-slate-100">{cause.title}</span>
                        <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {DIAGNOSTIC_HYPOTHESIS_CONFIDENCE_LABELS[cause.confidence]}
                        </span>
                      </div>
                      <p className="mt-0.5 text-slate-300">{cause.evidence}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded border border-slate-800 bg-slate-900/40 p-2.5">
              <p className="font-medium text-slate-300">Ожидаемый результат</p>
              <p className="mt-0.5 text-slate-100">{session.problemProposal.expectedOutcome}</p>
            </div>

            {session.problemProposal.correctionFeedbackHistory.length > 0 && (
              <div className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-2.5">
                <p className="font-medium text-slate-400">Учтённые корректировки</p>
                <ul className="list-disc space-y-0.5 pl-4 text-slate-300">
                  {session.problemProposal.correctionFeedbackHistory.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <label className={LABEL_CLASS}>
            Примечание заказчика к ТЗ (необязательно)
            <textarea
              rows={2}
              maxLength={2000}
              className={INPUT_CLASS}
              value={approval.customerNote}
              onChange={(event) => approval.setNoteDraft(event.target.value)}
              disabled={isConfirming || approval.isPending}
            />
          </label>
          {confirmationError && (
            <p
              role="alert"
              className="rounded-md border border-slate-600 bg-slate-900 px-3 py-2 text-xs text-slate-100"
            >
              {confirmationError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={isConfirming || approval.isPending}
              onClick={() => void handleConfirmClick()}
              className="rounded-md border border-slate-500 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isConfirming
                ? 'Формирование карточки задачи...'
                : 'Подтвердить проблему и сформировать карточку задачи'}
            </button>

            <button
              type="button"
              disabled={isConfirming || approval.isPending}
              onClick={() => setShowCorrectionForm((prev) => !prev)}
              className="rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Система поняла неточно — скорректировать
            </button>
          </div>

          {showCorrectionForm && (
            <form
              onSubmit={(event) => void handleCorrectionSubmit(event)}
              className="space-y-2.5 border-t border-slate-800 pt-3"
            >
              <div>
                <label htmlFor={`${idPrefix}-correction-note`} className={LABEL_CLASS}>
                  Уточнение или корректировка проблемы
                </label>
                <textarea
                  id={`${idPrefix}-correction-note`}
                  rows={3}
                  value={correctionNote}
                  onChange={(event) => setCorrectionNote(event.target.value)}
                  placeholder="Опишите, что система интерпретировала неточно и в чём реальная проблема"
                  className={INPUT_CLASS}
                />
              </div>
              <button
                type="submit"
                disabled={isConfirming || approval.isPending}
                className="rounded-md border border-slate-600 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isConfirming ? 'Обновление модели...' : 'Отправить корректировку'}
              </button>
            </form>
          )}
        </section>
      )}

      {(session.status === 'awaiting_confirmation' || session.status === 'completed') && (
        <ExpertReviewSection
          review={session.expertReview}
          approval={approval}
          isConfirming={isConfirming}
        />
      )}

      {/* Stage C: Completed Diagnostic Result Card + Honest AI Verdict */}
      {session.status === 'completed' && session.result !== null && (
        <DiagnosticResultCard
          result={session.result}
          reviewStatus={session.expertReview?.status}
          noteEditor={<CustomerNoteEditor approval={approval} />}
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

export function DiagnosticWorkspacePanel({
  token,
  profile,
  requests,
  documents,
  initialActiveSessionId = null,
  selectedRequest = null,
  onClearSelectedRequest,
}: DiagnosticWorkspacePanelProps) {
  const idPrefix = useId();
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
  const confirmMutation = useConfirmDiagnosticProblem(token, activeSessionId);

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

  const handleConfirmProblem = async (input: ConfirmDiagnosticProblemRequest) => {
    setActionError(null);
    try {
      await confirmMutation.mutateAsync(input);
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const boundRequest = boundRequestId
    ? (requests.find((item) => item.id === boundRequestId) ?? null)
    : null;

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
                    </div>
                    <p className="text-sm text-slate-100">{summary.rawQuery}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveSessionId(summary.id);
                      setShowStartForm(false);
                      setActionError(null);
                    }}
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
                onClick={() => {
                  setBoundRequestId(null);
                  onClearSelectedRequest?.();
                }}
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
          documents={documents}
          isSubmittingAnswer={submitAnswerMutation.isPending}
          isConfirming={confirmMutation.isPending}
          onSubmitAnswer={handleSubmitAnswer}
          onConfirmProblem={handleConfirmProblem}
        />
      )}
    </section>
  );
}
