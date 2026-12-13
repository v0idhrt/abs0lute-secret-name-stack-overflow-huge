// @role заказчик, исполнитель

import { useMutation } from '@tanstack/react-query';
import { useContext, useEffect, useRef, useState } from 'react';
import type { Order } from '@/entities/order';
import {
  ContractorApiError,
  CustomerApiError,
  clearContractorTokens,
  clearCustomerTokens,
  contractorApi,
  contractorErrorMessage,
  customerApi,
  customerErrorMessage,
  getContractorRefreshToken,
  getContractorToken,
  getCustomerRefreshToken,
  getCustomerToken,
  hydrateContractorState,
  hydrateCustomerState,
  loadContractorWorkspace,
  loadCustomerSession,
  setContractorSessionTokens,
  setCustomerSessionTokens,
  startCustomerProjectDraft,
  useDemo,
  useHasContractorSessionTokens,
  useHasCustomerSessionTokens,
} from '@/entities/session';
import { NavigationMode, useNavigate, useScreenPath } from '@/shared/routing/navigation';
import { Link, useRouter } from '@/shared/routing/next-compat';
import { Action, Frame } from '@/shared/ui/flow';
import { Form, field, str } from '@/shared/ui/form';
import { PendingLabel } from '@/shared/ui/kit/base';
import { clearDraft } from '@/shared/ui/use-draft';
import { issueCode, signIn } from '../model/challenge';
import s from './challenge.module.css';

function needsContractorOnboarding(
  account:
    | {
        company?: string;
        verification?: string;
        profile?: Record<string, string | string[]>;
      }
    | undefined,
): boolean {
  if (!account?.company) return true;
  if (
    account.verification === 'draft' ||
    account.verification === 'unresolved' ||
    account.verification === 'none'
  ) {
    const p = account.profile ?? {};
    const hasAbout = typeof p.about === 'string' && p.about.trim().length > 0;
    const hasServices = Array.isArray(p.services) && p.services.length > 0;
    if (!hasAbout || !hasServices) return true;
  }
  return false;
}

