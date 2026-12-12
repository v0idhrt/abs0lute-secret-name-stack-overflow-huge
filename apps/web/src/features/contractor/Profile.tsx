import {
  CONTRACTOR_ACHIEVEMENT_TYPE_LABELS,
  CONTRACTOR_ORGANIZATION_FORMAT_LABELS,
  CONTRACTOR_SERVICE_OPTIONS,
  CONTRACTOR_SOLUTION_TYPE_OPTIONS,
  CONTRACTOR_TECH_STACK_OPTIONS,
  CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS,
  CONTRACTOR_WORK_FORMAT_LABELS,
  type ContractorFullProfile,
  INDUSTRY_DICTIONARY_OPTIONS,
  TRANSACTIONAL_RELIABILITY_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { Area, button, Check, Field, Form, grid, panel, QueryState, Select } from './controls';
import { Portfolio } from './Portfolio';
import {
  useAchievement,
  useBasicProfile,
  useProposeValue,
  usePublicPreview,
} from './use-contractor';

type Props = { profile: ContractorFullProfile; token: string };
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
          <Reputation profile={props.profile} />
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
  return (
    <>
      <QueryState query={query} />
      {p && (
        <article className={panel}>
          <h2>{p.name}</h2>
          <p>
            {p.headline} · {p.city} · Рейтинг {p.reputationScore}/5
          </p>
          <p>{p.description}</p>
          <p>
            {p.services.join(', ')} · {p.industries.join(', ')}
          </p>
          <p>{p.systemsStack.join(', ')}</p>
          <p>
            {p.typicalBudgetRangeLabel} · {p.typicalTimelineLabel}
          </p>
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
function Reputation({ profile: p }: Pick<Props, 'profile'>) {
  const pro = p.professionalReputation;
  const tx = p.transactionalReputation;
  return (
    <section className={panel}>
      <h2>Репутация</h2>
      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <h3>Верификация</h3>
          {CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS[p.verificationStatus]}
        </div>
        <div>
          <h3>Профессиональная репутация · {pro.score}/100</h3>
          <p>{pro.summaryLabel}</p>
          <p>
            Подтверждено коммерческих кейсов — {pro.verifiedCommercialCasesCount}, из них NDA —{' '}
            {pro.verifiedNdaCasesCount}. Некоммерческих — {pro.nonCommercialCasesCount}.
            Подтверждённых достижений — {pro.verifiedAchievementsCount}.
          </p>
        </div>
        <div>
          <h3>Транзакционная надёжность</h3>
          <p>{TRANSACTIONAL_RELIABILITY_LABELS[tx.level]}</p>
          <p>
            Завершено безопасных сделок — {tx.completedSafeDealsCount} из {tx.totalSafeDealsCount},
            в срок — {tx.onTimeProjectsCount}. С проверенными метриками —{' '}
            {tx.verifiedMetricsProjectsCount}, достигли KPI — {tx.achievedKpiProjectsCount}.
          </p>
        </div>
      </div>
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
  return (
    <section className={panel}>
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
