import {
  type ListPartnersQuery,
  PARTNER_ACQUISITION_MECHANISM_LABELS,
  PARTNER_AVAILABILITY_LABELS,
  PARTNER_CASE_OUTCOME_STATUS_LABELS,
  PARTNER_CASE_STAGE_LABELS,
  PARTNER_INTERACTION_MODEL_LABELS,
  PARTNER_MONETIZATION_MODEL_LABELS,
  PARTNER_TYPE_DESCRIPTIONS,
  PARTNER_TYPE_LABELS,
  PARTNER_VERIFICATION_STATUS_LABELS,
  type PartnerAcquisitionMechanism,
  type PartnerAvailability,
  type PartnerCase,
  type PartnerInteractionModel,
  type PartnerMonetizationModel,
  type PartnerProfile,
  type PartnerType,
  type PartnerVerificationStatus,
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
  PANEL,
  QueryState,
  Select,
  SUBPANEL,
  splitCommaList,
} from './ui';
import {
  useCreatePartner,
  usePartnerDetail,
  usePartnerRegistry,
  useUpdatePartner,
  useVerifyPartner,
} from './use-partner-network';

const PARTNER_TYPES: ReadonlyArray<PartnerType> = [
  'industry_expert',
  'niche_consultant',
  'partner_company',
];

const INTERACTION_MODELS: ReadonlyArray<PartnerInteractionModel> = [
  'expert_involvement',
  'joint_delivery',
  'referral_transfer',
];

const VERIFICATION_TARGET_OPTIONS: Record<
  Exclude<PartnerVerificationStatus, 'applicant'>,
  string
> = {
  under_review: PARTNER_VERIFICATION_STATUS_LABELS.under_review,
  active: PARTNER_VERIFICATION_STATUS_LABELS.active,
  paused: PARTNER_VERIFICATION_STATUS_LABELS.paused,
  rejected: PARTNER_VERIFICATION_STATUS_LABELS.rejected,
  archived: PARTNER_VERIFICATION_STATUS_LABELS.archived,
};

