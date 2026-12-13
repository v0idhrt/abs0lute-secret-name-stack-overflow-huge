// @role заказчик

import {
  CustomerCompanyContextSchema,
  CustomerDiagnosticBriefSchema,
  UpdateCustomerCompanySchema,
} from '@app/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { del, get } from 'idb-keyval';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useForm, useWatch } from 'react-hook-form';
import {
  businessContext,
  customerApi,
  customerErrorMessage,
  customerRequestType,
  getCustomerSessionEpoch,
  getCustomerToken,
  hasCustomerSessionTokens,
  syncCustomerBusiness,
  syncDiagnosticSession,
  useDemo,
} from '@/entities/session';
import { AttachedBrief } from '@/features/request';
import {
  type CrawlBrief,
  type CrawlStreamEvent,
  type CrawlStreamPhase,
  fetchCrawlMirror,
  parseSiteDossier,
  SiteDossier,
  type SiteDossierSnapshot,
  SiteDossierStrip,
  streamBusinessEnrich,
  WebCrawlerStage,
  type WebCrawlerStageHandle,
} from '@/features/web-crawler';
import { NavigationMode, useNavigate, useScreenPath } from '@/shared/routing/navigation';
import { useRouter } from '@/shared/routing/next-compat';
import { Action } from '@/shared/ui/flow';
import { Form, field, str, strings } from '@/shared/ui/form';
import { ArrowRight, Check, ChevronDown, FileText, LoaderCircle } from '@/shared/ui/icons';
import { Illustration } from '@/shared/ui/illustration';
import { PendingLabel } from '@/shared/ui/kit/base';
import { SelectField } from '@/shared/ui/select-field';
import { useDraft } from '@/shared/ui/use-draft';
import {
  type Answers,
  areas,
  diagnosisSchema,
  industries,
  results,
  scenario,
  stages,
  statuses,
} from '../model/diagnosis';
import s from './diagnosis.module.css';

function useContextData() {
  const { state, update, customerHydrating } = useDemo();
  const mode = useContext(NavigationMode);
  const phone = state.phone.client;
  const customer = state.customer;
  const value = (name: string) => (typeof customer[name] === 'string' ? customer[name] : '');
  const key =
    phone && state.clients[phone] && state.customerAccounts?.[phone]?.prefill !== false
      ? 'podelu:industry:' + mode + ':' + phone
      : '';
  const save = (data: typeof customer) =>
    update((draft) => {
      Object.assign(draft.customer, data);
    });
  return { customer, value, key, save, mode, update, customerHydrating };
}

function Sources() {
  const { value } = useContextData();
  return (
    <aside className={s.sources}>
      <h2>Ваш запрос</h2>
      <p>{value('segment') || 'Задача бизнеса'}</p>
      {value('problem') && <blockquote>{value('problem')}</blockquote>}
      {value('attachment') && (
        <AttachedBrief storageKey={value('attachment')} name={value('fileName')} />
      )}
      {value('website') && (
        <p>
          Сайт компании
          <br />
          <b>{value('website')}</b>
        </p>
      )}
      {value('business') && (
        <p>
          Описание бизнеса
          <br />
          <b>{value('business')}</b>
        </p>
      )}
      {value('profileIndustry') && (
        <p>
          Отрасль из профиля
          <br />
          <b>{value('profileIndustry')}</b>
        </p>
      )}
    </aside>
  );
}

