import {
  DEAL_FORMAT_LABELS,
  DELAY_FAULT_PARTY_LABELS,
  EXTERNAL_DEAL_STATUS_LABELS,
  type ProjectDeal,
  SAFE_DEAL_STATUS_LABELS,
  type SafeDealOfferVersion,
} from '@app/shared';
import { DealFlowPanel } from '@/features/deal-flow';
import {
  Area,
  button,
  Field,
  Form,
  grid,
  panel,
  QueryState,
  Select,
  Specification,
} from './controls';
import { ProjectMetrics } from './ProjectMetrics';
import { workspaceKey } from './rpc';
import {
  availableActions,
  splitContractorDeals,
  useConfirmTerms,
  useContractorCooperationHistory,
  useDeadline,
  useDeals,
  useDeliver,
  useOffer,
} from './use-contractor-deals';

export function Projects({ token }: { token: string }) {
  const deals = useDeals(token);
  const cooperationHistory = useContractorCooperationHistory(token);
  const { primaryDeals, repeatDeals } = splitContractorDeals(
    deals.data?.deals,
    cooperationHistory.data,
  );
  const hasAnyDeals = primaryDeals.length > 0 || repeatDeals.length > 0;

  return (
    <>
      <QueryState query={deals} />
      {deals.data && !hasAnyDeals && (
        <p>Проектов пока нет. Оформить сотрудничество можно в переписке.</p>
      )}
      {primaryDeals.length > 0 && (
        <section aria-label="Основные сделки" className="space-y-3">
          {repeatDeals.length > 0 && <h2>Основные сделки</h2>}
          {primaryDeals.map((project) => (
            <Project key={project.id} token={token} project={project} />
          ))}
        </section>
      )}
      {repeatDeals.length > 0 && (
        <section
          aria-label="Повторные сделки (история повторного сотрудничества)"
          className="space-y-3"
        >
          <h2>Повторные сделки (история повторного сотрудничества)</h2>
          {repeatDeals.map((project) => (
            <Project key={project.id} token={token} project={project} isRepeatDeal />
          ))}
        </section>
      )}
    </>
  );
}
function Offer({ offer }: { offer: SafeDealOfferVersion }) {
  return (
    <details>
      <summary>
        Оффер №{offer.version} · {offer.costRub} ₽ · {offer.timelineDays} дн.
      </summary>
      <p>
        {offer.proposedByRole === 'executor' ? 'Исполнитель' : 'Заказчик'} · {offer.scopeOfWork}
      </p>
      <p>
        {offer.expectedDeliverables} · {offer.acceptanceCriteria}
      </p>
      <p>
        {offer.startCondition} {offer.paymentTerms} {offer.platformCommissionLabel}
      </p>
      <ul>
        {offer.milestones.map((m) => (
          <li key={m.id}>
            {m.title} · {m.deliverable} · {m.dueDays} дн. · {m.amountRub} ₽
          </li>
        ))}
      </ul>
      <p>
        {offer.changeManagementOrder} {offer.cancellationTerms} {offer.refundTerms}{' '}
        {offer.disputeResolutionOrder}
      </p>
      <p>Окно наблюдения — {offer.observationWindowDays} дн.</p>
      <p>
        Подтверждение заказчика — {offer.customerConfirmed ? 'да' : 'нет'}, исполнителя —{' '}
        {offer.contractorConfirmed ? 'да' : 'нет'}. Проверка куратора —{' '}
        {offer.curatorReviewed ? 'да' : 'нет'}.
      </p>
    </details>
  );
}
function Project({
  project: p,
  token,
  isRepeatDeal = false,
}: {
  project: ProjectDeal;
  token: string;
  isRepeatDeal?: boolean;
}) {
  const actions = availableActions(p);
  const terms = useConfirmTerms(token, p.id);
  const deadline = useDeadline(token, p.id);
  const deliver = useDeliver(token, p.id);
  const offer = p.offerVersions.at(-1);
  const showRepeatBadge = isRepeatDeal || p.isRepeatCollaboration === true;
  return (
    <article className={panel}>
      <div className="flex flex-wrap items-center gap-2">
        <h3>{p.projectTitle}</h3>
        {showRepeatBadge && (
          <span className="inline-block rounded border border-slate-500 bg-slate-800 px-2 py-0.5 text-xs text-slate-200">
            Повторное сотрудничество #{p.repeatCollaborationIndex ?? 2}
          </span>
        )}
      </div>
      {showRepeatBadge && p.sourceProjectId && (
        <p className="text-xs text-slate-400">Создано на основе предыдущего проекта</p>
      )}
      <p>
        {p.customerDisplayLabel} · {DEAL_FORMAT_LABELS[p.format]} ·{' '}
        {p.externalStatus && EXTERNAL_DEAL_STATUS_LABELS[p.externalStatus]}
        {p.safeDealStatus && SAFE_DEAL_STATUS_LABELS[p.safeDealStatus]}
      </p>
      {p.curatorName && <p>Куратор — {p.curatorName}</p>}
      <p>
        {p.agreedCostRub} ₽ · {p.agreedTimelineDays} дн.{' '}
        {p.currentDeadlineAt && (
          <>· Срок сдачи {new Date(p.currentDeadlineAt).toLocaleDateString('ru-RU')}</>
        )}
      </p>
      <p>{p.expectedResultSummary}</p>
      <Specification spec={p.agreedTzSnapshot} />
      {p.offerVersions.map((version) => (
        <Offer key={version.version} offer={version} />
      ))}
      {actions.terms && (
        <>
          <Form label="Согласование условий" action={terms}>
            <div className="flex flex-wrap gap-2">
              {p.contractorConfirmedAgreement ? (
                <span>Вы подтвердили условия</span>
              ) : (
                <button type="submit" name="action" value="confirm" className={button}>
                  Подтвердить условия
                </button>
              )}
              <button type="submit" name="action" value="cancel" className={button}>
                Отменить сделку
              </button>
            </div>
          </Form>
          {p.format === 'safe_deal' && <Revision key={offer?.version} token={token} project={p} />}
        </>
      )}
      {p.deadlineHistory.map((entry) => (
        <p key={entry.id}>
          Перенос на {new Date(entry.newDeadlineAt).toLocaleDateString('ru-RU')} · {entry.reason} ·{' '}
          {DELAY_FAULT_PARTY_LABELS[entry.faultParty]} {entry.curatorNote}
        </p>
      ))}
      {actions.deadline && (
        <details>
          <summary>Перенос срока</summary>
          <Form label="Перенос срока" action={deadline} reset success="Запрос отправлен">
            <Field
              label="Дополнительные дни"
              name="addDays"
              type="number"
              required
              min={1}
              max={180}
            />
            <Select
              label="Ответственная сторона"
              name="faultParty"
              options={DELAY_FAULT_PARTY_LABELS}
            />
            <Area label="Причина переноса" name="reason" minLength={4} required />
            <button className={button} type="submit">
              Запросить перенос срока
            </button>
          </Form>
        </details>
      )}
      {p.deliverySummaryNote && <p>Сданный результат — {p.deliverySummaryNote}</p>}
      {actions.deliver && (
        <Form label="Сдача работ" action={deliver} success="Работы переданы заказчику">
          <Area
            name="deliverySummaryNote"
            label="Описание результата работ"
            required
            minLength={4}
            maxLength={3000}
          />
          <button className={button} type="submit">
            Передать результат заказчику
          </button>
        </Form>
      )}
      {p.format === 'safe_deal' && (p.stages?.length ?? 0) > 0 && (
        <DealFlowPanel
          token={token}
          deal={p}
          viewerRole="executor"
          invalidateKeys={[
            workspaceKey(token, 'deals'),
            workspaceKey(token, 'cooperation-history'),
          ]}
        />
      )}
      {p.format === 'safe_deal' && <ProjectMetrics token={token} project={p} />}
    </article>
  );
}
function Revision({ token, project }: { token: string; project: ProjectDeal }) {
  const offer = project.offerVersions.at(-1);
  const action = useOffer(token, project.id);
  return (
    <details>
      <summary>Новая версия оффера</summary>
      <Form label="Изменение оффера" action={action}>
        <Area
          name="scopeOfWork"
          label="Объём работ"
          required
          minLength={4}
          defaultValue={offer?.scopeOfWork}
        />
        <div className={grid}>
          <Field
            label="Стоимость, ₽"
            type="number"
            name="costRub"
            required
            min={0}
            defaultValue={project.agreedCostRub}
          />
          <Field
            label="Срок в днях"
            type="number"
            name="timelineDays"
            required
            min={1}
            defaultValue={project.agreedTimelineDays}
          />
        </div>
        <Area
          label="Условия оплаты"
          name="paymentTerms"
          required
          minLength={2}
          defaultValue={offer?.paymentTerms}
        />
        <Area
          label="Критерии приёмки"
          name="acceptanceCriteria"
          required
          minLength={4}
          defaultValue={offer?.acceptanceCriteria}
        />
        <Field
          label="Период наблюдения, дней"
          name="observationWindowDays"
          type="number"
          min={7}
          max={365}
          required
          defaultValue={offer?.observationWindowDays}
        />
        <button className={button} type="submit">
          Предложить новую версию оффера
        </button>
      </Form>
    </details>
  );
}
