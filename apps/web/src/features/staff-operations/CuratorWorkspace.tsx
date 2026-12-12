import {
  CONTRACTOR_VIOLATION_SEVERITY_LABELS,
  type CuratorUser,
  DEAL_FORMAT_LABELS,
  DELAY_FAULT_PARTY_LABELS,
  DELAY_REASON_CODE_LABELS,
  EXTERNAL_DEAL_STATUS_LABELS,
  METRIC_EVIDENCE_KIND_LABELS,
  METRIC_VALIDATION_STATUS_LABELS,
  type ProjectDeal,
  SAFE_DEAL_STATUS_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { CuratorFlow04DealPanel } from '@/features/deal-flow';
import { AssociationExpertSupportPanel } from '@/features/expert-workspace';
import { CuratorPartnerNetworkPanel } from '@/features/partner-network';
import { Area, BADGE, BUTTON, FIELD, Form, PANEL, QueryState, Select } from './ui';
import {
  curatorKey,
  useCheckpoint,
  useCuratorQueue,
  useValidateMetrics,
} from './use-staff-operations';

const DATE = (value: string | null) => (value ? new Date(value).toLocaleString('ru-RU') : '—');
const MONEY = (value: number | null) =>
  value === null ? 'нет данных' : `${value.toLocaleString('ru-RU')} ₽`;

const RESOLUTION_OUTCOMES = {
  accept_work: 'Принять работу',
  return_for_rework: 'Вернуть на доработку',
  partial_completion: 'Зафиксировать частичное выполнение',
  cancel: 'Отменить сделку',
} as const;

function OfferVersion({ offer }: { offer: ProjectDeal['offerVersions'][number] }) {
  return (
    <details className="rounded border border-slate-700 p-2">
      <summary className="cursor-pointer">
        Оффер №{offer.version} · {MONEY(offer.costRub)} · {offer.timelineDays} дн.
      </summary>
      <p>
        Предложен: {offer.proposedByRole === 'customer' ? 'заказчиком' : 'исполнителем'} ·{' '}
        {offer.scopeOfWork}
      </p>
      <p>
        Оплата: {offer.paymentTerms} · Комиссия: {offer.platformCommissionLabel}
      </p>
      <p>
        Заказчик подтвердил: {offer.customerConfirmed ? 'да' : 'нет'} · Исполнитель подтвердил:{' '}
        {offer.contractorConfirmed ? 'да' : 'нет'} · Куратор проверил:{' '}
        {offer.curatorReviewed ? 'да' : 'нет'}
      </p>
      <ul className="list-disc pl-5">
        {offer.milestones.map((milestone) => (
          <li key={milestone.id}>
            {milestone.title} · {milestone.deliverable} · {milestone.dueDays} дн. ·{' '}
            {MONEY(milestone.amountRub)}
          </li>
        ))}
      </ul>
    </details>
  );
}

function DealMetrics({ deal }: { deal: ProjectDeal }) {
  return (
    <div className="space-y-2">
      <h6 className="font-medium">Метрики эффективности</h6>
      {deal.metrics.length === 0 && <p>План метрик ещё не сформирован.</p>}
      {deal.metrics.map((metric) => (
        <div key={metric.id} className="rounded border border-slate-700 p-2">
          <p>
            <strong>
              {metric.name} ({metric.unit})
            </strong>{' '}
            · {METRIC_VALIDATION_STATUS_LABELS[metric.validationStatus]}
          </p>
          <p>
            Базовая линия: {metric.baselineValue ?? metric.baselineUnknownNote ?? 'нет данных'} (
            {metric.baselinePeriodLabel}) · После: {metric.measuredAfterValue ?? 'нет данных'}{' '}
            {metric.measuredAfterPeriodLabel ?? ''}
          </p>
          <p>
            Цель: {metric.targetValue ?? 'не задана'} · Ответственная сторона:{' '}
            {metric.responsibleParty === 'customer' ? 'заказчик' : 'исполнитель'} · Окно:{' '}
            {metric.observationWindowDays} дн.
          </p>
          <p>
            Вторая сторона подтвердила: {metric.counterpartyConfirmed ? 'да' : 'нет'}
            {metric.counterpartyDisputeNote
              ? ` · Замечания: ${metric.counterpartyDisputeNote}`
              : ''}
          </p>
          {metric.curatorComment && <p>Комментарий куратора: {metric.curatorComment}</p>}
          <div>
            <p>Доказательства:</p>
            {metric.evidence.length === 0 && <p>Доказательства не приложены.</p>}
            <ul className="list-disc pl-5">
              {metric.evidence.map((item) => (
                <li key={item.id}>
                  {METRIC_EVIDENCE_KIND_LABELS[item.kind]} · {item.title} ·{' '}
                  {item.referenceOrSummary} ·{' '}
                  {item.submittedByRole === 'customer' ? 'заказчик' : 'исполнитель'}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ))}
    </div>
  );
}

function CheckpointForms({ token, deal }: { token: string; deal: ProjectDeal }) {
  const approve = useCheckpoint(token, deal.id);
  const delay = useCheckpoint(token, deal.id);
  const dispute = useCheckpoint(token, deal.id);
  const notEvaluated = useCheckpoint(token, deal.id);
  const violation = useCheckpoint(token, deal.id);
  const revoke = useCheckpoint(token, deal.id);
  return (
    <section aria-label="Действия куратора" className="space-y-3">
      <h6 className="font-medium">Контрольные точки куратора</h6>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className={PANEL}>
          <Form
            label="Проверка оффера и плана метрик"
            action={approve}
            success="Оффер и план метрик проверены"
          >
            <Area
              name="comment"
              label="Комментарий куратора (обязательно)"
              required
              minLength={2}
              maxLength={2000}
            />
            <button type="submit" name="action" value="approve_offer_and_plan" className={BUTTON}>
              Проверить и одобрить оффер и план метрик
            </button>
          </Form>
        </div>
        <div className={PANEL}>
          <Form label="Фиксация просрочки" action={delay} reset success="Просрочка зафиксирована">
            <Select
              name="faultParty"
              label="Ответственная сторона"
              options={DELAY_FAULT_PARTY_LABELS}
            />
            <Select
              name="delayReasonCode"
              label="Причина просрочки"
              options={DELAY_REASON_CODE_LABELS}
            />
            {deal.stages && deal.stages.length > 0 && (
              <label className="block">
                Затронутый этап
                <select name="stageId" className={FIELD} defaultValue="">
                  <option value="">Вся сделка / активный этап</option>
                  {deal.stages.map((stage) => (
                    <option key={stage.id} value={stage.id}>
                      Этап {stage.order}: {stage.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Area
              name="comment"
              label="Причина и комментарий (обязательно)"
              required
              minLength={2}
              maxLength={2000}
            />
            <button type="submit" name="action" value="record_delay_fault" className={BUTTON}>
              Зафиксировать просрочку и ответственную сторону
            </button>
          </Form>
        </div>
        <div className={PANEL}>
          <Form label="Разрешение спора" action={dispute} reset success="Спор разрешён">
            <Select
              name="faultParty"
              label="Ответственная сторона"
              options={DELAY_FAULT_PARTY_LABELS}
            />
            <Select name="resolutionOutcome" label="Итог спора" options={RESOLUTION_OUTCOMES} />
            <Area
              name="comment"
              label="Решение куратора (обязательно)"
              required
              minLength={2}
              maxLength={2000}
            />
            <button type="submit" name="action" value="resolve_dispute" className={BUTTON}>
              Разрешить спор
            </button>
          </Form>
        </div>
        <div className={PANEL}>
          <Form
            label="Эффективность не оценена"
            action={notEvaluated}
            success="Отмечено «Эффективность не оценена»"
          >
            <Area
              name="comment"
              label="Причина отсутствия данных (обязательно)"
              required
              minLength={2}
              maxLength={2000}
            />
            <button
              type="submit"
              name="action"
              value="mark_efficiency_not_evaluated"
              className={BUTTON}
            >
              Отметить «Эффективность не оценена»
            </button>
          </Form>
        </div>
        <div className={PANEL}>
          <Form
            label="Фиксация подтверждённого нарушения"
            action={violation}
            reset
            success="Нарушение зафиксировано"
          >
            <Select
              name="violationSeverity"
              label="Степень нарушения"
              options={{
                ranking_warning: CONTRACTOR_VIOLATION_SEVERITY_LABELS.ranking_warning,
                blocking_restriction: CONTRACTOR_VIOLATION_SEVERITY_LABELS.blocking_restriction,
              }}
            />
            <label className="flex items-start gap-2">
              <input type="checkbox" name="publiclyDisclosable" className="mt-1" />
              Публично раскрывать предупреждение о нарушении
            </label>
            <Area
              name="comment"
              label="Основание и комментарий (обязательно)"
              required
              minLength={2}
              maxLength={2000}
            />
            <button type="submit" name="action" value="record_violation" className={BUTTON}>
              Зафиксировать нарушение
            </button>
          </Form>
        </div>
        <div className={PANEL}>
          <Form
            label="Отмена решения о нарушении"
            action={revoke}
            reset
            success="Решение о нарушении отменено"
          >
            <label className="block">
              Идентификатор нарушения
              <input className={FIELD} name="violationId" required minLength={1} maxLength={120} />
            </label>
            <Area
              name="comment"
              label="Причина отмены (обязательно)"
              required
              minLength={2}
              maxLength={2000}
            />
            <button type="submit" name="action" value="revoke_violation" className={BUTTON}>
              Отменить решение о нарушении
            </button>
          </Form>
        </div>
      </div>
    </section>
  );
}

function MetricsValidation({ token, deal }: { token: string; deal: ProjectDeal }) {
  const action = useValidateMetrics(token, deal.id);
  return (
    <section aria-label="Валидация метрик эффективности" className={PANEL}>
      <h6 className="font-medium">Валидация метрик эффективности</h6>
      <Form
        label="Валидация метрик эффективности"
        action={action}
        success="Решение по метрикам сохранено"
      >
        <Select
          name="decision"
          label="Решение по метрикам"
          options={{
            checked_by_curator: 'Проверено куратором',
            needs_clarification: 'Требуются уточнения',
            disputed: 'Оспаривается',
            not_evaluated: 'Не оценено',
          }}
        />
        <Area
          name="comment"
          label="Комментарий куратора (обязательно)"
          required
          minLength={2}
          maxLength={2000}
        />
        <button type="submit" className={BUTTON}>
          Применить решение по метрикам
        </button>
      </Form>
    </section>
  );
}

function DealCard({ token, deal }: { token: string; deal: ProjectDeal }) {
  const financial = deal.financialEvaluation;
  const status = deal.safeDealStatus
    ? SAFE_DEAL_STATUS_LABELS[deal.safeDealStatus]
    : deal.externalStatus
      ? EXTERNAL_DEAL_STATUS_LABELS[deal.externalStatus]
      : 'Статус не определён';
  return (
    <section aria-label={`Сделка «${deal.projectTitle}»`} className={PANEL}>
      <header className="space-y-1">
        <h5 className="font-medium">{deal.projectTitle}</h5>
        <div className="flex flex-wrap gap-2">
          <span className={BADGE}>{DEAL_FORMAT_LABELS[deal.format]}</span>
          <span className={BADGE}>{status}</span>
          {deal.customerCommissionRebateEligible && (
            <span className={BADGE}>Доступен возврат части комиссии</span>
          )}
        </div>
      </header>
      <p>
        Заказчик: {deal.customerDisplayLabel} · Исполнитель: {deal.contractorName}
      </p>
      <p>
        Согласованная стоимость: {MONEY(deal.agreedCostRub)} · Срок: {deal.agreedTimelineDays} дн.
      </p>
      <p>
        Срок сдачи: {DATE(deal.currentDeadlineAt)} · Изначальный срок:{' '}
        {DATE(deal.initialDeadlineAt)}
      </p>
      <p>
        Оплата зарезервирована: {DATE(deal.paymentReservedAt)} · Запуск:{' '}
        {DATE(deal.launchedInProductionAt)}
      </p>
      <p>{deal.expectedResultSummary}</p>

      <div>
        <h6 className="font-medium">Версии оффера</h6>
        {deal.offerVersions.length === 0 && <p>Офферы ещё не созданы.</p>}
        {deal.offerVersions.map((offer) => (
          <OfferVersion key={offer.version} offer={offer} />
        ))}
      </div>

      <div>
        <h6 className="font-medium">История переносов сроков</h6>
        {deal.deadlineHistory.length === 0 && <p>Переносов не было.</p>}
        <ul className="space-y-1">
          {deal.deadlineHistory.map((entry) => (
            <li key={entry.id}>
              {DATE(entry.previousDeadlineAt)} → {DATE(entry.newDeadlineAt)} · {entry.reason} ·{' '}
              {DELAY_FAULT_PARTY_LABELS[entry.faultParty]}
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h6 className="font-medium">Споры</h6>
        {deal.disputes.length === 0 && <p>Споров нет.</p>}
        <ul className="space-y-1">
          {deal.disputes.map((item) => (
            <li key={item.id}>
              {item.status === 'open' ? 'Открыт' : 'Разрешён'} ·{' '}
              {item.openedByRole === 'customer' ? 'заказчик' : 'исполнитель'} · {item.reason}
              {item.faultParty && ` · ${DELAY_FAULT_PARTY_LABELS[item.faultParty]}`}
              {item.curatorDecision && ` · Решение: ${item.curatorDecision}`}
            </li>
          ))}
        </ul>
      </div>

      <DealMetrics deal={deal} />

      {financial && (
        <p>
          Чистый ежемесячный эффект: {MONEY(financial.netMonthlyEffectRub)} · Окупаемость:{' '}
          {financial.estimatedPaybackMonths === null
            ? 'нет данных'
            : `${financial.estimatedPaybackMonths} мес.`}
        </p>
      )}
      {deal.customerCommissionRebateEligible && (
        <p role="status">
          Доступен возврат части комиссии за предоставление подтверждённых метрик
          {deal.customerCommissionRebateNote ? `: ${deal.customerCommissionRebateNote}` : ''}
        </p>
      )}

      {deal.format === 'safe_deal' && (deal.stages?.length ?? 0) > 0 && (
        <CuratorFlow04DealPanel token={token} deal={deal} invalidateKeys={[curatorKey(token)]} />
      )}

      <CheckpointForms token={token} deal={deal} />
      <MetricsValidation token={token} deal={deal} />
    </section>
  );
}

function Counter({ label, value }: { label: string; value: number }) {
  return (
    <p className={PANEL}>
      <span className="block text-slate-400">{label}</span>
      <strong className="text-lg">{value}</strong>
    </p>
  );
}

export function CuratorWorkspace({
  user,
  token,
  onLogout,
}: {
  user: CuratorUser;
  token: string;
  onLogout: () => void;
}) {
  const queue = useCuratorQueue(token);
  const [view, setView] = useState<'primary' | 'attention' | 'association' | 'partner_network'>(
    'primary',
  );
  const attentionDeals = (queue.data?.deals ?? []).filter(
    (deal) =>
      Boolean(deal.attentionFlags?.requiresCuratorAttention) ||
      deal.disputes.some((d) => d.status !== 'resolved'),
  );
  const visibleDeals = view === 'attention' ? attentionDeals : (queue.data?.deals ?? []);
  return (
    <section
      aria-label="Кабинет куратора безопасных сделок"
      className="mx-auto w-full max-w-6xl space-y-5 break-words p-3 text-sm text-slate-200 sm:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <h1 className="text-xl">{user.fullName}</h1>
          <div className="flex flex-wrap gap-2">
            <span className={BADGE}>Куратор безопасных сделок</span>
            {user.isDemo && <span className={BADGE}>Демо</span>}
          </div>
        </div>
        <button type="button" className={BUTTON} onClick={onLogout}>
          Выйти
        </button>
      </header>

      <nav aria-label="Режим кабинета куратора" className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON}
          aria-pressed={view === 'primary'}
          onClick={() => setView('primary')}
        >
          Основная очередь
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-pressed={view === 'attention'}
          onClick={() => setView('attention')}
        >
          Требуют внимания ({queue.data?.attentionDealsCount ?? attentionDeals.length})
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-pressed={view === 'association'}
          onClick={() => setView('association')}
        >
          Экспертное сопровождение (FLOW 07)
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-pressed={view === 'partner_network'}
          onClick={() => setView('partner_network')}
        >
          Партнёрская сеть (FLOW 09)
        </button>
      </nav>

      {view === 'association' ? (
        <AssociationExpertSupportPanel token={token} />
      ) : view === 'partner_network' ? (
        <CuratorPartnerNetworkPanel token={token} />
      ) : (
        <>
          <QueryState query={queue} />

          {queue.data && (
            <>
              <section aria-label="Сводка куратора" className="grid gap-3 sm:grid-cols-4">
                <Counter
                  label="Требуют внимания"
                  value={queue.data.attentionDealsCount ?? attentionDeals.length}
                />
                <Counter label="Открытые споры" value={queue.data.openDisputesCount} />
                <Counter
                  label="Ожидают проверки метрик"
                  value={queue.data.pendingMetricsValidationCount}
                />
                <Counter label="Просроченные этапы" value={queue.data.overdueDealsCount} />
              </section>

              <section
                aria-label={view === 'attention' ? 'Требуют внимания куратора' : 'Сделки куратора'}
                className="space-y-4"
              >
                <h4 className="font-medium">
                  {view === 'attention' ? 'Требуют внимания' : 'Безопасные сделки'}
                </h4>
                {visibleDeals.length === 0 && (
                  <p>
                    {view === 'attention'
                      ? 'Сделок, требующих срочного внимания куратора, нет.'
                      : 'Активных сделок для сопровождения нет.'}
                  </p>
                )}
                {visibleDeals.map((deal) => (
                  <DealCard key={deal.id} token={token} deal={deal} />
                ))}
              </section>
            </>
          )}
        </>
      )}
    </section>
  );
}
