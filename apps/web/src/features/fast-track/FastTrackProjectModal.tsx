import {
  type BusinessDocument,
  DESIRED_TIMELINE_LABELS,
  type DesiredTimeline,
  DesiredTimelineSchema,
  type DiagnosticSession,
  type DiagnosticSessionSummary,
  FAST_TRACK_START_VARIANT_LABELS,
  type FastTrackStartVariant,
  type InheritedProjectContextSummary,
} from '@app/shared';
import { type FormEvent, useEffect, useState } from 'react';
import {
  describeFastTrackError,
  useApproveFastTrackTz,
  useCreateFastTrackProject,
  useFastTrackCustomerDocuments,
  useFastTrackCustomerSessions,
  useLaunchFastTrackCollaboration,
  useSubmitFastTrackClarification,
} from './use-fast-track';

const INPUT =
  'mt-1 block w-full rounded border border-slate-700 bg-slate-950 p-2 text-sm text-slate-100 placeholder:text-slate-500';
const LABEL = 'block text-xs font-medium text-slate-300';
const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100 hover:bg-slate-700 disabled:opacity-50';

export interface FastTrackProjectModalProps {
  token: string;
  contractorId: string;
  contractorName: string;
  defaultSourceProjectId?: string | null;
  sessions?: DiagnosticSessionSummary[];
  documents?: BusinessDocument[];
  onClose: () => void;
  onLaunched?: (payload: { sessionId: string; threadId: string; contractorId: string }) => void;
}

type WizardStep = 'form' | 'clarification' | 'approval';

const VARIANT_ORDER: FastTrackStartVariant[] = [
  'existing_approved_project',
  'from_previous_project',
  'new_project',
];

const PREVIOUS_CONTEXT_HINT =
  'Автоматически подтягиваются бизнес-контекст, ИТ-системы, технологии и применимые материалы. Старые цены, сроки и обязательства не переносятся.';

/**
 * FLOW 08 v2.0 action «Предложить новый проект».
 * Handles three Fast-Track start variants, the 6 new-project fields, the single
 * substantial-change clarification and the mandatory approval of the actual TZ
 * before launching FLOW 02 collaboration.
 */
