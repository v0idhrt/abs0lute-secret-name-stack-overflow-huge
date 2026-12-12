import {
  BUSINESS_PROCESS_DICTIONARY_OPTIONS,
  CASE_COMPLETION_STATUS_LABELS,
  COMPETENCY_EVIDENCE_LEVEL_LABELS,
  CONTRACTOR_ACHIEVEMENT_TYPE_LABELS,
  CONTRACTOR_AVAILABILITY_LABELS,
  CONTRACTOR_ORGANIZATION_FORMAT_LABELS,
  CONTRACTOR_SERVICE_OPTIONS,
  CONTRACTOR_SOLUTION_TYPE_OPTIONS,
  CONTRACTOR_TECH_STACK_OPTIONS,
  CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS,
  CONTRACTOR_VIOLATION_SEVERITY_LABELS,
  CONTRACTOR_WORK_FORMAT_LABELS,
  type ContractorAvailabilityStatus,
  type ContractorFullProfile,
  computeFlow06ReputationSnapshot,
  IMPLEMENTATION_EFFECT_STATE_LABELS,
  INDUSTRY_DICTIONARY_OPTIONS,
  type ReputationSnapshot,
  type VerifiedImplementationMetricPublic,
} from '@app/shared';
import { useState } from 'react';
import { Area, button, Check, Field, Form, grid, panel, QueryState, Select } from './controls';
import { Portfolio } from './Portfolio';
import {
  useAchievement,
  useBasicProfile,
  useOwnReputation,
  useProposeValue,
  usePublicPreview,
  useUpdateAvailability,
} from './use-contractor';

type Props = { profile: ContractorFullProfile; token: string; onOpenProjects?: () => void };

const DATE = (value: string | null) => (value ? new Date(value).toLocaleString('ru-RU') : '—');

function buildFallbackSnapshot(profile: ContractorFullProfile): ReputationSnapshot {
  return computeFlow06ReputationSnapshot({
    contractorId: profile.id,
    verificationStatusLabel: CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS[profile.verificationStatus],
    profileServices: profile.services,
    profileSolutionTypes: profile.solutionTypes,
    profileTechnologies: profile.technologies,
    cases: profile.cases.map((item) => ({
      id: item.id,
      projectKind: item.projectKind,
      verificationStatus: item.verificationStatus,
      completionStatus: item.completionStatus ?? 'completed',
      verifiedFacts: item.verifiedFacts ?? [],
      servicesProvided: item.servicesProvided,
      solutionType: item.solutionType,
      technologies: item.technologies,
      businessFunction: item.businessFunction,
      hasVerifiedSafeDealResult: item.safeDealBadge?.metricsStatus === 'checked_by_curator',
      safeDealId: item.safeDealBadge?.safeDealId ?? null,
    })),
    achievements: profile.achievements.map((item) => ({ id: item.id, verified: item.verified })),
    obligations: profile.obligations ?? [],
    violations: profile.violations ?? [],
    implementationResults: profile.implementationResults ?? [],
    isDemoSyntheticData: profile.isDemoSyntheticData ?? false,
  });
}

export function Profile(props: Props) {
  const [preview, setPreview] = useState(false);
  return (
    <>
      <button
        className={button}
        type="button"
        aria-pressed={preview}
        onClick={() => setPreview(!preview)}
      >
        {preview
          ? 'Вернуться к редактированию'
          : 'Предпросмотр публичного профиля глазами заказчика'}
      </button>
      {preview ? (
        <PublicPreview token={props.token} />
      ) : (
        <>
          <Reputation
            profile={props.profile}
            token={props.token}
            onOpenProjects={props.onOpenProjects}
          />
          <Availability profile={props.profile} token={props.token} />
          <BasicProfile {...props} />
          <Portfolio {...props} />
          <Achievements {...props} />
        </>
      )}
    </>
  );
}

