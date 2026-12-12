import {
  type BusinessDocument,
  EXPERT_ADMISSION_STATUS_LABELS,
  EXPERT_AVAILABILITY_LABELS,
  EXPERT_CONCLUSION_FRESHNESS_LABELS,
  EXPERT_CUSTOMER_DECISION_LABELS,
  EXPERT_INSPECTION_SUBJECT_LABELS,
  EXPERT_PAYMENT_STATUS_LABELS,
  EXPERT_REQUEST_STATUS_LABELS,
  EXPERT_SHARED_MATERIAL_LABELS,
  type ExpertMaterialRef,
  type ExpertRequest,
  type ExpertRequestOriginStage,
  type ExpertRequestStatus,
  type ExpertReturnFlowStage,
  SUPPORTED_DOCUMENT_ACCEPT,
} from '@app/shared';
import { type ChangeEvent, type FormEvent, useId, useRef, useState } from 'react';
import {
  formatFileSize,
  useUploadBusinessDocument,
  validateBusinessDocumentFile,
} from '@/features/customer-onboarding';
import { CustomerExpertRequestForm } from './CustomerExpertRequestForm';
import { ExpertConclusionView } from './ExpertConclusionView';
import { ExpertQuestionCard } from './ExpertQuestionCard';
import {
  useAddExpertMaterials,
  useCancelExpertRequest,
  useProjectExpertRequests,
  useSendExpertMessage,
  useToggleContractorConclusionSharing,
} from './use-expert-support';

const SECTION_CLASS = 'space-y-3 rounded-md border border-slate-800 bg-slate-900/50 p-3.5 text-xs';
const BADGE_CLASS =
  'inline-block rounded border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200';
const INPUT_CLASS =
  'mt-1 block w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';
const BUTTON_PRIMARY =
  'rounded border border-slate-500 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50';
const BUTTON_SECONDARY =
  'rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50';

const CANCELLABLE_STATUSES: ReadonlyArray<ExpertRequestStatus> = [
  'DRAFT',
  'SUBMITTED',
  'ASSIGNED',
  'WAITING_FOR_CUSTOMER',
];

const SENDER_ROLE_LABELS: Record<ExpertRequest['messages'][number]['senderRole'], string> = {
  customer: 'Заказчик',
  expert: 'Эксперт',
  association: 'Ассоциация',
  system: 'Система',
};

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Не указано';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleString('ru-RU');
}

export interface CustomerExpertSupportSectionProps {
  token: string;
  sessionId: string;
  businessRequestId: string;
  projectTitle: string;
  companyName: string;
  industry: string;
  originStage: ExpertRequestOriginStage;
  documents: BusinessDocument[];
  onReturnToMainFlow?: (returnStage: ExpertReturnFlowStage) => void;
  onContinueIndependently?: () => void;
}

