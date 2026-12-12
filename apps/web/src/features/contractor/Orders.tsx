import {
  ALLOWED_DEAL_FORMAT_LABELS,
  COLLABORATION_PROPOSAL_STATUS_LABELS,
  type ContractorPortfolioCase,
  calculateSafeDealCommissionPreview,
  DESIRED_TIMELINE_LABELS,
  type ExecutorProposalInboxItem,
  MARKETPLACE_ORDER_STATUS_LABELS,
  ORDER_BID_COST_TYPE_LABELS,
  ORDER_BID_PRICE_OPTION_LABELS,
  ORDER_BID_STATUS_LABELS,
  ORDER_BID_TIMELINE_OPTION_LABELS,
  type OrderBid,
} from '@app/shared';
import { useState } from 'react';
import {
  Area,
  button,
  Check,
  Field,
  Form,
  grid,
  Navigation,
  panel,
  QueryState,
  Select,
  Specification,
} from './controls';
import {
  useAnswerProposal,
  useBids,
  useMarketplace,
  useProposals,
  useSubmitBid,
  useUpdateBid,
  useWithdrawBid,
} from './use-contractor-orders';

const tabs = ['Биржа заказов', 'Предложения сотрудничества', 'Мои отклики'] as const;
type Props = { token: string; cases: ContractorPortfolioCase[]; verify: () => void };
export function Orders(props: Props) {
  const [tab, setTab] = useState<(typeof tabs)[number]>(tabs[0]);
  return (
    <>
      <Navigation options={tabs} active={tab} select={setTab} label="Заказы" />
      {tab === tabs[0] && <Marketplace {...props} />}
      {tab === tabs[1] && <Invitations token={props.token} />}
      {tab === tabs[2] && <MyBids token={props.token} />}
    </>
  );
}