export function CompanyContext() {
  const { customer, value, key, save, mode, customerHydrating } = useContextData();
  const navigate = useNavigate();
  const needsProblem = mode === 'product' && !value('problem') && !value('attachment');
  return (
    <div className={s.layout}>
      <div className={s.context}>
        <Form
          key={`${customerHydrating}:${needsProblem}`}
          draftKey={value('draftId') && value('draftId') + ':company'}
          fields={[
            ...(needsProblem
              ? [field('problem', 'Какую задачу хотите решить?', { type: 'textarea', max: 3000 })]
              : []),
            field('website', 'Сайт компании', { type: 'url' }),
            field('business', 'Чем занимается компания', { type: 'textarea' }),
          ]}
          defaults={customer}
          label="Отправить заявку"
          submit={(values) => {
            if (mode === 'product') {
              const parsed = UpdateCustomerCompanySchema.safeParse({
                website: str(values, 'website'),
                business: str(values, 'business'),
              });
              if (!parsed.success)
                return 'Укажите сайт до 255 символов и описание до 2000 символов';
              const existingDraftId = value('draftId');
              const draftId = existingDraftId || crypto.randomUUID();
              const existingProblem = value('problem');
              const enteredProblem = str(values, 'problem');
              const fallbackProblem = (
                enteredProblem ||
                existingProblem ||
                parsed.data.business ||
                value('company') ||
                parsed.data.website ||
                'Автоматизация бизнес-процессов'
              ).trim();
              const resolvedProblem =
                fallbackProblem.length >= 5 ? fallbackProblem : 'Автоматизация бизнес-процессов';
              save({
                ...parsed.data,
                ...(!existingDraftId
                  ? {
                      draftId,
                      ...(!value('sessionId') ? { onboardingDraftId: draftId } : {}),
                      segment: value('segment') || 'Есть боль, но нет решения',
                      requestType: value('requestType') || 'knows_problem',
                    }
                  : {}),
                ...(!existingProblem && !value('attachment')
                  ? {
                      problem: resolvedProblem,
                      segment: value('segment') || 'Есть боль, но нет решения',
                      requestType: value('requestType') || 'knows_problem',
                    }
                  : {}),
                analysisProfileReady: '',
                ...(parsed.data.website !== value('website') ||
                parsed.data.business !== value('business')
                  ? { siteDossier: '' }
                  : {}),
              });
              navigate('client-done');
              return;
            }
            let known = value('industry');
            try {
              if (!known && key) known = sessionStorage.getItem(key) || '';
            } catch {
              /* Optional in demo. */
            }
            save({ ...strings(values), profileIndustry: known, approval: '', confirmed: '' });
            navigate('client-done');
          }}
        />
        <p>
          Если сайта нет или он недоступен, оставьте поле пустым.
          {mode === 'viewer' &&
            ' В демоверсии мы не открываем ссылки и не читаем содержимое файлов.'}
        </p>
      </div>
      <Sources />
    </div>
  );
}

const siteStages = [
  'Заявка получена',
  'Открываем сайт компании',
  'Собираем информацию на сайте',
  'Сверяем факты о компании',
  'Формируем уточняющие вопросы',
];
type TourPhase = CrawlStreamPhase | 'done' | 'error';

// Count only the time since the site first appeared. Leave time to see the
// final shot without adding another full demo after a long traversal.
export function showcaseDelay(visibleMs: number) {
  return Math.max(4000, 12_000 - visibleMs);
}
const VIEWER_SHOWCASE_STEP_MS = 2100;