function CreatePartnerForm({
  token,
  cases,
  onCreated,
}: {
  token: string;
  cases: PartnerCase[];
  onCreated: (partner: PartnerProfile) => void;
}) {
  const idPrefix = useId();
  const createMutation = useCreatePartner(token);

  const [displayName, setDisplayName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [acquisitionMechanism, setAcquisitionMechanism] =
    useState<PartnerAcquisitionMechanism>('proactive_search');
  const [sourceCaseId, setSourceCaseId] = useState('');
  const [partnerTypes, setPartnerTypes] = useState<PartnerType[]>(['industry_expert']);
  const [contactPerson, setContactPerson] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [telegram, setTelegram] = useState('');
  const [website, setWebsite] = useState('');
  const [industriesRaw, setIndustriesRaw] = useState('');
  const [specializationsRaw, setSpecializationsRaw] = useState('');
  const [region, setRegion] = useState('');
  const [experienceSummary, setExperienceSummary] = useState('');
  const [availability, setAvailability] = useState<PartnerAvailability>('available');
  const [supportedModels, setSupportedModels] = useState<PartnerInteractionModel[]>([
    'expert_involvement',
    'joint_delivery',
  ]);
  const [preferredMonetizationModel, setPreferredMonetizationModel] =
    useState<PartnerMonetizationModel>('open_to_agree');
  const [commercialTermsNote, setCommercialTermsNote] = useState(
    'Условия вознаграждения и формат взаимодействия согласуются индивидуально по кейсу.',
  );
  const [ndaSigned, setNdaSigned] = useState(false);
  const [curatorNotes, setCuratorNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const toggleType = (type: PartnerType) => {
    setPartnerTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type],
    );
  };

  const toggleModel = (model: PartnerInteractionModel) => {
    setSupportedModels((prev) =>
      prev.includes(model) ? prev.filter((item) => item !== model) : [...prev, model],
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (partnerTypes.length === 0) {
      setFormError('Выберите минимум один тип партнёра');
      return;
    }
    const industries = splitCommaList(industriesRaw);
    const specializations = splitCommaList(specializationsRaw);
    if (industries.length === 0 || specializations.length === 0) {
      setFormError('Укажите отрасли и специализации (через запятую)');
      return;
    }
    if (supportedModels.length === 0) {
      setFormError('Выберите минимум одну поддерживаемую модель взаимодействия');
      return;
    }

    try {
      const created = await createMutation.mutateAsync({
        displayName: displayName.trim(),
        organizationName: organizationName.trim() || null,
        partnerTypes,
        acquisitionMechanism,
        sourceCaseId:
          acquisitionMechanism === 'case_driven_search' && sourceCaseId ? sourceCaseId : null,
        contacts: {
          contactPerson: contactPerson.trim(),
          email: email.trim(),
          phone: phone.trim() || null,
          telegram: telegram.trim() || null,
          website: website.trim() || null,
        },
        industries,
        specializations,
        region: region.trim() || null,
        experienceSummary: experienceSummary.trim(),
        availability,
        cooperationTerms: {
          supportedModels,
          preferredMonetizationModel,
          commissionPolicyStatus: 'open_mvp_individual',
          commercialTermsNote: commercialTermsNote.trim(),
          ndaSigned,
        },
        curatorNotes: curatorNotes.trim() || null,
      });
      setDisplayName('');
      setOrganizationName('');
      setContactPerson('');
      setEmail('');
      setPhone('');
      setTelegram('');
      setWebsite('');
      setIndustriesRaw('');
      setSpecializationsRaw('');
      setRegion('');
      setExperienceSummary('');
      setCuratorNotes('');
      onCreated(created);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Не удалось добавить партнёра');
    }
  };

  const caseOptions: Record<string, string> = { '': 'Без привязки к кейсу' };
  for (const item of cases) {
    caseOptions[item.id] = `${item.caseNumber} · ${item.projectTitle}`;
  }

  return (
    <form
      aria-label="Добавление партнёра куратором"
      onSubmit={(event) => void handleSubmit(event)}
      className={SUBPANEL}
    >
      <h5 className="font-medium text-slate-100">
        Добавить партнёра в реестр Ассоциации (бесплатное вступление)
      </h5>

      <div className="grid gap-2 sm:grid-cols-2">
        <Select
          label="Механизм привлечения"
          value={acquisitionMechanism}
          onChange={(value) => setAcquisitionMechanism(value as PartnerAcquisitionMechanism)}
          options={{
            proactive_search: PARTNER_ACQUISITION_MECHANISM_LABELS.proactive_search,
            case_driven_search: PARTNER_ACQUISITION_MECHANISM_LABELS.case_driven_search,
          }}
        />
        {acquisitionMechanism === 'case_driven_search' && (
          <Select
            label="Связанный кейс (при поиске под кейс)"
            value={sourceCaseId}
            onChange={setSourceCaseId}
            options={caseOptions}
          />
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Field
          label="Название / ФИО партнёра *"
          required
          minLength={2}
          maxLength={200}
          value={displayName}
          onChange={setDisplayName}
        />
        <Field
          label="Организация (необязательно)"
          maxLength={200}
          value={organizationName}
          onChange={setOrganizationName}
        />
      </div>

      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium text-slate-300">
          Типы партнёра (1–3, допускается совмещение) *
        </legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {PARTNER_TYPES.map((type) => {
            const checkboxId = `${idPrefix}-create-type-${type}`;
            return (
              <label
                key={type}
                htmlFor={checkboxId}
                className="flex cursor-pointer items-start gap-2 rounded border border-slate-800 bg-slate-900/60 p-2"
              >
                <input
                  id={checkboxId}
                  type="checkbox"
                  checked={partnerTypes.includes(type)}
                  onChange={() => toggleType(type)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-100">{PARTNER_TYPE_LABELS[type]}</strong>
                  <span className="text-[11px] text-slate-400">
                    {PARTNER_TYPE_DESCRIPTIONS[type]}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <Field
          label="Контактное лицо *"
          required
          minLength={2}
          maxLength={160}
          value={contactPerson}
          onChange={setContactPerson}
        />
        <Field
          label="Email *"
          type="email"
          required
          maxLength={255}
          value={email}
          onChange={setEmail}
        />
        <Field label="Телефон" maxLength={64} value={phone} onChange={setPhone} />
        <Field label="Telegram" maxLength={120} value={telegram} onChange={setTelegram} />
        <Field label="Сайт" maxLength={255} value={website} onChange={setWebsite} />
        <Field label="Регион" maxLength={120} value={region} onChange={setRegion} />
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Field
          label="Отрасли (через запятую) *"
          required
          value={industriesRaw}
          onChange={setIndustriesRaw}
          placeholder="Машиностроение, Промышленность"
        />
        <Field
          label="Специализации (через запятую) *"
          required
          value={specializationsRaw}
          onChange={setSpecializationsRaw}
          placeholder="MES, Предиктивное ТОиР"
        />
      </div>

      <Area
        label="Опыт и квалификация *"
        required
        minLength={5}
        maxLength={3000}
        value={experienceSummary}
        onChange={setExperienceSummary}
      />

      <div className="grid gap-2 sm:grid-cols-2">
        <Select
          label="Доступность"
          value={availability}
          onChange={(value) => setAvailability(value as PartnerAvailability)}
          options={PARTNER_AVAILABILITY_LABELS}
        />
        <Select
          label="Предпочитаемая модель монетизации"
          value={preferredMonetizationModel}
          onChange={(value) => setPreferredMonetizationModel(value as PartnerMonetizationModel)}
          options={PARTNER_MONETIZATION_MODEL_LABELS}
        />
      </div>

      <fieldset className="space-y-1">
        <legend className="text-xs font-medium text-slate-300">
          Поддерживаемые модели взаимодействия *
        </legend>
        <div className="flex flex-wrap gap-3">
          {INTERACTION_MODELS.map((model) => (
            <label key={model} className="flex cursor-pointer items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={supportedModels.includes(model)}
                onChange={() => toggleModel(model)}
              />
              <span>{PARTNER_INTERACTION_MODEL_LABELS[model]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <Area
        label="Открытые условия сотрудничества"
        rows={2}
        maxLength={2000}
        value={commercialTermsNote}
        onChange={setCommercialTermsNote}
      />

      <label className="flex cursor-pointer items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={ndaSigned}
          onChange={(event) => setNdaSigned(event.target.checked)}
        />
        <span>NDA подписано</span>
      </label>

      <Area
        label="Внутренние заметки куратора"
        rows={2}
        maxLength={2000}
        value={curatorNotes}
        onChange={setCuratorNotes}
      />

      {formError && (
        <p role="alert" className="text-amber-300">
          {formError}
        </p>
      )}
      <ActionState action={createMutation} success="Партнёр добавлен в реестр" />

      <button type="submit" disabled={createMutation.isPending} className={BUTTON}>
        {createMutation.isPending ? 'Сохранение...' : 'Сохранить партнёра в реестре'}
      </button>
    </form>
  );
}

function VerifyPartnerForm({ token, partner }: { token: string; partner: PartnerProfile }) {
  const idPrefix = useId();
  const verifyMutation = useVerifyPartner(token, partner.id);

  const [competenciesChecked, setCompetenciesChecked] = useState(
    partner.verificationChecklist.competenciesChecked,
  );
  const [experienceChecked, setExperienceChecked] = useState(
    partner.verificationChecklist.experienceChecked,
  );
  const [termsAgreed, setTermsAgreed] = useState(partner.verificationChecklist.termsAgreed);
  const [targetStatus, setTargetStatus] = useState<Exclude<PartnerVerificationStatus, 'applicant'>>(
    partner.verificationStatus === 'applicant' ? 'active' : partner.verificationStatus,
  );
  const [ndaSigned, setNdaSigned] = useState(partner.cooperationTerms.ndaSigned);
  const [confirmedCompetenciesRaw, setConfirmedCompetenciesRaw] = useState(
    partner.confirmedCompetencies.join(', '),
  );
  const [commercialTermsNote, setCommercialTermsNote] = useState(
    partner.cooperationTerms.commercialTermsNote,
  );
  const [verificationNotes, setVerificationNotes] = useState(
    partner.verificationChecklist.verificationNotes ?? '',
  );

  const allChecklistChecked = competenciesChecked && experienceChecked && termsAgreed;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await verifyMutation.mutateAsync({
        targetStatus,
        competenciesChecked,
        experienceChecked,
        termsAgreed,
        ndaSigned,
        ...(confirmedCompetenciesRaw.trim()
          ? { confirmedCompetencies: splitCommaList(confirmedCompetenciesRaw) }
          : {}),
        ...(commercialTermsNote.trim() ? { commercialTermsNote: commercialTermsNote.trim() } : {}),
        verificationNotes: verificationNotes.trim() || null,
      });
    } catch {
      // Rendered by ActionState
    }
  };

  return (
    <form
      aria-label="Верификация партнёра куратором"
      onSubmit={(event) => void handleSubmit(event)}
      className={SUBPANEL}
    >
      <h5 className="font-medium text-slate-100">Проверка и верификация партнёра (Раздел 3)</h5>
      <p className="text-slate-400">
        Для допуска в статус «Активен в партнёрской сети» должны быть подтверждены все 3 пункта
        проверки.
      </p>

      <div className="space-y-1.5">
        <label
          htmlFor={`${idPrefix}-check-comp`}
          className="flex cursor-pointer items-center gap-2 text-xs"
        >
          <input
            id={`${idPrefix}-check-comp`}
            type="checkbox"
            checked={competenciesChecked}
            onChange={(event) => setCompetenciesChecked(event.target.checked)}
          />
          <span>Компетенции проверены</span>
        </label>
        <label
          htmlFor={`${idPrefix}-check-exp`}
          className="flex cursor-pointer items-center gap-2 text-xs"
        >
          <input
            id={`${idPrefix}-check-exp`}
            type="checkbox"
            checked={experienceChecked}
            onChange={(event) => setExperienceChecked(event.target.checked)}
          />
          <span>Опыт и портфолио проверены</span>
        </label>
        <label
          htmlFor={`${idPrefix}-check-terms`}
          className="flex cursor-pointer items-center gap-2 text-xs"
        >
          <input
            id={`${idPrefix}-check-terms`}
            type="checkbox"
            checked={termsAgreed}
            onChange={(event) => setTermsAgreed(event.target.checked)}
          />
          <span>Условия сотрудничества согласованы</span>
        </label>
        <label
          htmlFor={`${idPrefix}-check-nda`}
          className="flex cursor-pointer items-center gap-2 text-xs"
        >
          <input
            id={`${idPrefix}-check-nda`}
            type="checkbox"
            checked={ndaSigned}
            onChange={(event) => setNdaSigned(event.target.checked)}
          />
          <span>NDA подписано</span>
        </label>
      </div>

      <Select
        label="Целевой статус верификации"
        value={targetStatus}
        onChange={(value) =>
          setTargetStatus(value as Exclude<PartnerVerificationStatus, 'applicant'>)
        }
        options={VERIFICATION_TARGET_OPTIONS}
      />

      {targetStatus === 'active' && !allChecklistChecked && (
        <p className="text-amber-300">
          Внимание: отметьте все 3 галочки проверки, чтобы перевести партнёра в статус «Активен».
        </p>
      )}

      <Field
        label="Подтверждённые компетенции (через запятую)"
        value={confirmedCompetenciesRaw}
        onChange={setConfirmedCompetenciesRaw}
      />
      <Area
        label="Индивидуальные условия сотрудничества"
        rows={2}
        maxLength={2000}
        value={commercialTermsNote}
        onChange={setCommercialTermsNote}
      />
      <Area
        label="Заметки верификации"
        rows={2}
        maxLength={2000}
        value={verificationNotes}
        onChange={setVerificationNotes}
      />

      <button type="submit" disabled={verifyMutation.isPending} className={BUTTON}>
        {verifyMutation.isPending ? 'Применение...' : 'Применить решение верификации'}
      </button>
      <ActionState action={verifyMutation} success="Статус верификации партнёра обновлён" />
    </form>
  );
}

function QuickUpdatePartnerForm({ token, partner }: { token: string; partner: PartnerProfile }) {
  const updateMutation = useUpdatePartner(token, partner.id);
  const [availability, setAvailability] = useState<PartnerAvailability>(partner.availability);
  const [availabilityNote, setAvailabilityNote] = useState(partner.availabilityNote ?? '');
  const [curatorNotes, setCuratorNotes] = useState(partner.curatorNotes ?? '');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await updateMutation.mutateAsync({
        availability,
        availabilityNote: availabilityNote.trim() || null,
        curatorNotes: curatorNotes.trim() || null,
      });
    } catch {
      // Rendered by ActionState
    }
  };

  return (
    <form
      aria-label="Обновление доступности и заметок партнёра"
      onSubmit={(event) => void handleSubmit(event)}
      className={SUBPANEL}
    >
      <h5 className="font-medium text-slate-100">Доступность и внутренние заметки</h5>
      <Select
        label="Доступность"
        value={availability}
        onChange={(value) => setAvailability(value as PartnerAvailability)}
        options={PARTNER_AVAILABILITY_LABELS}
      />
      <Field
        label="Комментарий по загрузке"
        maxLength={500}
        value={availabilityNote}
        onChange={setAvailabilityNote}
      />
      <Area
        label="Заметки куратора"
        rows={2}
        maxLength={2000}
        value={curatorNotes}
        onChange={setCuratorNotes}
      />
      <button type="submit" disabled={updateMutation.isPending} className={BUTTON_SECONDARY}>
        {updateMutation.isPending ? 'Сохранение...' : 'Обновить профиль партнёра'}
      </button>
      <ActionState action={updateMutation} success="Профиль партнёра обновлён" />
    </form>
  );
}

function PartnerDetailPanel({ token, partnerId }: { token: string; partnerId: string }) {
  const detailQuery = usePartnerDetail(token, partnerId);

  if (detailQuery.isPending || detailQuery.error) {
    return <QueryState query={detailQuery} />;
  }

  const { partner, caseHistory } = detailQuery.data;

  return (
    <section aria-label={`Карточка партнёра ${partner.displayName}`} className={PANEL}>
      <header className="space-y-1 border-b border-slate-800 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-semibold text-slate-100">{partner.displayName}</h4>
          <div className="flex flex-wrap gap-1.5">
            <span className={BADGE}>
              {PARTNER_VERIFICATION_STATUS_LABELS[partner.verificationStatus]}
            </span>
            <span className={BADGE}>{PARTNER_AVAILABILITY_LABELS[partner.availability]}</span>
            {partner.entryFeeFree && <span className={BADGE}>Бесплатное вступление</span>}
          </div>
        </div>
        {partner.organizationName && (
          <p className="text-xs text-slate-400">{partner.organizationName}</p>
        )}
        <div className="flex flex-wrap gap-1">
          {partner.partnerTypes.map((type) => (
            <span key={type} className={BADGE}>
              {PARTNER_TYPE_LABELS[type]}
            </span>
          ))}
          <span className={BADGE}>
            {PARTNER_ACQUISITION_MECHANISM_LABELS[partner.acquisitionMechanism]}
          </span>
        </div>
      </header>

      <dl className="grid gap-2 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-slate-400">Контакты</dt>
          <dd>
            {partner.contacts.contactPerson} · {partner.contacts.email}
            {partner.contacts.phone ? ` · ${partner.contacts.phone}` : ''}
            {partner.contacts.telegram ? ` · ${partner.contacts.telegram}` : ''}
          </dd>
        </div>
        <div>
          <dt className="text-slate-400">Отрасли / Регион</dt>
          <dd>
            {partner.industries.join(', ')}
            {partner.region ? ` · ${partner.region}` : ''}
          </dd>
        </div>
        <div>
          <dt className="text-slate-400">Специализации</dt>
          <dd>{partner.specializations.join(', ')}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Счётчики кейсов</dt>
          <dd>
            Передано: {partner.casesTransferredCount} · Завершено: {partner.completedCasesCount} ·
            Возвращено на платформу: {partner.returnedToPlatformCount}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-slate-400">Опыт</dt>
          <dd>{partner.experienceSummary}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-slate-400">Условия сотрудничества</dt>
          <dd>
            Модели:{' '}
            {partner.cooperationTerms.supportedModels
              .map((model) => PARTNER_INTERACTION_MODEL_LABELS[model])
              .join(', ')}{' '}
            · NDA: {partner.cooperationTerms.ndaSigned ? 'подписано' : 'не подписано'} ·{' '}
            {partner.cooperationTerms.commercialTermsNote}
          </dd>
        </div>
        {partner.latestFeedbackSummary && (
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Последняя обратная связь</dt>
            <dd>{partner.latestFeedbackSummary}</dd>
          </div>
        )}
      </dl>

      <div className="grid gap-3 lg:grid-cols-2">
        <VerifyPartnerForm
          key={`verify-${partner.id}-${partner.updatedAt}`}
          token={token}
          partner={partner}
        />
        <QuickUpdatePartnerForm
          key={`update-${partner.id}-${partner.updatedAt}`}
          token={token}
          partner={partner}
        />
      </div>

      <section aria-label="История кейсов партнёра" className={SUBPANEL}>
        <h5 className="font-medium text-slate-100">История кейсов ({caseHistory.length})</h5>
        {caseHistory.length === 0 ? (
          <p className="text-slate-400">Переданных кейсов пока нет.</p>
        ) : (
          <ul className="space-y-1.5">
            {caseHistory.map((item) => (
              <li
                key={item.id}
                className="rounded border border-slate-800 bg-slate-900/60 p-2 text-xs"
              >
                <p className="font-medium text-slate-100">
                  {item.caseNumber} · {item.projectTitle} ({item.industry})
                </p>
                <p className="text-slate-400">
                  Стадия: {PARTNER_CASE_STAGE_LABELS[item.stage]}
                  {item.interactionModel
                    ? ` · ${PARTNER_INTERACTION_MODEL_LABELS[item.interactionModel]}`
                    : ''}
                  {item.outcomeStatus
                    ? ` · Итог: ${PARTNER_CASE_OUTCOME_STATUS_LABELS[item.outcomeStatus]}`
                    : ''}
                </p>
                {item.feedbackSummary && <p className="text-slate-300">{item.feedbackSummary}</p>}
                <p className="text-[11px] text-slate-500">
                  Обновлён: {formatDateTime(item.updatedAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

export function PartnerRegistrySection({ token, cases }: { token: string; cases: PartnerCase[] }) {
  const [search, setSearch] = useState('');
  const [partnerType, setPartnerType] = useState('');
  const [verificationStatus, setVerificationStatus] = useState('');
  const [availability, setAvailability] = useState('');
  const [acquisitionMechanism, setAcquisitionMechanism] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);

  const filters: ListPartnersQuery = {
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(partnerType ? { partnerType: partnerType as PartnerType } : {}),
    ...(verificationStatus
      ? { verificationStatus: verificationStatus as PartnerVerificationStatus }
      : {}),
    ...(availability ? { availability: availability as PartnerAvailability } : {}),
    ...(acquisitionMechanism
      ? { acquisitionMechanism: acquisitionMechanism as PartnerAcquisitionMechanism }
      : {}),
  };

  const registryQuery = usePartnerRegistry(token, filters);
  const partners = registryQuery.data?.partners ?? [];

  return (
    <section aria-label="Реестр партнёров Ассоциации" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium text-slate-100">
          Внутренний реестр партнёров ({registryQuery.data?.totalCount ?? partners.length})
        </h4>
        <button
          type="button"
          className={BUTTON}
          aria-expanded={showCreateForm}
          onClick={() => setShowCreateForm((prev) => !prev)}
        >
          {showCreateForm ? 'Скрыть форму добавления' : 'Добавить партнёра'}
        </button>
      </div>

      {showCreateForm && (
        <CreatePartnerForm
          token={token}
          cases={cases}
          onCreated={(created) => {
            setShowCreateForm(false);
            setSelectedPartnerId(created.id);
          }}
        />
      )}

      <section aria-label="Фильтры реестра партнёров" className={SUBPANEL}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <Field
            label="Поиск по имени, отрасли, компетенциям"
            value={search}
            onChange={setSearch}
            placeholder="Например: фарма, MES, Иванов"
          />
          <Select
            label="Тип партнёра"
            value={partnerType}
            onChange={setPartnerType}
            options={{ '': 'Все типы', ...PARTNER_TYPE_LABELS }}
          />
          <Select
            label="Статус верификации"
            value={verificationStatus}
            onChange={setVerificationStatus}
            options={{ '': 'Все статусы', ...PARTNER_VERIFICATION_STATUS_LABELS }}
          />
          <Select
            label="Доступность"
            value={availability}
            onChange={setAvailability}
            options={{ '': 'Любая', ...PARTNER_AVAILABILITY_LABELS }}
          />
          <Select
            label="Механизм привлечения"
            value={acquisitionMechanism}
            onChange={setAcquisitionMechanism}
            options={{ '': 'Все источники', ...PARTNER_ACQUISITION_MECHANISM_LABELS }}
          />
        </div>
      </section>

      <QueryState query={registryQuery} />

      {registryQuery.data && partners.length === 0 && (
        <p className="text-xs text-slate-400">Партнёры по заданным фильтрам не найдены.</p>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {partners.map((partner) => {
          const isSelected = selectedPartnerId === partner.id;
          return (
            <article
              key={partner.id}
              className={`${SUBPANEL} flex flex-col justify-between gap-2 ${
                isSelected ? 'border-slate-400' : ''
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h5 className="font-medium text-slate-100">{partner.displayName}</h5>
                    {partner.organizationName && (
                      <p className="text-[11px] text-slate-400">{partner.organizationName}</p>
                    )}
                  </div>
                  <span className={BADGE}>
                    {PARTNER_VERIFICATION_STATUS_LABELS[partner.verificationStatus]}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {partner.partnerTypes.map((type) => (
                    <span key={type} className={BADGE}>
                      {PARTNER_TYPE_LABELS[type]}
                    </span>
                  ))}
                  <span className={BADGE}>{PARTNER_AVAILABILITY_LABELS[partner.availability]}</span>
                  {partner.entryFeeFree && <span className={BADGE}>Бесплатное вступление</span>}
                </div>
                <p className="text-slate-300">
                  <span className="text-slate-400">Отрасли:</span> {partner.industries.join(', ')}
                </p>
                <p className="text-slate-300">
                  <span className="text-slate-400">Специализации:</span>{' '}
                  {partner.specializations.join(', ')}
                </p>
                <p className="text-[11px] text-slate-400">
                  Передано: {partner.casesTransferredCount} · Завершено:{' '}
                  {partner.completedCasesCount} · Возвращено: {partner.returnedToPlatformCount}
                </p>
              </div>
              <div>
                <button
                  type="button"
                  className={BUTTON_SECONDARY}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedPartnerId(isSelected ? null : partner.id)}
                >
                  {isSelected ? 'Скрыть карточку' : 'Открыть карточку и верификацию'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {selectedPartnerId && <PartnerDetailPanel token={token} partnerId={selectedPartnerId} />}
    </section>
  );
}