function ActiveExpertRequestCard({
  token,
  sessionId,
  businessRequestId,
  request,
  documents,
  onReturnToMainFlow,
  onContinueIndependently,
}: {
  token: string;
  sessionId: string;
  businessRequestId: string;
  request: ExpertRequest;
  documents: BusinessDocument[];
  onReturnToMainFlow?: (returnStage: ExpertReturnFlowStage) => void;
  onContinueIndependently?: () => void;
}) {
  const idPrefix = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const addMaterialsMutation = useAddExpertMaterials(token, sessionId);
  const uploadMutation = useUploadBusinessDocument(token);
  const sendMessageMutation = useSendExpertMessage(token, sessionId);
  const toggleSharingMutation = useToggleContractorConclusionSharing(token, sessionId);
  const cancelMutation = useCancelExpertRequest(token, sessionId);

  const [materialDocIds, setMaterialDocIds] = useState<string[]>([]);
  const [materialLinkLabel, setMaterialLinkLabel] = useState('');
  const [materialLinkUrl, setMaterialLinkUrl] = useState('');
  const [materialComment, setMaterialComment] = useState('');
  const [materialFile, setMaterialFile] = useState<File | null>(null);
  const [materialError, setMaterialError] = useState<string | null>(null);
  const [materialStatus, setMaterialStatus] = useState<string | null>(null);

  const [messageBody, setMessageBody] = useState('');
  const [messageError, setMessageError] = useState<string | null>(null);

  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const canCancel = CANCELLABLE_STATUSES.includes(request.status);
  const openQuestions = request.questions.filter((q) => q.status === 'open');
  const answeredQuestions = request.questions.filter((q) => q.status !== 'open');

  const toggleMaterialDoc = (docId: string) => {
    setMaterialDocIds((prev) =>
      prev.includes(docId) ? prev.filter((item) => item !== docId) : [...prev, docId],
    );
  };

  const handleMaterialFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setMaterialFile(null);
      return;
    }
    const validationError = validateBusinessDocumentFile(file);
    if (validationError) {
      setMaterialError(validationError);
      setMaterialFile(null);
      event.target.value = '';
      return;
    }
    setMaterialError(null);
    setMaterialFile(file);
  };

  const handleAddMaterialsSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMaterialError(null);
    setMaterialStatus(null);

    const materials: ExpertMaterialRef[] = documents
      .filter((doc) => materialDocIds.includes(doc.id))
      .map((doc) => ({
        id: doc.id,
        label: doc.originalName,
        documentId: doc.id,
        fileName: doc.originalName,
        url: null,
      }));

    try {
      if (materialFile) {
        const uploaded = await uploadMutation.mutateAsync({
          file: materialFile,
          kind: 'process_doc',
          businessRequestId,
        });
        materials.unshift({
          id: uploaded.id,
          label: uploaded.originalName,
          documentId: uploaded.id,
          fileName: uploaded.originalName,
          url: null,
        });
      }

      if (materialLinkLabel.trim().length > 0) {
        materials.push({
          id: `link-${crypto.randomUUID()}`,
          label: materialLinkLabel.trim(),
          documentId: null,
          fileName: null,
          url: materialLinkUrl.trim().length > 0 ? materialLinkUrl.trim() : null,
        });
      }

      if (materials.length === 0) {
        setMaterialError('Выберите файл S3, загрузите новый документ или укажите ссылку/описание');
        return;
      }

      await addMaterialsMutation.mutateAsync({
        requestId: request.id,
        input: {
          materials,
          ...(materialComment.trim() ? { comment: materialComment.trim() } : {}),
        },
      });

      setMaterialDocIds([]);
      setMaterialLinkLabel('');
      setMaterialLinkUrl('');
      setMaterialComment('');
      setMaterialFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setMaterialStatus('Дополнительные материалы переданы эксперту.');
    } catch (error) {
      setMaterialError(error instanceof Error ? error.message : 'Не удалось передать материалы');
    }
  };

  const handleSendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessageError(null);
    const trimmed = messageBody.trim();
    if (!trimmed) {
      setMessageError('Введите текст сообщения эксперту');
      return;
    }

    try {
      await sendMessageMutation.mutateAsync({
        requestId: request.id,
        input: { body: trimmed, attachments: [] },
      });
      setMessageBody('');
    } catch (error) {
      setMessageError(error instanceof Error ? error.message : 'Не удалось отправить сообщение');
    }
  };

  const handleToggleSharing = async (checked: boolean) => {
    setActionError(null);
    try {
      await toggleSharingMutation.mutateAsync({
        requestId: request.id,
        input: { shareConclusionWithContractors: checked },
      });
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Не удалось изменить доступ подрядчиков',
      );
    }
  };

  const handleCancelRequest = async () => {
    setActionError(null);
    try {
      await cancelMutation.mutateAsync({
        requestId: request.id,
        input: cancelReason.trim() ? { reason: cancelReason.trim() } : {},
      });
      setCancelReason('');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Не удалось отменить заявку');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & independent state axes */}
      <section aria-label="Карточка экспертного сопровождения" className={SECTION_CLASS}>
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-slate-100">
              Экран 07.02 — Заявка {request.requestNumber}
            </h4>
            <p className="text-[11px] text-slate-400">
              Отправлена: {formatDateTime(request.submittedAt)} · Проект: {request.projectTitle}
            </p>
          </div>
          <span className={BADGE_CLASS}>{EXPERT_REQUEST_STATUS_LABELS[request.status]}</span>
        </header>

        <dl className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded border border-slate-800 bg-slate-950/50 p-2">
            <dt className="text-[11px] text-slate-400">Решение заказчика</dt>
            <dd className="mt-0.5 font-medium text-slate-100">
              {EXPERT_CUSTOMER_DECISION_LABELS[request.customerDecision]}
            </dd>
          </div>
          <div className="rounded border border-slate-800 bg-slate-950/50 p-2">
            <dt className="text-[11px] text-slate-400">Актуальность заключения</dt>
            <dd className="mt-0.5 font-medium text-slate-100">
              {EXPERT_CONCLUSION_FRESHNESS_LABELS[request.conclusionFreshness]}
            </dd>
          </div>
          <div className="rounded border border-slate-800 bg-slate-950/50 p-2">
            <dt className="text-[11px] text-slate-400">Статус оплаты (FLOW 09)</dt>
            <dd className="mt-0.5 font-medium text-slate-100">
              {EXPERT_PAYMENT_STATUS_LABELS[request.paymentStatus]}
            </dd>
          </div>
          <div className="rounded border border-slate-800 bg-slate-950/50 p-2">
            <dt className="text-[11px] text-slate-400">Срок выполнения</dt>
            <dd className="mt-0.5 font-medium text-slate-100">
              {request.dueDate ? formatDateTime(request.dueDate) : 'Уточняется после назначения'}
            </dd>
          </div>
        </dl>

        <div className="space-y-1.5 border-t border-slate-800 pt-2">
          <p className="text-slate-400">Предмет проверки:</p>
          <ul className="flex flex-wrap gap-1.5">
            {request.inspectionSubjects.map((subject) => (
              <li
                key={subject}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-200"
              >
                {EXPERT_INSPECTION_SUBJECT_LABELS[subject]}
              </li>
            ))}
          </ul>
          <p className="pt-1 text-slate-200">
            <span className="text-slate-400">Причина обращения:</span> {request.reason}
          </p>
          {request.additionalQuestion && (
            <p className="text-slate-200">
              <span className="text-slate-400">Дополнительный вопрос:</span>{' '}
              {request.additionalQuestion}
            </p>
          )}
        </div>

        {request.unavailableNotice && (
          <div
            role="status"
            className="space-y-2 rounded border border-amber-700/70 bg-amber-950/40 p-3 text-amber-100"
          >
            <p className="font-medium">Уведомление Ассоциации</p>
            <p>{request.unavailableNotice}</p>
            {onContinueIndependently && (
              <button type="button" onClick={onContinueIndependently} className={BUTTON_SECONDARY}>
                Продолжить самостоятельно
              </button>
            )}
          </div>
        )}

        {actionError && (
          <p
            role="alert"
            className="rounded border border-rose-700/70 bg-rose-950/40 px-3 py-2 text-rose-100"
          >
            {actionError}
          </p>
        )}
      </section>

      {/* Assigned Expert Profile Card */}
      <section aria-label="Назначенный эксперт" className={SECTION_CLASS}>
        <h5 className="font-semibold text-slate-100">Назначенный эксперт Ассоциации</h5>
        {request.assignedExpert ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-slate-100">
                  {request.assignedExpert.fullName}
                </p>
                <p className="text-slate-300">{request.assignedExpert.headline}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className={BADGE_CLASS}>
                  {EXPERT_ADMISSION_STATUS_LABELS[request.assignedExpert.admissionStatus]}
                </span>
                <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300">
                  {EXPERT_AVAILABILITY_LABELS[request.assignedExpert.availability]}
                </span>
              </div>
            </div>
            <p className="text-slate-300">{request.assignedExpert.experienceDescription}</p>
            {request.assignedExpert.competencies.length > 0 && (
              <p className="text-slate-300">
                <span className="text-slate-400">Компетенции:</span>{' '}
                {request.assignedExpert.competencies.join(', ')}
              </p>
            )}
            {request.assignedExpert.industryExperience.length > 0 && (
              <p className="text-slate-300">
                <span className="text-slate-400">Отрасли:</span>{' '}
                {request.assignedExpert.industryExperience.join(', ')}
              </p>
            )}
            {request.assignedExpert.technologyExperience.length > 0 && (
              <p className="text-slate-300">
                <span className="text-slate-400">Технологии:</span>{' '}
                {request.assignedExpert.technologyExperience.join(', ')}
              </p>
            )}
          </div>
        ) : (
          <p className="text-slate-400">
            Ассоциация подбирает профильного эксперта по выбранному предмету проверки.
          </p>
        )}
      </section>

      {/* Clarifying questions from expert */}
      <section aria-label="Уточняющие вопросы эксперта" className={SECTION_CLASS}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="font-semibold text-slate-100">
            Уточняющие вопросы эксперта ({request.questions.length})
          </h5>
          {openQuestions.length > 0 && (
            <span className={BADGE_CLASS}>Ожидают ответа: {openQuestions.length}</span>
          )}
        </div>

        {request.questions.length === 0 ? (
          <p className="text-slate-400">Эксперт пока не задал уточняющих вопросов.</p>
        ) : (
          <div className="space-y-3">
            {openQuestions.map((question) => (
              <ExpertQuestionCard
                key={question.id}
                token={token}
                sessionId={sessionId}
                requestId={request.id}
                businessRequestId={businessRequestId}
                question={question}
                documents={documents}
              />
            ))}
            {answeredQuestions.map((question) => (
              <ExpertQuestionCard
                key={question.id}
                token={token}
                sessionId={sessionId}
                requestId={request.id}
                businessRequestId={businessRequestId}
                question={question}
                documents={documents}
              />
            ))}
          </div>
        )}
      </section>

      {/* 07.05 Conclusion View */}
      <ExpertConclusionView
        token={token}
        sessionId={sessionId}
        request={request}
        onReturnToMainFlow={onReturnToMainFlow}
      />

      {/* Contractor conclusion sharing toggle */}
      <section aria-label="Доступ подрядчиков к заключению" className={SECTION_CLASS}>
        <label
          htmlFor={`${idPrefix}-share-contractors`}
          className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-100"
        >
          <input
            id={`${idPrefix}-share-contractors`}
            type="checkbox"
            checked={request.shareConclusionWithContractors}
            disabled={toggleSharingMutation.isPending}
            onChange={(event) => void handleToggleSharing(event.target.checked)}
            className="mt-0.5 accent-slate-300"
          />
          <span>
            <strong>Разрешить передачу полного заключения подрядчикам</strong>
            <span className="mt-0.5 block text-[11px] text-slate-400">
              По умолчанию полное экспертное заключение скрыто от подрядчиков. При включении
              приглашённые подрядчики смогут ознакомиться с опубликованным заключением.
            </span>
          </span>
        </label>
      </section>

      {/* Additional Materials */}
      <section aria-label="Переданные и дополнительные материалы" className={SECTION_CLASS}>
        <h5 className="font-semibold text-slate-100">Материалы проекта для эксперта</h5>
        <div>
          <p className="text-slate-400">Разрешённые разделы проекта:</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {request.sharedMaterialsChecklist.map((key) => (
              <li
                key={key}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300"
              >
                {EXPERT_SHARED_MATERIAL_LABELS[key]}
              </li>
            ))}
          </ul>
        </div>

        {request.additionalMaterials.length > 0 && (
          <div>
            <p className="text-slate-400">Прикреплённые дополнительные материалы:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-200">
              {request.additionalMaterials.map((material) => (
                <li key={material.id}>
                  {material.label}
                  {material.url ? ` — ${material.url}` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}

        <form
          onSubmit={(event) => void handleAddMaterialsSubmit(event)}
          className="space-y-2.5 border-t border-slate-800 pt-2.5"
        >
          <p className="font-medium text-slate-200">Дослать дополнительные материалы</p>
          {materialError && (
            <p role="alert" className="text-rose-300">
              {materialError}
            </p>
          )}
          {materialStatus && (
            <p role="status" className="text-slate-200">
              {materialStatus}
            </p>
          )}

          {documents.length > 0 && (
            <div className="space-y-1">
              {documents.map((doc) => {
                const docCheckboxId = `${idPrefix}-add-doc-${doc.id}`;
                return (
                  <label
                    key={doc.id}
                    htmlFor={docCheckboxId}
                    className="flex cursor-pointer items-center gap-2 rounded border border-slate-800 bg-slate-950/60 px-2 py-1 text-slate-200"
                  >
                    <input
                      id={docCheckboxId}
                      type="checkbox"
                      checked={materialDocIds.includes(doc.id)}
                      onChange={() => toggleMaterialDoc(doc.id)}
                      className="accent-slate-300"
                    />
                    <span>
                      {doc.originalName} ({formatFileSize(doc.sizeBytes)})
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          <div>
            <label htmlFor={`${idPrefix}-add-file`} className="block text-slate-300">
              Загрузить новый файл в S3
            </label>
            <input
              ref={fileInputRef}
              id={`${idPrefix}-add-file`}
              type="file"
              accept={SUPPORTED_DOCUMENT_ACCEPT}
              onChange={handleMaterialFileChange}
              className="mt-1 block w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
            />
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-slate-300">
              Название ссылки / материала
              <input
                type="text"
                value={materialLinkLabel}
                onChange={(event) => setMaterialLinkLabel(event.target.value)}
                placeholder="Например: Схема интеграции"
                className={INPUT_CLASS}
              />
            </label>
            <label className="block text-slate-300">
              URL (необязательно)
              <input
                type="text"
                value={materialLinkUrl}
                onChange={(event) => setMaterialLinkUrl(event.target.value)}
                placeholder="https://..."
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <label className="block text-slate-300">
            Комментарий к материалам (необязательно)
            <input
              type="text"
              value={materialComment}
              onChange={(event) => setMaterialComment(event.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <button
            type="submit"
            disabled={addMaterialsMutation.isPending || uploadMutation.isPending}
            className={BUTTON_SECONDARY}
          >
            {addMaterialsMutation.isPending || uploadMutation.isPending
              ? 'Отправка материалов...'
              : 'Отправить материалы эксперту'}
          </button>
        </form>
      </section>

      {/* Messages with Expert */}
      <section aria-label="Переписка с экспертом" className={SECTION_CLASS}>
        <h5 className="font-semibold text-slate-100">
          Переписка с экспертом ({request.messages.length})
        </h5>

        {request.messages.length === 0 ? (
          <p className="text-slate-400">Сообщений пока нет.</p>
        ) : (
          <ol className="space-y-2">
            {request.messages.map((message) => (
              <li
                key={message.id}
                className="space-y-1 rounded border border-slate-800 bg-slate-950/60 p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-slate-200">
                    {message.senderName} ({SENDER_ROLE_LABELS[message.senderRole]})
                  </span>
                  <span className="text-slate-400">{formatDateTime(message.createdAt)}</span>
                </div>
                <p className="whitespace-pre-wrap text-slate-100">{message.body}</p>
                {message.attachments.length > 0 && (
                  <p className="text-[11px] text-slate-400">
                    Вложения: {message.attachments.map((item) => item.label).join(', ')}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}

        <form
          onSubmit={(event) => void handleSendMessage(event)}
          className="space-y-2 border-t border-slate-800 pt-2.5"
        >
          <label htmlFor={`${idPrefix}-message-body`} className="block font-medium text-slate-300">
            Написать эксперту
          </label>
          <textarea
            id={`${idPrefix}-message-body`}
            rows={2}
            maxLength={4000}
            value={messageBody}
            onChange={(event) => setMessageBody(event.target.value)}
            placeholder="Задайте вопрос или напишите пояснение эксперту"
            className={INPUT_CLASS}
          />
          {messageError && (
            <p role="alert" className="text-rose-300">
              {messageError}
            </p>
          )}
          <button type="submit" disabled={sendMessageMutation.isPending} className={BUTTON_PRIMARY}>
            {sendMessageMutation.isPending ? 'Отправка...' : 'Отправить сообщение'}
          </button>
        </form>
      </section>

      {/* Cancel Request */}
      {canCancel && (
        <section aria-label="Отмена заявки" className={SECTION_CLASS}>
          <div className="space-y-2">
            <label htmlFor={`${idPrefix}-cancel-reason`} className="block text-slate-300">
              Причина отмены заявки (необязательно)
            </label>
            <input
              id={`${idPrefix}-cancel-reason`}
              type="text"
              maxLength={1000}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              placeholder="Например: решили продолжить без сопровождения"
              className={INPUT_CLASS}
            />
            <button
              type="button"
              disabled={cancelMutation.isPending}
              onClick={() => void handleCancelRequest()}
              className="rounded border border-rose-700/70 bg-rose-950/40 px-3 py-2 text-xs font-medium text-rose-100 hover:bg-rose-900/50 disabled:opacity-50"
            >
              {cancelMutation.isPending ? 'Отмена заявки...' : 'Отменить заявку'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

export function CustomerExpertSupportSection({
  token,
  sessionId,
  businessRequestId,
  projectTitle,
  companyName,
  industry,
  originStage,
  documents,
  onReturnToMainFlow,
  onContinueIndependently,
}: CustomerExpertSupportSectionProps) {
  const requestsQuery = useProjectExpertRequests(token, sessionId);

  if (requestsQuery.isLoading) {
    return (
      <section
        aria-label="Экспертное сопровождение проекта"
        className="rounded-md border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400"
      >
        Загрузка данных экспертного сопровождения...
      </section>
    );
  }

  if (requestsQuery.isError) {
    return (
      <section
        aria-label="Экспертное сопровождение проекта"
        className="space-y-2 rounded-md border border-slate-700 bg-slate-950/60 p-4 text-xs text-slate-200"
      >
        <p role="alert">
          {requestsQuery.error instanceof Error
            ? requestsQuery.error.message
            : 'Не удалось загрузить раздел экспертного сопровождения'}
        </p>
        {onContinueIndependently && (
          <button type="button" onClick={onContinueIndependently} className={BUTTON_SECONDARY}>
            Вернуться к проекту
          </button>
        )}
      </section>
    );
  }

  const data = requestsQuery.data;
  if (!data) {
    return null;
  }

  const { activeRequest, history, prefillSuggestion } = data;
  const hasSubmittedActiveRequest = Boolean(activeRequest && activeRequest.status !== 'DRAFT');

  return (
    <section
      aria-label="Экспертное сопровождение проекта"
      className="space-y-4 rounded-md border border-slate-700 bg-slate-950/50 p-4 text-slate-200"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div>
          <h4 className="text-sm font-semibold text-slate-100">
            Экспертное сопровождение (FLOW 07)
          </h4>
          <p className="text-xs text-slate-400">
            Независимая проверка проблемы, решения, экономики и ТЗ профильным экспертом Ассоциации.
          </p>
        </div>
        {onContinueIndependently && (
          <button type="button" onClick={onContinueIndependently} className={BUTTON_SECONDARY}>
            Вернуться к основному этапу
          </button>
        )}
      </header>

      {hasSubmittedActiveRequest && activeRequest ? (
        <ActiveExpertRequestCard
          token={token}
          sessionId={sessionId}
          businessRequestId={businessRequestId}
          request={activeRequest}
          documents={documents}
          onReturnToMainFlow={onReturnToMainFlow}
          onContinueIndependently={onContinueIndependently}
        />
      ) : (
        <CustomerExpertRequestForm
          key={sessionId}
          token={token}
          sessionId={sessionId}
          businessRequestId={businessRequestId}
          projectTitle={projectTitle}
          companyName={companyName}
          industry={industry}
          originStage={originStage}
          prefillSuggestion={prefillSuggestion}
          documents={documents}
          draftRequest={activeRequest?.status === 'DRAFT' ? activeRequest : null}
          onContinueIndependently={onContinueIndependently}
          onCancel={onContinueIndependently}
        />
      )}

      {history.length > 0 && (
        <details className="rounded border border-slate-800 bg-slate-900/40 p-3 text-xs">
          <summary className="cursor-pointer font-medium text-slate-300 hover:text-slate-100">
            История завершённых и отменённых заявок ({history.length})
          </summary>
          <ul className="mt-3 space-y-3">
            {history.map((item) => (
              <li
                key={item.id}
                className="space-y-2 rounded border border-slate-800 bg-slate-950/60 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-slate-100">{item.requestNumber}</strong>
                  <div className="flex flex-wrap gap-1.5">
                    <span className={BADGE_CLASS}>{EXPERT_REQUEST_STATUS_LABELS[item.status]}</span>
                    <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300">
                      {EXPERT_CUSTOMER_DECISION_LABELS[item.customerDecision]}
                    </span>
                  </div>
                </div>
                <p className="text-slate-300">{item.reason}</p>
                {item.latestConclusion && (
                  <ExpertConclusionView
                    token={token}
                    sessionId={sessionId}
                    request={item}
                    onReturnToMainFlow={onReturnToMainFlow}
                  />
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
