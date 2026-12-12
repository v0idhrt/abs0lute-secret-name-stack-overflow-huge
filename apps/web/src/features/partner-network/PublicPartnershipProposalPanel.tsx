import {
  PARTNER_AVAILABILITY_LABELS,
  PARTNER_INTERACTION_MODEL_DESCRIPTIONS,
  PARTNER_INTERACTION_MODEL_ECOSYSTEM_PRIORITY,
  PARTNER_INTERACTION_MODEL_LABELS,
  PARTNER_TYPE_DESCRIPTIONS,
  PARTNER_TYPE_LABELS,
  type PartnerAvailability,
  type PartnerInteractionModel,
  type PartnerType,
  type SubmitPartnerApplicationResponse,
} from '@app/shared';
import { type FormEvent, useId, useState } from 'react';
import {
  Area,
  BADGE,
  BUTTON,
  BUTTON_SECONDARY,
  Field,
  PANEL,
  Select,
  SUBPANEL,
  splitCommaList,
  splitLines,
} from './ui';
import { useSubmitPartnerApplication } from './use-partner-network';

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

export interface PublicPartnershipProposalPanelProps {
  onSubmitted?: (result: SubmitPartnerApplicationResponse) => void;
}

export function PublicPartnershipProposalPanel({
  onSubmitted,
}: PublicPartnershipProposalPanelProps = {}) {
  const idPrefix = useId();
  const submitMutation = useSubmitPartnerApplication();

  const [displayName, setDisplayName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [partnerTypes, setPartnerTypes] = useState<PartnerType[]>(['industry_expert']);
  const [contactPerson, setContactPerson] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [telegram, setTelegram] = useState('');
  const [website, setWebsite] = useState('');
  const [industriesRaw, setIndustriesRaw] = useState('');
  const [specializationsRaw, setSpecializationsRaw] = useState('');
  const [region, setRegion] = useState('');
  const [yearsOfExperienceRaw, setYearsOfExperienceRaw] = useState('');
  const [experienceSummary, setExperienceSummary] = useState('');
  const [portfolioRaw, setPortfolioRaw] = useState('');
  const [supportedModels, setSupportedModels] = useState<PartnerInteractionModel[]>([
    'expert_involvement',
    'joint_delivery',
  ]);
  const [availability, setAvailability] = useState<PartnerAvailability>('available');
  const [commercialTermsNote, setCommercialTermsNote] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<SubmitPartnerApplicationResponse | null>(
    null,
  );

  const togglePartnerType = (type: PartnerType) => {
    setPartnerTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type],
    );
  };

  const toggleSupportedModel = (model: PartnerInteractionModel) => {
    setSupportedModels((prev) =>
      prev.includes(model) ? prev.filter((item) => item !== model) : [...prev, model],
    );
  };

  const resetForm = () => {
    setDisplayName('');
    setOrganizationName('');
    setPartnerTypes(['industry_expert']);
    setContactPerson('');
    setEmail('');
    setPhone('');
    setTelegram('');
    setWebsite('');
    setIndustriesRaw('');
    setSpecializationsRaw('');
    setRegion('');
    setYearsOfExperienceRaw('');
    setExperienceSummary('');
    setPortfolioRaw('');
    setSupportedModels(['expert_involvement', 'joint_delivery']);
    setAvailability('available');
    setCommercialTermsNote('');
    setValidationError(null);
    setSubmittedResult(null);
    submitMutation.reset();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);

    if (displayName.trim().length < 2) {
      setValidationError('Укажите название компании или ФИО специалиста (минимум 2 символа)');
      return;
    }
    if (partnerTypes.length === 0) {
      setValidationError('Выберите минимум один тип партнёра (можно совмещать несколько)');
      return;
    }
    if (contactPerson.trim().length < 2) {
      setValidationError('Укажите контактное лицо (минимум 2 символа)');
      return;
    }
    if (!email.trim().includes('@')) {
      setValidationError('Укажите корректный email для связи');
      return;
    }
    const industries = splitCommaList(industriesRaw);
    if (industries.length === 0) {
      setValidationError('Укажите минимум одну отрасль (через запятую)');
      return;
    }
    const specializations = splitCommaList(specializationsRaw);
    if (specializations.length === 0) {
      setValidationError('Укажите минимум одну специализацию (через запятую)');
      return;
    }
    if (experienceSummary.trim().length < 10) {
      setValidationError('Опишите опыт и ключевые кейсы подробнее (минимум 10 символов)');
      return;
    }
    if (supportedModels.length === 0) {
      setValidationError('Выберите минимум одну модель взаимодействия');
      return;
    }

    const parsedYears = yearsOfExperienceRaw.trim()
      ? Number.parseInt(yearsOfExperienceRaw.trim(), 10)
      : null;
    if (
      parsedYears !== null &&
      (!Number.isInteger(parsedYears) || parsedYears < 0 || parsedYears > 80)
    ) {
      setValidationError('Опыт в годах должен быть целым числом от 0 до 80');
      return;
    }

    try {
      const response = await submitMutation.mutateAsync({
        displayName: displayName.trim(),
        organizationName: organizationName.trim() || null,
        partnerTypes,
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
        portfolioHighlights: splitLines(portfolioRaw),
        yearsOfExperience: parsedYears,
        supportedModels,
        ...(commercialTermsNote.trim() ? { commercialTermsNote: commercialTermsNote.trim() } : {}),
        availability,
      });
      setSubmittedResult(response);
      onSubmitted?.(response);
    } catch (error) {
      setValidationError(
        error instanceof Error ? error.message : 'Не удалось отправить предложение о партнёрстве',
      );
    }
  };

  if (submittedResult) {
    return (
      <section aria-label="Заявка на партнёрство принята" className={PANEL}>
        <header className="space-y-1 border-b border-slate-800 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-medium text-slate-100">
              Заявка на партнёрство принята на проверку куратором
            </h2>
            {submittedResult.entryFeeFree && (
              <span className={BADGE}>Бесплатное вступление (MVP)</span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            FLOW 09 · Партнёрская сеть и отраслевая экспертиза
          </p>
        </header>

        <dl className="grid gap-2 text-xs sm:grid-cols-2">
          <div className={SUBPANEL}>
            <dt className="text-slate-400">Идентификатор заявки</dt>
            <dd className="font-mono text-slate-100">{submittedResult.partnerId}</dd>
          </div>
          <div className={SUBPANEL}>
            <dt className="text-slate-400">Партнёр</dt>
            <dd className="font-medium text-slate-100">{submittedResult.displayName}</dd>
          </div>
        </dl>

        <p role="status" className={SUBPANEL}>
          {submittedResult.message}
        </p>

        <p className="text-xs text-slate-400">
          Взаимодействие с партнёрами на этапе MVP организуется через куратора Ассоциации без
          создания отдельного личного кабинета партнёра.
        </p>

        <button type="button" className={BUTTON_SECONDARY} onClick={resetForm}>
          Отправить ещё одно предложение о партнёрстве
        </button>
      </section>
    );
  }

  return (
    <section aria-label="Предложение о партнёрстве (FLOW 09)" className={PANEL}>
      <header className="space-y-2 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-medium text-slate-100">
            Предложение о партнёрстве и отраслевой экспертизе (FLOW 09)
          </h2>
          <span className={BADGE}>Бесплатное вступление в MVP</span>
          <span className={BADGE}>Через куратора · без ЛК партнёра</span>
        </div>
        <p className="text-xs text-slate-400">
          Присоединяйтесь к партнёрской сети Ассоциации, чтобы получать предварительно
          квалифицированные обезличенные бизнес-кейсы по вашей отрасли. Вступление на этапе MVP
          бесплатное; взаимодействие, проверка компетенций и индивидуальные условия организуются
          напрямую через куратора Ассоциации без отдельного личного кабинета партнёра.
        </p>
      </header>

      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Название компании или ФИО специалиста *"
            name="displayName"
            required
            minLength={2}
            maxLength={200}
            value={displayName}
            onChange={setDisplayName}
            placeholder="Например: Алексей Громов / ГК «АгроТех»"
          />
          <Field
            label="Организация (необязательно)"
            name="organizationName"
            maxLength={200}
            value={organizationName}
            onChange={setOrganizationName}
            placeholder="ООО «Отраслевая Экспертиза»"
          />
        </div>

        <fieldset className="space-y-2 rounded border border-slate-800 bg-slate-950/50 p-3">
          <legend className="px-1 text-xs font-medium text-slate-200">
            Типы партнёра (выберите 1–3, можно совмещать) *
          </legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {PARTNER_TYPES.map((type) => {
              const checkboxId = `${idPrefix}-type-${type}`;
              return (
                <label
                  key={type}
                  htmlFor={checkboxId}
                  className="flex cursor-pointer items-start gap-2 rounded border border-slate-800 bg-slate-900/70 p-2 text-xs"
                >
                  <input
                    id={checkboxId}
                    type="checkbox"
                    checked={partnerTypes.includes(type)}
                    onChange={() => togglePartnerType(type)}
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

        <fieldset className="space-y-3 rounded border border-slate-800 bg-slate-950/50 p-3">
          <legend className="px-1 text-xs font-medium text-slate-200">Контактные данные</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Контактное лицо *"
              name="contactPerson"
              required
              minLength={2}
              maxLength={160}
              value={contactPerson}
              onChange={setContactPerson}
              placeholder="Имя и фамилия"
            />
            <Field
              label="Email *"
              name="email"
              type="email"
              required
              maxLength={255}
              value={email}
              onChange={setEmail}
              placeholder="partner@domain.ru"
            />
            <Field
              label="Телефон (необязательно)"
              name="phone"
              type="tel"
              maxLength={64}
              value={phone}
              onChange={setPhone}
              placeholder="+7 999 000-00-00"
            />
            <Field
              label="Telegram (необязательно)"
              name="telegram"
              maxLength={120}
              value={telegram}
              onChange={setTelegram}
              placeholder="@username"
            />
            <Field
              label="Сайт или профиль (необязательно)"
              name="website"
              maxLength={255}
              value={website}
              onChange={setWebsite}
              placeholder="https://example.ru"
            />
            <Field
              label="Регион (необязательно)"
              name="region"
              maxLength={120}
              value={region}
              onChange={setRegion}
              placeholder="Москва / РФ / Удалённо"
            />
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Отрасли (через запятую) *"
            name="industries"
            required
            value={industriesRaw}
            onChange={setIndustriesRaw}
            placeholder="Фармацевтика, Пищевое производство, Агропром"
          />
          <Field
            label="Специализации (через запятую) *"
            name="specializations"
            required
            value={specializationsRaw}
            onChange={setSpecializationsRaw}
            placeholder="Маркировка Честный ЗНАК, MES, Холодовая цепь"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Опыт в годах (необязательно)"
            name="yearsOfExperience"
            type="number"
            min={0}
            max={80}
            value={yearsOfExperienceRaw}
            onChange={setYearsOfExperienceRaw}
            placeholder="10"
          />
          <Select
            label="Текущая доступность"
            name="availability"
            value={availability}
            onChange={(value) => setAvailability(value as PartnerAvailability)}
            options={PARTNER_AVAILABILITY_LABELS}
          />
        </div>

        <Area
          label="Опыт и ключевые кейсы (минимум 10 символов) *"
          name="experienceSummary"
          required
          minLength={10}
          maxLength={3000}
          value={experienceSummary}
          onChange={setExperienceSummary}
          placeholder="Расскажите о вашей отраслевой экспертизе, типах решаемых задач и подтверждённых внедрениях."
        />

        <Area
          label="Ключевые проекты / достижения (каждый с новой строки, необязательно)"
          name="portfolioHighlights"
          rows={2}
          value={portfolioRaw}
          onChange={setPortfolioRaw}
          placeholder="Внедрение MES на 3 пищевых заводах&#10;Аудит прослеживаемости партий для фарм-дистрибьютора"
        />

        <fieldset className="space-y-2 rounded border border-slate-800 bg-slate-950/50 p-3">
          <legend className="px-1 text-xs font-medium text-slate-200">
            Поддерживаемые модели взаимодействия *
          </legend>
          <div className="space-y-1.5">
            {INTERACTION_MODELS.map((model) => {
              const checkboxId = `${idPrefix}-model-${model}`;
              const priority = PARTNER_INTERACTION_MODEL_ECOSYSTEM_PRIORITY[model];
              return (
                <label
                  key={model}
                  htmlFor={checkboxId}
                  className="flex cursor-pointer items-start gap-2 rounded border border-slate-800 bg-slate-900/70 p-2 text-xs"
                >
                  <input
                    id={checkboxId}
                    type="checkbox"
                    checked={supportedModels.includes(model)}
                    onChange={() => toggleSupportedModel(model)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-slate-100">
                      {PARTNER_INTERACTION_MODEL_LABELS[model]}
                    </strong>{' '}
                    <span className="text-[11px] text-slate-400">
                      (приоритет №{priority.priorityRank} ·{' '}
                      {priority.keepsCaseInEcosystem
                        ? 'кейс остаётся в экосистеме'
                        : 'передача вне платформы'}
                      )
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      {PARTNER_INTERACTION_MODEL_DESCRIPTIONS[model]}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <Area
          label="Пожелания по условиям сотрудничества (открытые комиссии в MVP, необязательно)"
          name="commercialTermsNote"
          rows={2}
          maxLength={2000}
          value={commercialTermsNote}
          onChange={setCommercialTermsNote}
          placeholder="Например: готовы проводить отраслевую диагностику с последующим возвратом на платформу или участвовать в совместных внедрениях."
        />

        {validationError && (
          <p
            role="alert"
            className="rounded border border-amber-700/70 bg-amber-950/40 px-3 py-2 text-xs text-amber-200"
          >
            {validationError}
          </p>
        )}

        <button type="submit" disabled={submitMutation.isPending} className={BUTTON}>
          {submitMutation.isPending
            ? 'Отправка предложения...'
            : 'Отправить предложение о партнёрстве'}
        </button>
      </form>
    </section>
  );
}