export function Analysis() {
  const { value, save, mode, update, customerHydrating } = useContextData();
  const queryClient = useQueryClient();
  const attachment = value('attachment');
  const router = useRouter();
  const next = useScreenPath()('client-brief');
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState(false);
  const [crawlEvents, setCrawlEvents] = useState<CrawlStreamEvent[]>([]);
  const [reopenedEvents, setReopenedEvents] = useState<CrawlStreamEvent[]>([]);
  const [analysisDone, setAnalysisDone] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [interactiveHold, setInteractiveHold] = useState(false);
  const [tourPhase, setTourPhase] = useState<TourPhase>('connecting');
  const traversalDone = tourPhase === 'done' || tourPhase === 'error';
  const [dossier, setDossier] = useState<SiteDossierSnapshot>();
  const [previousDossier] = useState(() => parseSiteDossier(value('siteDossier')));
  const [highlightedPin, setHighlightedPin] = useState<{ text: string; revision: number }>();
  const [autoAdvance, setAutoAdvance] = useState<{
    seconds: number;
    durationMs: number;
    deadline: number;
  }>();
  const latestDossier = useRef<SiteDossierSnapshot>(undefined);
  const lastSavedDossier = useRef(value('siteDossier'));
  const saveDossier = useRef(save);
  const hold = useRef(false);
  const crawler = useRef<WebCrawlerStageHandle>(null);
  const visibleSince = useRef<number | undefined>(undefined);
  const readPhase = useCallback((phase: TourPhase) => {
    if (phase === 'scanning' || phase === 'extracting') visibleSince.current ??= Date.now();
    setTourPhase(phase);
  }, []);
  const operation = useRef<Promise<void> | null>(null);
  const abortController = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const runId = value('onboardingDraftId') || value('draftId');
  const problemText = value('problem');
  const businessText = value('business');
  const websiteText = value('website');
  const fileNameText = value('fileName');
  const brief = useMemo<CrawlBrief>(
    () => ({
      problem: problemText || undefined,
      businessHint: businessText || undefined,
      document: fileNameText ? { filename: fileNameText } : undefined,
    }),
    [problemText, businessText, fileNameText],
  );
  const hasStream = crawlEvents.length > 0;
  const hasTraversal = hasStream || reopenedEvents.length > 0;
  const reading =
    mode === 'product' && !skipped && !traversalDone && (hasTraversal || !!websiteText);
  const ready = analysisDone && !reading;
  const showSite =
    mode === 'product' &&
    !!websiteText &&
    !crawlEvents.some((e) => e.type === 'fallback') &&
    tourPhase !== 'error';
  const labels = showSite ? siteStages : stages;
  let activeStep = step;
  if (reading && step > 0 && !error) {
    activeStep = showSite && dossier?.sections.length ? 2 : 1;
    if (showSite && tourPhase === 'extracting') activeStep = 3;
  } else if (showSite && traversalDone && step >= 2) {
    activeStep = labels.length - 1;
  }
  const snapshot = !hasStream && !dossier?.pins.length ? (previousDossier ?? dossier) : dossier;
  const readDossier = useCallback((snapshot: SiteDossierSnapshot) => {
    latestDossier.current = snapshot;
    setDossier(snapshot);
  }, []);
  useLayoutEffect(() => {
    saveDossier.current = save;
  }, [save]);
  const persistDossier = useCallback(() => {
    const latest = latestDossier.current;
    const current = !hasStream && !latest?.pins.length ? (previousDossier ?? latest) : latest;
    if (!current) return;
    const siteDossier = JSON.stringify(current);
    if (siteDossier === lastSavedDossier.current) return;
    saveDossier.current({ siteDossier });
    lastSavedDossier.current = siteDossier;
  }, [hasStream, previousDossier]);
  const continueToBrief = useCallback(() => {
    persistDossier();
    router.replace(next);
  }, [next, persistDossier, router]);
  const pauseAutoAdvance = useCallback(() => {
    hold.current = true;
    setInteractiveHold(true);
    setAutoAdvance(undefined);
  }, []);
  const { mutateAsync: analyze } = useMutation({
    mutationFn: async () => {
      if (!hasCustomerSessionTokens()) throw new Error('Войдите в аккаунт заказчика');
      if (!runId) throw new Error('Сначала заполните заявку');
      const startedEpoch = getCustomerSessionEpoch();
      const ensureCurrent = () => {
        if (getCustomerSessionEpoch() !== startedEpoch || !hasCustomerSessionTokens()) {
          throw new Error('Аккаунт заказчика изменился');
        }
      };
      let documentId = value('documentId');
      let uploadedFileName = value('fileName');
      if (attachment && !documentId) {
        try {
          const file = await get<File>(attachment);
          if (!file) throw new Error('Не удалось получить ТЗ из браузера.');
          ensureCurrent();
          const document = await customerApi.uploadDocument(file);
          ensureCurrent();
          documentId = document.id;
          uploadedFileName = document.originalName;
          save({
            attachment: 'doc:' + document.id,
            documentId,
            fileName: document.originalName,
          });
          void del(attachment).catch(() => {});
        } catch (issue) {
          setFileError(true);
          throw issue;
        }
      }
      setStep(1);
      let website = value('website');
      let business = value('business');
      const targetSig = `ready:${website}|${business}`;
      if (value('analysisProfileReady') !== targetSig) {
        let patchedWebsite = website;
        if (website || business) {
          const patched = await customerApi.updateBusinessProfile({
            website: website || undefined,
            business: business || undefined,
          });
          ensureCurrent();
          patchedWebsite = website ? (patched.profile?.website ?? website) : '';
        }
        const controller = new AbortController();
        abortController.current = controller;
        const enrichBrief: CrawlBrief = {
          problem: value('problem') || undefined,
          businessHint: business || undefined,
          document: uploadedFileName ? { filename: uploadedFileName } : undefined,
        };
        const enriched = await streamBusinessEnrich({
          token: getCustomerToken() ?? undefined,
          input: {
            website: website ? patchedWebsite : '',
            descriptionHint: business.slice(0, 1000) || undefined,
            brief: enrichBrief,
          },
          signal: controller.signal,
          onEvent: (event) => {
            setCrawlEvents((previous) => [...previous, event]);
          },
        }).catch(async (streamIssue) => {
          if (controller.signal.aborted) throw streamIssue;
          setCrawlEvents((previous) =>
            previous.at(-1)?.type === 'error'
              ? previous
              : [
                  ...previous,
                  {
                    type: 'error',
                    error: { code: 'CRAWL_INTERRUPTED', message: 'Автосбор данных прервался' },
                  },
                ],
          );
          if (!website && !business) return customerApi.businessProfile();
          return customerApi.enrichBusinessProfile({
            website: website ? patchedWebsite : '',
            descriptionHint: business.slice(0, 1000) || undefined,
          });
        });
        ensureCurrent();
        const context = businessContext(enriched);
        website = website ? context.website || patchedWebsite : '';
        business = business || context.business;
        const doneSig = `ready:${website}|${business}`;
        update((state) => {
          syncCustomerBusiness(state, enriched);
          Object.assign(state.customer, context, {
            website,
            business,
            profileIndustry: context.industry,
            analysisProfileReady: doneSig,
          });
        });
      } else if (website) {
        // Reopening a completed analysis only needs the page. Keep the saved dossier
        // and avoid repeating enrichment or creating a second diagnostic session.
        const controller = new AbortController();
        abortController.current = controller;
        const mirror = await fetchCrawlMirror({
          url: website,
          signal: controller.signal,
        }).catch(() => null);
        controller.signal.throwIfAborted();
        ensureCurrent();
        setReopenedEvents(
          mirror
            ? [
                { type: 'page', page: mirror.page },
                ...mirror.evidence.map((evidence) => ({ type: 'evidence' as const, evidence })),
                { type: 'done' },
              ]
            : [
                {
                  type: 'error',
                  error: { code: 'CRAWL_MIRROR_UNAVAILABLE', message: 'Сайт недоступен' },
                },
              ],
        );
      }
      setStep(2);
      if (!value('sessionId')) {
        const rawProblem = value('problem').trim();
        const safeRawQuery =
          rawProblem.length >= 5 || documentId
            ? rawProblem
            : (business || value('company') || website || 'Автоматизация бизнес-процессов').trim();
        const session = await customerApi.startSession({
          requestType: customerRequestType(value('segment')),
          rawQuery:
            safeRawQuery.length >= 5 || documentId
              ? safeRawQuery
              : 'Автоматизация бизнес-процессов',
          documentIds: documentId ? [documentId] : [],
          websiteUrl: website || undefined,
          businessDescription: business || undefined,
        });
        ensureCurrent();
        update((state) => syncDiagnosticSession(state, session));
        void queryClient.invalidateQueries({ queryKey: ['customer-flow'] });
      }
      setStep(stages.length - 1);
    },
  });
  useEffect(() => {
    if (mode !== 'product' || customerHydrating || error) return;
    operation.current ??= analyze();
    const current = operation.current;
    let active = true;
    void current.then(
      () => {
        if (active) setAnalysisDone(true);
      },
      (issue) => {
        if (active) setError(customerErrorMessage(issue));
      },
    );
    return () => {
      active = false;
    };
  }, [analyze, customerHydrating, error, mode]);
  useEffect(() => {
    if (customerHydrating || !snapshot || (!hasStream && !snapshot.pins.length)) return;
    const timer = setTimeout(persistDossier, 300);
    return () => clearTimeout(timer);
  }, [customerHydrating, hasStream, persistDossier, snapshot]);
  useEffect(() => {
    if (mode !== 'product' || !analysisDone) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (skipped || (reduced && (!hasTraversal || traversalDone))) {
      continueToBrief();
      return;
    }
    if (interactiveHold || !ready) {
      setAutoAdvance(undefined);
      return;
    }
    const durationMs =
      visibleSince.current === undefined ? 4000 : showcaseDelay(Date.now() - visibleSince.current);
    const deadline = Date.now() + durationMs;
    const updateCountdown = () =>
      setAutoAdvance({
        seconds: Math.max(1, Math.ceil((deadline - Date.now()) / 1000)),
        durationMs,
        deadline,
      });
    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    const timer = setTimeout(() => {
      if (!hold.current) continueToBrief();
    }, durationMs);
    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, [
    analysisDone,
    continueToBrief,
    hasTraversal,
    interactiveHold,
    mode,
    ready,
    skipped,
    traversalDone,
  ]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current) {
          abortController.current?.abort();
          abortController.current = null;
        }
      });
    };
  }, []);
  useEffect(() => {
    if (mode !== 'viewer' || error) return;
    let active = true;
    const timer = setTimeout(async () => {
      if (step === 2 && attachment) {
        try {
          if (!(await get(attachment))) throw new Error();
        } catch {
          if (active)
            setError(
              'Не удалось получить ТЗ из браузера. Повторите попытку или уточните задачу в анкете.',
            );
          return;
        }
      }
      if (!active) return;
      if (step === stages.length - 1) continueToBrief();
      else setStep(step + 1);
    }, VIEWER_SHOWCASE_STEP_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [attachment, continueToBrief, error, mode, step]);
  function retry() {
    abortController.current?.abort();
    abortController.current = null;
    operation.current = null;
    visibleSince.current = undefined;
    setCrawlEvents([]);
    setReopenedEvents([]);
    setTourPhase('connecting');
    setStep(0);
    setAnalysisDone(false);
    setSkipped(false);
    hold.current = false;
    setInteractiveHold(false);
    setAutoAdvance(undefined);
    setHighlightedPin(undefined);
    setFileError(false);
    setError('');
  }
  return (
    <div className={`${s.layout} ${s.analysis}`}>
      <section className={s.panel}>
        <div className={s.line}>
          <Illustration subject="layers" size={72} />
          <span>
            Шаг {activeStep + 1} из {labels.length}
          </span>
          <span className={s.lineStage}>{labels[activeStep]}</span>
        </div>
        <progress value={activeStep + 1} max={labels.length} aria-label="Анализ заявки" />
        <WebCrawlerStage
          events={hasStream ? crawlEvents : reopenedEvents}
          pipeline={
            analysisDone ? 'ready' : step === 0 ? 'upload' : step === 1 ? 'enrich' : 'session'
          }
          showcaseEndsAt={autoAdvance?.deadline}
          website={websiteText || undefined}
          brief={brief}
          keepPatrolling
          ref={crawler}
          onDossierChange={readDossier}
          onPhaseChange={readPhase}
          onPinRead={(text) =>
            setHighlightedPin((pin) => ({ text, revision: (pin?.revision ?? 0) + 1 }))
          }
          onInteract={pauseAutoAdvance}
          onSkip={() => setSkipped(true)}
        />
        <ol aria-live="polite">
          {labels.map((stage, index) => (
            <li key={stage} aria-current={index === activeStep && !ready ? 'step' : undefined}>
              {ready || index < activeStep ? (
                <Check size={19} />
              ) : index === activeStep && !error ? (
                <LoaderCircle className={s.spin} size={19} />
              ) : (
                <span>{index + 1}</span>
              )}
              {stage}
            </li>
          ))}
        </ol>
        {error && (
          <div role="alert">
            {error}
            <div className={s.actions}>
              <button type="button" onClick={retry}>
                Повторить
              </button>
              {(mode === 'viewer' || (fileError && value('problem').length >= 5)) && (
                <button
                  type="button"
                  onClick={() => {
                    save({ attachment: '', fileName: '', documentId: '' });
                    retry();
                  }}
                >
                  Продолжить без файла
                </button>
              )}
            </div>
          </div>
        )}
        <small>
          {mode === 'viewer' && 'Демонстрация анализа. '}Вопросы подбираются по вашим ответам.
        </small>
      </section>
      <div className={s.side}>
        <SiteDossier
          snapshot={snapshot}
          ready={ready}
          interactiveHold={interactiveHold}
          autoAdvance={ready ? autoAdvance : undefined}
          highlightedPin={highlightedPin}
          onContinue={continueToBrief}
          onInteract={pauseAutoAdvance}
          onRemovePin={(index) => crawler.current?.unpin(index)}
        />
      </div>
    </div>
  );
}

function watchStep(refresh: () => void) {
  window.addEventListener('hashchange', refresh);
  return () => window.removeEventListener('hashchange', refresh);
}

export function Brief() {
  const { value, mode, customerHydrating } = useContextData();
  const real = mode === 'product';
  const sessionId = value('sessionId');
  if (real && !customerHydrating && !sessionId) {
    return (
      <section className={s.panel}>
        <h2>Анализ заявки ещё не завершён</h2>
        <p>Запустите анализ заявки, чтобы подготовить вопросы брифа и сохранить проект.</p>
        <div className={s.actions}>
          <Action primary to={value('draftId') ? 'client-done' : 'client-company'}>
            Запустить анализ заявки
          </Action>
        </div>
      </section>
    );
  }
  return <BriefForm key={`${customerHydrating}:${sessionId}`} />;
}

function BriefForm() {
  const { customer, value, key, save, mode, update, customerHydrating } = useContextData();
  const serializedDossier = value('siteDossier');
  const siteDossier = useMemo(() => parseSiteDossier(serializedDossier), [serializedDossier]);
  const queryClient = useQueryClient();
  const { mutateAsync: submitBrief } = useMutation({
    mutationFn: async (answers: Answers) => {
      const sessionId = value('sessionId');
      if (!sessionId) throw new Error('Сначала отправьте заявку на анализ');
      const scale = CustomerCompanyContextSchema.shape.scale.safeParse(value('scale'));
      const session = await customerApi.submitBrief(sessionId, {
        ...answers,
        system: CustomerDiagnosticBriefSchema.shape.system.parse(answers.system),
        software: answers.system === 'Да' ? answers.software : '',
        website: value('website') || undefined,
        business: value('business') || undefined,
        company: value('company') || undefined,
        scale: scale.data || undefined,
      });
      const workspace = await customerApi.businessProfile().catch(() => undefined);
      return { session, workspace };
    },
  });
  const navigate = useNavigate();
  const path = scenario(value('segment'));
  const known = value('industry') || value('profileIndustry');
  const form = useForm<Answers>({
    resolver: zodResolver(diagnosisSchema),
    defaultValues: {
      industry: known,
      areas: Array.isArray(customer.areas) ? customer.areas : [],
      priority: value('priority'),
      system: value('system'),
      software: value('software'),
      expected: value('expected'),
      additional: value('additional'),
    },
  });
  const draft = useDraft(value('draftId') && value('draftId') + ':brief', form);
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isReady, isSubmitting },
  } = form;
  const [system, priority, industry] = useWatch({
    control,
    name: ['system', 'priority', 'industry'],
  });
  const hash = useSyncExternalStore(
    watchStep,
    () => window.location.hash.slice(1),
    () => '',
  );
  const questions: (keyof Answers)[] = [
    'industry',
    'priority',
    'areas',
    'system',
    'expected',
    'additional',
  ];
  if (system === 'Да') questions.splice(4, 0, 'software');
  if (known && hash !== 'industry') questions.shift();
  const index = Math.max(
    0,
    questions.findIndex((q) => q === hash),
  );
  const current = questions[index];
  const last = index === questions.length - 1;
  const go = (field: keyof Answers) => {
    window.location.hash = field;
  };

  const issue = (field: keyof Answers) =>
    errors[field] && <small role="alert">{errors[field].message}</small>;
  const options = (
    name: 'areas' | 'priority' | 'system',
    title: string,
    items: readonly string[],
  ) => (
    <fieldset aria-invalid={!!errors[name]}>
      <legend>{title}</legend>
      <div className={s.choices}>
        {items.map((item) => (
          <label key={item}>
            <input
              type={name === 'areas' ? 'checkbox' : 'radio'}
              value={item}
              {...register(name, {
                onChange:
                  name === 'system'
                    ? (event) => {
                        if (event.target.value !== 'Да') setValue('software', '');
                      }
                    : undefined,
              })}
            />
            {item}
          </label>
        ))}
      </div>
      {issue(name)}
    </fieldset>
  );
  return (
    <div
      className={s.interview}
      data-site-dossier={
        Boolean(
          siteDossier?.slots.some((slot) => slot.values.length) || siteDossier?.pins.length,
        ) || undefined
      }
    >
      <details className={s.request}>
        <summary>
          <FileText size={18} />
          Мой запрос
          <ChevronDown size={16} />
        </summary>
        <Sources />
      </details>
      {siteDossier && <SiteDossierStrip snapshot={siteDossier} />}
      <form
        className={s.panel + ' ' + s.wizard}
        aria-busy={isSubmitting || customerHydrating}
        noValidate
        method="post"
        onSubmit={async (event) => {
          event.preventDefault();
          if (isSubmitting || customerHydrating) return;
          if (!last) {
            if (await form.trigger(current, { shouldFocus: true })) go(questions[index + 1]);
            return;
          }
          await handleSubmit(
            async (answers) => {
              if (mode === 'product') {
                try {
                  const { session, workspace } = await submitBrief(answers);
                  update((state) => {
                    if (workspace) syncCustomerBusiness(state, workspace);
                    syncDiagnosticSession(state, session, workspace?.documents);
                  });
                  void queryClient.invalidateQueries({ queryKey: ['customer-flow'] });
                  draft.clear();
                  navigate('client-review');
                } catch (issue) {
                  form.setError('root', {
                    message: customerErrorMessage(
                      issue,
                      'Не удалось получить результат диагностики. Ответы остались в форме. Нажмите «Проверить информацию» ещё раз.',
                    ),
                  });
                }
                return;
              }
              const context = [
                'problem',
                'fileName',
                'website',
                'business',
                'profileIndustry',
              ].filter((field) => value(field));
              const resetChats = Object.fromEntries(
                Object.keys(customer)
                  .filter((id) => id.startsWith('chat:'))
                  .map((id) => [id, []]),
              );
              save({
                ...resetChats,
                ...results(value('problem'), answers),
                contextSources: context,
                confirmed: '',
                approval: '',
                causes: [],
                targets: [],
                reasons: [],
                aiNeeds: [],
                picked: [],
                industrySource:
                  answers.industry === value('profileIndustry') ? 'Профиль' : 'Анкета',
              });
              try {
                if (key) sessionStorage.setItem(key, answers.industry);
              } catch {
                /* Optional in demo. */
              }
              draft.clear();
              navigate('client-review');
            },
            (invalid) => {
              const first = questions.find((field) => invalid[field]);
              if (first) go(first);
            },
          )(event);
        }}
      >
        <div className={s.line}>
          <span aria-live="polite">
            Вопрос {index + 1} из {questions.length}
          </span>
          {known && current !== 'industry' && (
            <button type="button" disabled={isSubmitting} onClick={() => go('industry')}>
              Отрасль · {industry}
            </button>
          )}
        </div>
        <div className={s.progress} aria-hidden="true">
          {questions.map((item, i) => (
            <span key={item} data-active={i <= index} />
          ))}
        </div>
        <div key={current} className={s.question} aria-live="polite">
          {current === 'industry' && (
            // biome-ignore lint/a11y/noLabelWithoutControl: the label wraps the SelectField rendered below
            <label>
              В какой отрасли работает компания?
              <SelectField {...register('industry')} aria-invalid={!!errors.industry}>
                <option value="">Выберите отрасль</option>
                {(industry && !industries.includes(industry)
                  ? [...industries, industry]
                  : industries
                ).map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </SelectField>
              {issue('industry')}
            </label>
          )}
          {current === 'priority' && options('priority', path.question, path.options)}
          {current === 'areas' && options('areas', 'Какие области затрагивает задача?', areas)}
          {current === 'system' &&
            options('system', 'Используете ли вы сейчас ИТ-систему для этой задачи?', statuses)}
          {current === 'software' && (
            <label>
              Какую систему используете? (необязательно)
              <input
                {...register('software')}
                maxLength={200}
                placeholder="Например, 1С или Битрикс24"
              />
            </label>
          )}
          {current === 'expected' && (
            <label>
              {path.result}
              <textarea
                {...register('expected')}
                maxLength={1500}
                aria-invalid={!!errors.expected}
                placeholder={
                  priority === 'Выручка'
                    ? 'Например, увеличить средний чек на 10%'
                    : 'Например, сократить обработку заявки с 30 до 5 минут'
                }
              />
              {issue('expected')}
            </label>
          )}
          {current === 'additional' && (
            <label>
              Дополнительные проблемы (необязательно)
              <textarea
                {...register('additional')}
                readOnly={isSubmitting}
                maxLength={1500}
                placeholder="Каждую проблему начните с новой строки"
              />
            </label>
          )}
        </div>
        {(errors.root || draft.warning) && (
          <small role={errors.root ? 'alert' : 'status'}>
            {errors.root?.message || draft.warning}
          </small>
        )}
        <div className={s.line}>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => (index ? go(questions[index - 1]) : navigate('client-company'))}
          >
            Назад
          </button>
          <button
            type="submit"
            className={s.submit}
            aria-busy={isSubmitting || customerHydrating}
            disabled={!isReady || isSubmitting || customerHydrating}
          >
            {isSubmitting || customerHydrating ? (
              <PendingLabel>{isSubmitting ? 'Проверяем ответы…' : 'Загружаем бриф…'}</PendingLabel>
            ) : (
              <>
                {last ? 'Проверить информацию' : 'Далее'} <ArrowRight size={19} />
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
