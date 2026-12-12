import {
  CONTRACTOR_VERIFICATION_LABELS,
  type CustomerProjectMarketplaceState,
  DEAL_FORMAT_LABELS,
  EXTERNAL_DEAL_STATUS_LABELS,
  MARKETPLACE_ORDER_STATUS_LABELS,
  METRIC_VALIDATION_STATUS_LABELS,
  ORDER_BID_COST_TYPE_LABELS,
  ORDER_BID_STATUS_LABELS,
  type OrderChatThread,
  type ProjectDeal,
  SAFE_DEAL_STATUS_LABELS,
  TRANSACTIONAL_RELIABILITY_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { Area, Check, Field, Form, Select } from './bridge-controls';
import { BADGE, BUTTON, PANEL } from './ContractorProfile';
import {
  useConfirmMetrics,
  useConfirmTerms,
  useCreateProjectDeal,
  useDecideBid,
  useProjectDeals,
  useProjectMarketplace,
  usePublishMarketplace,
  useReservePayment,
  useReviewDelivery,
  useSendThreadMessage,
  useSubmitMetrics,
} from './use-project-matching';

const MONEY = (value: number | null) =>
  value === null ? 'нет данных' : `${value.toLocaleString('ru-RU')} ₽`;
const DATE = (value: string | null) => (value ? new Date(value).toLocaleDateString('ru-RU') : '—');

const CONTEXT_LABELS = {
  marketplace_bid: 'Отклик на бирже',
  collaboration_proposal: 'Персональное предложение',
  deal: 'Проект',
} as const;

const DECISIONS = [
  ['under_review', 'На рассмотрение'],
  ['in_discussion', 'В обсуждение'],
  ['selected', 'Выбрать исполнителя'],
  ['rejected', 'Отклонить'],
] as const;

function MarketplaceSection({
  token,
  sessionId,
  state,
}: {
  token: string;
  sessionId: string;
  state: CustomerProjectMarketplaceState;
}) {
  const publish = usePublishMarketplace(token, sessionId);
  const decide = useDecideBid(token, sessionId);
  const order = state.order;
  return (
    <section aria-label="Биржа заказов" className="space-y-3">
      <h5 className="font-medium">Биржа заказов: открытая публикация проекта</h5>
      {order ? (
        <div className={PANEL}>
          <div className="flex flex-wrap gap-2">
            <span className={BADGE}>{MARKETPLACE_ORDER_STATUS_LABELS[order.status]}</span>
            <span className={BADGE}>Откликов: {order.bidsCount}</span>
            {order.disclosure.hideCompanyName && <span className={BADGE}>Название скрыто</span>}
            {order.disclosure.hideWebsite && <span className={BADGE}>Сайт скрыт</span>}
          </div>
          <p>
            {order.publicCompanyLabel} · {order.industry} · {order.budgetLabel} ·{' '}
            {order.desiredTimelineLabel}
          </p>
          <p>{order.businessProblem}</p>
          <p>{order.proposedSolutionSummary}</p>
          <p>
            ТЗ v{order.approvedTzSnapshot.version} «{order.approvedTzSnapshot.title}» ·{' '}
            {order.requiredServices.join(', ')} · {order.technologies.join(', ')}
          </p>
        </div>
      ) : (
        <p>Проект ещё не опубликован на бирже заказов.</p>
      )}

      <Form
        label="Публикация проекта на бирже заказов"
        action={publish}
        success={order ? 'Публикация обновлена' : 'Заказ опубликован на бирже'}
      >
        <p>
          Публикуется утверждённое ТЗ. Сырая переписка диагностики и скрытые реквизиты бизнеса не
          раскрываются.
        </p>
        <Check
          name="hideCompanyName"
          label="Скрыть название компании на бирже"
          defaultChecked={order?.disclosure.hideCompanyName ?? false}
        />
        <Check
          name="hideWebsite"
          label="Скрыть сайт компании"
          defaultChecked={order?.disclosure.hideWebsite ?? false}
        />
        <button type="submit" className={BUTTON}>
          {order ? 'Обновить публикацию заказа' : 'Опубликовать заказ на бирже'}
        </button>
      </Form>

      <div className="space-y-2">
        <h6 className="font-medium">Входящие отклики подрядчиков</h6>
        {state.bids.length === 0 && <p>Откликов пока нет.</p>}
        {state.bids.map((bid) => (
          <div key={bid.id} className={PANEL}>
            <div className="flex flex-wrap gap-2">
              <span className={BADGE}>{ORDER_BID_STATUS_LABELS[bid.status]}</span>
              <span className={BADGE}>
                {CONTRACTOR_VERIFICATION_LABELS[bid.contractorVerificationStatus]}
              </span>
              <span className={BADGE}>
                {TRANSACTIONAL_RELIABILITY_LABELS[bid.transactionalReliabilityLevel]}
              </span>
            </div>
            <p>
              <strong>{bid.contractorName}</strong> · {bid.contractorHeadline}
            </p>
            <p>
              {bid.proposedCostRub === null
                ? 'Стоимость уточняется'
                : `${MONEY(bid.proposedCostRub)} · ${
                    bid.costType ? ORDER_BID_COST_TYPE_LABELS[bid.costType] : ''
                  }`}
              {bid.proposedTimelineLabel ? ` · ${bid.proposedTimelineLabel}` : ''}
            </p>
            {bid.coverLetter && <p className="whitespace-pre-wrap">{bid.coverLetter}</p>}
            {bid.clarificationQuestions && <p>Вопросы подрядчика: {bid.clarificationQuestions}</p>}
            <div className="flex flex-wrap gap-2">
              {DECISIONS.map(([decision, label]) => (
                <button
                  key={decision}
                  type="button"
                  className={BUTTON}
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ bidId: bid.id, decision })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        ))}
        {decide.error && <p role="alert">{decide.error.message}</p>}
        {decide.isSuccess && <p role="status">Решение по отклику сохранено</p>}
      </div>
    </section>
  );
}

function ThreadCard({
  token,
  sessionId,
  thread,
  hasDeal,
}: {
  token: string;
  sessionId: string;
  thread: OrderChatThread;
  hasDeal: boolean;
}) {
  const send = useSendThreadMessage(token, sessionId, thread.id);
  const create = useCreateProjectDeal(token, sessionId, thread);
  return (
    <div className={PANEL}>
      <h5 className="font-medium">{thread.projectTitle}</h5>
      <p className="text-slate-400">
        {CONTEXT_LABELS[thread.contextKind]} · {thread.contractorName}
      </p>
      {thread.messages.length === 0 && <p>Сообщений пока нет.</p>}
      <ol className="space-y-2">
        {thread.messages.map((message) => (
          <li key={message.id} className="rounded bg-slate-950 p-2">
            <strong>{message.senderName}</strong> ·{' '}
            <time dateTime={message.createdAt}>
              {new Date(message.createdAt).toLocaleString('ru-RU')}
            </time>
            <p className="whitespace-pre-wrap">{message.body}</p>
          </li>
        ))}
      </ol>
      <Form
        label={`Сообщение подрядчику «${thread.projectTitle}»`}
        action={send}
        reset
        success="Сообщение отправлено"
      >
        <Area name="body" label="Сообщение" required maxLength={4000} />
        <button type="submit" className={BUTTON}>
          Отправить сообщение
        </button>
      </Form>
      {!hasDeal && (
        <Form
          label={`Сделка по проекту «${thread.projectTitle}»`}
          action={create}
          success="Сделка создана"
        >
          <Select name="format" label="Формат сделки" options={DEAL_FORMAT_LABELS} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name="agreedCostRub"
              label="Согласованная стоимость, ₽"
              type="number"
              min={0}
              required
            />
            <Field name="agreedTimelineDays" label="Срок в днях" type="number" min={1} required />
          </div>
          <Area
            name="expectedResultSummary"
            label="Ожидаемый результат"
            required
            minLength={4}
            maxLength={2000}
          />
          <button type="submit" className={BUTTON}>
            Создать сделку
          </button>
        </Form>
      )}
    </div>
  );
}

function DealCard({
  token,
  sessionId,
  deal,
}: {
  token: string;
  sessionId: string;
  deal: ProjectDeal;
}) {
  const confirm = useConfirmTerms(token, sessionId, deal.id);
  const reserve = useReservePayment(token, sessionId, deal.id);
  const review = useReviewDelivery(token, sessionId, deal.id);
  const submitMetrics = useSubmitMetrics(token, sessionId, deal);
  const confirmMetrics = useConfirmMetrics(token, sessionId, deal.id);
  const status = deal.safeDealStatus
    ? SAFE_DEAL_STATUS_LABELS[deal.safeDealStatus]
    : deal.externalStatus
      ? EXTERNAL_DEAL_STATUS_LABELS[deal.externalStatus]
      : 'Статус не определён';
  const canConfirmTerms =
    !deal.customerConfirmedAgreement &&
    (deal.format === 'external'
      ? deal.externalStatus === 'pending_confirmation'
      : deal.safeDealStatus === 'negotiating_terms' || deal.safeDealStatus === 'terms_agreed');
  const canReserve =
    deal.format === 'safe_deal' && deal.safeDealStatus === 'awaiting_payment_reservation';
  const canReview =
    deal.format === 'safe_deal' &&
    (deal.safeDealStatus === 'under_acceptance' || deal.safeDealStatus === 'delivered');
  const canSubmitMetrics =
    deal.format === 'safe_deal' &&
    deal.metrics.length > 0 &&
    [
      'awaiting_efficiency_evaluation',
      'awaiting_customer_action',
      'accepted',
      'completed',
    ].includes(deal.safeDealStatus ?? '');
  const canConfirmMetrics = deal.metrics.some(
    (metric) => metric.submittedByRole === 'executor' && !metric.counterpartyConfirmed,
  );
  const financial = deal.financialEvaluation;
  return (
    <div className={PANEL}>
      <div className="flex flex-wrap gap-2">
        <span className={BADGE}>{DEAL_FORMAT_LABELS[deal.format]}</span>
        <span className={BADGE}>{status}</span>
        {deal.customerCommissionRebateEligible && (
          <span className={BADGE}>Возврат части комиссии доступен</span>
        )}
      </div>
      <h5 className="font-medium">{deal.projectTitle}</h5>
      <p>
        Подрядчик: {deal.contractorName} · {MONEY(deal.agreedCostRub)} · {deal.agreedTimelineDays}{' '}
        дн.
      </p>
      <p>
        Срок сдачи: {DATE(deal.currentDeadlineAt)} · Куратор: {deal.curatorName ?? 'назначается'}
      </p>
      <p>{deal.expectedResultSummary}</p>
      {deal.deliverySummaryNote && <p>Результат от исполнителя: {deal.deliverySummaryNote}</p>}

      <div>
        <h6 className="font-medium">Метрики эффективности</h6>
        {deal.metrics.length === 0 && <p>План метрик ещё не сформирован.</p>}
        {deal.metrics.map((metric) => (
          <p key={metric.id}>
            {metric.name} ({metric.unit}) ·{' '}
            {METRIC_VALIDATION_STATUS_LABELS[metric.validationStatus]} · До:{' '}
            {metric.baselineValue ?? metric.baselineUnknownNote ?? 'нет данных'} · После:{' '}
            {metric.measuredAfterValue ?? 'нет данных'}{' '}
            {metric.measuredAfterPeriodLabel ? `(${metric.measuredAfterPeriodLabel})` : ''} · Вторая
            сторона подтвердила: {metric.counterpartyConfirmed ? 'да' : 'нет'}
          </p>
        ))}
      </div>
      {financial && (
        <p>
          Чистый ежемесячный эффект: {MONEY(financial.netMonthlyEffectRub)} · Окупаемость:{' '}
          {financial.estimatedPaybackMonths === null
            ? 'нет данных'
            : `${financial.estimatedPaybackMonths} мес.`}
        </p>
      )}
      {deal.customerCommissionRebateEligible && (
        <p role="status">Доступен возврат части комиссии за предоставление метрик</p>
      )}

      {canConfirmTerms && (
        <Form label={`Согласование условий «${deal.projectTitle}»`} action={confirm}>
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="action" value="confirm" className={BUTTON}>
              Подтвердить условия
            </button>
            <button type="submit" name="action" value="cancel" className={BUTTON}>
              Отменить сделку
            </button>
          </div>
        </Form>
      )}

      {canReserve && (
        <div>
          <button
            type="button"
            className={BUTTON}
            disabled={reserve.isPending}
            onClick={() => reserve.mutate()}
          >
            Зарезервировать оплату безопасной сделки
          </button>
          {reserve.error && <p role="alert">{reserve.error.message}</p>}
          {reserve.isSuccess && <p role="status">Оплата зарезервирована</p>}
        </div>
      )}

      {canReview && (
        <Form
          label={`Приёмка работ «${deal.projectTitle}»`}
          action={review}
          success="Решение по приёмке сохранено"
        >
          <Area name="comment" label="Комментарий к приёмке" maxLength={2000} />
          <Check
            name="launchedInProduction"
            label="Решение запущено в эксплуатацию"
            defaultChecked
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="decision" value="accept" className={BUTTON}>
              Принять работы
            </button>
            <button type="submit" name="decision" value="return_for_rework" className={BUTTON}>
              На доработку
            </button>
            <button type="submit" name="decision" value="open_dispute" className={BUTTON}>
              Открыть спор
            </button>
          </div>
        </Form>
      )}

      {canSubmitMetrics && (
        <Form
          label={`Замеры эффективности «${deal.projectTitle}»`}
          action={submitMetrics}
          success="Замеры эффективности отправлены"
        >
          {deal.metrics.map((metric) => (
            <fieldset key={metric.id} className="space-y-2">
              <legend>{metric.name}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  name={`value-${metric.id}`}
                  label="Значение после запуска"
                  type="number"
                  step="any"
                />
                <Field
                  name={`period-${metric.id}`}
                  label="Период замера"
                  minLength={2}
                  maxLength={120}
                />
              </div>
            </fieldset>
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name="monthlyOperatingCostRub"
              label="Ежемесячные расходы, ₽"
              type="number"
              min={0}
            />
            <Field
              name="confirmedMonthlyMonetaryBenefitRub"
              label="Подтверждённая выгода в месяц, ₽"
              type="number"
            />
          </div>
          <button type="submit" className={BUTTON}>
            Отправить замеры эффективности
          </button>
        </Form>
      )}

      {canConfirmMetrics && (
        <Form
          label={`Подтверждение метрик «${deal.projectTitle}»`}
          action={confirmMetrics}
          success="Решение по метрикам сохранено"
        >
          <Area name="comment" label="Комментарий к метрикам" maxLength={1500} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="decision" value="confirm" className={BUTTON}>
              Подтвердить метрики
            </button>
            <button type="submit" name="decision" value="dispute" className={BUTTON}>
              Оспорить метрики
            </button>
          </div>
        </Form>
      )}
    </div>
  );
}

function NegotiationSection({
  token,
  sessionId,
  state,
  deals,
}: {
  token: string;
  sessionId: string;
  state: CustomerProjectMarketplaceState;
  deals: ProjectDeal[];
}) {
  const activeDeals = deals.filter(
    (deal) => deal.safeDealStatus !== 'cancelled' && deal.externalStatus !== 'cancelled',
  );
  return (
    <section aria-label="Переговоры и сделки по проекту" className="space-y-3">
      <h5 className="font-medium">Переговоры и сделки по проекту</h5>
      {state.threads.length === 0 && <p>Переписок по проекту пока нет.</p>}
      {state.threads.map((thread) => (
        <ThreadCard
          key={thread.id}
          token={token}
          sessionId={sessionId}
          thread={thread}
          hasDeal={activeDeals.some((deal) => deal.threadId === thread.id)}
        />
      ))}
      {deals.length === 0 && <p>Проектных сделок пока нет.</p>}
      {deals.map((deal) => (
        <DealCard key={deal.id} token={token} sessionId={sessionId} deal={deal} />
      ))}
    </section>
  );
}

export function CustomerBridge({ token, sessionId }: { token: string; sessionId: string }) {
  const [open, setOpen] = useState(false);
  const marketplace = useProjectMarketplace(token, sessionId, open);
  const deals = useProjectDeals(token, sessionId, open);
  const state = marketplace.data ?? { order: null, bids: [], threads: [] };
  const projectDeals = deals.data?.deals ?? [];
  return (
    <section aria-label="Биржа заказов и сделки заказчика" className="space-y-3 text-sm">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">Этап 10. Биржа заказов и безопасные сделки</h4>
        <button
          type="button"
          className={BUTTON}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Свернуть биржу и сделки' : 'Открыть биржу заказов и сделки'}
        </button>
      </header>
      {open && (
        <>
          {marketplace.isPending && <p role="status">Загрузка биржи заказов…</p>}
          {deals.isPending && <p role="status">Загрузка сделок…</p>}
          <MarketplaceSection token={token} sessionId={sessionId} state={state} />
          <NegotiationSection
            token={token}
            sessionId={sessionId}
            state={state}
            deals={projectDeals}
          />
        </>
      )}
    </section>
  );
}
