import {
  CUSTOMER_TRACK_OPTIONS,
  type CustomerTrack,
  type DemoAccountPreview,
  normalizePhoneNumber,
  type RequestType,
  type SendCustomerPhoneCodeResponse,
  SUPPORTED_DOCUMENT_ACCEPT,
} from '@app/shared';
import { type ChangeEvent, type FormEvent, useId, useRef, useState } from 'react';
import {
  useDemoAccounts,
  useLoginCustomer,
  useSendCustomerPhoneCode,
  useVerifyCustomerPhoneCode,
} from '@/features/auth';
import {
  clearPendingContractorInvite,
  getPendingContractorInvite,
  type PendingContractorInvite,
} from '@/features/project-matching';
import {
  type CustomerOnboardingDraft,
  getOnboardingDraft,
  getPendingOnboardingFile,
  saveOnboardingDraft,
  setPendingOnboardingFile,
} from './onboarding-draft-storage';
import { formatFileSize, validateBusinessDocumentFile } from './use-business-profile';

export interface CustomerGuestFlowProps {
  onSwitchToExecutor?: () => void;
  onSwitchToDirectLogin?: () => void;
  onSwitchToCatalogue?: () => void;
  onSwitchToPartnerProposal?: () => void;
}

type FlowStage = 'step1' | 'auth_gate';

const FALLBACK_TRACK: CustomerTrack = 'knows_problem';

const FLOW_STAGES_LABELS = [
  '1. Запрос',
  '2. Телефон и код',
  '3. Контекст бизнеса',
  '4. Анализ',
  '5. Диагностика',
  '6. Подтверждение',
  '7. ТЗ',
  '8–9. Подрядчики',
] as const;

const INPUT_CLASS =
  'mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';

const LABEL_CLASS = 'block text-xs font-medium text-slate-300';

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Ошибка запроса';
}

function getTrackTitle(track: CustomerTrack): string {
  return CUSTOMER_TRACK_OPTIONS.find((option) => option.id === track)?.title ?? track;
}

interface AuthGatePanelProps {
  draft: CustomerOnboardingDraft;
  pendingFile: File | null;
  onBack: () => void;
}

