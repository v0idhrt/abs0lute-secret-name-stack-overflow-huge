import {
  type AuthSessionResponse,
  type DemoAccountPreview,
  type ExperienceLevel,
  normalizePhoneNumber,
  type RegisterCustomerRequest,
  type RegisterExecutorRequest,
  type SendCustomerPhoneCodeResponse,
  SendExecutorPhoneCodeRequestSchema,
  type UserRole,
  VerifyExecutorPhoneCodeRequestSchema,
} from '@app/shared';
import { type FormEvent, useEffect, useId, useState } from 'react';
import {
  useDemoAccounts,
  useLoginCurator,
  useLoginCustomer,
  useLoginExecutor,
  useLoginExpert,
  useLoginManager,
  useRegisterCustomer,
  useRegisterExecutor,
  useSendCustomerPhoneCode,
  useSendExecutorPhoneCode,
  useVerifyCustomerPhoneCode,
  useVerifyExecutorPhoneCode,
} from './use-auth';

export interface AuthPortalProps {
  onAuthenticated?: (session: AuthSessionResponse) => void;
  initialRole?: UserRole;
  initialMode?: AuthMode;
}

export type AuthMode = 'login' | 'register';

const EXPERIENCE_LEVEL_OPTIONS: ReadonlyArray<{ value: ExperienceLevel; label: string }> = [
  { value: 'junior', label: 'Junior (молодой специалист)' },
  { value: 'middle', label: 'Middle' },
  { value: 'senior', label: 'Senior' },
  { value: 'studio', label: 'ИТ-студия / команда' },
];

const ROLE_LABELS: Record<UserRole, string> = {
  customer: 'Заказчик',
  executor: 'Исполнитель',
  manager: 'Менеджер верификации',
  curator: 'Куратор безопасных сделок',
  expert: 'Профильный эксперт Ассоциации',
};

const INPUT_CLASS =
  'mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';

const LABEL_CLASS = 'block text-xs font-medium text-slate-300';

function parseSkills(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Ошибка запроса';
}

