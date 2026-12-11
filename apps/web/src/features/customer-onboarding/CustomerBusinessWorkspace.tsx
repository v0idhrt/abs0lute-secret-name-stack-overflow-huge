import {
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
  type SystemCategory,
  type SystemUsageStatus,
  type TrackedStringField,
  type TrackedStringListField,
  type VerifiableListFieldName,
  type VerifiableScalarFieldName,
} from '@app/shared';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { getOnboardingDraft } from './onboarding-draft-storage';
import {
  useCompleteCustomerOnboarding,
  useCreateBusinessRequest,
  useEnrichBusinessProfile,
  useMyBusinessWorkspace,
  useUpdateAdaptiveContext,
  useVerifyBusinessProfile,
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

const REQUEST_TYPE_OPTIONS: ReadonlyArray<{ value: RequestType; label: string }> = [
  { value: 'knows_problem', label: 'Знаю проблему' },
  { value: 'knows_solution', label: 'Знаю желаемое решение' },
  { value: 'seeks_growth', label: 'Ищу точки роста' },
];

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
  const [customerTrack, setCustomerTrack] = useState<CustomerTrack>('test_1');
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
          <legend className="text-xs font-medium text-slate-300">Профиль заказчика</legend>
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
  requests: BusinessRequest[];
  onLogout: () => void;
}

function WorkspaceProfileView({
  user,
  token,
  profile,
  memberPosition,
  systems,
  requests,
  onLogout,
}: WorkspaceProfileViewProps) {
  const idPrefix = useId();
  const [actionError, setActionError] = useState<string | null>(null);

  const enrichMutation = useEnrichBusinessProfile(token);
  const verifyMutation = useVerifyBusinessProfile(token);
  const adaptiveContextMutation = useUpdateAdaptiveContext(token);
  const createRequestMutation = useCreateBusinessRequest(token);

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
  const [requestType, setRequestType] = useState<RequestType>('knows_problem');
  const [rawQuery, setRawQuery] = useState('');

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

  return (
    <div className="space-y-5">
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
                  className="space-y-1.5 rounded-md border border-slate-800 bg-slate-950/50 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
                      {REQUEST_TYPE_LABELS[request.requestType]}
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-200">
                      {REQUEST_STATUS_LABELS[request.status]}
                    </span>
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
    </div>
  );
}

export function CustomerBusinessWorkspace({
  user,
  token,
  onLogout,
}: CustomerBusinessWorkspaceProps) {
  const workspaceQuery = useMyBusinessWorkspace(token);
  const completeOnboardingMutation = useCompleteCustomerOnboarding(token);
  const hasClaimedDraftRef = useRef(false);

  const { mutate: completeOnboardingMutate } = completeOnboardingMutation;

  useEffect(() => {
    if (!workspaceQuery.isSuccess || hasClaimedDraftRef.current) {
      return;
    }

    const draft = getOnboardingDraft();
    if (!draft) {
      return;
    }

    hasClaimedDraftRef.current = true;
    const trimmedCompanyName = draft.companyName.trim();
    const trimmedInn = draft.inn.trim();
    const parsedInn = trimmedInn.length > 0 ? parseRussianInn(trimmedInn) : null;
    const trimmedWebsite = draft.website.trim();
    const trimmedInitialQuery = draft.initialQuery.trim();

    completeOnboardingMutate({
      customerTrack: draft.customerTrack,
      companyName:
        trimmedCompanyName.length >= 2 ? trimmedCompanyName : user.customerProfile.companyName,
      ...(parsedInn?.valid ? { inn: parsedInn.normalized } : {}),
      ...(trimmedWebsite.length > 0 ? { website: trimmedWebsite } : {}),
      ...(trimmedInitialQuery.length > 0 ? { initialQuery: trimmedInitialQuery } : {}),
      requestType: draft.requestType,
    });
  }, [workspaceQuery.isSuccess, completeOnboardingMutate, user.customerProfile.companyName]);

  const hasPendingDraft = !hasClaimedDraftRef.current && getOnboardingDraft() !== null;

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

  if (completeOnboardingMutation.isPending || hasPendingDraft) {
    return (
      <section
        aria-busy="true"
        className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-sm text-slate-300"
      >
        Выполняется автосбор профиля компании (Deep-Search)...
      </section>
    );
  }

  const workspace = workspaceQuery.data;
  if (!workspace || workspace.profile === null) {
    return (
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
    );
  }

  return (
    <WorkspaceProfileView
      user={user}
      token={token}
      profile={workspace.profile}
      memberPosition={workspace.member?.position ?? null}
      systems={workspace.systems}
      requests={workspace.requests}
      onLogout={onLogout}
    />
  );
}