export function FastTrackProjectModal({
  token,
  contractorId,
  contractorName,
  defaultSourceProjectId = null,
  sessions,
  documents,
  onClose,
  onLaunched,
}: FastTrackProjectModalProps) {
  // Fallback sources are only fetched when a host screen does not pass them in.
  const fallbackSessions = useFastTrackCustomerSessions(token, sessions === undefined);
  const fallbackDocuments = useFastTrackCustomerDocuments(token, documents === undefined);
  const availableSessions = sessions ?? fallbackSessions.data ?? [];
  const selectableSessions = availableSessions.filter((item) => item.status === 'completed');
  const availableDocuments = documents ?? fallbackDocuments.data ?? [];

  const [variant, setVariant] = useState<FastTrackStartVariant>(
    defaultSourceProjectId ? 'from_previous_project' : 'new_project',
  );
  const [existingProjectId, setExistingProjectId] = useState(
    defaultSourceProjectId ?? selectableSessions[0]?.id ?? '',
  );
  const [coverLetter, setCoverLetter] = useState('');
  const [sourceProjectId, setSourceProjectId] = useState(defaultSourceProjectId ?? '');
  const [title, setTitle] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [uploadedTzText, setUploadedTzText] = useState('');
  const [usePreviousContext, setUsePreviousContext] = useState(Boolean(defaultSourceProjectId));
  const [step, setStep] = useState<WizardStep>('form');
  const [session, setSession] = useState<DiagnosticSession | null>(null);
  const [substantialChangeReason, setSubstantialChangeReason] = useState<string | null>(null);
  const [inheritedContext, setInheritedContext] = useState<InheritedProjectContextSummary | null>(
    null,
  );
  const [clarificationAnswer, setClarificationAnswer] = useState('');
  const [desiredTimeline, setDesiredTimeline] = useState<DesiredTimeline>('1_2_months');
  const [budget, setBudget] = useState('');
  const [customerNote, setCustomerNote] = useState('');

  useEffect(() => {
    if (!existingProjectId && selectableSessions[0]?.id) {
      setExistingProjectId(selectableSessions[0].id);
    }
  }, [existingProjectId, selectableSessions]);

  const create = useCreateFastTrackProject(token);
  const clarification = useSubmitFastTrackClarification(token, session?.id ?? null);
  const approve = useApproveFastTrackTz(token, session?.id ?? null);
  const launchExisting = useLaunchFastTrackCollaboration(token, existingProjectId || null);
  const launchCreated = useLaunchFastTrackCollaboration(token, session?.id ?? null);

  const isExistingVariant = variant === 'existing_approved_project';
  const errorSource = isExistingVariant
    ? launchExisting.error
    : (create.error ?? clarification.error ?? approve.error ?? launchCreated.error);
  const errorMessage = errorSource ? describeFastTrackError(errorSource) : null;
  const isBusy =
    create.isPending ||
    clarification.isPending ||
    approve.isPending ||
    launchExisting.isPending ||
    launchCreated.isPending;

  const selectVariant = (next: FastTrackStartVariant) => {
    setVariant(next);
    if (next === 'from_previous_project') {
      setUsePreviousContext(true);
    } else if (next === 'new_project') {
      setUsePreviousContext(false);
    }
  };

  const toggleDocument = (documentId: string) => {
    setSelectedDocumentIds((current) =>
      current.includes(documentId)
        ? current.filter((id) => id !== documentId)
        : [...current, documentId],
    );
  };

  const resolvedBudget = budget.trim() === '' ? null : Number(budget);

  const handleExistingLaunch = async (event: FormEvent) => {
    event.preventDefault();
    if (!existingProjectId) return;
    try {
      const result = await launchExisting.mutateAsync({
        contractorId,
        ...(coverLetter.trim() ? { coverLetter: coverLetter.trim() } : {}),
      });
      onLaunched?.({
        sessionId: result.sessionId,
        threadId: result.threadId,
        contractorId: result.contractorId,
      });
    } catch {
      // The mutation error is rendered via errorMessage.
    }
  };

  const applyCreatedSession = (
    nextSession: DiagnosticSession,
    context: InheritedProjectContextSummary | null,
    reason: string | null,
    requires: boolean,
  ) => {
    setSession(nextSession);
    setInheritedContext(context);
    setSubstantialChangeReason(reason);
    const specTimeline = nextSession.result?.technicalSpec?.desiredTimeline;
    if (specTimeline) {
      setDesiredTimeline(specTimeline);
    }
    setStep(requires ? 'clarification' : 'approval');
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const result = await create.mutateAsync({
        contractorId,
        sourceProjectId: variant === 'from_previous_project' ? sourceProjectId || null : null,
        title: title.trim(),
        taskDescription: taskDescription.trim(),
        ...(selectedDocumentIds.length > 0 ? { documentIds: selectedDocumentIds } : {}),
        usePreviousContext: variant === 'from_previous_project' && usePreviousContext,
        ...(uploadedTzText.trim() ? { uploadedTzText: uploadedTzText.trim() } : {}),
      });
      applyCreatedSession(
        result.session,
        result.inheritedContext,
        result.substantialChangeReason,
        result.requiresClarification,
      );
    } catch {
      // The mutation error is rendered via errorMessage.
    }
  };

  const handleClarify = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const updated = await clarification.mutateAsync({
        clarificationAnswer: clarificationAnswer.trim(),
      });
      applyCreatedSession(updated, inheritedContext, substantialChangeReason, false);
      setClarificationAnswer('');
    } catch {
      // The mutation error is rendered via errorMessage.
    }
  };

  const handleApproveAndLaunch = async () => {
    if (!session) return;
    try {
      const input = {
        ...(customerNote.trim() ? { customerNote: customerNote.trim() } : {}),
        desiredTimeline,
        definedBudgetRub: resolvedBudget,
      };
      const approved = await approve.mutateAsync(input);
      const launched = await launchCreated.mutateAsync({
        contractorId,
        desiredTimeline,
        definedBudgetRub: resolvedBudget,
      });
      onLaunched?.({
        sessionId: approved.id,
        threadId: launched.threadId,
        contractorId: launched.contractorId,
      });
    } catch {
      // The mutation error is rendered via errorMessage.
    }
  };

  return (
    <section
      role="dialog"
      aria-label="Предложить новый проект"
      className="space-y-3 rounded border border-slate-600 bg-slate-900 p-4 text-sm text-slate-200"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <h5 className="font-medium text-slate-100">Предложить новый проект</h5>
        <button type="button" className={BUTTON} onClick={onClose}>
          Закрыть
        </button>
      </header>

      <p className="text-slate-300">
        Исполнитель: <strong>{contractorName}</strong> ({contractorId})
      </p>

      {errorMessage && (
        <p role="alert" className="rounded border border-slate-500 bg-slate-950 p-2 text-slate-100">
          {errorMessage}
        </p>
      )}

      {step === 'form' && (
        <>
          <fieldset className="space-y-2">
            <legend className="font-medium text-slate-100">Как начать проект</legend>
            {VARIANT_ORDER.map((key) => (
              <label key={key} className="flex items-start gap-2 text-xs text-slate-200">
                <input
                  type="radio"
                  name="fastTrackVariant"
                  className="mt-0.5"
                  checked={variant === key}
                  onChange={() => selectVariant(key)}
                />
                <span>{FAST_TRACK_START_VARIANT_LABELS[key]}</span>
              </label>
            ))}
          </fieldset>

          {isExistingVariant ? (
            <form className="space-y-3" onSubmit={handleExistingLaunch}>
              <label className={LABEL}>
                Существующий проект с утверждённым ТЗ
                <select
                  className={INPUT}
                  value={existingProjectId}
                  onChange={(event) => setExistingProjectId(event.target.value)}
                >
                  {selectableSessions.length === 0 && <option value="">Нет проектов с ТЗ</option>}
                  {selectableSessions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.confirmedProblem || item.rawQuery}
                    </option>
                  ))}
                </select>
              </label>
              <label className={LABEL}>
                Сопроводительное сообщение
                <textarea
                  className={INPUT}
                  rows={3}
                  maxLength={2000}
                  value={coverLetter}
                  onChange={(event) => setCoverLetter(event.target.value)}
                />
              </label>
              <p className="text-xs text-slate-400">
                ТЗ уже утверждено, поэтому исполнитель сразу получает приглашение во FLOW 02.
              </p>
              <button type="submit" className={BUTTON} disabled={isBusy || !existingProjectId}>
                Предложить сотрудничество по выбранному проекту
              </button>
            </form>
          ) : (
            <form className="space-y-3" onSubmit={handleCreate}>
              <p className={LABEL}>
                Исполнитель
                <span className="mt-1 block rounded border border-slate-700 bg-slate-950 p-2 text-sm text-slate-300">
                  {contractorName} · {contractorId}
                </span>
              </p>

              {variant === 'from_previous_project' && (
                <label className={LABEL}>
                  Исходный проект
                  <select
                    className={INPUT}
                    value={sourceProjectId}
                    onChange={(event) => setSourceProjectId(event.target.value)}
                  >
                    <option value="">Не выбран</option>
                    {selectableSessions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.confirmedProblem || item.rawQuery}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className={LABEL}>
                Название нового проекта
                <input
                  className={INPUT}
                  required
                  minLength={3}
                  maxLength={200}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>

              <label className={LABEL}>
                Описание задачи
                <textarea
                  className={INPUT}
                  required
                  minLength={10}
                  maxLength={4000}
                  rows={4}
                  value={taskDescription}
                  onChange={(event) => setTaskDescription(event.target.value)}
                />
              </label>

              <fieldset className="space-y-2">
                <legend className={LABEL}>Дополнительные материалы</legend>
                {availableDocuments.length === 0 && (
                  <p className="text-xs text-slate-400">В профиле компании пока нет документов.</p>
                )}
                {availableDocuments.map((document) => (
                  <label
                    key={document.id}
                    className="flex items-start gap-2 text-xs text-slate-200"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={selectedDocumentIds.includes(document.id)}
                      onChange={() => toggleDocument(document.id)}
                    />
                    <span>{document.originalName}</span>
                  </label>
                ))}
                <label className={LABEL}>
                  Текст готового ТЗ (необязательно)
                  <textarea
                    className={INPUT}
                    rows={3}
                    maxLength={20000}
                    value={uploadedTzText}
                    onChange={(event) => setUploadedTzText(event.target.value)}
                    placeholder="Вставьте готовое ТЗ, чтобы пропустить базовую диагностику"
                  />
                </label>
              </fieldset>

              {variant === 'from_previous_project' && (
                <label className="flex items-start gap-2 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={usePreviousContext}
                    onChange={(event) => setUsePreviousContext(event.target.checked)}
                  />
                  <span>
                    <span className="block font-medium">
                      Использовать контекст прошлого проекта
                    </span>
                    <span className="block text-slate-400">{PREVIOUS_CONTEXT_HINT}</span>
                  </span>
                </label>
              )}

              <button type="submit" className={BUTTON} disabled={isBusy}>
                Создать Fast-Track проект
              </button>
            </form>
          )}
        </>
      )}

      {step === 'clarification' && (
        <form className="space-y-3" onSubmit={handleClarify}>
          <h6 className="font-medium text-slate-100">Точечное уточнение новой задачи</h6>
          {substantialChangeReason && (
            <p className="rounded border border-slate-600 bg-slate-950 p-2 text-xs text-slate-200">
              {substantialChangeReason}
            </p>
          )}
          <p className="text-xs text-slate-300">
            {session?.currentQuestion?.title ??
              'Опишите, что именно изменилось по сравнению с прошлым проектом.'}
          </p>
          <label className={LABEL}>
            Ответ на уточняющий вопрос
            <textarea
              className={INPUT}
              required
              minLength={3}
              maxLength={2000}
              rows={3}
              value={clarificationAnswer}
              onChange={(event) => setClarificationAnswer(event.target.value)}
            />
          </label>
          <button type="submit" className={BUTTON} disabled={isBusy}>
            Отправить уточнение и сформировать ТЗ
          </button>
        </form>
      )}

      {step === 'approval' && (
        <div className="space-y-3">
          <h6 className="font-medium text-slate-100">Утверждение актуального ТЗ обязательно</h6>

          {inheritedContext && (
            <section
              aria-label="Подтянутый контекст прошлого проекта"
              className="space-y-1 rounded border border-slate-700 bg-slate-950 p-2 text-xs text-slate-300"
            >
              <p className="font-medium text-slate-100">
                На основе предыдущего проекта: {inheritedContext.sourceProjectTitle}
              </p>
              <p>Системы: {inheritedContext.inheritedSystems.join(', ') || '—'}</p>
              <p>Технологии: {inheritedContext.inheritedTechnologies.join(', ') || '—'}</p>
              <p>Документы: {inheritedContext.inheritedMaterialDocumentIds.length}</p>
            </section>
          )}

          <section aria-label="Сформированные разделы ТЗ" className="space-y-1 text-xs">
            <p className="font-medium text-slate-100">Сформированное ТЗ</p>
            {session?.result?.technicalSpec?.sections.length ? (
              session.result.technicalSpec.sections.map((section) => (
                <div key={section.id} className="rounded border border-slate-800 bg-slate-950 p-2">
                  <p className="font-medium text-slate-200">{section.title}</p>
                  <p className="text-slate-400">{section.content}</p>
                </div>
              ))
            ) : (
              <p className="text-slate-400">Разделы ТЗ формируются автоматически.</p>
            )}
          </section>

          <label className={LABEL}>
            Желаемый срок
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

          <label className={LABEL}>
            Новый бюджет заказчика, ₽
            <input
              className={INPUT}
              type="number"
              min={0}
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
              placeholder="Не задан — старая цена не переносится"
            />
          </label>
          <p className="text-xs text-slate-400">
            Старые цены и обязательства не переносятся: укажите актуальный бюджет или оставьте поле
            пустым.
          </p>

          <label className={LABEL}>
            Примечание заказчика
            <textarea
              className={INPUT}
              rows={2}
              maxLength={2000}
              value={customerNote}
              onChange={(event) => setCustomerNote(event.target.value)}
            />
          </label>

          <button
            type="button"
            className={BUTTON}
            disabled={isBusy}
            onClick={() => void handleApproveAndLaunch()}
          >
            Утвердить актуальное ТЗ и оформить сотрудничество (FLOW 02)
          </button>
        </div>
      )}
    </section>
  );
}
