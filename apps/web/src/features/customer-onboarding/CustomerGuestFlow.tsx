import {
  CUSTOMER_TRACK_OPTIONS,
  type CustomerTrack,
  type DemoAccountPreview,
  parseRussianInn,
  type RegisterCustomerRequest,
  type RequestType,
  SUPPORTED_DOCUMENT_ACCEPT,
} from '@app/shared';
import { type ChangeEvent, type FormEvent, useId, useRef, useState } from 'react';
import { useDemoAccounts, useLoginCustomer, useRegisterCustomer } from '@/features/auth';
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
}

type FlowStage = 'step1' | 'auth_gate';
type AuthGateMode = 'register' | 'login';

const DEFAULT_TRACK: CustomerTrack = 'knows_problem';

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
  const [authMode, setAuthMode] = useState<AuthGateMode>('register');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const demoAccountsQuery = useDemoAccounts();
  const registerCustomerMutation = useRegisterCustomer();
  const loginCustomerMutation = useLoginCustomer();

  const customerDemoAccount: DemoAccountPreview | null =
    demoAccountsQuery.data?.accounts.find((account) => account.role === 'customer') ?? null;

  const isSubmitting = registerCustomerMutation.isPending || loginCustomerMutation.isPending;

  const handleModeChange = (nextMode: AuthGateMode) => {
    setAuthMode(nextMode);
    setErrorMessage(null);
  };

  const handleRegisterSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedFullName = fullName.trim();
    const trimmedEmail = registerEmail.trim();

    if (!trimmedFullName || !trimmedEmail || !registerPassword) {
      setErrorMessage('Заполните имя и фамилию, email и пароль');
      return;
    }

    if (registerPassword.length < 8) {
      setErrorMessage('Пароль должен содержать не менее 8 символов');
      return;
    }

    const trimmedCompanyName = draft.companyName.trim();
    const trimmedWebsite = draft.website.trim();

    const payload: RegisterCustomerRequest = {
      fullName: trimmedFullName,
      email: trimmedEmail,
      password: registerPassword,
      companyName: trimmedCompanyName.length >= 2 ? trimmedCompanyName : 'Компания заказчика',
      ...(trimmedWebsite.length > 0 ? { companyWebsite: trimmedWebsite } : {}),
    };

    saveOnboardingDraft(draft);
    setPendingOnboardingFile(pendingFile);

    try {
      await registerCustomerMutation.mutateAsync(payload);
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = loginEmail.trim();
    if (!trimmedEmail || !loginPassword) {
      setErrorMessage('Заполните email и пароль');
      return;
    }

    saveOnboardingDraft(draft);
    setPendingOnboardingFile(pendingFile);

    try {
      await loginCustomerMutation.mutateAsync({
        email: trimmedEmail,
        password: loginPassword,
      });
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleDemoCustomerLogin = async (account: DemoAccountPreview) => {
    setErrorMessage(null);
    saveOnboardingDraft(draft);
    setPendingOnboardingFile(pendingFile);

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
        <h2 className="text-base font-medium text-slate-100">
          Шаг 2. Регистрация для продолжения и автосбора профиля
        </h2>
        <div className="space-y-2 rounded-md border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400">Сценарий обращения:</span>
              <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-medium text-slate-100">
                {getTrackTitle(draft.customerTrack)}
              </span>
              {draft.companyName.trim().length > 0 && (
                <span className="text-slate-400">· {draft.companyName.trim()}</span>
              )}
            </div>
            <button
              type="button"
              onClick={onBack}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
            >
              Назад к шагу 1
            </button>
          </div>
          {pendingFile && (
            <p className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200">
              Документ ТЗ: {pendingFile.name} — загрузится в защищённое S3-хранилище после
              регистрации ({formatFileSize(pendingFile.size)})
            </p>
          )}
        </div>
      </header>

      <fieldset className="space-y-2">
        <legend className="text-xs font-medium text-slate-400">Способ входа</legend>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            aria-pressed={authMode === 'register'}
            onClick={() => handleModeChange('register')}
            className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
              authMode === 'register'
                ? 'border-slate-500 bg-slate-800 text-slate-100'
                : 'border-slate-800 bg-slate-950/40 text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
            }`}
          >
            Регистрация заказчика
          </button>
          <button
            type="button"
            aria-pressed={authMode === 'login'}
            onClick={() => handleModeChange('login')}
            className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
              authMode === 'login'
                ? 'border-slate-500 bg-slate-800 text-slate-100'
                : 'border-slate-800 bg-slate-950/40 text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
            }`}
          >
            Уже есть аккаунт (Войти)
          </button>
        </div>
      </fieldset>

      {errorMessage && (
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        >
          {errorMessage}
        </p>
      )}

      {authMode === 'register' ? (
        <form onSubmit={handleRegisterSubmit} className="space-y-4">
          <p className="text-xs text-slate-400">
            После регистрации данные компании по указанным ИНН и сайту соберутся автоматически и
            откроются для проверки.
          </p>

          <fieldset className="space-y-3">
            <div>
              <label htmlFor={`${idPrefix}-reg-fullName`} className={LABEL_CLASS}>
                Имя и фамилия
              </label>
              <input
                id={`${idPrefix}-reg-fullName`}
                name="fullName"
                type="text"
                required
                autoComplete="name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-reg-email`} className={LABEL_CLASS}>
                Email
              </label>
              <input
                id={`${idPrefix}-reg-email`}
                name="email"
                type="email"
                required
                autoComplete="email"
                value={registerEmail}
                onChange={(event) => setRegisterEmail(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-reg-password`} className={LABEL_CLASS}>
                Пароль
              </label>
              <input
                id={`${idPrefix}-reg-password`}
                name="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={registerPassword}
                onChange={(event) => setRegisterPassword(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </fieldset>

          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? 'Регистрация...' : 'Зарегистрироваться и собрать профиль'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleLoginSubmit} className="space-y-4">
          <fieldset className="space-y-3">
            <div>
              <label htmlFor={`${idPrefix}-login-email`} className={LABEL_CLASS}>
                Email
              </label>
              <input
                id={`${idPrefix}-login-email`}
                name="email"
                type="email"
                required
                autoComplete="email"
                value={loginEmail}
                onChange={(event) => setLoginEmail(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-login-password`} className={LABEL_CLASS}>
                Пароль
              </label>
              <input
                id={`${idPrefix}-login-password`}
                name="password"
                type="password"
                required
                autoComplete="current-password"
                value={loginPassword}
                onChange={(event) => setLoginPassword(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </fieldset>

          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? 'Вход...' : 'Войти и продолжить'}
          </button>
        </form>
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
}: CustomerGuestFlowProps) {
  const idPrefix = useId();
  const initialDraft = getOnboardingDraft();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [stage, setStage] = useState<FlowStage>('step1');
  const [customerTrack, setCustomerTrack] = useState<CustomerTrack>(
    initialDraft?.customerTrack ?? DEFAULT_TRACK,
  );
  const [companyName, setCompanyName] = useState(initialDraft?.companyName ?? '');
  const [initialQuery, setInitialQuery] = useState(initialDraft?.initialQuery ?? '');
  const [inn, setInn] = useState(initialDraft?.inn ?? '');
  const [website, setWebsite] = useState(initialDraft?.website ?? '');
  const [requestType, setRequestType] = useState<RequestType>(
    initialDraft?.requestType ?? initialDraft?.customerTrack ?? DEFAULT_TRACK,
  );
  const [pendingFile, setPendingFile] = useState<File | null>(() => getPendingOnboardingFile());
  const [fileError, setFileError] = useState<string | null>(null);

  const selectedTrackOption =
    CUSTOMER_TRACK_OPTIONS.find((option) => option.id === customerTrack) ??
    CUSTOMER_TRACK_OPTIONS[0];

  const trimmedInn = inn.trim();
  const parsedInn = trimmedInn.length > 0 ? parseRussianInn(trimmedInn) : null;

  const currentDraft: CustomerOnboardingDraft = {
    customerTrack,
    companyName: companyName.trim(),
    inn: parsedInn?.valid ? parsedInn.normalized : trimmedInn,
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

    if ((parsedInn && !parsedInn.valid) || fileError !== null) {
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
        <li aria-current={stage === 'step1' ? 'step' : undefined}>1. Запрос</li>
        <li aria-current={stage !== 'step1' ? 'step' : undefined}>
          → 2. Регистрация (параллельно сбор контекста)
        </li>
        <li>→ 3. Общение</li>
        <li>→ 4. Утверждение ТЗ / 4.1 Тех. эксперт</li>
      </ol>
      {stage === 'step1' ? (
        <form onSubmit={handleStep1Submit} className="space-y-4">
          <header className="space-y-1 border-b border-slate-800 pb-3">
            <h2 className="text-base font-medium text-slate-100">
              Шаг 1. Выбор сценария обращения и стартовый контекст
            </h2>
            <p className="text-xs text-slate-400">
              Выберите входной сценарий и при желании добавьте вводные или ТЗ — автосбор данных
              компании и загрузка документов начнутся только после регистрации.
            </p>
          </header>

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-300">
              С чем вы пришли на платформу
            </legend>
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
              <label htmlFor={`${idPrefix}-company-name`} className={LABEL_CLASS}>
                Название компании (необязательно)
              </label>
              <input
                id={`${idPrefix}-company-name`}
                name="companyName"
                type="text"
                value={companyName}
                onChange={(event) => setCompanyName(event.target.value)}
                placeholder="Например: ООО «Вектор»"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-initial-query`} className={LABEL_CLASS}>
                {selectedTrackOption?.queryLabel ??
                  'Кратко опишите задачу или с чем пришли (необязательно)'}
              </label>
              <textarea
                id={`${idPrefix}-initial-query`}
                name="initialQuery"
                rows={3}
                value={initialQuery}
                onChange={(event) => setInitialQuery(event.target.value)}
                placeholder={
                  selectedTrackOption?.queryPlaceholder ??
                  'Например: автоматизировать обработку входящих заявок'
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
                на сервер до регистрации.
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

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${idPrefix}-inn`} className={LABEL_CLASS}>
                  ИНН ИП или ООО (необязательно)
                </label>
                <input
                  id={`${idPrefix}-inn`}
                  name="inn"
                  type="text"
                  inputMode="numeric"
                  value={inn}
                  onChange={(event) => setInn(event.target.value)}
                  placeholder="10 цифр (ООО) или 12 цифр (ИП)"
                  aria-invalid={parsedInn ? !parsedInn.valid : undefined}
                  className={INPUT_CLASS}
                />
                {parsedInn?.valid && (
                  <p className="mt-1.5 text-xs text-slate-300">
                    Формат ИНН проверен локально ({parsedInn.legalLabel}). Данные компании будут
                    собраны после регистрации.
                  </p>
                )}
                {parsedInn && !parsedInn.valid && (
                  <p
                    role="alert"
                    className="mt-1.5 rounded-md border border-slate-600 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                  >
                    {parsedInn.error ?? 'Некорректный ИНН'}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor={`${idPrefix}-website`} className={LABEL_CLASS}>
                  Сайт компании (необязательно)
                </label>
                <input
                  id={`${idPrefix}-website`}
                  name="website"
                  type="text"
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                  placeholder="https://example.ru"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          </fieldset>

          <button
            type="submit"
            className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700"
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

      {(onSwitchToDirectLogin || onSwitchToExecutor) && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs text-slate-400">
          {onSwitchToDirectLogin && (
            <button
              type="button"
              onClick={onSwitchToDirectLogin}
              className="rounded-md border border-slate-800 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100"
            >
              Уже есть аккаунт? Войти
            </button>
          )}
          {onSwitchToExecutor && (
            <button
              type="button"
              onClick={onSwitchToExecutor}
              className="rounded-md border border-slate-800 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100"
            >
              Я исполнитель
            </button>
          )}
        </footer>
      )}
    </section>
  );
}