export function AuthPortal({
  onAuthenticated,
  initialRole = 'customer',
  initialMode = 'login',
}: AuthPortalProps) {
  const idPrefix = useId();
  const [role, setRole] = useState<UserRole>(initialRole);
  const [selectedMode, setMode] = useState<AuthMode>(initialMode);
  const canRegister = role === 'customer' || role === 'executor';
  const mode = canRegister ? selectedMode : 'login';
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setRole(initialRole);
    setErrorMessage(null);
  }, [initialRole]);

  useEffect(() => {
    setMode(initialMode);
    setErrorMessage(null);
  }, [initialMode]);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Customer phone login state
  const [phoneFullName, setPhoneFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [phoneCodeSent, setPhoneCodeSent] = useState<SendCustomerPhoneCodeResponse | null>(null);

  // Customer registration state (lightweight: 4 required + optional details)
  const [customerFullName, setCustomerFullName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPassword, setCustomerPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [businessDescription, setBusinessDescription] = useState('');
  const [position, setPosition] = useState('');

  // Executor registration state
  const [executorFullName, setExecutorFullName] = useState('');
  const [executorEmail, setExecutorEmail] = useState('');
  const [executorPassword, setExecutorPassword] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>('junior');
  const [skillsInput, setSkillsInput] = useState('');
  const [mentorReady, setMentorReady] = useState(false);
  const [bio, setBio] = useState('');

  const demoAccountsQuery = useDemoAccounts();
  const logins = {
    customer: useLoginCustomer(),
    executor: useLoginExecutor(),
    manager: useLoginManager(),
    curator: useLoginCurator(),
    expert: useLoginExpert(),
  };
  const sendOtp = useSendExecutorPhoneCode();
  const verifyOtp = useVerifyExecutorPhoneCode();
  const registerCustomerMutation = useRegisterCustomer();
  const registerExecutorMutation = useRegisterExecutor();
  const sendCustomerPhoneCodeMutation = useSendCustomerPhoneCode();
  const verifyCustomerPhoneCodeMutation = useVerifyCustomerPhoneCode();

  const isSubmitting =
    Object.values(logins).some((login) => login.isPending) ||
    sendOtp.isPending ||
    verifyOtp.isPending ||
    registerCustomerMutation.isPending ||
    registerExecutorMutation.isPending ||
    sendCustomerPhoneCodeMutation.isPending ||
    verifyCustomerPhoneCodeMutation.isPending;

  const handleRoleChange = (nextRole: UserRole) => {
    if (role !== nextRole) {
      sendOtp.reset();
      verifyOtp.reset();
    }
    setRole(nextRole);
    setErrorMessage(null);
  };

  const handleModeChange = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMessage(null);
  };

  const handleDemoLogin = async (account: DemoAccountPreview) => {
    setErrorMessage(null);
    const payload = { email: account.email, password: account.demoPassword };

    try {
      const session = await logins[account.role].mutateAsync(payload);
      onAuthenticated?.(session);
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const email = loginEmail.trim();
    if (!email || !loginPassword) {
      setErrorMessage('Заполните email и пароль');
      return;
    }

    try {
      const session = await logins[role].mutateAsync({ email, password: loginPassword });
      onAuthenticated?.(session);
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleSendCustomerPhoneCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    const trimmedFullName = phoneFullName.trim();
    if (!normalizedPhone) {
      setErrorMessage('Введите корректный номер телефона (например, +7 999 123-45-67)');
      return;
    }
    if (trimmedFullName.length < 2) {
      setErrorMessage('Укажите ФИО');
      return;
    }

    try {
      const sent = await sendCustomerPhoneCodeMutation.mutateAsync({
        phone: normalizedPhone,
        fullName: trimmedFullName,
      });
      setPhoneCodeSent(sent);
      setPhoneCode('');
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleVerifyCustomerPhoneCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    const trimmedFullName = phoneFullName.trim();
    if (!normalizedPhone) {
      setErrorMessage('Введите корректный номер телефона (например, +7 999 123-45-67)');
      return;
    }
    if (!/^\d{4,6}$/.test(phoneCode.trim())) {
      setErrorMessage('Введите код подтверждения из 4–6 цифр');
      return;
    }

    try {
      const session = await verifyCustomerPhoneCodeMutation.mutateAsync({
        phone: normalizedPhone,
        fullName: trimmedFullName,
        code: phoneCode.trim(),
      });
      onAuthenticated?.(session);
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleCustomerRegisterSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedFullName = customerFullName.trim();
    const trimmedEmail = customerEmail.trim();
    const trimmedCompanyName = companyName.trim();

    if (!trimmedFullName || !trimmedEmail || !customerPassword || !trimmedCompanyName) {
      setErrorMessage('Заполните обязательные поля регистрации заказчика');
      return;
    }

    const payload: RegisterCustomerRequest = {
      fullName: trimmedFullName,
      email: trimmedEmail,
      password: customerPassword,
      companyName: trimmedCompanyName,
    };

    const trimmedWebsite = companyWebsite.trim();
    if (trimmedWebsite.length > 0) {
      payload.companyWebsite = trimmedWebsite;
    }

    const trimmedDescription = businessDescription.trim();
    if (trimmedDescription.length > 0) {
      payload.businessDescription = trimmedDescription;
    }

    const trimmedPosition = position.trim();
    if (trimmedPosition.length > 0) {
      payload.position = trimmedPosition;
    }

    try {
      const session = await registerCustomerMutation.mutateAsync(payload);
      onAuthenticated?.(session);
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleExecutorRegisterSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedFullName = executorFullName.trim();
    const trimmedEmail = executorEmail.trim();
    const trimmedSpecialization = specialization.trim();
    const skills = parseSkills(skillsInput);

    if (!trimmedFullName || !trimmedEmail || !executorPassword || !trimmedSpecialization) {
      setErrorMessage('Заполните обязательные поля регистрации исполнителя');
      return;
    }

    if (skills.length === 0) {
      setErrorMessage('Укажите хотя бы один навык через запятую');
      return;
    }

    const payload: RegisterExecutorRequest = {
      fullName: trimmedFullName,
      email: trimmedEmail,
      password: executorPassword,
      specialization: trimmedSpecialization,
      experienceLevel,
      skills,
      mentorReady,
    };

    const trimmedBio = bio.trim();
    if (trimmedBio.length > 0) {
      payload.bio = trimmedBio;
    }

    try {
      const session = await registerExecutorMutation.mutateAsync(payload);
      onAuthenticated?.(session);
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  return (
    <section
      aria-label="Вход и регистрация"
      className="space-y-5 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
    >
      <div className="grid gap-3 border-b border-slate-800 pb-4 sm:grid-cols-2">
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-slate-400">Роль</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['customer', 'executor', 'manager', 'curator', 'expert'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={role === option}
                disabled={isSubmitting}
                onClick={() => handleRoleChange(option)}
                className="rounded-md border border-slate-700 px-2 py-2 text-xs text-slate-300 aria-pressed:bg-slate-800 aria-pressed:text-slate-100"
              >
                {option === 'customer' ? 'Заказчик (клиент)' : ROLE_LABELS[option]}
              </button>
            ))}
          </div>
        </fieldset>

        {canRegister && (
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-400">Режим</legend>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={mode === 'login'}
                onClick={() => handleModeChange('login')}
                className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                  mode === 'login'
                    ? 'border-slate-500 bg-slate-800 text-slate-100'
                    : 'border-slate-800 bg-slate-950/40 text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                }`}
              >
                Вход
              </button>
              <button
                type="button"
                aria-pressed={mode === 'register'}
                onClick={() => handleModeChange('register')}
                className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                  mode === 'register'
                    ? 'border-slate-500 bg-slate-800 text-slate-100'
                    : 'border-slate-800 bg-slate-950/40 text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                }`}
              >
                Регистрация
              </button>
            </div>
          </fieldset>
        )}
      </div>

      {!canRegister && (
        <p className="rounded-md border border-slate-800 bg-slate-950/40 px-3 py-2 text-xs text-slate-400">
          {role === 'expert'
            ? 'Открытая регистрация экспертов недоступна: допуск профильных экспертов осуществляется Ассоциацией. Войдите с учётной записью, выданной Ассоциацией.'
            : 'Вход только для сотрудников Ассоциации. Открытая регистрация недоступна.'}
        </p>
      )}

      {errorMessage && (
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        >
          {errorMessage}
        </p>
      )}

      {role === 'executor' && (
        <ExecutorPhoneForm
          send={sendOtp}
          verify={verifyOtp}
          pending={isSubmitting}
          onAuthenticated={onAuthenticated}
        />
      )}
      {mode === 'login' && (
        <form onSubmit={handleLoginSubmit} className="space-y-4">
          <h2 className="text-base font-medium text-slate-100">
            {role === 'customer'
              ? 'Вход для заказчика'
              : role === 'executor'
                ? 'Вход для исполнителя'
                : ROLE_LABELS[role]}
          </h2>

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
            Войти как {ROLE_LABELS[role].toLowerCase()}
          </button>
        </form>
      )}

      {mode === 'login' && role === 'customer' && (
        <details className="rounded-md border border-slate-800 bg-slate-950/40 p-3">
          <summary className="cursor-pointer text-xs font-medium text-slate-300 hover:text-slate-100">
            Вход по номеру телефона (код подтверждения)
          </summary>

          <div className="mt-3 space-y-3">
            <form onSubmit={handleSendCustomerPhoneCode} className="space-y-3">
              <div>
                <label htmlFor={`${idPrefix}-phone-fullName`} className={LABEL_CLASS}>
                  ФИО
                </label>
                <input
                  id={`${idPrefix}-phone-fullName`}
                  name="phoneFullName"
                  type="text"
                  autoComplete="name"
                  value={phoneFullName}
                  onChange={(event) => setPhoneFullName(event.target.value)}
                  placeholder="Иванов Иван Иванович"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor={`${idPrefix}-phone-number`} className={LABEL_CLASS}>
                  Номер телефона
                </label>
                <input
                  id={`${idPrefix}-phone-number`}
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  value={phoneNumber}
                  onChange={(event) => setPhoneNumber(event.target.value)}
                  placeholder="+7 999 123-45-67"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {sendCustomerPhoneCodeMutation.isPending
                    ? 'Отправка кода...'
                    : 'Получить код на телефон'}
                </button>
                {phoneCodeSent && (
                  <span className="text-xs text-slate-300">
                    {phoneCodeSent.isExistingAccount
                      ? 'Найден существующий аккаунт — войдём в него.'
                      : 'Аккаунт будет создан после подтверждения кода.'}
                  </span>
                )}
              </div>
            </form>

            {phoneCodeSent?.devCode && (
              <p className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200">
                Тестовый код подтверждения (прототип): {phoneCodeSent.devCode}
              </p>
            )}

            {phoneCodeSent && (
              <form onSubmit={handleVerifyCustomerPhoneCode} className="space-y-3">
                <div>
                  <label htmlFor={`${idPrefix}-phone-code`} className={LABEL_CLASS}>
                    Код подтверждения
                  </label>
                  <input
                    id={`${idPrefix}-phone-code`}
                    name="phoneCode"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={phoneCode}
                    onChange={(event) => setPhoneCode(event.target.value)}
                    placeholder="6 цифр"
                    className={INPUT_CLASS}
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {verifyCustomerPhoneCodeMutation.isPending
                    ? 'Проверка кода...'
                    : 'Подтвердить и войти'}
                </button>
              </form>
            )}
          </div>
        </details>
      )}

      {mode === 'register' && role === 'customer' && (
        <form onSubmit={handleCustomerRegisterSubmit} className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-medium text-slate-100">Регистрация заказчика</h2>
            <p className="text-xs text-slate-400">
              Достаточно базовых данных — остальные сведения о компании можно дополнить позже.
            </p>
          </div>

          <fieldset className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${idPrefix}-customer-fullName`} className={LABEL_CLASS}>
                Имя и фамилия
              </label>
              <input
                id={`${idPrefix}-customer-fullName`}
                name="fullName"
                type="text"
                required
                autoComplete="name"
                value={customerFullName}
                onChange={(event) => setCustomerFullName(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-customer-email`} className={LABEL_CLASS}>
                Email
              </label>
              <input
                id={`${idPrefix}-customer-email`}
                name="email"
                type="email"
                required
                autoComplete="email"
                value={customerEmail}
                onChange={(event) => setCustomerEmail(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-customer-password`} className={LABEL_CLASS}>
                Пароль
              </label>
              <input
                id={`${idPrefix}-customer-password`}
                name="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={customerPassword}
                onChange={(event) => setCustomerPassword(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-customer-companyName`} className={LABEL_CLASS}>
                Название компании
              </label>
              <input
                id={`${idPrefix}-customer-companyName`}
                name="companyName"
                type="text"
                required
                autoComplete="organization"
                value={companyName}
                onChange={(event) => setCompanyName(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </fieldset>

          <details className="rounded-md border border-slate-800 bg-slate-950/40 p-3">
            <summary className="cursor-pointer text-xs font-medium text-slate-300">
              Дополнительные сведения о компании (необязательно)
            </summary>

            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor={`${idPrefix}-customer-website`} className={LABEL_CLASS}>
                  Сайт компании
                </label>
                <input
                  id={`${idPrefix}-customer-website`}
                  name="companyWebsite"
                  type="text"
                  value={companyWebsite}
                  onChange={(event) => setCompanyWebsite(event.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor={`${idPrefix}-customer-description`} className={LABEL_CLASS}>
                  Краткое описание деятельности
                </label>
                <textarea
                  id={`${idPrefix}-customer-description`}
                  name="businessDescription"
                  rows={3}
                  value={businessDescription}
                  onChange={(event) => setBusinessDescription(event.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor={`${idPrefix}-customer-position`} className={LABEL_CLASS}>
                  Должность в компании
                </label>
                <input
                  id={`${idPrefix}-customer-position`}
                  name="position"
                  type="text"
                  value={position}
                  onChange={(event) => setPosition(event.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          </details>

          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Зарегистрироваться как заказчик
          </button>
        </form>
      )}

      {mode === 'register' && role === 'executor' && (
        <form onSubmit={handleExecutorRegisterSubmit} className="space-y-4">
          <h2 className="text-base font-medium text-slate-100">Регистрация исполнителя</h2>

          <fieldset className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${idPrefix}-executor-fullName`} className={LABEL_CLASS}>
                Имя и фамилия
              </label>
              <input
                id={`${idPrefix}-executor-fullName`}
                name="fullName"
                type="text"
                required
                autoComplete="name"
                value={executorFullName}
                onChange={(event) => setExecutorFullName(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-executor-email`} className={LABEL_CLASS}>
                Email
              </label>
              <input
                id={`${idPrefix}-executor-email`}
                name="email"
                type="email"
                required
                autoComplete="email"
                value={executorEmail}
                onChange={(event) => setExecutorEmail(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-executor-password`} className={LABEL_CLASS}>
                Пароль
              </label>
              <input
                id={`${idPrefix}-executor-password`}
                name="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={executorPassword}
                onChange={(event) => setExecutorPassword(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-executor-specialization`} className={LABEL_CLASS}>
                Специализация
              </label>
              <input
                id={`${idPrefix}-executor-specialization`}
                name="specialization"
                type="text"
                required
                value={specialization}
                onChange={(event) => setSpecialization(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-executor-level`} className={LABEL_CLASS}>
                Уровень
              </label>
              <select
                id={`${idPrefix}-executor-level`}
                name="experienceLevel"
                value={experienceLevel}
                onChange={(event) => setExperienceLevel(event.target.value as ExperienceLevel)}
                className={INPUT_CLASS}
              >
                {EXPERIENCE_LEVEL_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-executor-skills`} className={LABEL_CLASS}>
                Навыки / стек (через запятую)
              </label>
              <input
                id={`${idPrefix}-executor-skills`}
                name="skills"
                type="text"
                required
                value={skillsInput}
                onChange={(event) => setSkillsInput(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                name="mentorReady"
                checked={mentorReady}
                onChange={(event) => setMentorReady(event.target.checked)}
                className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-slate-300"
              />
              <span>Готов к микропилотам с куратором</span>
            </label>

            <div>
              <label htmlFor={`${idPrefix}-executor-bio`} className={LABEL_CLASS}>
                О себе (необязательно)
              </label>
              <textarea
                id={`${idPrefix}-executor-bio`}
                name="bio"
                rows={3}
                value={bio}
                onChange={(event) => setBio(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </fieldset>

          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Зарегистрироваться как исполнитель
          </button>
        </form>
      )}

      <section
        aria-label="Демо-профили для показа"
        className="space-y-3 border-t border-slate-800 pt-4"
      >
        <h3 className="text-sm font-medium text-slate-200">Демо-профили для показа</h3>

        {demoAccountsQuery.isLoading && (
          <p className="text-xs text-slate-400">Загрузка демо-профилей...</p>
        )}

        {demoAccountsQuery.isError && (
          <p className="text-xs text-slate-400">Не удалось загрузить список демо-профилей.</p>
        )}

        {demoAccountsQuery.data && demoAccountsQuery.data.accounts.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {demoAccountsQuery.data.accounts.map((account) => (
              <li
                key={account.email}
                className="flex flex-col justify-between gap-3 rounded-md border border-slate-800 bg-slate-950/50 p-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                      {ROLE_LABELS[account.role]}
                    </span>
                    <span className="text-xs text-slate-400">{account.organizationOrTrack}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-100">{account.fullName}</p>
                  <p className="font-mono text-xs text-slate-400">{account.email}</p>
                  <p className="font-mono text-xs text-slate-400">{account.demoPassword}</p>
                </div>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleDemoLogin(account)}
                  className="self-start rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Войти демо
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

function ExecutorPhoneForm({
  send,
  verify,
  pending,
  onAuthenticated,
}: Pick<AuthPortalProps, 'onAuthenticated'> & {
  send: ReturnType<typeof useSendExecutorPhoneCode>;
  verify: ReturnType<typeof useVerifyExecutorPhoneCode>;
  pending: boolean;
}) {
  const [error, setError] = useState('');
  const sent = send.data;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const identity = { fullName: data.get('fullName'), phone: data.get('phone') };
    setError('');
    if (!sent) {
      const parsed = SendExecutorPhoneCodeRequestSchema.safeParse(identity);
      if (!parsed.success) {
        setError('Укажите ФИО и корректный номер телефона');
        return;
      }
      send.mutate(parsed.data);
      return;
    }
    const parsed = VerifyExecutorPhoneCodeRequestSchema.safeParse({
      ...identity,
      phone: sent.normalizedPhone,
      code: data.get('code'),
      personalDataConsent: data.has('consent'),
      email: data.get('email') || undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Проверьте данные');
      return;
    }
    verify.mutate(parsed.data, { onSuccess: (session) => onAuthenticated?.(session) });
  }
  const message = error || send.error?.message || verify.error?.message;
  return (
    <form onSubmit={submit} className="space-y-3 border-b border-slate-800 pb-4">
      <h2>Вход и регистрация по телефону</h2>
      <label className={LABEL_CLASS}>
        ФИО
        <input
          className={INPUT_CLASS}
          name="fullName"
          autoComplete="name"
          required
          minLength={2}
          readOnly={!!sent || pending}
        />
      </label>
      <label className={LABEL_CLASS}>
        Номер телефона
        <input
          className={INPUT_CLASS}
          name="phone"
          type="tel"
          autoComplete="tel"
          required
          readOnly={!!sent || pending}
        />
      </label>
      {sent && (
        <>
          <p className="text-sm">
            Код отправлен на {sent.normalizedPhone}. {sent.devCode && <>Демо-код: {sent.devCode}</>}
          </p>
          <label className={LABEL_CLASS}>
            Код подтверждения
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              pattern="[0-9]{4,6}"
              className={INPUT_CLASS}
            />
          </label>
          <label className={LABEL_CLASS}>
            Электронная почта (необязательно)
            <input name="email" type="email" className={INPUT_CLASS} />
          </label>
          <label className="block text-sm">
            <input name="consent" type="checkbox" required /> Согласен на обработку персональных
            данных
          </label>
          <button
            type="button"
            disabled={pending}
            className="mr-3 text-sm underline"
            onClick={() => {
              send.reset();
              verify.reset();
              setError('');
            }}
          >
            Изменить данные или запросить новый код
          </button>
        </>
      )}
      {message && <p role="alert">{message}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm disabled:opacity-50"
      >
        {sent ? 'Подтвердить и войти' : 'Получить код'}
      </button>
    </form>
  );
}
