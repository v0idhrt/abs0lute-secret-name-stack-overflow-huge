import {
  type BusinessDocument,
  type BusinessDocumentKind,
  type BusinessProfile,
  type BusinessRequest,
  type BusinessSystem,
  CUSTOMER_TRACK_OPTIONS,
  type CustomerTrack,
  type CustomerUser,
  type EmployeeRange,
  type FieldSource,
  type FieldVerificationStatus,
  parseRussianInn,
  type RequestStatus,
  type RequestType,
  SUPPORTED_DOCUMENT_ACCEPT,
  type SystemCategory,
  type SystemUsageStatus,
  type TrackedStringField,
  type TrackedStringListField,
  type VerifiableListFieldName,
  type VerifiableScalarFieldName,
} from '@app/shared';
import { type ChangeEvent, type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { DiagnosticWorkspacePanel, useDiagnosticSessions } from '@/features/diagnostic';
import { CustomerCooperationHistorySection } from '@/features/fast-track';
import {
  clearPendingContractorInvite,
  getPendingContractorInvite,
  type PendingContractorInvite,
  StandaloneContractorCatalogue,
} from '@/features/project-matching';
import { Stage3BusinessContext, Stage4InitialAnalysis } from './CustomerAnalysisStages';
import {
  downloadBusinessDocument,
  formatFileSize,
  useCreateBusinessRequest,
  useCustomerPipeline,
  useDeleteBusinessDocument,
  useEnrichBusinessProfile,
  useUpdateAdaptiveContext,
  useUploadBusinessDocument,
  useVerifyBusinessProfile,
  validateBusinessDocumentFile,
} from './use-business-profile';

export interface CustomerBusinessWorkspaceProps {
  user: CustomerUser;
  token: string;
  onLogout: () => void;
}

const INPUT_CLASS =
  'mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';

const LABEL_CLASS = 'block text-xs font-medium text-slate-300';

const SOURCE_LABELS: Record<FieldSource, string> = {
  website: 'Источник: сайт',
  web_search: 'Источник: открытый веб-поиск',
  inn: 'Источник: ИНН',
  user_input: 'Источник: ввод пользователя',
  diagnostic: 'Источник: диагностика',
};

const STATUS_LABELS: Record<FieldVerificationStatus, string> = {
  unconfirmed: 'Не подтверждено',
  confirmed: 'Подтверждено',
  corrected: 'Исправлено',
};

const SCALAR_FIELDS: ReadonlyArray<{
  key: VerifiableScalarFieldName;
  label: string;
  multiline?: boolean;
}> = [
  { key: 'industry', label: 'Основная отрасль' },
  { key: 'businessDescription', label: 'Описание деятельности', multiline: true },
  { key: 'businessModel', label: 'Бизнес-модель' },
  { key: 'geography', label: 'География' },
];

const LIST_FIELDS: ReadonlyArray<{
  key: VerifiableListFieldName;
  label: string;
}> = [
  { key: 'activities', label: 'Направления деятельности' },
  { key: 'productsAndServices', label: 'Товары и услуги' },
  { key: 'clientCategories', label: 'Категории клиентов' },
];

const EMPLOYEE_RANGE_OPTIONS: ReadonlyArray<{ value: EmployeeRange; label: string }> = [
  { value: '1', label: '1 сотрудник (ИП / соло)' },
  { value: '2-10', label: '2–10 сотрудников' },
  { value: '11-50', label: '11–50 сотрудников' },
  { value: '51-200', label: '51–200 сотрудников' },
  { value: '201-500', label: '201–500 сотрудников' },
  { value: '501-1000', label: '501–1000 сотрудников' },
  { value: '1000+', label: '1000+ сотрудников' },
];

const SYSTEM_CATEGORY_OPTIONS: ReadonlyArray<{ value: SystemCategory; label: string }> = [
  { value: 'CRM', label: 'CRM' },
  { value: 'ERP', label: 'ERP' },
  { value: 'accounting', label: 'Бухгалтерия / 1С' },
  { value: 'ecommerce', label: 'E-commerce' },
  { value: 'cms', label: 'CMS / сайт' },
  { value: 'communication', label: 'Коммуникации' },
  { value: 'telephony', label: 'Телефония' },
  { value: 'helpdesk', label: 'Helpdesk / поддержка' },
  { value: 'edo', label: 'ЭДО' },
  { value: 'analytics', label: 'Аналитика' },
  { value: 'hrm', label: 'HRM / кадры' },
  { value: 'other', label: 'Другое' },
];

const SYSTEM_USAGE_OPTIONS: ReadonlyArray<{ value: SystemUsageStatus; label: string }> = [
  { value: 'active', label: 'Используется активно' },
  { value: 'partial', label: 'Используется частично' },
  { value: 'planned', label: 'Планируется внедрение' },
];

const REQUEST_TYPE_OPTIONS: ReadonlyArray<{ value: RequestType; label: string }> =
  CUSTOMER_TRACK_OPTIONS.map((option) => ({
    value: option.id,
    label: option.shortLabel,
  }));

const REQUEST_TYPE_LABELS: Record<RequestType, string> = {
  knows_problem: 'Знаю проблему',
  knows_solution: 'Знаю желаемое решение',
  seeks_growth: 'Ищу точки роста',
};

const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  draft: 'Черновик',
  diagnosing: 'На диагностике',
  solution_matched: 'Подобрано решение',
  in_pilot: 'В пилоте',
  completed: 'Завершено',
};

const DOCUMENT_KIND_OPTIONS: ReadonlyArray<{ value: BusinessDocumentKind; label: string }> = [
  { value: 'technical_spec', label: 'Техническое задание (ТЗ)' },
  { value: 'process_doc', label: 'Описание процесса / регламент' },
  { value: 'spreadsheet_or_data', label: 'Таблица / выгрузка данных' },
  { value: 'other', label: 'Другой материал' },
];