function Marketplace({ token, cases, verify }: Props) {
  const { orders, apply } = useMarketplace(token);
  const data = orders.data;
  const quota = data?.demoResponseQuota;
  const commission = calculateSafeDealCommissionPreview(0);
  return (
    <>
      <form
        className={panel}
        aria-label="Фильтры заказов"
        onSubmit={(event) => {
          event.preventDefault();
          apply(new FormData(event.currentTarget));
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Поиск по заказам" name="q" />
          <Field label="Отрасль" name="industry" />
          <Field label="Тип решения" name="solutionType" />
          <Field label="Услуга" name="service" />
          <Field label="Технология" name="technology" />
          <Field label="Бюджет до, ₽" name="maxBudgetRub" type="number" min={0} />
          <Select
            label="Желаемый срок"
            name="desiredTimeline"
            options={{ '': 'Любой', ...DESIRED_TIMELINE_LABELS }}
          />
          <Select
            label="Допустимый формат сделки"
            name="allowedDealFormat"
            options={{ '': 'Любой', safe_deal_only: 'Только безопасная сделка' }}
          />
        </div>
        <button type="submit" className={button}>
          Применить фильтры
        </button>
      </form>
      <QueryState query={orders} />
      {quota && (
        <aside className={panel} aria-label="Демо-пакет откликов">
          <p>
            Доступно откликов: {quota.remainingSlots} из {quota.totalSlots}
          </p>
          <p>{quota.tariffLabel}</p>
          <p>Ответы на персональные приглашения не расходуют пакет откликов</p>
        </aside>
      )}
      {data && !data.canSubmitBid && (
        <aside className={panel}>
          <p>{data.bidBlockedReason || 'Для отклика пройдите верификацию.'}</p>
          <button className={button} type="button" onClick={verify}>
            Перейти к верификации в Настройках
          </button>
        </aside>
      )}
      {data?.orders.length === 0 && <p>Подходящих заказов пока нет.</p>}
      {data?.orders.map((order) => {
        return (
          <article key={order.id} className={panel}>
            <h2>{order.title}</h2>
            <div className="flex flex-wrap gap-2">
              {order.allowedDealFormat === 'safe_deal_only' && (
                <span className="inline-block rounded border border-slate-600 px-2 py-1">
                  Только безопасная сделка
                </span>
              )}
              {order.hasFullTzAccess === false && (
                <span className="inline-block rounded border border-slate-600 px-2 py-1">
                  Краткий бриф (полное ТЗ открывается по разрешению заказчика)
                </span>
              )}
            </div>
            <p>
              {order.publicCompanyLabel} · {order.industry} ·{' '}
              {MARKETPLACE_ORDER_STATUS_LABELS[order.status]}
            </p>
            <p>{order.businessProblem}</p>
            <p>{order.proposedSolutionSummary}</p>
            <p>
              {order.solutionType} · {order.requiredServices.join(', ')} ·{' '}
              {order.technologies.join(', ')}
            </p>
            <p>
              {order.budgetLabel} · {order.desiredTimelineLabel}
            </p>
            {order.shortBrief && (
              <div className="space-y-1 rounded border border-slate-700 p-3">
                <h3>Краткий бриф</h3>
                <p>{order.shortBrief.anonymizedBusinessContext}</p>
                <p>{order.shortBrief.problemSummary}</p>
                <p>{order.shortBrief.keyRequirements.join(', ')}</p>
                <p>
                  {order.shortBrief.budgetSummary} · {order.shortBrief.timelineSummary}
                </p>
              </div>
            )}
            <aside className="rounded border border-slate-700 p-3">
              <p>
                Безопасная сделка с сопровождением куратора: комиссия{' '}
                {commission.customerCommissionPercent}% с заказчика и{' '}
                {commission.contractorCommissionPercent}% с исполнителя.
              </p>
            </aside>
            <Specification spec={order.approvedTzSnapshot} note={order.customerNote} />
            <BidComposer
              token={token}
              orderId={order.id}
              cases={cases}
              blocked={!data.canSubmitBid}
            />
          </article>
        );
      })}
    </>
  );
}
function EstimateFields({ bid }: { bid?: OrderBid }) {
  return (
    <div className={grid}>
      <Field
        label="Стоимость, ₽"
        name="proposedCostRub"
        type="number"
        min={0}
        required
        defaultValue={bid?.proposedCostRub ?? ''}
      />
      <Select
        label="Тип стоимости"
        name="costType"
        options={ORDER_BID_COST_TYPE_LABELS}
        defaultValue={bid?.costType ?? 'preliminary'}
      />
      <Field
        label="Срок в днях"
        name="proposedTimelineDays"
        type="number"
        min={1}
        defaultValue={bid?.proposedTimelineDays ?? ''}
      />
      <Field
        label="Срок выполнения"
        name="proposedTimelineLabel"
        placeholder="Например, 2 недели"
        minLength={2}
        defaultValue={bid?.proposedTimelineLabel ?? ''}
      />
    </div>
  );
}
function BidComposer({
  token,
  orderId,
  cases,
  blocked,
}: {
  token: string;
  orderId: string;
  cases: ContractorPortfolioCase[];
  blocked: boolean;
}) {
  const action = useSubmitBid(token, orderId);
  const [mode, setMode] = useState('estimate');
  const [priceOption, setPriceOption] = useState('exact');
  const [timelineOption, setTimelineOption] = useState('days');
  const clarify = mode === 'clarify_before_estimate';
  return (
    <Form
      label="Отклик на заказ"
      action={action}
      disabled={blocked || action.isSuccess}
      success="Отклик отправлен. Переписка доступна в разделе «Сообщения»."
    >
      <Select
        name="mode"
        label="Формат отклика"
        options={{
          estimate: 'Дать оценку стоимости и срока',
          clarify_before_estimate: 'Уточнить детали перед оценкой',
        }}
        value={mode}
        onChange={(e) => setMode(e.target.value)}
      />
      {clarify ? (
        <Area label="Вопросы заказчику" name="clarificationQuestions" required maxLength={2500} />
      ) : (
        <>
          <Select
            name="priceOption"
            label="Вариант стоимости (FLOW 02)"
            options={ORDER_BID_PRICE_OPTION_LABELS}
            value={priceOption}
            onChange={(e) => setPriceOption(e.target.value)}
          />
          {priceOption === 'range' ? (
            <div className={grid}>
              <Field
                label="Стоимость от, ₽"
                name="proposedCostMinRub"
                type="number"
                min={0}
                required
              />
              <Field
                label="Стоимость до, ₽"
                name="proposedCostMaxRub"
                type="number"
                min={0}
                required
              />
              <Select
                label="Тип стоимости"
                name="costType"
                options={ORDER_BID_COST_TYPE_LABELS}
                defaultValue="preliminary"
              />
            </div>
          ) : priceOption === 'negotiable' ? (
            <p>Стоимость и детали обсудим в переписке.</p>
          ) : (
            <div className={grid}>
              <Field label="Стоимость, ₽" name="proposedCostRub" type="number" min={0} required />
              <Select
                label="Тип стоимости"
                name="costType"
                options={ORDER_BID_COST_TYPE_LABELS}
                defaultValue="preliminary"
              />
            </div>
          )}
          <Select
            name="timelineOption"
            label="Вариант срока"
            options={ORDER_BID_TIMELINE_OPTION_LABELS}
            value={timelineOption}
            onChange={(e) => setTimelineOption(e.target.value)}
          />
          {timelineOption === 'negotiable' ? (
            <p>Срок обсудим в переписке.</p>
          ) : (
            <div className={grid}>
              <Field label="Срок в днях" name="proposedTimelineDays" type="number" min={1} />
              <Field
                label="Срок выполнения"
                name="proposedTimelineLabel"
                placeholder="Например, 2 недели"
                minLength={2}
              />
            </div>
          )}
        </>
      )}
      <Area label="Сопроводительное письмо" name="coverLetter" maxLength={2500} />
      {cases.length > 0 && (
        <details>
          <summary>Прикрепить релевантные кейсы (до 5)</summary>
          {cases.map((item) => (
            <Check name="attachedCaseIds" key={item.id} value={item.id} label={item.title} />
          ))}
        </details>
      )}
      <button className={button} type="submit">
        Отправить отклик
      </button>
    </Form>
  );
}
function MyBids({ token }: { token: string }) {
  const bids = useBids(token);
  return (
    <>
      <QueryState query={bids} />
      {bids.data?.bids.length === 0 && <p>У вас пока нет откликов.</p>}
      {bids.data?.bids.map((bid) => (
        <BidCard key={bid.id} token={token} bid={bid} />
      ))}
    </>
  );
}
function BidCard({ token, bid }: { token: string; bid: OrderBid }) {
  const update = useUpdateBid(token, bid.id);
  const withdraw = useWithdrawBid(token, bid.id);
  return (
    <article className={panel}>
      <h2>{bid.orderTitle}</h2>
      <span className="inline-block rounded bg-slate-800 px-2 py-1">
        {ORDER_BID_STATUS_LABELS[bid.status]}
      </span>
      <p>{bid.clarificationQuestions}</p>
      {bid.proposedCostRub !== null && (
        <p>
          {bid.proposedCostRub} ₽ · {bid.proposedTimelineLabel}
        </p>
      )}
      {['sent', 'under_review', 'in_discussion'].includes(bid.status) && (
        <>
          <Form label="Оценка отклика" action={update} disabled={withdraw.isPending}>
            <EstimateFields bid={bid} />
            <Area
              label="Сопроводительное письмо"
              name="coverLetter"
              defaultValue={bid.coverLetter ?? ''}
            />
            <button type="submit" className={button}>
              Сохранить оценку
            </button>
          </Form>
          <Form label="Отзыв отклика" action={withdraw} disabled={update.isPending}>
            <button className={button} type="submit">
              Отозвать отклик
            </button>
          </Form>
        </>
      )}
    </article>
  );
}
function Invitations({ token }: { token: string }) {
  const query = useProposals(token);
  return (
    <>
      <QueryState query={query} />
      {query.data?.proposals.length === 0 && <p>Новых предложений пока нет.</p>}
      {query.data?.proposals.map((item) => (
        <Invitation key={item.proposal.id} item={item} token={token} />
      ))}
    </>
  );
}
function Invitation({ item, token }: { item: ExecutorProposalInboxItem; token: string }) {
  const { proposal } = item;
  const action = useAnswerProposal(token, proposal.id);
  return (
    <article className={panel}>
      <h2>{proposal.approvedTzSnapshot.title}</h2>
      <p>
        {item.publicCompanyLabel} · {item.industry} ·{' '}
        {COLLABORATION_PROPOSAL_STATUS_LABELS[proposal.status]}
      </p>
      <p>Ответ на приглашение бесплатен и не расходует квоту откликов</p>
      {proposal.allowedDealFormat && (
        <p>Допустимый формат сделки: {ALLOWED_DEAL_FORMAT_LABELS[proposal.allowedDealFormat]}</p>
      )}
      <p>Структурированное КП формируется в разделе «Сообщения».</p>
      <p>{item.businessProblem}</p>
      <p>
        {proposal.budgetLabel} · {proposal.desiredTimelineLabel}
      </p>
      <p>{proposal.coverLetter}</p>
      <p>{proposal.customerNote}</p>
      <Specification spec={proposal.approvedTzSnapshot} />
      {proposal.status !== 'declined' && proposal.status !== 'accepted' && (
        <Form label="Ответ на предложение" action={action} success="Ответ отправлен">
          <Area label="Сообщение заказчику" name="message" maxLength={2500} />
          <div className={grid}>
            <Field
              label="Ваша стоимость, ₽"
              name="proposedCostRub"
              type="number"
              min={0}
              required
              defaultValue={item.proposedCostRub ?? ''}
            />
            <Field
              label="Ваш срок"
              name="proposedTimelineLabel"
              required
              maxLength={120}
              defaultValue={item.proposedTimelineLabel ?? ''}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={button} name="action" value="discuss" formNoValidate>
              Начать обсуждение
            </button>
            <button type="submit" className={button} name="action" value="counter_offer">
              Предложить условия
            </button>
            <button type="submit" className={button} name="action" value="decline" formNoValidate>
              Отклонить
            </button>
          </div>
        </Form>
      )}
    </article>
  );
}
