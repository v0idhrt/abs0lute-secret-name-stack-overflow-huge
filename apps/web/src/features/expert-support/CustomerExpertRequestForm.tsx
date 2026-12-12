import {
  ALL_EXPERT_SHARED_MATERIAL_KEYS,
  type BusinessDocument,
  EXPERT_INSPECTION_SUBJECT_LABELS,
  EXPERT_REQUEST_ORIGIN_STAGE_LABELS,
  EXPERT_REVIEW_TRIGGER_LABELS,
  EXPERT_SHARED_MATERIAL_LABELS,
  type ExpertInspectionSubject,
  ExpertInspectionSubjectSchema,
  type ExpertMaterialRef,
  type ExpertRequest,
  type ExpertRequestOriginStage,
  type ExpertSharedMaterialKey,
  type ListProjectExpertRequestsResponse,
  SUPPORTED_DOCUMENT_ACCEPT,
} from '@app/shared';
import { type ChangeEvent, type FormEvent, useId, useRef, useState } from 'react';
import {
  formatFileSize,
  useUploadBusinessDocument,
  validateBusinessDocumentFile,
} from '@/features/customer-onboarding';
import { useSubmitExpertRequest } from './use-expert-support';

const INPUT_CLASS =
  'mt-1 block w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';
const LABEL_CLASS = 'block text-xs font-medium text-slate-300';
const BUTTON_PRIMARY =
  'rounded border border-slate-500 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50';
const BUTTON_SECONDARY =
  'rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50';

export interface CustomerExpertRequestFormProps {
  token: string;
  sessionId: string;
  businessRequestId: string;
  projectTitle: string;
  companyName: string;
  industry: string;
  originStage: ExpertRequestOriginStage;
  prefillSuggestion: ListProjectExpertRequestsResponse['prefillSuggestion'];
  documents: BusinessDocument[];
  draftRequest?: ExpertRequest | null;
  onSubmitted?: (request: ExpertRequest, reusedExistingActiveRequest: boolean) => void;
  onDraftSaved?: (request: ExpertRequest) => void;
  onContinueIndependently?: () => void;
  onCancel?: () => void;
}

function documentToMaterialRef(doc: BusinessDocument): ExpertMaterialRef {
  return {
    id: doc.id,
    label: doc.originalName,
    documentId: doc.id,
    fileName: doc.originalName,
    url: null,
  };
}