const DOCUMENT_KIND_LABELS: Record<BusinessDocumentKind, string> = {
  technical_spec: 'Техническое задание (ТЗ)',
  process_doc: 'Описание процесса / регламент',
  spreadsheet_or_data: 'Таблица / выгрузка данных',
  other: 'Другой материал',
};

function getExtractionBadgeLabel(doc: BusinessDocument): string {
  switch (doc.extractionStatus) {
    case 'extracted':
      return `Текст извлечён (${doc.extractedCharCount} симв.)`;
    case 'truncated':
      return `Текст обрезан (${doc.extractedCharCount} симв.)`;
    case 'binary_only':
      return 'Бинарный файл в S3';
  }
}

function getTrackTitle(track: CustomerTrack): string {
  return CUSTOMER_TRACK_OPTIONS.find((option) => option.id === track)?.title ?? track;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Ошибка запроса';
}

function parseCommaList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

interface TrackedScalarRowProps {
  fieldKey: VerifiableScalarFieldName;
  label: string;
  field: TrackedStringField;
  multiline?: boolean;
  isBusy: boolean;
  onConfirm: (fieldKey: VerifiableScalarFieldName) => Promise<void>;
  onCorrect: (fieldKey: VerifiableScalarFieldName, value: string | null) => Promise<void>;
}

function TrackedScalarRow({
  fieldKey,
  label,
  field,
  multiline = false,
  isBusy,
  onConfirm,
  onCorrect,
}: TrackedScalarRowProps) {
  const inputId = useId();
  const [isEditing, setIsEditing] = useState(false);
  const [draftValue, setDraftValue] = useState(field.value ?? '');

  const openEditor = () => {
    setDraftValue(field.value ?? '');
    setIsEditing(true);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = draftValue.trim();
    await onCorrect(fieldKey, trimmed.length > 0 ? trimmed : null);
    setIsEditing(false);
  };

  return (
    <li className="space-y-2 rounded-md border border-slate-800/90 bg-slate-950/50 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-400">{label}</p>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
              {SOURCE_LABELS[field.source]}
            </span>
            <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-200">
              {STATUS_LABELS[field.status]}
            </span>
          </div>
        </div>

        {!isEditing && (
          <div className="flex flex-wrap gap-1.5">
            {field.status === 'unconfirmed' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onConfirm(fieldKey)}
                className="rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Подтвердить
              </button>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={openEditor}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Изменить
            </button>
          </div>
        )}
      </div>

      {isEditing ? (
        <form onSubmit={handleSave} className="space-y-2 pt-1">
          <label htmlFor={inputId} className="sr-only">
            {label}
          </label>
          {multiline ? (
            <textarea
              id={inputId}
              rows={3}
              value={draftValue}
              onChange={(event) => setDraftValue(event.target.value)}
              className={INPUT_CLASS}
            />
          ) : (
            <input
              id={inputId}
              type="text"
              value={draftValue}
              onChange={(event) => setDraftValue(event.target.value)}
              className={INPUT_CLASS}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={isBusy}
              className="rounded-md border border-slate-600 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Сохранить
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setIsEditing(false)}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Отмена
            </button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-slate-100">{field.value?.trim() || 'Не определено'}</p>
      )}
    </li>
  );
}

interface TrackedListRowProps {
  fieldKey: VerifiableListFieldName;
  label: string;
  field: TrackedStringListField;
  isBusy: boolean;
  onConfirm: (fieldKey: VerifiableListFieldName) => Promise<void>;
  onCorrect: (fieldKey: VerifiableListFieldName, value: string[]) => Promise<void>;
}

function TrackedListRow({
  fieldKey,
  label,
  field,
  isBusy,
  onConfirm,
  onCorrect,
}: TrackedListRowProps) {
  const inputId = useId();
  const [isEditing, setIsEditing] = useState(false);
  const [draftValue, setDraftValue] = useState(field.value.join(', '));

  const openEditor = () => {
    setDraftValue(field.value.join(', '));
    setIsEditing(true);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await onCorrect(fieldKey, parseCommaList(draftValue));
    setIsEditing(false);
  };

  return (
    <li className="space-y-2 rounded-md border border-slate-800/90 bg-slate-950/50 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-400">{label}</p>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
              {SOURCE_LABELS[field.source]}
            </span>
            <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-200">
              {STATUS_LABELS[field.status]}
            </span>
          </div>
        </div>

        {!isEditing && (
          <div className="flex flex-wrap gap-1.5">
            {field.status === 'unconfirmed' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onConfirm(fieldKey)}
                className="rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Подтвердить
              </button>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={openEditor}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Изменить
            </button>
          </div>
        )}
      </div>

      {isEditing ? (
        <form onSubmit={handleSave} className="space-y-2 pt-1">
          <label htmlFor={inputId} className="block text-[11px] text-slate-400">
            Укажите значения через запятую
          </label>
          <input
            id={inputId}
            type="text"
            value={draftValue}
            onChange={(event) => setDraftValue(event.target.value)}
            className={INPUT_CLASS}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={isBusy}
              className="rounded-md border border-slate-600 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Сохранить
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setIsEditing(false)}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Отмена
            </button>
          </div>
        </form>
      ) : field.value.length > 0 ? (
        <p className="text-sm text-slate-100">{field.value.join(', ')}</p>
      ) : (
        <p className="text-sm text-slate-400">Не определено</p>
      )}
    </li>
  );
}

interface EmptyProfileSetupCardProps {
  user: CustomerUser;
  onLogout: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
  onComplete: (input: {
    customerTrack: CustomerTrack;
    companyName: string;
    inn?: string;
    website?: string;
    requestType?: RequestType;
  }) => Promise<void>;
}