export function PhoneAuth({
  role,
  stage,
  responseOrder,
}: {
  role: 'client' | 'provider';
  stage: 'phone' | 'code' | 'register';
  responseOrder?: Order;
}) {
  const { state, account, customerHydrating, contractorHydrating, update } = useDemo();
  const navigate = useNavigate();
  const provider = role === 'provider';
  const mode = useContext(NavigationMode);
  const real = mode === 'product';
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const hasCustomerSession = useHasCustomerSessionTokens();
  const hasContractorSession = useHasContractorSessionTokens();
  const api = provider ? contractorApi : customerApi;
  const errorMessage = provider ? contractorErrorMessage : customerErrorMessage;
  const savedChallenge = state.challenges?.[role];
  const challenge = real && !savedChallenge?.requestId ? undefined : savedChallenge;
  const [error, setError] = useState('');
  const { mutateAsync: requestOtp, isPending: requesting } = useMutation({
    mutationFn: api.requestOtp,
  });
  const { mutateAsync: verifyOtp } = useMutation({
    mutationFn: ({ phone, code }: { phone: string; code: string }) => api.verifyOtp(phone, code),
  });
  const { mutateAsync: register } = useMutation({ mutationFn: api.register });
  const { mutateAsync: hydrateCustomer, isPending: hydrating } = useMutation({
    mutationFn: ({ token, preferred }: { token?: string; preferred?: string }) =>
      loadCustomerSession(token, preferred),
  });
  const { mutateAsync: hydrateContractor } = useMutation({
    mutationFn: loadContractorWorkspace,
  });
  const loginAttempt = useRef<{
    phone: string;
    code: string;
    token: string;
    refreshToken?: string;
  }>(null);
  const registrationAttempt = useRef<{
    verificationToken: string;
    token: string;
    refreshToken?: string;
  }>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const path = useScreenPath();
  const router = useRouter();
  const order = provider ? responseOrder : undefined;
  const verified = state.confirmed[role];
  const [now, tick] = useState(Date.now);
  const deadline = challenge?.expiresAt;
  useEffect(() => {
    if (!deadline || stage !== 'code') return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [stage, deadline]);
  useEffect(() => {
    if (!real || stage !== 'phone' || demoBusy) return;
    if (!provider) {
      if (customerHydrating || !state.phone.client || !hasCustomerSession) return;
      if (state.pendingRequest) {
        update((draft) => {
          if (draft.pendingRequest) startCustomerProjectDraft(draft, draft.pendingRequest);
        });
        clearDraft(mode, 'request');
        router.replace(path('client-company'));
      } else {
        router.replace(path('client-dashboard'));
      }
      return;
    }
    if (contractorHydrating || !state.contractor || !hasContractorSession) return;
    if (order) {
      update((draft) => {
        draft.orderId = order.id;
      });
      router.replace(
        path(account?.verification === 'approved' ? 'provider-response' : 'provider-verification'),
      );
      return;
    }
    router.replace(
      path(needsContractorOnboarding(account) ? 'provider-profile' : 'provider-market'),
    );
  }, [
    account,
    contractorHydrating,
    customerHydrating,
    demoBusy,
    hasContractorSession,
    hasCustomerSession,
    mode,
    order,
    path,
    provider,
    real,
    router,
    stage,
    state.contractor,
    state.pendingRequest,
    state.phone.client,
    update,
  ]);
  function finish() {
    if (!provider && state.pendingRequest) clearDraft(mode, 'request');
  }
  async function sendCode(phone: string) {
    const issued = await requestOtp('+' + phone);
    update((draft) => {
      draft.challenges ??= {};
      draft.challenges[role] = {
        phone,
        request: provider ? undefined : draft.pendingRequest?.draftId,
        requestId: issued.requestId,
        devCode: issued.devCode,
        expiresAt: Date.parse(issued.expiresAt),
        retryAt: Date.now() + issued.retryAfterSeconds * 1000,
      };
      delete draft.confirmed[role];
      if (provider) delete draft.providerVerificationToken;
      else delete draft.customerVerificationToken;
    });
    tick(Date.now());
  }
  async function signInContractor(token: string, refreshToken?: string) {
    setContractorSessionTokens(refreshToken ? { token, refreshToken } : { token });
    try {
      const data = await hydrateContractor();
      update((draft) => {
        hydrateContractorState(draft, data);
        delete draft.challenges?.provider;
        delete draft.confirmed.provider;
        delete draft.providerVerificationToken;
      });
      return data;
    } catch (issue) {
      clearContractorTokens();
      throw issue;
    }
  }
  async function signInCustomer(
    token: string,
    refreshToken: string | undefined,
    phone: string,
    intent: 'login' | 'register' | 'demo',
  ) {
    const preferred = state.customer.sessionId;
    const data = await hydrateCustomer({
      token,
      preferred:
        state.phone.client === phone && typeof preferred === 'string' ? preferred : undefined,
    });
    setCustomerSessionTokens(refreshToken ? { token, refreshToken } : { token });
    update((draft) => {
      hydrateCustomerState(draft, data, intent !== 'demo');
      delete draft.challenges?.client;
      delete draft.confirmed.client;
      delete draft.customerVerificationToken;
    });
    if (intent !== 'demo') finish();
    navigate(
      intent === 'register' || (intent === 'login' && state.pendingRequest)
        ? 'client-company'
        : 'client-dashboard',
    );
  }
  async function demoLogin() {
    setError('');
    setDemoBusy(true);
    const phone = provider ? '79000000001' : '79000000000';
    try {
      const current = provider ? getContractorToken() : getCustomerToken();
      let token = loginAttempt.current?.phone === phone ? loginAttempt.current.token : undefined;
      let refreshToken =
        loginAttempt.current?.phone === phone ? loginAttempt.current.refreshToken : undefined;
      if (!token && current && (provider ? !!state.contractor : state.phone.client === phone)) {
        token = current;
        refreshToken = provider
          ? (getContractorRefreshToken() ?? undefined)
          : (getCustomerRefreshToken() ?? undefined);
      }
      if (!token) {
        try {
          await requestOtp('+' + phone);
        } catch (issue) {
          const code = issue instanceof Error && 'code' in issue ? issue.code : undefined;
          if (code !== 'OTP_RETRY_COOLDOWN') throw issue;
        }
        const result = await verifyOtp({ phone: '+' + phone, code: '1234' });
        if (result.status !== 'authenticated') throw new Error('Демоаккаунт недоступен');
        token = result.token;
        refreshToken = result.refreshToken;
        loginAttempt.current = { phone, code: '1234', token, refreshToken };
      }
      if (provider) {
        await signInContractor(token, refreshToken);
        navigate('provider-portfolio');
      } else {
        await signInCustomer(token, refreshToken, phone, 'demo');
      }
    } catch (issue) {
      if (
        (issue instanceof CustomerApiError || issue instanceof ContractorApiError) &&
        issue.status === 401
      ) {
        loginAttempt.current = null;
        if (provider) clearContractorTokens();
        else clearCustomerTokens();
      }
      setError(errorMessage(issue));
    } finally {
      setDemoBusy(false);
    }
  }
  const authPath = (step: 'provider-login' | 'provider-code' | 'provider-register') =>
    path(step) + (order ? '?respond=' + encodeURIComponent(order.id) : '');
  const login = provider ? (
    <Link className="secondary" href={authPath('provider-login')}>
      Изменить номер
    </Link>
  ) : (
    <Action to="client-login">Изменить номер</Action>
  );
  if (stage === 'phone') {
    const demoShortcut = (
      <a
        className={isDemoUi ? 'primary' : 'secondary'}
        href={path(provider ? 'provider-portfolio' : 'client-dashboard') + (real ? '' : '?demo=1')}
        aria-disabled={real && (demoBusy || requesting || hydrating) ? true : undefined}
        onClick={
          real
            ? (event) => {
                event.preventDefault();
                if (!demoBusy && !requesting && !hydrating) void demoLogin();
              }
            : undefined
        }
      >
        {demoBusy ? (
          <PendingLabel>Открываем демо…</PendingLabel>
        ) : isDemoUi ? (
          provider ? (
            'Войти в демо · 16 кейсов'
          ) : (
            'Войти в демо · 12 заказов'
          )
        ) : (
          'Войти в демо-аккаунт'
        )}
      </a>
    );
    return (
      <Frame
        auth
        role={role}
        title={order ? 'Вход и регистрация' : 'Вход по телефону'}
        intro={
          order
            ? 'Для отклика на «' +
              order.title +
              '» подтвердите номер. Если вы впервые на платформе, поможем создать профиль.'
            : isDemoUi
              ? provider
                ? 'Демовход +7 900 000-00-01. Другой номер открывает регистрацию.'
                : error || 'Демовход +7 900 000-00-00. Другой номер открывает регистрацию.'
              : error || 'Введите номер телефона для входа или регистрации.'
        }
      >
        {isDemoUi && demoShortcut}
        <Form
          fields={[
            field('phone', 'Номер телефона', {
              type: 'tel',
              required: true,
              autoComplete: 'tel',
              max: 24,
            }),
          ]}
          label="Получить код"
          pendingLabel="Отправляем код…"
          submit={async (v) => {
            const digits = str(v, 'phone').replace(/\D/g, '');
            const phone =
              digits.length === 10
                ? '7' + digits
                : /^[78]\d{10}$/.test(digits)
                  ? '7' + digits.slice(1)
                  : '';
            if (!phone) return 'Введите российский номер телефона из 10 или 11 цифр';
            if (real) {
              if (demoBusy) return 'Подождите завершения входа';
              try {
                await sendCode(phone);
              } catch (issue) {
                return errorMessage(issue);
              }
            } else update((draft) => issueCode(draft, role, phone));
            if (provider) router.push(authPath('provider-code'));
            else navigate('client-code');
          }}
        >
          <Action to={provider ? 'home-provider' : 'home-client'}>
            {!provider && state.pendingRequest ? 'Вернуться к заявке' : 'На главную'}
          </Action>
        </Form>
        {!isDemoUi && demoShortcut}
      </Frame>
    );
  }
  if (stage === 'code') {
    if (!challenge)
      return (
        <Frame auth role={role} title={verified ? 'Телефон подтверждён' : 'Запросите код'}>
          {verified && order ? (
            <Link className="primary" href={authPath('provider-register')}>
              Продолжить регистрацию
            </Link>
          ) : (
            verified && (
              <Action primary to={provider ? 'provider-register' : 'client-name'}>
                Продолжить регистрацию
              </Action>
            )
          )}
          {login}
        </Frame>
      );
    const { phone, expiresAt, retryAt, code, devCode } = challenge;
    const wait = Math.max(0, Math.ceil((retryAt - now) / 1000));
    const expired = now >= expiresAt;
    return (
      <Frame
        auth
        role={role}
        title="Подтвердите телефон"
        intro={
          isDemoUi
            ? 'Номер +' + phone + '. SMS в деморежиме не отправляется.'
            : 'Номер +' + phone + '.'
        }
      >
        <div className={s.status}>
          <strong role="status">
            {error ||
              (expired
                ? 'Срок действия кода истёк'
                : (real ? devCode : code)
                  ? (isDemoUi ? 'Демокод ' : 'Код подтверждения: ') +
                    (real ? devCode : code) +
                    ' · действует 3 минуты'
                  : 'Введите код из SMS')}
          </strong>
          <button
            type="button"
            disabled={!!wait || requesting || hydrating}
            onClick={async () => {
              setError('');
              if (real) {
                try {
                  await sendCode(phone);
                } catch (issue) {
                  setError(errorMessage(issue));
                }
              } else {
                tick(Date.now());
                update((draft) => issueCode(draft, role, phone));
              }
            }}
          >
            {requesting ? (
              <PendingLabel>Отправляем код…</PendingLabel>
            ) : wait ? (
              'Повторный запрос через ' + wait + ' с'
            ) : (
              'Получить новый код'
            )}
          </button>
        </div>
        <Form
          key={expiresAt}
          fields={[
            field('code', 'Код подтверждения', {
              type: 'otp',
              required: true,
              autoComplete: 'one-time-code',
            }),
          ]}
          label="Подтвердить"
          pendingLabel="Проверяем код…"
          submit={async (v) => {
            const entered = str(v, 'code');
            if (!provider && challenge.request !== state.pendingRequest?.draftId)
              return 'Заявка сменилась. Запросите код заново.';
            if (real) {
              if (requesting) return 'Подождите отправки нового кода';
              setError('');
              try {
                const attempt = loginAttempt.current;
                if (attempt?.phone === phone && attempt.code === entered) {
                  if (provider) {
                    const workspace = await signInContractor(attempt.token, attempt.refreshToken);
                    const needsProfile =
                      !workspace.profile.displayName ||
                      (workspace.profile.verificationStatus === 'draft' &&
                        (!workspace.profile.shortDescription?.trim() ||
                          !workspace.profile.services.length));
                    navigate(needsProfile ? 'provider-profile' : 'provider-market');
                  } else await signInCustomer(attempt.token, attempt.refreshToken, phone, 'login');
                  return;
                }
                if (Date.now() >= expiresAt) return 'Получите новый код';
                const result = await verifyOtp({ phone: '+' + phone, code: entered });
                if (result.status === 'registration_required') {
                  update((draft) => {
                    draft.confirmed[role] = phone;
                    if (provider) draft.providerVerificationToken = result.verificationToken;
                    else draft.customerVerificationToken = result.verificationToken;
                    delete draft.challenges?.[role];
                  });
                  if (provider) router.push(authPath('provider-register'));
                  else navigate('client-name');
                  return;
                }
                loginAttempt.current = {
                  phone,
                  code: entered,
                  token: result.token,
                  refreshToken: result.refreshToken,
                };
                if (provider) {
                  const workspace = await signInContractor(result.token, result.refreshToken);
                  const needsProfile =
                    !workspace.profile.displayName ||
                    (workspace.profile.verificationStatus === 'draft' &&
                      (!workspace.profile.shortDescription?.trim() ||
                        !workspace.profile.services.length));
                  navigate(needsProfile ? 'provider-profile' : 'provider-market');
                } else await signInCustomer(result.token, result.refreshToken, phone, 'login');
              } catch (issue) {
                const message = errorMessage(issue);
                const codeIssue =
                  issue instanceof CustomerApiError || issue instanceof ContractorApiError;
                return codeIssue && issue.code === 'INVALID_VERIFICATION_CODE'
                  ? { fields: { code: message } }
                  : message;
              }
              return;
            }
            if (Date.now() >= expiresAt) return 'Получите новый код';
            if (entered !== code) return { fields: { code: 'Код не совпал' } };
            const account = state.accounts[phone];
            const existing = provider ? !!account : !!state.clients[phone];
            update((draft) => {
              if (existing) {
                signIn(draft, role, phone);
                if (order) draft.orderId = order.id;
              } else {
                draft.confirmed[role] = phone;
                delete draft.challenges?.[role];
              }
            });
            if (existing) finish();
            if (!existing && provider) router.push(authPath('provider-register'));
            else if (!existing) navigate('client-name');
            else if (!provider) navigate('client-company');
            else if (!account.company) navigate('provider-profile');
            else if (!order) navigate('provider-market');
            else
              navigate(
                account.verification === 'approved' ? 'provider-response' : 'provider-verification',
              );
          }}
        >
          {login}
        </Form>
      </Frame>
    );
  }
  if (!verified)
    return (
      <Frame auth role={role} title="Сначала подтвердите телефон">
        {login}
      </Frame>
    );
  return (
    <Frame auth role={role} title="Регистрация" intro="Введите имя после подтверждения телефона.">
      <Form
        fields={[
          field('name', 'ФИО', {
            required: true,
            autoComplete: 'name',
            max: 120,
          }),
          ...(provider
            ? [
                field('email', 'Электронная почта', { type: 'email' }),
                field(
                  'consent',
                  isDemoUi
                    ? 'Согласен на обработку данных в деморежиме'
                    : 'Согласен на обработку персональных данных',
                  {
                    type: 'check',
                    required: true,
                  },
                ),
              ]
            : []),
        ]}
        label="Продолжить"
        pendingLabel="Создаём аккаунт…"
        submit={async (v) => {
          const phone = state.confirmed[role];
          const name = str(v, 'name');
          if (real) {
            const verificationToken = provider
              ? state.providerVerificationToken
              : state.customerVerificationToken;
            if (!phone || !verificationToken) return 'Подтвердите номер телефона повторно';
            try {
              const attempt = registrationAttempt.current;
              const email = str(v, 'email');
              const registered =
                attempt?.verificationToken === verificationToken
                  ? { token: attempt.token, refreshToken: attempt.refreshToken }
                  : await register({
                      verificationToken,
                      fullName: name,
                      ...(provider && email ? { email } : {}),
                    });
              registrationAttempt.current = {
                verificationToken,
                token: registered.token,
                refreshToken: registered.refreshToken,
              };
              if (provider) {
                await signInContractor(registered.token, registered.refreshToken);
                navigate('provider-profile');
              } else
                await signInCustomer(registered.token, registered.refreshToken, phone, 'register');
            } catch (issue) {
              return errorMessage(issue);
            }
            return;
          }
          if (!phone || (provider ? state.accounts[phone] : state.clients[phone]))
            return 'Подтвердите номер телефона повторно';
          update((draft) => {
            if (provider) {
              draft.accounts[phone] = {
                name,
                company: '',
                identity: crypto.randomUUID(),
                verification: 'none',
                profile: { email: str(v, 'email') },
                legal: {},
                cases: [],
                responses: {},
                threads: {},
                projects: {},
              };
            } else draft.clients[phone] = name;
            signIn(draft, role, phone);
            if (order) draft.orderId = order.id;
          });
          finish();
          navigate(provider ? 'provider-profile' : 'client-company');
        }}
      >
        {login}
      </Form>
    </Frame>
  );
}