function useExpertRequestForm(props: CustomerExpertRequestFormProps) {
  const {
    token,
    sessionId,
    businessRequestId,
    originStage,
    prefillSuggestion,
    documents,
    draftRequest,
    onSubmitted,
    onDraftSaved,
  } = props;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submitMutation = useSubmitExpertRequest(token, sessionId);
  const uploadDocumentMutation = useUploadBusinessDocument(token);

  const initialSubjects: ExpertInspectionSubject[] = draftRequest?.inspectionSubjects.length
    ? draftRequest.inspectionSubjects
    : prefillSuggestion.suggestedSubjects.length > 0
      ? prefillSuggestion.suggestedSubjects
      : ['problem_and_causes'];

  const [inspectionSubjects, setInspectionSubjects] =
    useState<ExpertInspectionSubject[]>(initialSubjects);
  const [reason, setReason] = useState(draftRequest?.reason ?? prefillSuggestion.suggestedReason);
  const [additionalQuestion, setAdditionalQuestion] = useState(
    draftRequest?.additionalQuestion ?? '',
  );
  const [sharedMaterialsChecklist, setSharedMaterialsChecklist] = useState<
    ExpertSharedMaterialKey[]
  >(
    draftRequest?.sharedMaterialsChecklist.length
      ? draftRequest.sharedMaterialsChecklist
      : [...ALL_EXPERT_SHARED_MATERIAL_KEYS],
  );
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(() =>
    (draftRequest?.additionalMaterials ?? [])
      .map((item) => item.documentId)
      .filter((id): id is string => Boolean(id)),
  );
  const [customMaterials, setCustomMaterials] = useState<ExpertMaterialRef[]>(() =>
    (draftRequest?.additionalMaterials ?? []).filter((item) => !item.documentId),
  );
  const [uploadedMaterials, setUploadedMaterials] = useState<ExpertMaterialRef[]>([]);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [dataTransferConsent, setDataTransferConsent] = useState(
    draftRequest?.dataTransferConsent ?? false,
  );
  const [acceptServiceTerms, setAcceptServiceTerms] = useState(
    draftRequest?.serviceTerms.termsAccepted ?? false,
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const toggleSubject = (subject: ExpertInspectionSubject) => {
    setInspectionSubjects((prev) =>
      prev.includes(subject) ? prev.filter((item) => item !== subject) : [...prev, subject],
    );
  };

  const toggleSharedMaterial = (key: ExpertSharedMaterialKey) => {
    setSharedMaterialsChecklist((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const toggleExistingDocument = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((item) => item !== docId) : [...prev, docId],
    );
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    setLocalError(null);
    setStatusNotice(null);

    const validationError = validateBusinessDocumentFile(file);
    if (validationError) {
      setLocalError(validationError);
      event.target.value = '';
      return;
    }

    try {
      const uploaded = await uploadDocumentMutation.mutateAsync({
        file,
        kind: 'process_doc',
        businessRequestId,
      });
      const ref = documentToMaterialRef(uploaded);
      setUploadedMaterials((prev) => [ref, ...prev.filter((item) => item.id !== ref.id)]);
      setSelectedDocIds((prev) => (prev.includes(uploaded.id) ? prev : [uploaded.id, ...prev]));
      setStatusNotice(`Файл «${uploaded.originalName}» загружен в S3 и прикреплён к заявке.`);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Не удалось загрузить файл в S3');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleAddLinkMaterial = () => {
    setLocalError(null);
    const trimmedLabel = linkLabel.trim();
    const trimmedUrl = linkUrl.trim();
    if (!trimmedLabel) {
      setLocalError('Укажите название или описание дополнительного материала');
      return;
    }
    const newMaterial: ExpertMaterialRef = {
      id: `link-${crypto.randomUUID()}`,
      label: trimmedLabel,
      documentId: null,
      fileName: null,
      url: trimmedUrl.length > 0 ? trimmedUrl : null,
    };
    setCustomMaterials((prev) => [...prev, newMaterial]);
    setLinkLabel('');
    setLinkUrl('');
  };

  const removeCustomMaterial = (id: string) => {
    setCustomMaterials((prev) => prev.filter((item) => item.id !== id));
  };

  const collectAdditionalMaterials = (): ExpertMaterialRef[] => {
    const byId = new Map<string, ExpertMaterialRef>();
    for (const doc of documents) {
      if (selectedDocIds.includes(doc.id)) {
        byId.set(doc.id, documentToMaterialRef(doc));
      }
    }
    for (const uploaded of uploadedMaterials) {
      if (selectedDocIds.includes(uploaded.id)) {
        byId.set(uploaded.id, uploaded);
      }
    }
    for (const material of customMaterials) {
      byId.set(material.id, material);
    }
    return Array.from(byId.values());
  };

  const submitWithMode = async (submitImmediately: boolean) => {
    setLocalError(null);
    setStatusNotice(null);

    if (inspectionSubjects.length === 0) {
      setLocalError('Выберите хотя бы один предмет проверки');
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      setLocalError('Опишите причину обращения (минимум 5 символов)');
      return;
    }
    if (sharedMaterialsChecklist.length === 0) {
      setLocalError('Выберите хотя бы один раздел передаваемых материалов проекта');
      return;
    }
    if (submitImmediately && !dataTransferConsent) {
      setLocalError('Подтвердите согласие на передачу выбранных материалов эксперту Ассоциации');
      return;
    }
    if (submitImmediately && !acceptServiceTerms) {
      setLocalError('Подтвердите ознакомление со стоимостью и условиями услуги (FLOW 09)');
      return;
    }

    try {
      const result = await submitMutation.mutateAsync({
        sessionId,
        originStage,
        aiTriggerReason: prefillSuggestion.aiTriggerReason,
        inspectionSubjects,
        reason: trimmedReason,
        additionalQuestion: additionalQuestion.trim() ? additionalQuestion.trim() : null,
        additionalMaterials: collectAdditionalMaterials(),
        sharedMaterialsChecklist,
        dataTransferConsent,
        acceptServiceTerms,
        submitImmediately,
      });

      if (submitImmediately) {
        onSubmitted?.(result.request, result.reusedExistingActiveRequest);
      } else {
        setStatusNotice(`Черновик заявки ${result.request.requestNumber} сохранён.`);
        onDraftSaved?.(result.request);
      }
    } catch (error) {
      setLocalError(
        error instanceof Error ? error.message : 'Не удалось сохранить заявку на сопровождение',
      );
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitWithMode(true);
  };

  const busy = submitMutation.isPending || uploadDocumentMutation.isPending;

  return {
    fileInputRef,
    inspectionSubjects,
    reason,
    setReason,
    additionalQuestion,
    setAdditionalQuestion,
    sharedMaterialsChecklist,
    selectedDocIds,
    customMaterials,
    uploadedMaterials,
    linkLabel,
    setLinkLabel,
    linkUrl,
    setLinkUrl,
    dataTransferConsent,
    setDataTransferConsent,
    acceptServiceTerms,
    setAcceptServiceTerms,
    localError,
    statusNotice,
    busy,
    isUploading: uploadDocumentMutation.isPending,
    isSubmitting: submitMutation.isPending,
    toggleSubject,
    toggleSharedMaterial,
    toggleExistingDocument,
    handleFileUpload,
    handleAddLinkMaterial,
    removeCustomMaterial,
    handleSubmit,
    saveDraft: () => void submitWithMode(false),
  };
}

export function CustomerExpertRequestForm(props: CustomerExpertRequestFormProps) {
  const {
    projectTitle,
    companyName,
    industry,
    originStage,
    prefillSuggestion,
    documents,
    draftRequest,
    onContinueIndependently,
    onCancel,
  } = props;
  const idPrefix = useId();
  const form = useExpertRequestForm(props);
  const terms = prefillSuggestion.serviceTerms;

  return (
    <form
      onSubmit={form.handleSubmit}
      aria-label="Заявка на экспертное сопровождение"
      className="space-y-4 rounded-md border border-slate-700 bg-slate-950/70 p-4 text-sm text-slate-200"
    >
      <header className="space-y-2 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-100">
            Экран 07.01 — Заявка на экспертное сопровождение
          </h4>
          {draftRequest && (
            <span className="rounded border border-slate-600 bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-200">
              Черновик {draftRequest.requestNumber}
            </span>
          )}
        </div>
        <p className="text-xs text-slate-400">
          Данные компании и проекта подтянуты автоматически — повторно заполнять анкету не нужно.
        </p>

        {prefillSuggestion.recommendedBySystem && prefillSuggestion.aiTriggerReason && (
          <div
            role="status"
            className="rounded border border-slate-600 bg-slate-900 px-3 py-2 text-xs text-slate-100"
          >
            <strong>Рекомендация ИИ:</strong>{' '}
            {EXPERT_REVIEW_TRIGGER_LABELS[prefillSuggestion.aiTriggerReason]}
          </div>
        )}

        {prefillSuggestion.hasActiveConcludedDeal && (
          <div
            role="status"
            className="rounded border border-amber-700/70 bg-amber-950/30 px-3 py-2 text-xs text-amber-200"
          >
            По проекту уже заключена сделка — эксперт может дать независимое заключение, но
            изменения в зафиксированные условия сделки вносятся через согласование FLOW 02–04.
          </div>
        )}
      </header>

      {/* Read-only auto-filled project context */}
      <section
        aria-label="Данные проекта (автозаполнение)"
        className="rounded border border-slate-800 bg-slate-900/50 p-3 text-xs"
      >
        <h5 className="font-medium text-slate-300">Проект (заполнено автоматически)</h5>
        <dl className="mt-2 grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Проект</dt>
            <dd className="font-medium text-slate-100">{projectTitle}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Компания</dt>
            <dd className="font-medium text-slate-100">{companyName}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Отрасль</dt>
            <dd className="text-slate-100">{industry || 'Не указана'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Точка подключения</dt>
            <dd className="text-slate-100">{EXPERT_REQUEST_ORIGIN_STAGE_LABELS[originStage]}</dd>
          </div>
        </dl>
      </section>

      {form.localError && (
        <p
          role="alert"
          className="rounded border border-rose-700/70 bg-rose-950/40 px-3 py-2 text-xs text-rose-100"
        >
          {form.localError}
        </p>
      )}
      {form.statusNotice && (
        <p
          role="status"
          className="rounded border border-slate-600 bg-slate-900 px-3 py-2 text-xs text-slate-100"
        >
          {form.statusNotice}
        </p>
      )}

      <fieldset className="space-y-4" disabled={form.busy}>
        {/* Предмет проверки (Multiselect) */}
        <fieldset className="space-y-2">
          <legend className={LABEL_CLASS}>Предмет проверки (выберите один или несколько) *</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ExpertInspectionSubjectSchema.options.map((subject) => {
              const checkboxId = `${idPrefix}-subject-${subject}`;
              const checked = form.inspectionSubjects.includes(subject);
              return (
                <label
                  key={subject}
                  htmlFor={checkboxId}
                  className={`flex cursor-pointer items-start gap-2 rounded border px-2.5 py-2 text-xs ${
                    checked
                      ? 'border-slate-500 bg-slate-800 text-slate-100'
                      : 'border-slate-800 bg-slate-900/50 text-slate-300 hover:bg-slate-800/50'
                  }`}
                >
                  <input
                    id={checkboxId}
                    type="checkbox"
                    checked={checked}
                    onChange={() => form.toggleSubject(subject)}
                    className="mt-0.5 accent-slate-300"
                  />
                  <span>{EXPERT_INSPECTION_SUBJECT_LABELS[subject]}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* Причина обращения */}
        <div>
          <label htmlFor={`${idPrefix}-reason`} className={LABEL_CLASS}>
            Причина обращения *
          </label>
          <textarea
            id={`${idPrefix}-reason`}
            rows={3}
            maxLength={4000}
            value={form.reason}
            onChange={(event) => form.setReason(event.target.value)}
            placeholder="Опишите, что нужно проверить или в чём возникло сомнение"
            className={INPUT_CLASS}
          />
        </div>

        {/* Дополнительный вопрос */}
        <div>
          <label htmlFor={`${idPrefix}-additional-question`} className={LABEL_CLASS}>
            Дополнительный вопрос эксперту (необязательно)
          </label>
          <textarea
            id={`${idPrefix}-additional-question`}
            rows={2}
            maxLength={2000}
            value={form.additionalQuestion}
            onChange={(event) => form.setAdditionalQuestion(event.target.value)}
            placeholder="Конкретный вопрос к профильному эксперту"
            className={INPUT_CLASS}
          />
        </div>

        {/* Дополнительные материалы (S3 + upload + links) */}
        <fieldset className="space-y-3 rounded border border-slate-800 bg-slate-900/40 p-3">
          <legend className={LABEL_CLASS}>Дополнительные материалы (S3-файлы и ссылки)</legend>

          {documents.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] text-slate-400">
                Уже загруженные документы проекта (S3-хранилище):
              </p>
              {documents.map((doc) => {
                const docId = `${idPrefix}-doc-${doc.id}`;
                const checked = form.selectedDocIds.includes(doc.id);
                return (
                  <label
                    key={doc.id}
                    htmlFor={docId}
                    className="flex cursor-pointer items-center gap-2 rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <input
                      id={docId}
                      type="checkbox"
                      checked={checked}
                      onChange={() => form.toggleExistingDocument(doc.id)}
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

          {form.uploadedMaterials.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] text-slate-400">Загруженные в этой форме файлы:</p>
              <ul className="space-y-1 text-xs">
                {form.uploadedMaterials.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5"
                  >
                    <span>{item.label}</span>
                    <button
                      type="button"
                      className="text-[11px] text-slate-400 underline hover:text-slate-200"
                      onClick={() => form.toggleExistingDocument(item.id)}
                    >
                      {form.selectedDocIds.includes(item.id) ? 'Открепить' : 'Прикрепить'}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <label htmlFor={`${idPrefix}-upload-file`} className={LABEL_CLASS}>
              Загрузить новый файл в S3 (.txt, .md, .csv, .json, .pdf, .docx, до 10 МБ)
            </label>
            <input
              ref={form.fileInputRef}
              id={`${idPrefix}-upload-file`}
              type="file"
              accept={SUPPORTED_DOCUMENT_ACCEPT}
              onChange={(event) => void form.handleFileUpload(event)}
              className="mt-1 block w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 file:mr-3 file:rounded file:border file:border-slate-600 file:bg-slate-800 file:px-2.5 file:py-1 file:text-xs file:text-slate-100"
            />
            {form.isUploading && (
              <p className="mt-1 text-xs text-slate-400">Загрузка файла в S3...</p>
            )}
          </div>

          <div className="space-y-2 border-t border-slate-800 pt-2">
            <p className="text-[11px] text-slate-400">Добавить ссылку или описание материала:</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs text-slate-300">
                Название / описание
                <input
                  type="text"
                  maxLength={240}
                  value={form.linkLabel}
                  onChange={(event) => form.setLinkLabel(event.target.value)}
                  placeholder="Например: Схема архитектуры в Miro"
                  className={INPUT_CLASS}
                />
              </label>
              <label className="text-xs text-slate-300">
                Ссылка (необязательно)
                <input
                  type="text"
                  maxLength={500}
                  value={form.linkUrl}
                  onChange={(event) => form.setLinkUrl(event.target.value)}
                  placeholder="https://..."
                  className={INPUT_CLASS}
                />
              </label>
            </div>
            <button type="button" onClick={form.handleAddLinkMaterial} className={BUTTON_SECONDARY}>
              Добавить материал
            </button>

            {form.customMaterials.length > 0 && (
              <ul className="space-y-1 text-xs">
                {form.customMaterials.map((material) => (
                  <li
                    key={material.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5"
                  >
                    <span>
                      {material.label}
                      {material.url ? ` — ${material.url}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => form.removeCustomMaterial(material.id)}
                      className="text-[11px] text-slate-400 underline hover:text-slate-200"
                    >
                      Удалить
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </fieldset>

        {/* Передаваемые материалы проекта (Checklist) */}
        <fieldset className="space-y-2">
          <legend className={LABEL_CLASS}>
            Передаваемые материалы проекта (эксперт получит доступ только к отмеченным) *
          </legend>
          <div className="space-y-1.5">
            {ALL_EXPERT_SHARED_MATERIAL_KEYS.map((key) => {
              const itemId = `${idPrefix}-shared-${key}`;
              const checked = form.sharedMaterialsChecklist.includes(key);
              return (
                <label
                  key={key}
                  htmlFor={itemId}
                  className="flex cursor-pointer items-center gap-2 rounded border border-slate-800 bg-slate-900/50 px-2.5 py-1.5 text-xs text-slate-200"
                >
                  <input
                    id={itemId}
                    type="checkbox"
                    checked={checked}
                    onChange={() => form.toggleSharedMaterial(key)}
                    className="accent-slate-300"
                  />
                  <span>{EXPERT_SHARED_MATERIAL_LABELS[key]}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* Стоимость и условия услуги (FLOW 09) */}
        <section
          aria-label="Стоимость и условия услуги (FLOW 09)"
          className="space-y-2 rounded border border-slate-700 bg-slate-900/60 p-3 text-xs"
        >
          <h5 className="font-semibold text-slate-100">Стоимость и условия услуги (FLOW 09)</h5>
          <p className="text-slate-200">{terms.termsSummary}</p>
          <dl className="grid gap-2 sm:grid-cols-3">
            <div>
              <dt className="text-slate-400">Депозит</dt>
              <dd className="font-medium text-slate-100">
                {terms.priceRub.toLocaleString('ru-RU')} ₽
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Ориентировочный срок</dt>
              <dd className="font-medium text-slate-100">до {terms.slaHours} ч</dd>
            </div>
            <div>
              <dt className="text-slate-400">Уточнения заключения</dt>
              <dd className="font-medium text-slate-100">до {terms.maxRevisions}</dd>
            </div>
          </dl>

          <label
            htmlFor={`${idPrefix}-accept-terms`}
            className="flex cursor-pointer items-start gap-2 pt-1 text-xs text-slate-200"
          >
            <input
              id={`${idPrefix}-accept-terms`}
              type="checkbox"
              checked={form.acceptServiceTerms}
              onChange={(event) => form.setAcceptServiceTerms(event.target.checked)}
              className="mt-0.5 accent-slate-300"
            />
            <span>Подтверждаю стоимость и условия оказания услуги (FLOW 09)</span>
          </label>
        </section>

        {/* Согласие на передачу данных */}
        <label
          htmlFor={`${idPrefix}-consent`}
          className="flex cursor-pointer items-start gap-2 rounded border border-slate-700 bg-slate-900/50 p-3 text-xs text-slate-100"
        >
          <input
            id={`${idPrefix}-consent`}
            type="checkbox"
            checked={form.dataTransferConsent}
            onChange={(event) => form.setDataTransferConsent(event.target.checked)}
            className="mt-0.5 accent-slate-300"
          />
          <span>
            Даю согласие на передачу выбранных материалов проекта профильному эксперту Ассоциации
            для проведения независимой проверки *
          </span>
        </label>

        {/* Действия */}
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="submit" className={BUTTON_PRIMARY}>
            {form.isSubmitting ? 'Отправка заявки...' : 'Отправить заявку'}
          </button>
          <button type="button" onClick={form.saveDraft} className={BUTTON_SECONDARY}>
            Сохранить черновик
          </button>
          {onContinueIndependently && (
            <button type="button" onClick={onContinueIndependently} className={BUTTON_SECONDARY}>
              Продолжить самостоятельно
            </button>
          )}
          {(onCancel || onContinueIndependently) && (
            <button
              type="button"
              onClick={onCancel ?? onContinueIndependently}
              className={BUTTON_SECONDARY}
            >
              Отменить
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