function AuthGatePanel({ draft, pendingFile, onBack }: AuthGatePanelProps) {
  const idPrefix = useId();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [code, setCode] = useState('');
  const [sendCodeResponse, setSendCodeResponse] = useState<SendCustomerPhoneCodeResponse | null>(
    null,
  );

  const demoAccountsQuery = useDemoAccounts();
  const loginCustomerMutation = useLoginCustomer();
  const sendCodeMutation = useSendCustomerPhoneCode();
  const verifyCodeMutation = useVerifyCustomerPhoneCode();

  const customerDemoAccount: DemoAccountPreview | null =
    demoAccountsQuery.data?.accounts.find((account) => account.role === 'customer') ?? null;

  const isSubmitting =
    sendCodeMutation.isPending || verifyCodeMutation.isPending || loginCustomerMutation.isPending;

  const persistDraft = () => {
    saveOnboardingDraft(draft);
    setPendingOnboardingFile(pendingFile);
  };

  const getIdentity = (): { phone: string; fullName: string } | null => {
    const normalizedPhone = normalizePhoneNumber(phone);
    const trimmedFullName = fullName.trim();

    if (!normalizedPhone) {
      setErrorMessage('Введите корректный номер телефона (например, +7 999 123-45-67)');
      return null;
    }
    if (trimmedFullName.length < 2) {
      setErrorMessage('Укажите ФИО');
      return null;
    }
    return { phone: normalizedPhone, fullName: trimmedFullName };
  };

  const handleSendCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const identity = getIdentity();
    if (!identity) {
      return;
    }

    persistDraft();

    try {
      const sent = await sendCodeMutation.mutateAsync(identity);
      setSendCodeResponse(sent);
      setCode('');
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleVerifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const identity = getIdentity();
    if (!identity) {
      return;
    }
    if (!/^\d{4,6}$/.test(code.trim())) {
      setErrorMessage('Введите код подтверждения из 4–6 цифр');
      return;
    }

    persistDraft();

    try {
      await verifyCodeMutation.mutateAsync({
        ...identity,
        code: code.trim(),
        ...(draft.companyName.trim().length >= 2 ? { companyName: draft.companyName.trim() } : {}),
        ...(draft.website.trim().length > 0 ? { companyWebsite: draft.website.trim() } : {}),
      });
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleResetPhone = () => {
    setSendCodeResponse(null);
    setCode('');
    setErrorMessage(null);
  };

  const handleDemoCustomerLogin = async (account: DemoAccountPreview) => {
    setErrorMessage(null);
    persistDraft();

    try {
      await loginCustomerMutation.mutateAsync({
        email: account.email,
        password: account.demoPassword,
      });
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  return (
    <div className="space-y-4">
      <header className="space-y-2 border-b border-slate-800 pb-4">
        <h2 className="text-base font-medium text-slate-100">Этап 2. Регистрация / авторизация</h2>
        <div className="space-y-2 rounded-md border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400">Сценарий обращения:</span>
              <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-medium text-slate-100">
                {getTrackTitle(draft.customerTrack)}
              </span>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
            >
              Назад к Этапу 1
            </button>
          </div>
          {draft.initialQuery.trim().length > 0 && (
            <p className="text-slate-300">
              Запрос: <span className="text-slate-100">{draft.initialQuery.trim()}</span>
            </p>
          )}
          {pendingFile && (
            <p className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200">
              Документ ТЗ: {pendingFile.name} — загрузится в защищённое S3-хранилище после
              подтверждения ({formatFileSize(pendingFile.size)})
            </p>
          )}
        </div>
      </header>

      {errorMessage && (
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        >
          {errorMessage}
        </p>
      )}

      <form onSubmit={handleSendCode} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${idPrefix}-phone`} className={LABEL_CLASS}>
              Номер телефона
            </label>
            <input
              id={`${idPrefix}-phone`}
              name="phone"
              type="tel"
              required
              autoComplete="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+7 999 123-45-67"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-fullName`} className={LABEL_CLASS}>
              ФИО
            </label>
            <input
              id={`${idPrefix}-fullName`}
              name="fullName"
              type="text"
              required
              autoComplete="name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Иванов Иван Иванович"
              className={INPUT_CLASS}
            />
          </div>
        </div>

        {!sendCodeResponse && (
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sendCodeMutation.isPending ? 'Отправка кода...' : 'Получить код на телефон'}
          </button>
        )}
      </form>

      {sendCodeResponse && (
        <div className="space-y-3 rounded-md border border-slate-800 bg-slate-950/60 p-3">
          {sendCodeResponse.isExistingAccount && (
            <p className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200">
              Найден существующий аккаунт — ваш текущий запрос будет сохранён в нём.
            </p>
          )}

          {sendCodeResponse.devCode && (
            <p className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200">
              Тестовый код подтверждения (прототип): {sendCodeResponse.devCode}
            </p>
          )}

          <form onSubmit={handleVerifyCode} className="space-y-3">
            <fieldset className="space-y-1">
              <legend className="text-xs font-medium text-slate-300">
                Подтверждение через код на телефон
              </legend>
              <label htmlFor={`${idPrefix}-phone-code`} className="sr-only">
                Код подтверждения
              </label>
              <input
                id={`${idPrefix}-phone-code`}
                name="phoneCode"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="6-значный код"
                aria-label="Код подтверждения"
                className={INPUT_CLASS}
              />
            </fieldset>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={isSubmitting}
                className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {verifyCodeMutation.isPending ? 'Проверка кода...' : 'Подтвердить и продолжить'}
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleResetPhone}
                className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Изменить номер / отправить код повторно
              </button>
            </div>
          </form>
        </div>
      )}

      {customerDemoAccount && (
        <div className="border-t border-slate-800 pt-3">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleDemoCustomerLogin(customerDemoAccount)}
            className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Быстрый вход демо-заказчиком
          </button>
        </div>
      )}
    </div>
  );
}