function EmptyProfileSetupCard({
  user,
  onLogout,
  isSubmitting,
  errorMessage,
  onComplete,
}: EmptyProfileSetupCardProps) {
  const idPrefix = useId();
  const [customerTrack, setCustomerTrack] = useState<CustomerTrack>('knows_problem');
  const [inn, setInn] = useState('');
  const [website, setWebsite] = useState(user.customerProfile.companyWebsite ?? '');
  const [localError, setLocalError] = useState<string | null>(null);

  const trimmedInn = inn.trim();
  const parsedInn = trimmedInn.length > 0 ? parseRussianInn(trimmedInn) : null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLocalError(null);

    if (parsedInn && !parsedInn.valid) {
      setLocalError(parsedInn.error ?? 'Некорректный ИНН');
      return;
    }

    const trimmedWebsite = website.trim();
    await onComplete({
      customerTrack,
      requestType: customerTrack,
      companyName: user.customerProfile.companyName,
      ...(parsedInn?.valid ? { inn: parsedInn.normalized } : {}),
      ...(trimmedWebsite.length > 0 ? { website: trimmedWebsite } : {}),
    });
  };

  return (
    <section
      aria-label="Завершение настройки профиля бизнеса"
      className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <h2 className="text-base font-medium text-slate-100">
            Завершение настройки профиля бизнеса
          </h2>
          <p className="text-xs text-slate-400">
            {user.fullName} ({user.email}) · {user.customerProfile.companyName}
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          Выйти
        </button>
      </header>

      {(localError || errorMessage) && (
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        >
          {localError ?? errorMessage}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-slate-300">Сценарий обращения</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {CUSTOMER_TRACK_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={customerTrack === option.id}
                onClick={() => setCustomerTrack(option.id)}
                className={`rounded-md border p-3 text-left transition-colors ${
                  customerTrack === option.id
                    ? 'border-slate-400 bg-slate-800 text-slate-100'
                    : 'border-slate-800 bg-slate-950/40 text-slate-300 hover:bg-slate-800/60'
                }`}
              >
                <span className="block text-sm font-medium">{option.title}</span>
                <span className="mt-1 block text-xs text-slate-400">{option.description}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${idPrefix}-setup-inn`} className={LABEL_CLASS}>
              ИНН ИП или ООО (необязательно)
            </label>
            <input
              id={`${idPrefix}-setup-inn`}
              name="inn"
              type="text"
              inputMode="numeric"
              value={inn}
              onChange={(event) => setInn(event.target.value)}
              placeholder="10 цифр (ООО) или 12 цифр (ИП)"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-setup-website`} className={LABEL_CLASS}>
              Сайт компании (необязательно)
            </label>
            <input
              id={`${idPrefix}-setup-website`}
              name="website"
              type="text"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
              placeholder="https://example.ru"
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? 'Запуск автосбора...' : 'Создать профиль и запустить автосбор'}
        </button>
      </form>
    </section>
  );
}

interface WorkspaceProfileViewProps {
  user: CustomerUser;
  token: string;
  profile: BusinessProfile;
  memberPosition: string | null;
  systems: BusinessSystem[];
  documents: BusinessDocument[];
  requests: BusinessRequest[];
  pipeline: ReturnType<typeof useCustomerPipeline>['pipeline'];
  initialDocumentError?: string | null;
  fastTrackLaunchedSessionId?: string | null;
  onLogout: () => void;
}

