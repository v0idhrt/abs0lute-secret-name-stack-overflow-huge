import {
  type EligiblePartnerProject,
  type ListPartnerCasesQuery,
  PARTNER_CASE_OUTCOME_STATUS_LABELS,
  PARTNER_CASE_STAGE_LABELS,
  PARTNER_CASE_STAGE_ORDER,
  PARTNER_COMMISSION_POLICY_STATUS_LABELS,
  PARTNER_CUSTOMER_CONSENT_STATUS_LABELS,
  PARTNER_EXPERTISE_TRIGGER_LABELS,
  PARTNER_INTERACTION_MODEL_DESCRIPTIONS,
  PARTNER_INTERACTION_MODEL_ECOSYSTEM_PRIORITY,
  PARTNER_INTERACTION_MODEL_LABELS,
  PARTNER_MONETIZATION_MODEL_LABELS,
  PARTNER_TYPE_LABELS,
  type PartnerCase,
  type PartnerCaseOutcomeStatus,
  type PartnerCaseStage,
  type PartnerCommissionPolicyStatus,
  type PartnerCustomerConsentStatus,
  type PartnerExpertiseTrigger,
  type PartnerInteractionModel,
  type PartnerMonetizationModel,
  type PartnerProfile,
} from '@app/shared';
import { type FormEvent, useId, useState } from 'react';
import {
  ActionState,
  Area,
  BADGE,
  BUTTON,
  BUTTON_SECONDARY,
  Field,
  formatDateTime,
  formatRub,
  PANEL,
  QueryState,
  Select,
  SUBPANEL,
} from './ui';
import {
  useAlignPartnerCaseTerms,
  useConnectPartnerToCase,
  useCreatePartnerCase,
  useEligiblePartnerProjects,
  useMatchPartnerToCase,
  usePartnerCaseDetail,
  usePartnerCases,
  usePartnerRegistry,
  useRecordPartnerCaseOutcome,
  useSendAnonymizedLead,
  useTransitionPartnerCase,
  useUpdatePartnerLeadBrief,
} from './use-partner-network';

const ACTOR_ROLE_LABELS: Record<PartnerCase['auditLog'][number]['actorRole'], string> = {
  curator: 'Куратор',
  manager: 'Менеджер',
  customer: 'Заказчик',
  system: 'Система',
};

const INTERACTION_MODEL_SELECT_OPTIONS: Record<PartnerInteractionModel, string> = {
  expert_involvement: `${PARTNER_INTERACTION_MODEL_LABELS.expert_involvement} (приоритет №1 · остаётся в экосистеме)`,
  joint_delivery: `${PARTNER_INTERACTION_MODEL_LABELS.joint_delivery} (приоритет №2 · остаётся в экосистеме)`,
  referral_transfer: `${PARTNER_INTERACTION_MODEL_LABELS.referral_transfer} (приоритет №3 · выход из экосистемы)`,
};