export function CustomerGuestFlow({
  onSwitchToExecutor,
  onSwitchToDirectLogin,
  onSwitchToCatalogue,
  onSwitchToPartnerProposal,
}: CustomerGuestFlowProps) {
  const idPrefix = useId();
  const initialDraft = getOnboardingDraft();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [stage, setStage] = useState<FlowStage>('step1');
  const [pendingContractor, setPendingContractor] = useState<PendingContractorInvite | null>(() =>
    getPendingContractorInvite(),
  );
  const [customerTrack, setCustomerTrack] = useState<CustomerTrack | null>(
    initialDraft?.customerTrack ?? null,
  );
  const [initialQuery, setInitialQuery] = useState(initialDraft?.initialQuery ?? '');
  const [requestType, setRequestType] = useState<RequestType>(
    initialDraft?.requestType ?? FALLBACK_TRACK,
  );
  const [pendingFile, setPendingFile] = useState<File | null>(() => getPendingOnboardingFile());
  const [fileError, setFileError] = useState<string | null>(null);

  // Backward-compatible fields are preserved from legacy drafts but are no longer
  // requested on Stage 1 (the company context moves to Stage 3).
  const [companyName] = useState(initialDraft?.companyName ?? '');
  const [inn] = useState(initialDraft?.inn ?? '');
  const [website] = useState(initialDraft?.website ?? '');

  const selectedTrackOption =
    customerTrack !== null
      ? (CUSTOMER_TRACK_OPTIONS.find((option) => option.id === customerTrack) ?? null)
      : null;

  const hasQueryOrFile = initialQuery.trim().length > 0 || pendingFile !== null;
  const canProceed = customerTrack !== null && hasQueryOrFile;

  const currentDraft: CustomerOnboardingDraft = {
    customerTrack: customerTrack ?? FALLBACK_TRACK,
    companyName: companyName.trim(),
    inn: inn.trim(),
    website: website.trim(),
    initialQuery: initialQuery.trim(),
    requestType,
  };

  const handleTrackSelect = (track: CustomerTrack) => {
    setCustomerTrack(track);
    setRequestType(track);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    if (!selected) {
      setPendingFile(null);
      setPendingOnboardingFile(null);
      setFileError(null);
      return;
    }

    const validationError = validateBusinessDocumentFile(selected);
    if (validationError) {
      setFileError(validationError);
      setPendingFile(null);
      setPendingOnboardingFile(null);
      event.target.value = '';
      return;
    }

    setFileError(null);
    setPendingFile(selected);
    setPendingOnboardingFile(selected);
  };

  const handleClearFile = () => {
    setPendingFile(null);
    setPendingOnboardingFile(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleStep1Submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!canProceed || customerTrack === null || fileError !== null) {
      return;
    }

    setPendingOnboardingFile(pendingFile);
    saveOnboardingDraft(currentDraft);
    setStage('auth_gate');
  };

  return (
    <section
      aria-label="Онбординг заказчика"
      className="space-y-5 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
    >
      <ol aria-label="Этапы обращения" className="flex flex-wrap gap-2 text-xs text-slate-300">
        {FLOW_STAGES_LABELS.map((label, index) => {
          const isCurrent =
            (stage === 'step1' && index === 0) || (stage === 'auth_gate' && index === 1);
          return (
            <li
              key={label}
              aria-current={isCurrent ? 'step' : undefined}
              className={isCurrent ? 'font-medium text-slate-100' : undefined}
            >
              {index > 0 ? `→ ${label}` : label}
            </li>
          );
        })}
      </ol>

      {pendingContractor && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-xs text-slate-200"
        >
          <span>
            Выбран исполнитель «{pendingContractor.contractorName}» — войдите или создайте проект,
            чтобы отправить приглашение.
          </span>
          <button
            type="button"
            onClick={() => {
              clearPendingContractorInvite();
              setPendingContractor(null);
            }}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-100"
          >
            Сбросить
          </button>
        </div>
      )}

      {stage === 'step1' ? (
        <form onSubmit={handleStep1Submit} className="space-y-4">
          <header className="space-y-1 border-b border-slate-800 pb-3">
            <h2 className="text-base font-medium text-slate-100">Этап 1. Первоначальный запрос</h2>
            <p className="text-xs text-slate-400">
              Выберите, с чем вы пришли, и опишите запрос в свободной форме или прикрепите
              существующее ТЗ. До подтверждения телефона никакие данные компании не запрашиваются.
            </p>
          </header>

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-300">Что вам ближе</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {CUSTOMER_TRACK_OPTIONS.map((option) => {
                const isSelected = customerTrack === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleTrackSelect(option.id)}
                    className={`rounded-md border p-3 text-left transition-colors ${
                      isSelected
                        ? 'border-slate-400 bg-slate-800 text-slate-100'
                        : 'border-slate-800 bg-slate-950/40 text-slate-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="block text-sm font-medium">{option.title}</span>
                    <span className="mt-1 block text-xs text-slate-400">{option.description}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <div>
              <label htmlFor={`${idPrefix}-initial-query`} className={LABEL_CLASS}>
                {selectedTrackOption?.queryLabel ??
                  'Опишите ваш запрос в свободной форме (или прикрепите ТЗ ниже)'}
              </label>
              <textarea
                id={`${idPrefix}-initial-query`}
                name="initialQuery"
                rows={3}
                value={initialQuery}
                onChange={(event) => setInitialQuery(event.target.value)}
                placeholder={
                  selectedTrackOption?.queryPlaceholder ??
                  'Например: менеджеры вручную обрабатывают заявки, из-за чего клиенты ждут ответа часами'
                }
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-tz-file`} className={LABEL_CLASS}>
                Прикрепить существующее ТЗ или документ (необязательно)
              </label>
              <input
                ref={fileInputRef}
                id={`${idPrefix}-tz-file`}
                name="tzDocument"
                type="file"
                accept={SUPPORTED_DOCUMENT_ACCEPT}
                onChange={handleFileChange}
                className="mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 file:mr-3 file:rounded file:border file:border-slate-600 file:bg-slate-800 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-100 hover:file:bg-slate-700"
              />
              <p className="mt-1 text-xs text-slate-400">
                Допустимы форматы .txt, .md, .csv, .json, .pdf, .docx до 10 МБ. Файл не отправляется
                на сервер до подтверждения телефона.
              </p>
              {fileError && (
                <p
                  role="alert"
                  className="mt-1.5 rounded-md border border-slate-600 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                >
                  {fileError}
                </p>
              )}
              {pendingFile && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-200">
                  <span>
                    Выбран файл: <strong className="font-medium">{pendingFile.name}</strong> (
                    {formatFileSize(pendingFile.size)})
                  </span>
                  <button
                    type="button"
                    onClick={handleClearFile}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100"
                  >
                    Убрать файл
                  </button>
                </div>
              )}
            </div>
          </fieldset>

          {!canProceed && (
            <p className="rounded-md border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
              Чтобы продолжить, выберите один из трёх сегментов и опишите запрос либо прикрепите ТЗ.
            </p>
          )}

          <button
            type="submit"
            disabled={!canProceed}
            className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Продолжить
          </button>
        </form>
      ) : (
        <AuthGatePanel
          draft={currentDraft}
          pendingFile={pendingFile}
          onBack={() => setStage('step1')}
        />
      )}

      {(onSwitchToDirectLogin ||
        onSwitchToExecutor ||
        onSwitchToCatalogue ||
        onSwitchToPartnerProposal) && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            {onSwitchToDirectLogin && (
              <button
                type="button"
                onClick={onSwitchToDirectLogin}
                className="rounded-md border border-slate-800 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100"
              >
                Уже есть аккаунт? Войти
              </button>
            )}
            {onSwitchToCatalogue && (
              <button
                type="button"
                onClick={onSwitchToCatalogue}
                className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white"
              >
                Каталог подрядчиков
              </button>
            )}
            {onSwitchToPartnerProposal && (
              <button
                type="button"
                onClick={onSwitchToPartnerProposal}
                className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white"
              >
                Предложить партнёрство (FLOW 09)
              </button>
            )}
          </div>
          {onSwitchToExecutor && (
            <button
              type="button"
              onClick={onSwitchToExecutor}
              className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white"
            >
              Получать заказы
            </button>
          )}
        </footer>
      )}
    </section>
  );
}