function WorkspaceProfileView({
  user,
  token,
  profile,
  memberPosition,
  systems,
  documents,
  requests,
  pipeline,
  initialDocumentError = null,
  fastTrackLaunchedSessionId = null,
  onLogout,
}: WorkspaceProfileViewProps) {
  const idPrefix = useId();
  const docFileInputRef = useRef<HTMLInputElement | null>(null);
  const diagnosticSectionRef = useRef<HTMLDivElement | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [documentError, setDocumentError] = useState<string | null>(initialDocumentError);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const [selectedDiagnosticRequest, setSelectedDiagnosticRequest] =
    useState<BusinessRequest | null>(null);

  const enrichMutation = useEnrichBusinessProfile(token);
  const verifyMutation = useVerifyBusinessProfile(token);
  const adaptiveContextMutation = useUpdateAdaptiveContext(token);
  const createRequestMutation = useCreateBusinessRequest(token);
  const uploadDocumentMutation = useUploadBusinessDocument(token);
  const deleteDocumentMutation = useDeleteBusinessDocument(token);

  // Re-enrich form state
  const [enrichInn, setEnrichInn] = useState(profile.inn ?? '');
  const [enrichWebsite, setEnrichWebsite] = useState(profile.website ?? '');
  const [enrichHint, setEnrichHint] = useState('');

  // Adaptive context form state
  const [employeeRange, setEmployeeRange] = useState<EmployeeRange | ''>(
    profile.employeeRange ?? '',
  );
  const [representativePosition, setRepresentativePosition] = useState(memberPosition ?? '');
  const [systemName, setSystemName] = useState('');
  const [systemCategory, setSystemCategory] = useState<SystemCategory>('CRM');
  const [systemUsageStatus, setSystemUsageStatus] = useState<SystemUsageStatus>('active');

  // Business request form state
  const [requestType, setRequestType] = useState<RequestType>(profile.customerTrack);
  const [rawQuery, setRawQuery] = useState('');

  // Business documents form state
  const [selectedDocFile, setSelectedDocFile] = useState<File | null>(null);
  const [docKind, setDocKind] = useState<BusinessDocumentKind>('technical_spec');
  const [docRequestId, setDocRequestId] = useState<string>('');

  useEffect(() => {
    setEnrichInn(profile.inn ?? '');
    setEnrichWebsite(profile.website ?? '');
  }, [profile.inn, profile.website]);

  useEffect(() => {
    setEmployeeRange(profile.employeeRange ?? '');
  }, [profile.employeeRange]);

  useEffect(() => {
    setRepresentativePosition(memberPosition ?? '');
  }, [memberPosition]);

  useEffect(() => {
    setRequestType(profile.customerTrack);
  }, [profile.customerTrack]);

  useEffect(() => {
    if (initialDocumentError) {
      setDocumentError(initialDocumentError);
    }
  }, [initialDocumentError]);

  const handleConfirmScalar = async (field: VerifiableScalarFieldName) => {
    setActionError(null);
    try {
      await verifyMutation.mutateAsync({
        scalarUpdates: [{ field, action: 'confirm' }],
      });
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const handleCorrectScalar = async (field: VerifiableScalarFieldName, value: string | null) => {
    setActionError(null);
    try {
      await verifyMutation.mutateAsync({
        scalarUpdates: [{ field, action: 'correct', value }],
      });
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const handleConfirmList = async (field: VerifiableListFieldName) => {
    setActionError(null);
    try {
      await verifyMutation.mutateAsync({
        listUpdates: [{ field, action: 'confirm' }],
      });
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const handleCorrectList = async (field: VerifiableListFieldName, value: string[]) => {
    setActionError(null);
    try {
      await verifyMutation.mutateAsync({
        listUpdates: [{ field, action: 'correct', value }],
      });
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const handleEnrichSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActionError(null);

    const trimmedInn = enrichInn.trim();
    const parsedInn = trimmedInn.length > 0 ? parseRussianInn(trimmedInn) : null;
    if (parsedInn && !parsedInn.valid) {
      setActionError(parsedInn.error ?? 'Некорректный ИНН');
      return;
    }

    const trimmedWebsite = enrichWebsite.trim();
    const trimmedHint = enrichHint.trim();

    try {
      await enrichMutation.mutateAsync({
        ...(parsedInn?.valid ? { inn: parsedInn.normalized } : {}),
        ...(trimmedWebsite.length > 0 ? { website: trimmedWebsite } : {}),
        ...(trimmedHint.length > 0 ? { descriptionHint: trimmedHint } : {}),
      });
      setEnrichHint('');
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const handleSaveScaleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActionError(null);

    try {
      await adaptiveContextMutation.mutateAsync({
        employeeRange: employeeRange === '' ? null : employeeRange,
        representativePosition: representativePosition.trim() || null,
      });
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const handleAddSystemSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActionError(null);

    const trimmedName = systemName.trim();
    if (!trimmedName) {
      setActionError('Укажите название используемого ПО или системы');
      return;
    }

    const existingMapped = systems.map((item) => ({
      name: item.name,
      category: item.category,
      usageStatus: item.usageStatus,
      ...(item.purpose ? { purpose: item.purpose } : {}),
    }));

    try {
      await adaptiveContextMutation.mutateAsync({
        systems: [
          ...existingMapped,
          {
            name: trimmedName,
            category: systemCategory,
            usageStatus: systemUsageStatus,
          },
        ],
      });
      setSystemName('');
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const handleCreateRequestSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActionError(null);

    const trimmedQuery = rawQuery.trim();
    if (trimmedQuery.length < 3) {
      setActionError('Опишите обращение (минимум 3 символа)');
      return;
    }

    try {
      await createRequestMutation.mutateAsync({
        requestType,
        rawQuery: trimmedQuery,
      });
      setRawQuery('');
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  const handleDocumentFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedDocFile(null);
      setDocumentError(null);
      return;
    }

    const validationError = validateBusinessDocumentFile(file);
    if (validationError) {
      setDocumentError(validationError);
      setSelectedDocFile(null);
      event.target.value = '';
      return;
    }

    setDocumentError(null);
    setSelectedDocFile(file);
  };

  const handleUploadDocumentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDocumentError(null);

    if (!selectedDocFile) {
      setDocumentError('Выберите файл для загрузки в S3');
      return;
    }

    const validationError = validateBusinessDocumentFile(selectedDocFile);
    if (validationError) {
      setDocumentError(validationError);
      return;
    }

    try {
      await uploadDocumentMutation.mutateAsync({
        file: selectedDocFile,
        kind: docKind,
        ...(docRequestId ? { businessRequestId: docRequestId } : {}),
      });
      setSelectedDocFile(null);
      setDocRequestId('');
      if (docFileInputRef.current) {
        docFileInputRef.current.value = '';
      }
    } catch (error) {
      setDocumentError(toErrorMessage(error));
    }
  };

  const handleDownloadDocument = async (doc: BusinessDocument) => {
    setDocumentError(null);
    setDownloadingDocId(doc.id);
    try {
      await downloadBusinessDocument(token, doc.id, doc.originalName);
    } catch (error) {
      setDocumentError(toErrorMessage(error));
    } finally {
      setDownloadingDocId(null);
    }
  };

  const handleDeleteDocument = async (documentId: string) => {
    setDocumentError(null);
    try {
      await deleteDocumentMutation.mutateAsync(documentId);
    } catch (error) {
      setDocumentError(toErrorMessage(error));
    }
  };

  const handleOpenDiagnosticForRequest = (request: BusinessRequest) => {
    setSelectedDiagnosticRequest({ ...request });
    if (typeof diagnosticSectionRef.current?.scrollIntoView === 'function') {
      diagnosticSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const { isFocusedPipelineMode, togglePipelineMode } = pipeline;
  const pipelineControls = (
    <div className="flex flex-wrap items-center gap-2">
      <strong>
        {isFocusedPipelineMode
          ? 'Фокус на диагностике и ТЗ'
          : 'Полный профиль компании и документы (S3)'}
      </strong>
      <button
        type="button"
        onClick={togglePipelineMode}
        className="rounded border border-slate-600 px-3 py-1.5 hover:bg-slate-800"
      >
        {isFocusedPipelineMode
          ? 'Открыть полный профиль компании и документы (S3)'
          : 'Сфокусироваться только на воронке диагностики'}
      </button>
      {isFocusedPipelineMode && (
        <button type="button" onClick={onLogout} className="ml-auto underline">
          Выйти
        </button>
      )}
    </div>
  );
  const diagnosticPipeline = (
    <div className="space-y-3">
      <header className="space-y-3 text-xs text-slate-300">
        <ol aria-label="Этапы обращения" className="flex flex-wrap gap-2">
          <li>1. Запрос</li>
          <li>2. Телефон и код</li>
          <li>3. Контекст бизнеса</li>
          <li>4. Анализ</li>
          <li className="font-medium text-slate-100">5. Диагностика</li>
          <li>6. Подтверждение</li>
          <li>7. ТЗ</li>
          <li>8–9. Подрядчики</li>
        </ol>
        {!isFocusedPipelineMode && pipelineControls}
      </header>
      {isFocusedPipelineMode && (
        <section
          aria-label="Параллельно собранный контекст компании (Deep-Search)"
          className="space-y-2 rounded border border-slate-700 p-3 text-xs text-slate-300"
        >
          <h2 className="font-medium text-slate-100">
            Параллельно собранный контекст компании (Deep-Search)
          </h2>
          <div className="flex flex-wrap items-center gap-3 wrap-anywhere">
            <strong>{profile.companyName}</strong>
            <span>{profile.industry.value}</span>
            <span>{profile.geography.value}</span>
            <span>{profile.website}</span>
            {documents.map((doc) => (
              <span key={doc.id} className="rounded border border-slate-600 px-2 py-1">
                {doc.originalName}
              </span>
            ))}
          </div>
          {pipelineControls}
          {documentError && <p role="alert">{documentError}</p>}
        </section>
      )}
      <div ref={diagnosticSectionRef}>
        <DiagnosticWorkspacePanel
          token={token}
          initialActiveSessionId={fastTrackLaunchedSessionId ?? pipeline.initialActiveSessionId}
          profile={profile}
          systems={systems}
          requests={requests}
          documents={documents}
          selectedRequest={selectedDiagnosticRequest}
          onClearSelectedRequest={() => setSelectedDiagnosticRequest(null)}
        />
      </div>
    </div>
  );

  if (isFocusedPipelineMode) {
    return <div className="space-y-5">{diagnosticPipeline}</div>;
  }

  return (
    <div className="space-y-5">
      {diagnosticPipeline}
      {actionError && (
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        >
          {actionError}
        </p>
      )}

      {/* Block 1: Header & Profile Overview */}
      <section
        aria-label="Обзор профиля бизнеса"
        className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
      >
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-medium text-slate-100">{profile.companyName}</h2>
              <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200">
                {getTrackTitle(profile.customerTrack)}
              </span>
              {user.isDemo && (
                <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-300">
                  ДЕМО-ПРОФИЛЬ
                </span>
              )}
            </div>
            <p className="text-sm text-slate-200">
              {user.fullName}{' '}
              <span className="font-mono text-xs text-slate-400">({user.email})</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
          >
            Выйти
          </button>
        </header>

        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">ИНН</dt>
            <dd className="mt-1 font-mono text-slate-100">{profile.inn || 'Не указан'}</dd>
          </div>
          <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="text-xs text-slate-400">Сайт</dt>
            <dd className="mt-1 font-mono text-slate-100">{profile.website || 'Не указан'}</dd>
          </div>
        </dl>
      </section>

      {/* Block 2: Verification & Deep-Search */}
      <section
        aria-label="Сведения о компании и верификация"
        className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
      >
        <header className="space-y-1 border-b border-slate-800 pb-3">
          <h3 className="text-base font-medium text-slate-100">
            Сведения о компании (Agentic Deep-Search и подтверждение)
          </h3>
          {profile.lastDeepSearch && (
            <div className="space-y-1 text-xs text-slate-400">
              <p>
                Автосбор ({profile.lastDeepSearch.llmProvider}): страниц сайта —{' '}
                {profile.lastDeepSearch.websitePagesRead}, веб-сниппетов —{' '}
                {profile.lastDeepSearch.searchSnippetsRead}.
              </p>
              {profile.lastDeepSearch.notes.length > 0 && (
                <p>{profile.lastDeepSearch.notes.join(' · ')}</p>
              )}
            </div>
          )}
        </header>

        <details className="rounded-md border border-slate-800 bg-slate-950/40 p-3">
          <summary className="cursor-pointer text-xs font-medium text-slate-300 hover:text-slate-100">
            Обновить ИНН / сайт и перезапустить автосбор (Deep-Search)
          </summary>

          <form onSubmit={handleEnrichSubmit} className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${idPrefix}-enrich-inn`} className={LABEL_CLASS}>
                  ИНН
                </label>
                <input
                  id={`${idPrefix}-enrich-inn`}
                  name="inn"
                  type="text"
                  inputMode="numeric"
                  value={enrichInn}
                  onChange={(event) => setEnrichInn(event.target.value)}
                  placeholder="10 цифр (ООО) или 12 цифр (ИП)"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-enrich-website`} className={LABEL_CLASS}>
                  Сайт компании
                </label>
                <input
                  id={`${idPrefix}-enrich-website`}
                  name="website"
                  type="text"
                  value={enrichWebsite}
                  onChange={(event) => setEnrichWebsite(event.target.value)}
                  placeholder="https://example.ru"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-enrich-hint`} className={LABEL_CLASS}>
                Уточнение для автосбора (необязательно)
              </label>
              <input
                id={`${idPrefix}-enrich-hint`}
                name="descriptionHint"
                type="text"
                value={enrichHint}
                onChange={(event) => setEnrichHint(event.target.value)}
                placeholder="Например: B2B-логистика и фулфилмент"
                className={INPUT_CLASS}
              />
            </div>

            <button
              type="submit"
              disabled={enrichMutation.isPending}
              className="rounded-md border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {enrichMutation.isPending ? 'Выполняется автосбор...' : 'Перезапустить автосбор'}
            </button>
          </form>
        </details>

        <ul className="space-y-3">
          {SCALAR_FIELDS.map(({ key, label, multiline }) => (
            <TrackedScalarRow
              key={key}
              fieldKey={key}
              label={label}
              field={profile[key]}
              multiline={multiline}
              isBusy={verifyMutation.isPending}
              onConfirm={handleConfirmScalar}
              onCorrect={handleCorrectScalar}
            />
          ))}
          {LIST_FIELDS.map(({ key, label }) => (
            <TrackedListRow
              key={key}
              fieldKey={key}
              label={label}
              field={profile[key]}
              isBusy={verifyMutation.isPending}
              onConfirm={handleConfirmList}
              onCorrect={handleCorrectList}
            />
          ))}
        </ul>
      </section>

      {/* Block 3: Adaptive Context & Business Requests */}
      <section
        aria-label="Адаптивный контекст и история обращений"
        className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
      >
        <details className="rounded-md border border-slate-800 bg-slate-950/40 p-3">
          <summary className="cursor-pointer text-xs font-medium text-slate-300 hover:text-slate-100">
            Масштаб компании и используемое ПО (уточняется по мере необходимости)
          </summary>

          <div className="mt-3 space-y-4">
            <form onSubmit={handleSaveScaleSubmit} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor={`${idPrefix}-employee-range`} className={LABEL_CLASS}>
                    Масштаб (численность сотрудников)
                  </label>
                  <select
                    id={`${idPrefix}-employee-range`}
                    name="employeeRange"
                    value={employeeRange}
                    onChange={(event) => setEmployeeRange(event.target.value as EmployeeRange | '')}
                    className={INPUT_CLASS}
                  >
                    <option value="">Не указано</option>
                    {EMPLOYEE_RANGE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor={`${idPrefix}-rep-position`} className={LABEL_CLASS}>
                    Должность представителя
                  </label>
                  <input
                    id={`${idPrefix}-rep-position`}
                    name="representativePosition"
                    type="text"
                    value={representativePosition}
                    onChange={(event) => setRepresentativePosition(event.target.value)}
                    placeholder="Например: Операционный директор"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={adaptiveContextMutation.isPending}
                className="rounded-md border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Сохранить масштаб и должность
              </button>
            </form>

            <div className="space-y-2 border-t border-slate-800 pt-3">
              <p className="text-xs font-medium text-slate-300">Используемое ПО и ИТ-системы</p>
              {systems.length > 0 ? (
                <ul className="space-y-1.5 text-xs">
                  {systems.map((sys) => (
                    <li
                      key={sys.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5"
                    >
                      <span className="font-medium text-slate-100">{sys.name}</span>
                      <span className="text-slate-400">
                        {sys.category} ·{' '}
                        {SYSTEM_USAGE_OPTIONS.find((item) => item.value === sys.usageStatus)
                          ?.label ?? sys.usageStatus}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400">Системы пока не добавлены.</p>
              )}

              <form onSubmit={handleAddSystemSubmit} className="grid gap-2 pt-1 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label htmlFor={`${idPrefix}-system-name`} className={LABEL_CLASS}>
                    Название системы / ПО
                  </label>
                  <input
                    id={`${idPrefix}-system-name`}
                    name="systemName"
                    type="text"
                    value={systemName}
                    onChange={(event) => setSystemName(event.target.value)}
                    placeholder="Например: Bitrix24, 1С:УТ"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor={`${idPrefix}-system-category`} className={LABEL_CLASS}>
                    Категория
                  </label>
                  <select
                    id={`${idPrefix}-system-category`}
                    name="systemCategory"
                    value={systemCategory}
                    onChange={(event) => setSystemCategory(event.target.value as SystemCategory)}
                    className={INPUT_CLASS}
                  >
                    {SYSTEM_CATEGORY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor={`${idPrefix}-system-usage`} className={LABEL_CLASS}>
                    Статус использования
                  </label>
                  <select
                    id={`${idPrefix}-system-usage`}
                    name="systemUsageStatus"
                    value={systemUsageStatus}
                    onChange={(event) =>
                      setSystemUsageStatus(event.target.value as SystemUsageStatus)
                    }
                    className={INPUT_CLASS}
                  >
                    {SYSTEM_USAGE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <button
                    type="submit"
                    disabled={adaptiveContextMutation.isPending}
                    className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Добавить систему
                  </button>
                </div>
              </form>
            </div>
          </div>
        </details>

        <div className="space-y-3 border-t border-slate-800 pt-4">
          <h3 className="text-base font-medium text-slate-100">Обращения и бизнес-задачи</h3>

          <form onSubmit={handleCreateRequestSubmit} className="space-y-3">
            <div>
              <label htmlFor={`${idPrefix}-request-type`} className={LABEL_CLASS}>
                Тип обращения
              </label>
              <select
                id={`${idPrefix}-request-type`}
                name="requestType"
                value={requestType}
                onChange={(event) => setRequestType(event.target.value as RequestType)}
                className={INPUT_CLASS}
              >
                {REQUEST_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-request-query`} className={LABEL_CLASS}>
                Описание обращения
              </label>
              <textarea
                id={`${idPrefix}-request-query`}
                name="rawQuery"
                rows={2}
                value={rawQuery}
                onChange={(event) => setRawQuery(event.target.value)}
                placeholder="Опишите задачу, проблему или желаемый результат"
                className={INPUT_CLASS}
              />
            </div>

            <button
              type="submit"
              disabled={createRequestMutation.isPending}
              className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {createRequestMutation.isPending ? 'Сохранение...' : 'Добавить обращение'}
            </button>
          </form>

          {requests.length > 0 ? (
            <ul className="space-y-2 pt-2">
              {requests.map((request) => (
                <li
                  key={request.id}
                  className="space-y-2 rounded-md border border-slate-800 bg-slate-950/50 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
                        {REQUEST_TYPE_LABELS[request.requestType]}
                      </span>
                      <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-200">
                        {REQUEST_STATUS_LABELS[request.status]}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenDiagnosticForRequest(request)}
                      className="rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700"
                    >
                      {request.status === 'draft'
                        ? 'Запустить AI-диагностику'
                        : 'Открыть диагностику'}
                    </button>
                  </div>
                  <p className="text-sm text-slate-100">{request.rawQuery}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">Обращений пока нет.</p>
          )}
        </div>
      </section>

      {/* Block 4: Business Documents & ТЗ (S3 Storage) */}
      <section
        aria-label="Документы и ТЗ (S3-хранилище)"
        className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
      >
        <header className="space-y-1 border-b border-slate-800 pb-3">
          <h3 className="text-base font-medium text-slate-100">Документы и ТЗ (S3-хранилище)</h3>
          <p className="text-xs text-slate-400">
            Загружайте технические задания, описания процессов и выгрузки (до 10 МБ, .txt, .md,
            .csv, .json, .pdf, .docx).
          </p>
        </header>

        {documentError && (
          <p
            role="alert"
            className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            {documentError}
          </p>
        )}

        <form onSubmit={handleUploadDocumentSubmit} className="space-y-3">
          <div>
            <label htmlFor={`${idPrefix}-doc-file`} className={LABEL_CLASS}>
              Файл документа или ТЗ
            </label>
            <input
              ref={docFileInputRef}
              id={`${idPrefix}-doc-file`}
              name="documentFile"
              type="file"
              accept={SUPPORTED_DOCUMENT_ACCEPT}
              onChange={handleDocumentFileChange}
              className="mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 file:mr-3 file:rounded file:border file:border-slate-600 file:bg-slate-800 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-100 hover:file:bg-slate-700"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${idPrefix}-doc-kind`} className={LABEL_CLASS}>
                Тип документа
              </label>
              <select
                id={`${idPrefix}-doc-kind`}
                name="documentKind"
                value={docKind}
                onChange={(event) => setDocKind(event.target.value as BusinessDocumentKind)}
                className={INPUT_CLASS}
              >
                {DOCUMENT_KIND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-doc-request`} className={LABEL_CLASS}>
                Привязка к обращению (необязательно)
              </label>
              <select
                id={`${idPrefix}-doc-request`}
                name="businessRequestId"
                value={docRequestId}
                onChange={(event) => setDocRequestId(event.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">Без привязки к обращению</option>
                {requests.map((request) => (
                  <option key={request.id} value={request.id}>
                    {REQUEST_TYPE_LABELS[request.requestType]}: {request.rawQuery.slice(0, 60)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={uploadDocumentMutation.isPending}
            className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploadDocumentMutation.isPending ? 'Загрузка в S3...' : 'Загрузить в S3'}
          </button>
        </form>

        {documents.length > 0 ? (
          <ul className="space-y-2 pt-2">
            {documents.map((doc) => {
              const linkedRequest = doc.businessRequestId
                ? (requests.find((item) => item.id === doc.businessRequestId) ?? null)
                : null;
              return (
                <li
                  key={doc.id}
                  className="space-y-2 rounded-md border border-slate-800 bg-slate-950/50 p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-slate-100">{doc.originalName}</p>
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
                          {DOCUMENT_KIND_LABELS[doc.kind]}
                        </span>
                        <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-slate-300">
                          {formatFileSize(doc.sizeBytes)}
                        </span>
                        <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-200">
                          {getExtractionBadgeLabel(doc)}
                        </span>
                        {doc.businessRequestId && (
                          <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
                            {linkedRequest
                              ? `Обращение: ${linkedRequest.rawQuery.slice(0, 50)}`
                              : 'Привязан к обращению'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={downloadingDocId === doc.id}
                        onClick={() => void handleDownloadDocument(doc)}
                        className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {downloadingDocId === doc.id ? 'Скачивание...' : 'Скачать'}
                      </button>
                      <button
                        type="button"
                        disabled={deleteDocumentMutation.isPending}
                        onClick={() => void handleDeleteDocument(doc.id)}
                        className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Удалить
                      </button>
                    </div>
                  </div>

                  {doc.extractedTextPreview && doc.extractedTextPreview.trim().length > 0 && (
                    <details className="rounded border border-slate-800 bg-slate-900/50 p-2 text-xs">
                      <summary className="cursor-pointer font-medium text-slate-300 hover:text-slate-100">
                        Предпросмотр извлечённого текста
                      </summary>
                      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-slate-300">
                        {doc.extractedTextPreview}
                      </pre>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-slate-400">Документы пока не загружены.</p>
        )}
      </section>
    </div>
  );
}

type CustomerCabinetSection = 'projects' | 'catalogue' | 'cooperation-history';

export function CustomerBusinessWorkspace({
  user,
  token,
  onLogout,
}: CustomerBusinessWorkspaceProps) {
  const [cabinetSection, setCabinetSection] = useState<CustomerCabinetSection>('projects');
  const [pendingInvite, setPendingInvite] = useState<PendingContractorInvite | null>(() =>
    getPendingContractorInvite(),
  );
  const [autoOpenInviteContractorId, setAutoOpenInviteContractorId] = useState<string | null>(null);
  const [fastTrackLaunchedSessionId, setFastTrackLaunchedSessionId] = useState<string | null>(null);

  const sessionsQuery = useDiagnosticSessions(token);
  const pendingSessionsQuery = sessionsQuery;
  const hasApprovedProject = (pendingSessionsQuery.data?.sessions ?? []).some(
    (session) => session.status === 'completed',
  );

  const {
    workspaceQuery,
    completeOnboardingMutation,
    autoUploadError,
    onboardingStage,
    analysisStepIndex,
    analysisError,
    draft,
    pendingFileName,
    contextWebsite,
    contextBusinessDescription,
    setContextWebsite,
    setContextBusinessDescription,
    runInitialAnalysis,
    pipeline,
  } = useCustomerPipeline(token, user.customerProfile.companyName);

  if (workspaceQuery.isLoading) {
    return (
      <section
        aria-busy="true"
        className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-sm text-slate-400"
      >
        Загрузка профиля бизнеса...
      </section>
    );
  }

  if (workspaceQuery.isError) {
    return (
      <section className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200">
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        >
          {toErrorMessage(workspaceQuery.error)}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void workspaceQuery.refetch()}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Повторить загрузку
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            Выйти
          </button>
        </div>
      </section>
    );
  }

  const workspace = workspaceQuery.data;

  if (onboardingStage === 'stage4_analysis') {
    return <Stage4InitialAnalysis stepIndex={analysisStepIndex} />;
  }

  if (onboardingStage === 'stage3_context' && draft) {
    return (
      <Stage3BusinessContext
        draft={draft}
        pendingFileName={pendingFileName}
        website={contextWebsite}
        businessDescription={contextBusinessDescription}
        hasExistingProfile={Boolean(workspace?.profile)}
        isSubmitting={completeOnboardingMutation.isPending}
        errorMessage={analysisError}
        onWebsiteChange={setContextWebsite}
        onBusinessDescriptionChange={setContextBusinessDescription}
        onSubmit={() => {
          void runInitialAnalysis({
            website: contextWebsite,
            businessDescription: contextBusinessDescription,
          });
        }}
      />
    );
  }

  const handleOpenCatalogue = (inviteContractorId: string | null = null) => {
    setAutoOpenInviteContractorId(inviteContractorId);
    setCabinetSection('catalogue');
  };

  const handleBackToProjects = () => {
    setAutoOpenInviteContractorId(null);
    setPendingInvite(getPendingContractorInvite());
    setCabinetSection('projects');
  };

  const cabinetNav = (
    <div className="space-y-3">
      <nav aria-label="Разделы кабинета заказчика" className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={cabinetSection === 'projects'}
          onClick={handleBackToProjects}
          className={
            cabinetSection === 'projects'
              ? 'rounded-md border border-slate-400 bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100'
              : 'rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800'
          }
        >
          Мои проекты и диагностика
        </button>
        <button
          type="button"
          aria-pressed={cabinetSection === 'catalogue'}
          onClick={() => handleOpenCatalogue(null)}
          className={
            cabinetSection === 'catalogue'
              ? 'rounded-md border border-slate-400 bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100'
              : 'rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800'
          }
        >
          Подрядчики (общий каталог)
        </button>
        <button
          type="button"
          aria-pressed={cabinetSection === 'cooperation-history'}
          onClick={() => setCabinetSection('cooperation-history')}
          className={
            cabinetSection === 'cooperation-history'
              ? 'rounded-md border border-slate-400 bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100'
              : 'rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800'
          }
        >
          История сотрудничества
        </button>
      </nav>

      {pendingInvite && cabinetSection === 'projects' && (
        <div
          role="status"
          aria-label="Отложенное приглашение подрядчика"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-xs text-slate-200"
        >
          <span>
            {hasApprovedProject
              ? `Вы хотели пригласить «${pendingInvite.contractorName}» — перейти к отправке приглашения`
              : `Вы хотели пригласить «${pendingInvite.contractorName}» — завершите диагностику и утвердите ТЗ, чтобы отправить приглашение`}
          </span>
          <div className="flex flex-wrap gap-2">
            {hasApprovedProject && (
              <button
                type="button"
                onClick={() => handleOpenCatalogue(pendingInvite.contractorId)}
                className="rounded border border-slate-500 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 hover:bg-slate-700"
              >
                Перейти к отправке приглашения
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                clearPendingContractorInvite();
                setPendingInvite(null);
              }}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-100"
            >
              Скрыть
            </button>
          </div>
        </div>
      )}
    </div>
  );

  if (cabinetSection === 'catalogue') {
    return (
      <div className="space-y-5">
        {cabinetNav}
        <StandaloneContractorCatalogue
          token={token}
          initialInviteContractorId={autoOpenInviteContractorId}
          onNavigateToCreateProject={handleBackToProjects}
          onPendingInviteChange={(nextInvite) => setPendingInvite(nextInvite)}
        />
      </div>
    );
  }

  if (cabinetSection === 'cooperation-history') {
    return (
      <div className="space-y-5">
        {cabinetNav}
        <CustomerCooperationHistorySection
          token={token}
          sessions={sessionsQuery.data?.sessions}
          documents={workspace?.documents}
          onLaunched={(payload) => {
            setFastTrackLaunchedSessionId(payload.sessionId);
            setCabinetSection('projects');
          }}
        />
      </div>
    );
  }

  if (!workspace || workspace.profile === null) {
    return (
      <div className="space-y-5">
        {cabinetNav}
        <EmptyProfileSetupCard
          user={user}
          onLogout={onLogout}
          isSubmitting={completeOnboardingMutation.isPending}
          errorMessage={
            completeOnboardingMutation.isError
              ? toErrorMessage(completeOnboardingMutation.error)
              : null
          }
          onComplete={async (input) => {
            await completeOnboardingMutation.mutateAsync(input);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {cabinetNav}
      <WorkspaceProfileView
        user={user}
        token={token}
        profile={workspace.profile}
        memberPosition={workspace.member?.position ?? null}
        systems={workspace.systems}
        documents={workspace.documents ?? []}
        requests={workspace.requests}
        pipeline={pipeline}
        initialDocumentError={autoUploadError}
        fastTrackLaunchedSessionId={fastTrackLaunchedSessionId}
        onLogout={onLogout}
      />
    </div>
  );
}