function CreateCaseForm({
  token,
  prefillProject,
  onClearPrefill,
  onCreated,
}: {
  token: string;
  prefillProject: EligiblePartnerProject | null;
  onClearPrefill: () => void;
  onCreated: (caseId: string) => void;
}) {
  const createMutation = useCreatePartnerCase(token);
  const [projectTitle, setProjectTitle] = useState(prefillProject?.projectTitle ?? '');
  const [expertiseTrigger, setExpertiseTrigger] = useState<PartnerExpertiseTrigger>(
    prefillProject?.suggestedTrigger ?? 'narrow_industry_specificity',
  );
  const [expertiseReason, setExpertiseReason] = useState(
    prefillProject
      ? `Проект «${prefillProject.projectTitle}» (${prefillProject.industry}) требует отраслевой экспертизы.`
      : '',
  );
  const [industry, setIndustry] = useState(prefillProject?.industry ?? '');
  const [requiredExpertise, setRequiredExpertise] = useState('');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const response = await createMutation.mutateAsync({
        diagnosticSessionId: prefillProject ? prefillProject.sessionId : null,
        ...(projectTitle.trim() ? { projectTitle: projectTitle.trim() } : {}),
        expertiseTrigger,
        expertiseReason: expertiseReason.trim(),
        ...(industry.trim() || requiredExpertise.trim()
          ? {
              leadBriefOverrides: {
                ...(industry.trim() ? { industry: industry.trim() } : {}),
                ...(requiredExpertise.trim()
                  ? { requiredExpertise: requiredExpertise.trim() }
                  : {}),
              },
            }
          : {}),
      });
      onCreated(response.partnerCase.id);
      onClearPrefill();
    } catch {
      // Rendered by ActionState
    }
  };

  return (
    <form
      aria-label="Создание партнёрского кейса"
      onSubmit={(event) => void handleSubmit(event)}
      className={SUBPANEL}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="font-medium text-slate-100">
          {prefillProject
            ? `Создать партнёрский кейс по проекту «${prefillProject.projectTitle}»`
            : 'Создать партнёрский кейс вручную (без сессии диагностики)'}
        </h5>
        <button type="button" className={BUTTON_SECONDARY} onClick={onClearPrefill}>
          Закрыть
        </button>
      </div>

      {prefillProject && (
        <p className="text-slate-400">
          Сессия диагностики: <span className="font-mono">{prefillProject.sessionId}</span> ·
          Обезличенный бриф соберётся автоматически с PII-санитизацией.
        </p>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <Field
          label="Название проекта / кейса"
          minLength={2}
          maxLength={240}
          required={!prefillProject}
          value={projectTitle}
          onChange={setProjectTitle}
        />
        <Select
          label="Триггер отраслевой экспертизы"
          value={expertiseTrigger}
          onChange={(value) => setExpertiseTrigger(value as PartnerExpertiseTrigger)}
          options={PARTNER_EXPERTISE_TRIGGER_LABELS}
        />
      </div>

      <Area
        label="Обоснование потребности в отраслевой экспертизе *"
        required
        minLength={5}
        maxLength={2000}
        value={expertiseReason}
        onChange={setExpertiseReason}
      />

      <div className="grid gap-2 sm:grid-cols-2">
        <Field
          label="Уточнение отрасли для брифа (необязательно)"
          maxLength={200}
          value={industry}
          onChange={setIndustry}
        />
        <Field
          label="Требуемая экспертиза (необязательно)"
          maxLength={1500}
          value={requiredExpertise}
          onChange={setRequiredExpertise}
        />
      </div>

      <button type="submit" disabled={createMutation.isPending} className={BUTTON}>
        {createMutation.isPending ? 'Создание кейса...' : 'Создать партнёрский кейс'}
      </button>
      <ActionState action={createMutation} success="Партнёрский кейс создан" />
    </form>
  );
}

function LeadBriefEditor({ token, partnerCase }: { token: string; partnerCase: PartnerCase }) {
  const briefMutation = useUpdatePartnerLeadBrief(token, partnerCase.id);
  const [editing, setEditing] = useState(false);

  const [industry, setIndustry] = useState(partnerCase.leadBrief.industry);
  const [businessScale, setBusinessScale] = useState(partnerCase.leadBrief.businessScale);
  const [identifiedProblem, setIdentifiedProblem] = useState(
    partnerCase.leadBrief.identifiedProblem,
  );
  const [primaryDiagnosticSummary, setPrimaryDiagnosticSummary] = useState(
    partnerCase.leadBrief.primaryDiagnosticSummary,
  );
  const [customerGoals, setCustomerGoals] = useState(partnerCase.leadBrief.customerGoals);
  const [budgetRange, setBudgetRange] = useState(partnerCase.leadBrief.budgetRange);
  const [timelineExpectation, setTimelineExpectation] = useState(
    partnerCase.leadBrief.timelineExpectation,
  );
  const [requiredExpertise, setRequiredExpertise] = useState(
    partnerCase.leadBrief.requiredExpertise,
  );

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await briefMutation.mutateAsync({
        industry: industry.trim(),
        businessScale: businessScale.trim(),
        identifiedProblem: identifiedProblem.trim(),
        primaryDiagnosticSummary: primaryDiagnosticSummary.trim(),
        customerGoals: customerGoals.trim(),
        budgetRange: budgetRange.trim(),
        timelineExpectation: timelineExpectation.trim(),
        requiredExpertise: requiredExpertise.trim(),
      });
      setEditing(false);
    } catch {
      // Rendered by ActionState
    }
  };

  return (
    <section aria-label="Обезличенный квалифицированный бриф (8 полей)" className={SUBPANEL}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h5 className="font-medium text-slate-100">
            1. Обезличенный квалифицированный бриф (8 полей)
          </h5>
          <span className={BADGE}>
            {partnerCase.leadBrief.sanitizedFromPii
              ? `PII-санитизация выполнена (скрыто: ${partnerCase.leadBrief.redactedItemsCount})`
              : 'Требует проверки PII'}
          </span>
        </div>
        <button
          type="button"
          className={BUTTON_SECONDARY}
          onClick={() => setEditing((prev) => !prev)}
        >
          {editing ? 'Отменить редактирование' : 'Редактировать бриф'}
        </button>
      </div>

      <p className="text-slate-400">{partnerCase.leadBrief.confidentialityNotice}</p>

      {editing ? (
        <form onSubmit={(event) => void handleSave(event)} className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Отрасль" required minLength={2} value={industry} onChange={setIndustry} />
            <Field
              label="Масштаб бизнеса"
              required
              minLength={2}
              value={businessScale}
              onChange={setBusinessScale}
            />
            <Field
              label="Бюджет"
              required
              minLength={2}
              value={budgetRange}
              onChange={setBudgetRange}
            />
            <Field
              label="Сроки"
              required
              minLength={2}
              value={timelineExpectation}
              onChange={setTimelineExpectation}
            />
          </div>
          <Area
            label="Выявленная проблема"
            required
            minLength={5}
            rows={2}
            value={identifiedProblem}
            onChange={setIdentifiedProblem}
          />
          <Area
            label="Результаты первичной диагностики"
            required
            minLength={5}
            rows={2}
            value={primaryDiagnosticSummary}
            onChange={setPrimaryDiagnosticSummary}
          />
          <Area
            label="Цели заказчика"
            required
            minLength={3}
            rows={2}
            value={customerGoals}
            onChange={setCustomerGoals}
          />
          <Area
            label="Необходимая экспертиза"
            required
            minLength={3}
            rows={2}
            value={requiredExpertise}
            onChange={setRequiredExpertise}
          />
          <button type="submit" disabled={briefMutation.isPending} className={BUTTON}>
            {briefMutation.isPending
              ? 'Сохранение и PII-санитизация...'
              : 'Сохранить обезличенный бриф'}
          </button>
          <ActionState
            action={briefMutation}
            success="Обезличенный бриф обновлён и санитизирован"
          />
        </form>
      ) : (
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Отрасль</dt>
            <dd>{partnerCase.leadBrief.industry}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Масштаб бизнеса</dt>
            <dd>{partnerCase.leadBrief.businessScale}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Выявленная проблема</dt>
            <dd>{partnerCase.leadBrief.identifiedProblem}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Результаты первичной диагностики</dt>
            <dd>{partnerCase.leadBrief.primaryDiagnosticSummary}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Цели заказчика</dt>
            <dd>{partnerCase.leadBrief.customerGoals}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Необходимая экспертиза</dt>
            <dd>{partnerCase.leadBrief.requiredExpertise}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Бюджет</dt>
            <dd>{partnerCase.leadBrief.budgetRange}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Сроки</dt>
            <dd>{partnerCase.leadBrief.timelineExpectation}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

function CaseWorkflowForms({
  token,
  partnerCase,
  activePartners,
}: {
  token: string;
  partnerCase: PartnerCase;
  activePartners: PartnerProfile[];
}) {
  const idPrefix = useId();

  const matchMutation = useMatchPartnerToCase(token, partnerCase.id);
  const sendLeadMutation = useSendAnonymizedLead(token, partnerCase.id);
  const alignTermsMutation = useAlignPartnerCaseTerms(token, partnerCase.id);
  const connectMutation = useConnectPartnerToCase(token, partnerCase.id);
  const transitionMutation = useTransitionPartnerCase(token, partnerCase.id);
  const outcomeMutation = useRecordPartnerCaseOutcome(token, partnerCase.id);

  // Step 2: Match partner
  const [matchMode, setMatchMode] = useState<'existing_partner' | 'new_partner_search'>(
    partnerCase.searchMode ?? 'existing_partner',
  );
  const [selectedPartnerId, setSelectedPartnerId] = useState(
    partnerCase.partnerId ?? activePartners[0]?.id ?? '',
  );
  const [searchBrief, setSearchBrief] = useState(partnerCase.newPartnerSearchBrief ?? '');
  const [matchNote, setMatchNote] = useState('');

  // Step 3: Send anonymized lead
  const [deliveryChannelNote, setDeliveryChannelNote] = useState('');

  // Step 4: Align terms
  const [interactionModel, setInteractionModel] = useState<PartnerInteractionModel>(
    partnerCase.interactionModel ?? 'expert_involvement',
  );
  const [ecosystemExitReason, setEcosystemExitReason] = useState(
    partnerCase.ecosystemExitReason ?? '',
  );
  const [monetizationModel, setMonetizationModel] = useState<PartnerMonetizationModel>(
    partnerCase.monetization.model,
  );
  const [commissionPolicyStatus, setCommissionPolicyStatus] =
    useState<PartnerCommissionPolicyStatus>(partnerCase.monetization.commissionPolicyStatus);
  const [agreedTermsNote, setAgreedTermsNote] = useState(
    partnerCase.monetization.agreedTermsNote ?? '',
  );
  const [estimatedDealValueRaw, setEstimatedDealValueRaw] = useState(
    partnerCase.monetization.estimatedDealValueRub !== null
      ? String(partnerCase.monetization.estimatedDealValueRub)
      : '',
  );
  const [expectedRevenueNote, setExpectedRevenueNote] = useState(
    partnerCase.monetization.expectedRevenueNote ?? '',
  );
  const [requestCustomerConsent, setRequestCustomerConsent] = useState(true);
  const [alignNote, setAlignNote] = useState('');
  const [alignError, setAlignError] = useState<string | null>(null);

  // Step 6: Connect partner
  const [startDiagnosticsImmediately, setStartDiagnosticsImmediately] = useState(false);
  const [connectNote, setConnectNote] = useState('');

  // Step 7: Transitions
  const [returnSummary, setReturnSummary] = useState(
    partnerCase.expertDiagnosticSummaryForPlatform ?? '',
  );
  const [transitionNote, setTransitionNote] = useState('');

  // Step 8: Outcome + RAG insight
  const [outcomeStatus, setOutcomeStatus] = useState<PartnerCaseOutcomeStatus>(
    partnerCase.outcome?.status ?? 'diagnostic_completed_returned',
  );
  const [outcomeSummary, setOutcomeSummary] = useState(partnerCase.outcome?.summary ?? '');
  const [returnedToPlatform, setReturnedToPlatform] = useState(
    partnerCase.outcome?.returnedToPlatform ?? true,
  );
  const [customerFeedback, setCustomerFeedback] = useState(
    partnerCase.outcome?.customerFeedback ?? '',
  );
  const [partnerFeedback, setPartnerFeedback] = useState(
    partnerCase.outcome?.partnerFeedback ?? '',
  );
  const [curatorEvaluationNote, setCuratorEvaluationNote] = useState(
    partnerCase.outcome?.curatorEvaluationNote ?? '',
  );
  const [outcomeMonetizationStatus, setOutcomeMonetizationStatus] =
    useState<PartnerCommissionPolicyStatus>(partnerCase.monetization.commissionPolicyStatus);
  const [includeInsight, setIncludeInsight] = useState(
    Boolean(partnerCase.outcome?.methodologyInsight),
  );
  const [insightIndustry, setInsightIndustry] = useState(
    partnerCase.outcome?.methodologyInsight?.industry ?? partnerCase.leadBrief.industry,
  );
  const [insightProblemPattern, setInsightProblemPattern] = useState(
    partnerCase.outcome?.methodologyInsight?.problemPattern ?? '',
  );
  const [insightRecommendedApproach, setInsightRecommendedApproach] = useState(
    partnerCase.outcome?.methodologyInsight?.recommendedApproach ?? '',
  );
  const [insightTakeaways, setInsightTakeaways] = useState(
    partnerCase.outcome?.methodologyInsight?.diagnosticTakeaways ?? '',
  );
  const [publishToDiagnosticRag, setPublishToDiagnosticRag] = useState(
    partnerCase.outcome?.methodologyInsight?.publishedToDiagnosticRag ?? true,
  );

  const partnerOptions: Record<string, string> = { '': 'Выберите активного партнёра' };
  for (const partner of activePartners) {
    partnerOptions[partner.id] =
      `${partner.displayName} (${partner.industries.slice(0, 2).join(', ')})`;
  }

  const handleMatchSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await matchMutation.mutateAsync({
        mode: matchMode,
        ...(matchMode === 'existing_partner'
          ? { partnerId: selectedPartnerId || null }
          : { searchBrief: searchBrief.trim() || null }),
        ...(matchNote.trim() ? { curatorNote: matchNote.trim() } : {}),
      });
      setMatchNote('');
    } catch {
      // Rendered by ActionState
    }
  };

  const handleSendLead = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await sendLeadMutation.mutateAsync({
        ...(selectedPartnerId && !partnerCase.partnerId ? { partnerId: selectedPartnerId } : {}),
        ...(deliveryChannelNote.trim() ? { deliveryChannelNote: deliveryChannelNote.trim() } : {}),
      });
      setDeliveryChannelNote('');
    } catch {
      // Rendered by ActionState
    }
  };

  const handleAlignTerms = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAlignError(null);
    if (interactionModel === 'referral_transfer' && !ecosystemExitReason.trim()) {
      setAlignError(
        'Для модели «Реферальная передача» обязательно укажите обоснование выхода из экосистемы платформы.',
      );
      return;
    }

    const estimatedDealValueRub = estimatedDealValueRaw.trim()
      ? Number.parseInt(estimatedDealValueRaw.trim(), 10)
      : null;

    try {
      await alignTermsMutation.mutateAsync({
        interactionModel,
        ecosystemExitReason: ecosystemExitReason.trim() || null,
        monetizationModel,
        commissionPolicyStatus,
        agreedTermsNote: agreedTermsNote.trim() || null,
        estimatedDealValueRub:
          estimatedDealValueRub !== null && Number.isFinite(estimatedDealValueRub)
            ? estimatedDealValueRub
            : null,
        expectedRevenueNote: expectedRevenueNote.trim() || null,
        requestCustomerConsent,
        ...(alignNote.trim() ? { curatorNote: alignNote.trim() } : {}),
      });
      setAlignNote('');
    } catch {
      // Rendered by ActionState
    }
  };

  const handleConnect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await connectMutation.mutateAsync({
        startDiagnosticsImmediately,
        ...(connectNote.trim() ? { curatorNote: connectNote.trim() } : {}),
      });
      setConnectNote('');
    } catch {
      // Rendered by ActionState
    }
  };

  const handleTransition = async (
    targetStage:
      | 'expert_diagnostics_in_progress'
      | 'returned_to_platform'
      | 'transferred_to_partner',
  ) => {
    try {
      await transitionMutation.mutateAsync({
        targetStage,
        ...(targetStage === 'returned_to_platform' && returnSummary.trim()
          ? { expertDiagnosticSummaryForPlatform: returnSummary.trim() }
          : {}),
        ...(transitionNote.trim() ? { curatorNote: transitionNote.trim() } : {}),
      });
      setTransitionNote('');
    } catch {
      // Rendered by ActionState
    }
  };

  const handleRecordOutcome = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await outcomeMutation.mutateAsync({
        status: outcomeStatus,
        summary: outcomeSummary.trim(),
        returnedToPlatform,
        customerFeedback: customerFeedback.trim() || null,
        partnerFeedback: partnerFeedback.trim() || null,
        curatorEvaluationNote: curatorEvaluationNote.trim() || null,
        monetizationStatus: outcomeMonetizationStatus,
        methodologyInsight: includeInsight
          ? {
              industry: insightIndustry.trim(),
              problemPattern: insightProblemPattern.trim(),
              recommendedApproach: insightRecommendedApproach.trim(),
              diagnosticTakeaways: insightTakeaways.trim(),
              publishToDiagnosticRag,
            }
          : null,
      });
    } catch {
      // Rendered by ActionState
    }
  };

  const consentGranted = partnerCase.customerConsentStatus === 'granted';
  const partnerConnected = Boolean(partnerCase.partnerConnectedAt);
  const canTransferReferral =
    partnerConnected &&
    consentGranted &&
    partnerCase.interactionModel === 'referral_transfer' &&
    Boolean(partnerCase.ecosystemExitReason?.trim());

  return (
    <div className="space-y-3">
      {/* Step 2: Match partner */}
      <form
        aria-label="Подбор партнёра к кейсу"
        onSubmit={(event) => void handleMatchSubmit(event)}
        className={SUBPANEL}
      >
        <h5 className="font-medium text-slate-100">2. Подбор партнёра к кейсу</h5>
        <div className="flex flex-wrap gap-3">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name={`${idPrefix}-match-mode`}
              checked={matchMode === 'existing_partner'}
              onChange={() => setMatchMode('existing_partner')}
            />
            <span>Действующий активный партнёр из реестра</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name={`${idPrefix}-match-mode`}
              checked={matchMode === 'new_partner_search'}
              onChange={() => setMatchMode('new_partner_search')}
            />
            <span>Поиск нового партнёра под кейс</span>
          </label>
        </div>

        {matchMode === 'existing_partner' ? (
          <>
            <Select
              label="Активный партнёр"
              value={selectedPartnerId}
              onChange={setSelectedPartnerId}
              options={partnerOptions}
            />
            {activePartners.length === 0 && (
              <p className="text-amber-300">
                Нет активных партнёров. Верифицируйте партнёра во вкладке «Реестр партнёров».
              </p>
            )}
          </>
        ) : (
          <Area
            label="Критерии поиска нового профильного партнёра"
            rows={2}
            maxLength={2000}
            value={searchBrief}
            onChange={setSearchBrief}
            placeholder="Отрасль, узкая специализация, требуемый опыт и география"
          />
        )}

        <Field
          label="Заметка куратора (необязательно)"
          maxLength={1500}
          value={matchNote}
          onChange={setMatchNote}
        />

        <button
          type="submit"
          disabled={
            matchMutation.isPending || (matchMode === 'existing_partner' && !selectedPartnerId)
          }
          className={BUTTON}
        >
          {matchMode === 'existing_partner'
            ? 'Подобрать действующего партнёра'
            : 'Запустить поиск нового партнёра'}
        </button>
        <ActionState action={matchMutation} success="Подбор партнёра сохранён" />
      </form>

      {/* Step 3: Send anonymized lead */}
      <form
        aria-label="Передача обезличенного квалифицированного кейса"
        onSubmit={(event) => void handleSendLead(event)}
        className={SUBPANEL}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="font-medium text-slate-100">
            3. Передача обезличенного квалифицированного кейса партнёру
          </h5>
          {partnerCase.leadSentAt && (
            <span className={BADGE}>Передан: {formatDateTime(partnerCase.leadSentAt)}</span>
          )}
        </div>
        <p className="text-slate-400">
          Партнёру передаётся только обезличенный бриф из 8 полей без контактов заказчика.
          {partnerCase.partnerDisplayName
            ? ` Получатель: ${partnerCase.partnerDisplayName}.`
            : ' Сначала подберите активного партнёра.'}
        </p>
        <Field
          label="Комментарий к передаче / каналу связи с партнёром (необязательно)"
          maxLength={1000}
          value={deliveryChannelNote}
          onChange={setDeliveryChannelNote}
          placeholder="Например: бриф отправлен партнёру по почте / в Telegram"
        />
        <button
          type="submit"
          disabled={sendLeadMutation.isPending || (!partnerCase.partnerId && !selectedPartnerId)}
          className={BUTTON}
        >
          {sendLeadMutation.isPending ? 'Отправка брифа...' : 'Передать обезличенный кейс партнёру'}
        </button>
        <ActionState
          action={sendLeadMutation}
          success="Обезличенный кейс передан партнёру (контакты заказчика скрыты)"
        />
      </form>

      {/* Step 4: Align terms */}
      <form
        aria-label="Согласование модели взаимодействия и условий"
        onSubmit={(event) => void handleAlignTerms(event)}
        className={SUBPANEL}
      >
        <h5 className="font-medium text-slate-100">
          4. Согласование модели взаимодействия и индивидуальных условий
        </h5>

        <Select
          label="Модель взаимодействия (приоритет сохранения в экосистеме)"
          value={interactionModel}
          onChange={(value) => setInteractionModel(value as PartnerInteractionModel)}
          options={INTERACTION_MODEL_SELECT_OPTIONS}
        />
        <p className="text-slate-400">
          Приоритет №{PARTNER_INTERACTION_MODEL_ECOSYSTEM_PRIORITY[interactionModel].priorityRank}:{' '}
          {PARTNER_INTERACTION_MODEL_DESCRIPTIONS[interactionModel]}
        </p>

        {interactionModel === 'referral_transfer' && (
          <Area
            label="Обоснование выхода кейса из экосистемы платформы (обязательно для реферальной передачи) *"
            required
            rows={2}
            maxLength={1500}
            value={ecosystemExitReason}
            onChange={setEcosystemExitReason}
            placeholder="Почему полная передача проекта партнёру лучше соответствует интересам заказчика"
          />
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Select
            label="Модель монетизации (открытые комиссии в MVP)"
            value={monetizationModel}
            onChange={(value) => setMonetizationModel(value as PartnerMonetizationModel)}
            options={PARTNER_MONETIZATION_MODEL_LABELS}
          />
          <Select
            label="Статус индивидуальных условий"
            value={commissionPolicyStatus}
            onChange={(value) => setCommissionPolicyStatus(value as PartnerCommissionPolicyStatus)}
            options={PARTNER_COMMISSION_POLICY_STATUS_LABELS}
          />
        </div>

        <Area
          label="Индивидуальные условия взаимодействия и вознаграждения"
          rows={2}
          maxLength={2000}
          value={agreedTermsNote}
          onChange={setAgreedTermsNote}
          placeholder="Индивидуальная договорённость по формату работы и вознаграждению"
        />

        <div className="grid gap-2 sm:grid-cols-2">
          <Field
            label="Оценка бюджета сделки, ₽ (необязательно)"
            type="number"
            min={0}
            value={estimatedDealValueRaw}
            onChange={setEstimatedDealValueRaw}
          />
          <Field
            label="Комментарий по ожидаемому доходу (необязательно)"
            maxLength={500}
            value={expectedRevenueNote}
            onChange={setExpectedRevenueNote}
          />
        </div>

        <Field
          label="Заметка куратора (необязательно)"
          maxLength={1500}
          value={alignNote}
          onChange={setAlignNote}
        />

        <label
          htmlFor={`${idPrefix}-request-consent`}
          className="flex cursor-pointer items-center gap-2 text-xs"
        >
          <input
            id={`${idPrefix}-request-consent`}
            type="checkbox"
            checked={requestCustomerConsent}
            onChange={(event) => setRequestCustomerConsent(event.target.checked)}
          />
          <span>Запросить согласие заказчика на передачу контактных данных партнёру</span>
        </label>

        {alignError && (
          <p role="alert" className="text-amber-300">
            {alignError}
          </p>
        )}

        <button
          type="submit"
          disabled={alignTermsMutation.isPending || !partnerCase.partnerId}
          className={BUTTON}
        >
          {alignTermsMutation.isPending
            ? 'Сохранение условий...'
            : 'Сохранить модель и условия взаимодействия'}
        </button>
        <ActionState action={alignTermsMutation} success="Условия взаимодействия согласованы" />
      </form>

      {/* Step 5: Customer consent & revealed contacts */}
      <section aria-label="Статус согласия заказчика и раскрытые контакты" className={SUBPANEL}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="font-medium text-slate-100">
            5. Шлюз согласия заказчика на раскрытие контактов
          </h5>
          <span className={BADGE}>
            {PARTNER_CUSTOMER_CONSENT_STATUS_LABELS[partnerCase.customerConsentStatus]}
          </span>
        </div>

        <p className="text-slate-400">
          Запрошено: {formatDateTime(partnerCase.customerConsentRequestedAt)} · Решение:{' '}
          {formatDateTime(partnerCase.customerConsentDecidedAt)}
        </p>
        {partnerCase.customerConsentNote && (
          <p className="text-slate-300">Комментарий заказчика: {partnerCase.customerConsentNote}</p>
        )}

        {consentGranted && partnerCase.revealedCustomerContacts ? (
          <section
            aria-label="Раскрытые контакты заказчика"
            className="space-y-1 rounded border border-emerald-700/60 bg-emerald-950/30 p-2.5"
          >
            <p className="font-medium text-emerald-200">
              Контакты заказчика раскрыты после явного согласия (
              {formatDateTime(partnerCase.revealedCustomerContacts.revealedAt)})
            </p>
            <p>
              Компания: <strong>{partnerCase.revealedCustomerContacts.companyName}</strong> ·
              Контактное лицо: <strong>{partnerCase.revealedCustomerContacts.contactName}</strong>
            </p>
            <p>
              Email: {partnerCase.revealedCustomerContacts.email ?? '—'} · Телефон:{' '}
              {partnerCase.revealedCustomerContacts.phone ?? '—'} · Сайт:{' '}
              {partnerCase.revealedCustomerContacts.companyWebsite ?? '—'}
            </p>
            {partnerCase.revealedCustomerContacts.sharedConfidentialNote && (
              <p>
                Конфиденциальная заметка заказчика:{' '}
                {partnerCase.revealedCustomerContacts.sharedConfidentialNote}
              </p>
            )}
          </section>
        ) : (
          <p className="text-slate-400">
            Контактные данные заказчика скрыты до получения явного согласия заказчика в его проекте.
          </p>
        )}
      </section>

      {/* Step 6: Connect partner */}
      <form
        aria-label="Подключение партнёра к кейсу"
        onSubmit={(event) => void handleConnect(event)}
        className={SUBPANEL}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="font-medium text-slate-100">6. Подключение партнёра к кейсу</h5>
          {partnerCase.partnerConnectedAt && (
            <span className={BADGE}>
              Подключён: {formatDateTime(partnerCase.partnerConnectedAt)}
            </span>
          )}
        </div>

        {!consentGranted && (
          <p
            role="status"
            className="rounded border border-amber-700/70 bg-amber-950/40 p-2 text-amber-200"
          >
            Предупреждение: заказчик ещё не дал согласие на раскрытие контактов. Подключение
            партнёра будет заблокировано сервером до получения согласия заказчика.
          </p>
        )}

        <label
          htmlFor={`${idPrefix}-start-diag`}
          className="flex cursor-pointer items-center gap-2 text-xs"
        >
          <input
            id={`${idPrefix}-start-diag`}
            type="checkbox"
            checked={startDiagnosticsImmediately}
            onChange={(event) => setStartDiagnosticsImmediately(event.target.checked)}
          />
          <span>Сразу начать экспертную диагностику / совместную работу</span>
        </label>

        <Field
          label="Заметка куратора при подключении (необязательно)"
          maxLength={1500}
          value={connectNote}
          onChange={setConnectNote}
        />

        <button
          type="submit"
          disabled={connectMutation.isPending || !partnerCase.partnerId}
          className={BUTTON}
        >
          {connectMutation.isPending ? 'Подключение...' : 'Подключить партнёра к кейсу'}
        </button>
        <ActionState action={connectMutation} success="Партнёр подключён к кейсу" />
      </form>

      {/* Step 7: Stage transitions */}
      <section aria-label="Переходы стадий кейса" className={SUBPANEL}>
        <h5 className="font-medium text-slate-100">
          7. Экспертная диагностика, возврат на платформу или реферальная передача
        </h5>

        {partnerCase.expertDiagnosticSummaryForPlatform && (
          <div className="rounded border border-slate-700 bg-slate-900/70 p-2">
            <p className="font-medium text-slate-100">
              Резюме, переданное обратно на платформу (
              {formatDateTime(partnerCase.returnedToPlatformAt)}):
            </p>
            <p className="whitespace-pre-wrap text-slate-300">
              {partnerCase.expertDiagnosticSummaryForPlatform}
            </p>
          </div>
        )}

        <Area
          label="Резюме отраслевой диагностики для возврата на платформу"
          rows={2}
          maxLength={3000}
          value={returnSummary}
          onChange={setReturnSummary}
          placeholder="Выводы отраслевого эксперта, уточнённые требования и рекомендации для продолжения работы на платформе"
        />

        <Field
          label="Заметка куратора к переходу (необязательно)"
          maxLength={1500}
          value={transitionNote}
          onChange={setTransitionNote}
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON_SECONDARY}
            disabled={transitionMutation.isPending || !partnerConnected || !consentGranted}
            onClick={() => void handleTransition('expert_diagnostics_in_progress')}
          >
            Начать экспертную диагностику
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={transitionMutation.isPending || !partnerConnected || !consentGranted}
            onClick={() => void handleTransition('returned_to_platform')}
          >
            Вернуть кейс на платформу после диагностики
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            disabled={transitionMutation.isPending || !canTransferReferral}
            onClick={() => void handleTransition('transferred_to_partner')}
          >
            Полная передача проекта партнёру
          </button>
        </div>
        <ActionState action={transitionMutation} success="Стадия кейса обновлена" />
      </section>

      {/* Step 8: Record outcome & RAG insight */}
      <form
        aria-label="Фиксация результата сотрудничества"
        onSubmit={(event) => void handleRecordOutcome(event)}
        className={SUBPANEL}
      >
        <h5 className="font-medium text-slate-100">
          8. Фиксация результата сотрудничества и отраслевой инсайт (RAG)
        </h5>

        {partnerCase.outcome && (
          <div className="space-y-1 rounded border border-slate-700 bg-slate-900/70 p-2.5">
            <p className="font-medium text-slate-100">
              Зафиксирован итог: {PARTNER_CASE_OUTCOME_STATUS_LABELS[partnerCase.outcome.status]}
            </p>
            <p>{partnerCase.outcome.summary}</p>
            <p className="text-slate-400">
              Зафиксировал: {partnerCase.outcome.recordedByCuratorName} ·{' '}
              {formatDateTime(partnerCase.outcome.recordedAt)}
            </p>
            {partnerCase.outcome.methodologyInsight && (
              <p className="text-emerald-300">
                Отраслевой инсайт ({partnerCase.outcome.methodologyInsight.industry})
                {partnerCase.outcome.methodologyInsight.ragCaseId
                  ? ` · Опубликован в диагностический RAG: ${partnerCase.outcome.methodologyInsight.ragCaseId}`
                  : ' · Сохранён без публикации в RAG'}
              </p>
            )}
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Select
            label="Статус результата"
            value={outcomeStatus}
            onChange={(value) => setOutcomeStatus(value as PartnerCaseOutcomeStatus)}
            options={PARTNER_CASE_OUTCOME_STATUS_LABELS}
          />
          <Select
            label="Статус взаиморасчётов"
            value={outcomeMonetizationStatus}
            onChange={(value) =>
              setOutcomeMonetizationStatus(value as PartnerCommissionPolicyStatus)
            }
            options={PARTNER_COMMISSION_POLICY_STATUS_LABELS}
          />
        </div>

        <Area
          label="Резюме результата сотрудничества *"
          required
          minLength={5}
          maxLength={3000}
          rows={2}
          value={outcomeSummary}
          onChange={setOutcomeSummary}
        />

        <label
          htmlFor={`${idPrefix}-outcome-returned`}
          className="flex cursor-pointer items-center gap-2 text-xs"
        >
          <input
            id={`${idPrefix}-outcome-returned`}
            type="checkbox"
            checked={returnedToPlatform}
            onChange={(event) => setReturnedToPlatform(event.target.checked)}
          />
          <span>Кейс возвращён на платформу после отраслевой экспертизы</span>
        </label>

        <div className="grid gap-2 sm:grid-cols-3">
          <Area
            label="Обратная связь заказчика"
            rows={2}
            maxLength={1500}
            value={customerFeedback}
            onChange={setCustomerFeedback}
          />
          <Area
            label="Обратная связь партнёра"
            rows={2}
            maxLength={1500}
            value={partnerFeedback}
            onChange={setPartnerFeedback}
          />
          <Area
            label="Оценка куратора"
            rows={2}
            maxLength={1500}
            value={curatorEvaluationNote}
            onChange={setCuratorEvaluationNote}
          />
        </div>

        <label
          htmlFor={`${idPrefix}-include-insight`}
          className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-200"
        >
          <input
            id={`${idPrefix}-include-insight`}
            type="checkbox"
            checked={includeInsight}
            onChange={(event) => setIncludeInsight(event.target.checked)}
          />
          <span>Добавить обезличенный отраслевой инсайт для методологии диагностики (RAG)</span>
        </label>

        {includeInsight && (
          <div className="space-y-2 rounded border border-slate-800 bg-slate-900/60 p-2.5">
            <Field
              label="Отрасль инсайта *"
              required
              minLength={2}
              maxLength={160}
              value={insightIndustry}
              onChange={setInsightIndustry}
            />
            <Area
              label="Обезличенный паттерн проблемы *"
              required
              minLength={5}
              maxLength={1500}
              rows={2}
              value={insightProblemPattern}
              onChange={setInsightProblemPattern}
            />
            <Area
              label="Рекомендованный подход *"
              required
              minLength={5}
              maxLength={1500}
              rows={2}
              value={insightRecommendedApproach}
              onChange={setInsightRecommendedApproach}
            />
            <Area
              label="Выводы для методологии диагностики *"
              required
              minLength={5}
              maxLength={2000}
              rows={2}
              value={insightTakeaways}
              onChange={setInsightTakeaways}
            />
            <label
              htmlFor={`${idPrefix}-publish-rag`}
              className="flex cursor-pointer items-center gap-2 text-xs"
            >
              <input
                id={`${idPrefix}-publish-rag`}
                type="checkbox"
                checked={publishToDiagnosticRag}
                onChange={(event) => setPublishToDiagnosticRag(event.target.checked)}
              />
              <span>Опубликовать обезличенный инсайт в базу прецедентов диагностики (RAG)</span>
            </label>
          </div>
        )}

        <button type="submit" disabled={outcomeMutation.isPending} className={BUTTON}>
          {outcomeMutation.isPending ? 'Сохранение результата...' : 'Зафиксировать результат кейса'}
        </button>
        <ActionState action={outcomeMutation} success="Результат сотрудничества зафиксирован" />
      </form>
    </div>
  );
}

function PartnerCaseDetailPanel({
  token,
  caseId,
  activePartners,
}: {
  token: string;
  caseId: string;
  activePartners: PartnerProfile[];
}) {
  const detailQuery = usePartnerCaseDetail(token, caseId);

  if (detailQuery.isPending || detailQuery.error) {
    return <QueryState query={detailQuery} />;
  }

  const { partnerCase, matchedPartner } = detailQuery.data;

  return (
    <section aria-label={`Партнёрский кейс ${partnerCase.caseNumber}`} className={PANEL}>
      <header className="space-y-2 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="font-semibold text-slate-100">
              {partnerCase.caseNumber} · {partnerCase.projectTitle}
            </h4>
            <p className="text-xs text-slate-400">
              Этап {PARTNER_CASE_STAGE_ORDER[partnerCase.stage]}/8 ·{' '}
              {PARTNER_EXPERTISE_TRIGGER_LABELS[partnerCase.expertiseTrigger]}
              {partnerCase.assignedCuratorName
                ? ` · Куратор: ${partnerCase.assignedCuratorName}`
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className={BADGE}>{PARTNER_CASE_STAGE_LABELS[partnerCase.stage]}</span>
            <span className={BADGE}>
              {PARTNER_CUSTOMER_CONSENT_STATUS_LABELS[partnerCase.customerConsentStatus]}
            </span>
            <span className={BADGE}>
              {partnerCase.keepsCaseInEcosystem
                ? 'Сохраняется в экосистеме'
                : 'Реферальная передача'}
            </span>
          </div>
        </div>
        <p className="text-xs text-slate-300">
          <span className="text-slate-400">Основание:</span> {partnerCase.expertiseReason}
        </p>
        {matchedPartner && (
          <p className="text-xs text-slate-300">
            <span className="text-slate-400">Подобранный партнёр:</span>{' '}
            <strong>{matchedPartner.displayName}</strong> (
            {matchedPartner.partnerTypes.map((type) => PARTNER_TYPE_LABELS[type]).join(', ')}) ·
            Монетизация: {PARTNER_MONETIZATION_MODEL_LABELS[partnerCase.monetization.model]} ·
            Оценка сделки: {formatRub(partnerCase.monetization.estimatedDealValueRub)}
          </p>
        )}
      </header>

      <LeadBriefEditor
        key={`brief-${partnerCase.id}-${partnerCase.updatedAt}`}
        token={token}
        partnerCase={partnerCase}
      />

      <CaseWorkflowForms
        key={`workflow-${partnerCase.id}-${partnerCase.updatedAt}`}
        token={token}
        partnerCase={partnerCase}
        activePartners={activePartners}
      />

      {/* Step 9: Audit log */}
      <section aria-label="Журнал аудита партнёрского кейса" className={SUBPANEL}>
        <h5 className="font-medium text-slate-100">
          9. Журнал аудита ({partnerCase.auditLog.length})
        </h5>
        <ol className="space-y-1.5">
          {partnerCase.auditLog.map((entry) => (
            <li
              key={entry.id}
              className="rounded border border-slate-800 bg-slate-900/60 p-2 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>
                  {entry.actorName} ({ACTOR_ROLE_LABELS[entry.actorRole]}) ·{' '}
                  {PARTNER_CASE_STAGE_LABELS[entry.stage]}
                </span>
                <span>{formatDateTime(entry.createdAt)}</span>
              </div>
              <p className="mt-1 text-slate-200">{entry.note}</p>
            </li>
          ))}
        </ol>
      </section>
    </section>
  );
}

export function PartnerCasesSection({ token }: { token: string }) {
  const [stageFilter, setStageFilter] = useState('');
  const [consentFilter, setConsentFilter] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [prefillProject, setPrefillProject] = useState<EligiblePartnerProject | null>(null);

  const filters: ListPartnerCasesQuery = {
    ...(stageFilter ? { stage: stageFilter as PartnerCaseStage } : {}),
    ...(consentFilter ? { consentStatus: consentFilter as PartnerCustomerConsentStatus } : {}),
    ...(modelFilter ? { interactionModel: modelFilter as PartnerInteractionModel } : {}),
  };

  const eligibleQuery = useEligiblePartnerProjects(token);
  const casesQuery = usePartnerCases(token, filters);
  const activePartnersQuery = usePartnerRegistry(token, { verificationStatus: 'active' });

  const eligibleProjects = eligibleQuery.data?.projects ?? [];
  const cases = casesQuery.data?.cases ?? [];
  const activePartners = activePartnersQuery.data?.partners ?? [];

  return (
    <section aria-label="Кейсы отраслевой экспертизы" className="space-y-4">
      {/* Eligible diagnostic projects */}
      <section aria-label="Проекты диагностики для отраслевой экспертизы" className={SUBPANEL}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-medium text-slate-100">
            Проекты диагностики, доступные для привлечения партнёров ({eligibleProjects.length})
          </h4>
          <button
            type="button"
            className={BUTTON}
            onClick={() => {
              setPrefillProject(null);
              setShowCreateForm((prev) => !prev);
            }}
          >
            {showCreateForm && !prefillProject
              ? 'Скрыть форму создания'
              : 'Создать кейс вручную (без сессии)'}
          </button>
        </div>

        <QueryState query={eligibleQuery} />

        {eligibleQuery.data && eligibleProjects.length === 0 && (
          <p className="text-slate-400">
            Активных проектов диагностики пока нет — можно создать партнёрский кейс вручную.
          </p>
        )}

        <div className="grid gap-2 md:grid-cols-2">
          {eligibleProjects.map((project) => (
            <article
              key={project.sessionId}
              className="flex flex-col justify-between gap-2 rounded border border-slate-800 bg-slate-900/60 p-2.5 text-xs"
            >
              <div className="space-y-1">
                <p className="font-medium text-slate-100">{project.projectTitle}</p>
                <p className="text-slate-400">
                  Отрасль: {project.industry} · Статус: {project.sessionStatus}
                  {project.ragCoverage ? ` · RAG: ${project.ragCoverage}` : ''}
                </p>
                <p className="text-slate-300">
                  Рекомендованный триггер:{' '}
                  {PARTNER_EXPERTISE_TRIGGER_LABELS[project.suggestedTrigger]}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {project.existingPartnerCaseId ? (
                  <button
                    type="button"
                    className={BUTTON_SECONDARY}
                    onClick={() => setSelectedCaseId(project.existingPartnerCaseId)}
                  >
                    Открыть кейс (
                    {project.existingPartnerCaseStage
                      ? PARTNER_CASE_STAGE_LABELS[project.existingPartnerCaseStage]
                      : 'создан'}
                    )
                  </button>
                ) : (
                  <button
                    type="button"
                    className={BUTTON}
                    onClick={() => {
                      setPrefillProject(project);
                      setShowCreateForm(true);
                    }}
                  >
                    Создать партнёрский кейс
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      {showCreateForm && (
        <CreateCaseForm
          key={prefillProject?.sessionId ?? 'manual'}
          token={token}
          prefillProject={prefillProject}
          onClearPrefill={() => {
            setPrefillProject(null);
            setShowCreateForm(false);
          }}
          onCreated={(caseId) => setSelectedCaseId(caseId)}
        />
      )}

      {/* Case list & filters */}
      <section aria-label="Фильтры партнёрских кейсов" className={SUBPANEL}>
        <div className="grid gap-2 sm:grid-cols-3">
          <Select
            label="Стадия кейса"
            value={stageFilter}
            onChange={setStageFilter}
            options={{ '': 'Все стадии', ...PARTNER_CASE_STAGE_LABELS }}
          />
          <Select
            label="Статус согласия заказчика"
            value={consentFilter}
            onChange={setConsentFilter}
            options={{ '': 'Любой статус согласия', ...PARTNER_CUSTOMER_CONSENT_STATUS_LABELS }}
          />
          <Select
            label="Модель взаимодействия"
            value={modelFilter}
            onChange={setModelFilter}
            options={{ '': 'Все модели', ...PARTNER_INTERACTION_MODEL_LABELS }}
          />
        </div>
      </section>

      <QueryState query={casesQuery} />

      {casesQuery.data && cases.length === 0 && (
        <p className="text-xs text-slate-400">Партнёрские кейсы по заданным фильтрам не найдены.</p>
      )}

      <div className="grid gap-2 md:grid-cols-2">
        {cases.map((item) => {
          const isSelected = selectedCaseId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedCaseId(isSelected ? null : item.id)}
              className={`${SUBPANEL} text-left transition-colors hover:border-slate-500 ${
                isSelected ? 'border-slate-300' : ''
              }`}
            >
              <span className="block font-medium text-slate-100">
                {item.caseNumber} · {item.projectTitle}
              </span>
              <span className="mt-1 flex flex-wrap gap-1">
                <span className={BADGE}>{PARTNER_CASE_STAGE_LABELS[item.stage]}</span>
                <span className={BADGE}>
                  {PARTNER_CUSTOMER_CONSENT_STATUS_LABELS[item.customerConsentStatus]}
                </span>
                {item.interactionModel && (
                  <span className={BADGE}>
                    {PARTNER_INTERACTION_MODEL_LABELS[item.interactionModel]}
                  </span>
                )}
              </span>
              <span className="mt-1 block text-[11px] text-slate-400">
                Отрасль: {item.leadBrief.industry} · Партнёр:{' '}
                {item.partnerDisplayName ?? 'не подобран'}
              </span>
            </button>
          );
        })}
      </div>

      {selectedCaseId && (
        <PartnerCaseDetailPanel
          token={token}
          caseId={selectedCaseId}
          activePartners={activePartners}
        />
      )}
    </section>
  );
}