function PublicPreview({ token }: { token: string }) {
  const query = usePublicPreview(token);
  const p = query.data;
  const snapshot = p?.reputationSnapshot;
  return (
    <>
      <QueryState query={query} />
      {p && (
        <article className={panel}>
          <h2>{p.name}</h2>
          <p>
            {p.headline} · {p.city}
          </p>
          <p>{p.description}</p>
          <p>
            {p.services.join(', ')} · {p.industries.join(', ')}
          </p>
          <p>{p.systemsStack.join(', ')}</p>
          <p>
            {p.typicalBudgetRangeLabel} · {p.typicalTimelineLabel}
          </p>
          <p>
            Доступность:{' '}
            {p.availability
              ? CONTRACTOR_AVAILABILITY_LABELS[p.availability.status]
              : CONTRACTOR_AVAILABILITY_LABELS.unspecified}
          </p>
          {snapshot ? (
            <section aria-label="Публичная репутация">
              <h3>Подтверждённая репутация</h3>
              <p>
                Подтверждённых завершённых коммерческих кейсов —{' '}
                {snapshot.professional.verifiedCompletedCommercialCasesCount}, частично
                подтверждённых — {snapshot.professional.partiallyVerifiedCasesCount}, некоммерческих
                — {snapshot.professional.nonCommercialCasesCount}.
              </p>
              {snapshot.transactional.hasPlatformSafeDealHistory ? (
                <p>
                  Завершено безопасных сделок — {snapshot.transactional.completedSafeDealsCount} ·
                  работы приняты — {snapshot.transactional.acceptedWorks.formatted} · без просрочек
                  по вине исполнителя —{' '}
                  {snapshot.transactional.onTimeWithoutContractorFault.formatted}
                </p>
              ) : (
                <p>{snapshot.transactional.emptyHistoryLabel}</p>
              )}
              {snapshot.professional.confirmedCompetencies.length > 0 && (
                <p>
                  Подтверждённые компетенции:{' '}
                  {snapshot.professional.confirmedCompetencies
                    .map(
                      (item) =>
                        `${item.name} (${COMPETENCY_EVIDENCE_LEVEL_LABELS[item.evidenceLevel]})`,
                    )
                    .join(', ')}
                </p>
              )}
              {snapshot.verifiedImplementationResults.length > 0 && (
                <div>
                  <h3>Проверенные результаты внедрений</h3>
                  <ul className="list-disc pl-5">
                    {snapshot.verifiedImplementationResults.map((result) => (
                      <li key={result.id}>
                        {result.metricName} · {result.beforeValueLabel} → {result.afterValueLabel}{' '}
                        {result.unit} · {IMPLEMENTATION_EFFECT_STATE_LABELS[result.effectState]}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {snapshot.incompletePublicResultsNotice && (
                <p>{snapshot.incompletePublicResultsNotice}</p>
              )}
              {snapshot.demoDataNotice && <p>{snapshot.demoDataNotice}</p>}
            </section>
          ) : (
            <p>Репутация рассчитывается только по подтверждённым фактам и безопасным сделкам.</p>
          )}
          <h3>Портфолио</h3>
          <p>Кейсы под NDA обезличены. Подтверждающие документы скрыты.</p>
          {p.cases.map((item) => (
            <section key={item.id} className="border-t border-slate-700 pt-2">
              <h3>{item.title}</h3>
              <p>
                {item.clientIndustry} · {item.timelineLabel} · {item.budgetLabel}
              </p>
              <p>{item.problemSolved}</p>
              <p>{item.solutionDelivered}</p>
              <p>
                {item.contractorRole} · {item.systemsInvolved.join(', ')}
              </p>
              <p>{item.verifiedResultKpi}</p>
            </section>
          ))}
        </article>
      )}
    </>
  );
}

function CompetencyList({
  items,
  empty,
}: {
  items: ReputationSnapshot['professional']['confirmedCompetencies'];
  empty: string;
}) {
  if (items.length === 0) return <p>{empty}</p>;
  return (
    <ul className="list-disc pl-5">
      {items.map((item) => (
        <li key={`${item.kind}:${item.name}`}>
          {item.name} — {COMPETENCY_EVIDENCE_LEVEL_LABELS[item.evidenceLevel]}
          {item.supportingCaseIds.length > 0 && ` · кейсы: ${item.supportingCaseIds.join(', ')}`}
        </li>
      ))}
    </ul>
  );
}

function Reputation({ profile: p, token, onOpenProjects }: Props) {
  const [details, setDetails] = useState(false);
  const snapshot = p.reputationSnapshot ?? buildFallbackSnapshot(p);
  const transactional = snapshot.transactional;
  const repeatSafeDealsCount = transactional.repeatSafeDealsCount ?? 0;
  const antiFraudExcludedRepeatPositiveCount =
    transactional.antiFraudExcludedRepeatPositiveCount ?? 0;
  const showRepeatAntiFraudNote =
    repeatSafeDealsCount > 0 || antiFraudExcludedRepeatPositiveCount > 0;
  return (
    <section className={panel} id="reputation" aria-label="Репутация">
      <h2>Репутация</h2>
      {snapshot.demoDataNotice && <p role="note">{snapshot.demoDataNotice}</p>}
      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <h3>Верификация</h3>
          {snapshot.professional.verificationStatusLabel}
        </div>
        <div>
          <h3>Профессиональная репутация</h3>
          <p>
            Подтверждённых завершённых коммерческих кейсов —{' '}
            {snapshot.professional.verifiedCompletedCommercialCasesCount}, подтверждённое участие в
            незавершённых — {snapshot.professional.verifiedIncompleteCommercialCasesCount}, частично
            подтверждённых — {snapshot.professional.partiallyVerifiedCasesCount}, некоммерческих —{' '}
            {snapshot.professional.nonCommercialCasesCount}.
          </p>
          <p>
            Подтверждённых наград — {snapshot.professional.verifiedAwardsCount}, заявленных без
            подтверждения — {snapshot.professional.unverifiedAwardsCount}.
          </p>
        </div>
        <div>
          <h3>Транзакционная надёжность</h3>
          {transactional.hasPlatformSafeDealHistory ? (
            <ul className="list-disc pl-5">
              <li>Завершено безопасных сделок — {transactional.completedSafeDealsCount}</li>
              <li>Работы приняты — {transactional.acceptedWorks.formatted}</li>
              <li>
                Без просрочек по вине исполнителя —{' '}
                {transactional.onTimeWithoutContractorFault.formatted}
              </li>
              <li>
                Проверены результаты внедрений — {transactional.metricsVerifiedWhenDue.formatted}
              </li>
              <li>
                Подтверждённые нарушения — {transactional.confirmedViolationsCount} из{' '}
                {transactional.assessedDealsForViolationsCount}
              </li>
              <li>Открытые споры — {transactional.openDisputesCount}</li>
            </ul>
          ) : (
            <p>{transactional.emptyHistoryLabel}</p>
          )}
          {showRepeatAntiFraudNote && (
            <p className="mt-2 text-xs text-slate-300">
              Повторных безопасных сделок — {repeatSafeDealsCount}
              {antiFraudExcludedRepeatPositiveCount > 0 &&
                ` (исключено из положительного зачёта: ${antiFraudExcludedRepeatPositiveCount})`}
              . При расчёте репутации действуют правила антифрода FLOW 06.
            </p>
          )}
        </div>
      </div>
      <p>
        Уровни подтверждения компетенций:{' '}
        {Object.values(COMPETENCY_EVIDENCE_LEVEL_LABELS).join(' · ')}
      </p>
      <div>
        <h3>Подтверждённые компетенции</h3>
        <CompetencyList
          items={snapshot.professional.confirmedCompetencies}
          empty="Подтверждённых компетенций пока нет."
        />
      </div>
      <div>
        <h3>Заявленные компетенции</h3>
        <CompetencyList
          items={snapshot.professional.declaredCompetencies}
          empty="Заявленных компетенций пока нет."
        />
      </div>
      <button
        type="button"
        className={button}
        aria-expanded={details}
        onClick={() => setDetails(!details)}
      >
        {details
          ? 'Скрыть детализацию репутации'
          : 'Показать детализацию репутации и источников (Экран 06.05)'}
      </button>
      {details && (
        <ReputationDetail token={token} snapshot={snapshot} onOpenProjects={onOpenProjects} />
      )}
    </section>
  );
}

function ReputationDetail({
  token,
  snapshot,
  onOpenProjects,
}: {
  token: string;
  snapshot: ReputationSnapshot;
  onOpenProjects?: () => void;
}) {
  const query = useOwnReputation(token);
  const detail = query.data;
  return (
    <section
      aria-label="Детализация репутации и источников (Экран 06.05)"
      className="space-y-3 border-t border-slate-700 pt-3"
    >
      <h3>Экран 06.05. Собственная репутация и источники</h3>
      {query.isPending && <p role="status">Загрузка источников репутации…</p>}
      {query.error && (
        <p>
          Детализация источников временно недоступна. Сводные показатели рассчитаны по данным
          профиля и обновятся после восстановления сервиса.
        </p>
      )}
      {detail && (
        <>
          <section aria-label="Источники показателей">
            <h4>Источники показателей</h4>
            <ul className="space-y-2">
              {detail.sources.map((source) => (
                <li key={source.indicatorKey}>
                  <p>
                    <strong>{source.indicatorLabel}</strong> · {source.formattedValue} ·{' '}
                    {source.sourceFlow}
                  </p>
                  {source.sourceEntities.length > 0 && (
                    <ul className="list-disc pl-5 text-xs">
                      {source.sourceEntities.map((entity) => (
                        <li key={`${entity.entityType}:${entity.entityId}`}>
                          {entity.entityType === 'case' ? (
                            <a className="underline" href={`#portfolio-case-${entity.entityId}`}>
                              {entity.title}
                            </a>
                          ) : (
                            entity.title
                          )}{' '}
                          · {entity.statusLabel}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Подтверждённые факты">
            <h4>Подтверждённые факты</h4>
            {detail.confirmedFacts.length === 0 && <p>Подтверждённых фактов пока нет.</p>}
            <ul className="space-y-2">
              {detail.confirmedFacts.map((fact) => (
                <li key={fact.caseId}>
                  <p>
                    {fact.caseTitle} · {fact.verificationStatus} ·{' '}
                    {CASE_COMPLETION_STATUS_LABELS[fact.completionStatus]}
                  </p>
                  {fact.facts.length > 0 && (
                    <ul className="list-disc pl-5">
                      {fact.facts.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Недостающие и неточные данные">
            <h4>Недостающие и неточные данные</h4>
            {detail.missingOrUncertainItems.length === 0 ? (
              <p>Недостающих данных нет.</p>
            ) : (
              <ul className="list-disc pl-5">
                {detail.missingOrUncertainItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label="Активные ограничения">
            <h4>Активные ограничения</h4>
            {detail.activeRestrictions.length === 0 ? (
              <p>Активных ограничений нет.</p>
            ) : (
              <ul className="space-y-2">
                {detail.activeRestrictions.map((restriction) => (
                  <li key={restriction.id}>
                    <p>
                      {CONTRACTOR_VIOLATION_SEVERITY_LABELS[restriction.severity]} ·{' '}
                      {restriction.publicSummary}
                    </p>
                    <p className="text-xs">
                      Решение: {DATE(restriction.decidedAt)} ·{' '}
                      {restriction.publiclyDisclosable
                        ? 'может публиковаться как предупреждение'
                        : 'не публикуется публично'}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label="Пути апелляции и исправления">
            <h4>Пути апелляции и исправления</h4>
            <ul className="space-y-2">
              {detail.appealAndCorrectionPaths.map((path) => (
                <li key={path.scope}>
                  <p>
                    <strong>{path.label}</strong> · {path.targetSection}
                  </p>
                  <p>{path.ruleNote}</p>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <VerifiedResults snapshot={snapshot} />
      <p>Дата пересчёта репутации: {DATE(snapshot.calculatedAt)}</p>
      <div className="flex flex-wrap gap-2">
        <a className={button} href="#portfolio">
          Перейти к кейсам в портфолио
        </a>
        {onOpenProjects && (
          <button type="button" className={button} onClick={onOpenProjects}>
            Перейти в «Мои проекты»
          </button>
        )}
        <a className={button} href="#basic-profile">
          Редактировать профиль и портфолио (FLOW 01)
        </a>
      </div>
      <p>
        Отдельной системы спора рейтинга нет. Профессиональный опыт исправляется через кейсы и
        достижения (FLOW 01), факты безопасных сделок — через куратора (FLOW 03–04), проверенные
        метрики — через пересмотр результатов внедрений (FLOW 05).
      </p>
    </section>
  );
}

function VerifiedResults({ snapshot }: { snapshot: ReputationSnapshot }) {
  const results: VerifiedImplementationMetricPublic[] = snapshot.verifiedImplementationResults;
  return (
    <section aria-label="Проверенные результаты внедрений">
      <h4>Проверенные результаты внедрений (FLOW 05)</h4>
      {results.length === 0 && <p>Проверенных результатов внедрений пока нет.</p>}
      <ul className="space-y-2">
        {results.map((result) => (
          <li key={result.id}>
            <p>
              {result.metricName} · {IMPLEMENTATION_EFFECT_STATE_LABELS[result.effectState]} ·{' '}
              {result.verificationStatusLabel}
            </p>
            <p>
              {result.beforeValueLabel} → {result.afterValueLabel} {result.unit}
              {result.agreedTargetLabel ? ` · согласованная цель: ${result.agreedTargetLabel}` : ''}
              {result.targetAchieved === null
                ? ''
                : result.targetAchieved
                  ? ' · цель достигнута'
                  : ' · цель не достигнута'}
            </p>
            {result.measurementPeriodLabel && (
              <p>Период измерения: {result.measurementPeriodLabel}</p>
            )}
            {result.contextNote && <p>{result.contextNote}</p>}
          </li>
        ))}
      </ul>
      {snapshot.incompletePublicResultsNotice && (
        <p role="note">{snapshot.incompletePublicResultsNotice}</p>
      )}
      <details>
        <summary>Статусы результатов внедрений (7 состояний)</summary>
        <ul className="list-disc pl-5">
          {Object.values(IMPLEMENTATION_EFFECT_STATE_LABELS).map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function Availability({ profile: p, token }: Props) {
  const action = useUpdateAvailability(token);
  const current = p.availability;
  const [status, setStatus] = useState<ContractorAvailabilityStatus>(
    current?.status ?? 'unspecified',
  );
  return (
    <section className={panel} aria-label="Доступность исполнителя">
      <h2>Доступность исполнителя</h2>
      <p>
        Текущий статус: {CONTRACTOR_AVAILABILITY_LABELS[current?.status ?? 'unspecified']}
        {current?.updatedAt ? ` · обновлено ${DATE(current.updatedAt)}` : ''}
      </p>
      <Form label="Доступность исполнителя" action={action} success="Статус доступности сохранён">
        <Select
          label="Статус доступности"
          name="status"
          options={CONTRACTOR_AVAILABILITY_LABELS}
          value={status}
          onChange={(event) => setStatus(event.target.value as ContractorAvailabilityStatus)}
        />
        {status === 'available_from_date' && (
          <Field
            label="Доступен с даты"
            name="availableFromDate"
            type="date"
            required
            defaultValue={current?.availableFromDate ?? ''}
          />
        )}
        <button type="submit" className={button}>
          Сохранить статус доступности
        </button>
      </Form>
      <p className="text-slate-400">
        Доступность не влияет на репутацию и не скрывает профиль из общего каталога.
      </p>
    </section>
  );
}

const dictionaries = [
  ['services', 'Услуги', CONTRACTOR_SERVICE_OPTIONS],
  ['solutionTypes', 'Типы решений', CONTRACTOR_SOLUTION_TYPE_OPTIONS],
  ['technologies', 'Технологии', CONTRACTOR_TECH_STACK_OPTIONS],
  ['industries', 'Отрасли', INDUSTRY_DICTIONARY_OPTIONS],
] as const;

function BasicProfile({ profile: p, token }: Props) {
  const save = useBasicProfile(token);
  const propose = useProposeValue(token);
  const businessProcesses = p.businessProcesses ?? [];
  return (
    <section className={panel} id="basic-profile">
      <h2>Основные сведения</h2>
      <Form label="Основные сведения" action={save}>
        <div className={grid}>
          <Field
            label="Отображаемое имя"
            name="displayName"
            defaultValue={p.displayName}
            required
            minLength={2}
          />
          <Field label="Специализация" name="headline" defaultValue={p.headline} minLength={2} />
          <Select
            label="Организационный формат"
            name="organizationFormat"
            options={CONTRACTOR_ORGANIZATION_FORMAT_LABELS}
            defaultValue={p.organizationFormat}
          />
          <Select
            label="Формат работы"
            name="workFormat"
            options={CONTRACTOR_WORK_FORMAT_LABELS}
            defaultValue={p.workFormat}
          />
          <Field label="Город" name="city" required minLength={2} defaultValue={p.city} />
          <Field
            label="Размер команды"
            name="teamSize"
            type="number"
            min={1}
            defaultValue={p.teamSize ?? ''}
          />
          <Field label="Сайт" name="website" defaultValue={p.website ?? ''} />
          <Field label="GitHub" name="githubUrl" defaultValue={p.githubUrl ?? ''} />
          <Field
            label="Минимальный бюджет, ₽"
            name="minBudgetRub"
            type="number"
            min={0}
            defaultValue={p.minBudgetRub ?? ''}
          />
          <Field
            label="Обычный срок"
            name="typicalTimelineLabel"
            defaultValue={p.typicalTimelineLabel}
          />
        </div>
        <Area
          label="Краткое описание"
          name="shortDescription"
          defaultValue={p.shortDescription}
          required
          minLength={2}
          maxLength={1500}
        />
        <Check
          name="mentorReady"
          label="Готов к микропилотам с куратором"
          defaultChecked={p.mentorReady}
        />
        <p>Выберите хотя бы одно значение в каждом справочнике.</p>
        {dictionaries.map(([name, label, options]) => (
          <details key={name}>
            <summary>
              {label} · {p[name].join(', ') || 'Не выбрано'}
            </summary>
            <div className={grid}>
              {Array.from(new Set([...options, ...p[name]])).map((item) => (
                <Check
                  key={item}
                  label={item}
                  name={name}
                  value={item}
                  defaultChecked={p[name].includes(item)}
                />
              ))}
            </div>
          </details>
        ))}
        <details>
          <summary>Бизнес-процессы · {businessProcesses.join(', ') || 'Не выбрано'}</summary>
          <div className={grid}>
            {BUSINESS_PROCESS_DICTIONARY_OPTIONS.map((item) => (
              <Check
                key={item}
                label={item}
                name="businessProcesses"
                value={item}
                defaultChecked={businessProcesses.includes(item)}
              />
            ))}
          </div>
        </details>
        <button className={button} type="submit">
          Сохранить профиль
        </button>
      </Form>
      <Form
        label="Новое значение справочника"
        action={propose}
        reset
        success="Предложение отправлено"
      >
        <div className={grid}>
          <Select
            name="dictionaryKind"
            label="Справочник"
            options={{
              service: 'Услуга',
              solution_type: 'Тип решения',
              technology: 'Технология',
              industry: 'Отрасль',
            }}
          />
          <Field
            name="proposedValue"
            label="Новое значение"
            required
            minLength={2}
            maxLength={120}
          />
        </div>
        <button type="submit" className={button}>
          Предложить значение в справочник
        </button>
      </Form>
      {p.customDictionaryProposals.map((item) => (
        <p key={item.id}>
          {item.proposedValue} ·{' '}
          {{ pending: 'На рассмотрении', approved: 'Одобрено', rejected: 'Отклонено' }[item.status]}
        </p>
      ))}
    </section>
  );
}

function Achievements({ profile, token }: Props) {
  const action = useAchievement(token);
  return (
    <section className={panel}>
      <h2>Профессиональные достижения</h2>
      {profile.achievements.map((item) => (
        <p key={item.id}>
          {item.title} · {item.organizer}, {item.year} · {item.resultOrPlace} ·{' '}
          {item.contractorRole} {item.verified && '· Подтверждено'}
        </p>
      ))}
      <Form label="Новое достижение" action={action} reset success="Достижение добавлено">
        <div className={grid}>
          <Field name="title" label="Название достижения" required minLength={2} />
          <Select name="type" label="Вид достижения" options={CONTRACTOR_ACHIEVEMENT_TYPE_LABELS} />
          <Field name="organizer" label="Организатор" required minLength={2} />
          <Field name="year" label="Год" type="number" min={2000} max={2035} required />
          <Field name="resultOrPlace" label="Результат или место" required />
          <Field name="contractorRole" label="Роль участника" required minLength={2} />
          <Field name="proofUrl" type="url" label="Ссылка на подтверждение" />
        </div>
        <button type="submit" className={button}>
          Добавить достижение
        </button>
      </Form>
    </section>
  );
}
