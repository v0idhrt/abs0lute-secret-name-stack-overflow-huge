import {
  ACCEPTANCE_CRITERION_VERDICT_LABELS,
  CASE_PUBLICITY_CONTROL_LABELS,
  DEAL_DISPUTE_STATUS_LABELS,
  DEAL_OUTCOME_STATUS_LABELS,
  DEAL_STAGE_STATUS_LABELS,
  DELAY_REASON_CODE_LABELS,
  type DealDisputeRecord,
  type DealStage,
  type DealTerminationRecord,
  type DealTermsChangeRequest,
  DISPUTE_CATEGORY_LABELS,
  DISPUTE_RESOLUTION_TYPE_LABELS,
  FINANCIAL_OPERATION_STATUS_LABELS,
  FINANCIAL_OPERATION_TYPE_LABELS,
  type ProjectDeal,
  STAGE_FUNDING_STATUS_LABELS,
  TERMINATION_SCENARIO_LABELS,
  TERMS_CHANGE_REASON_LABELS,
} from '@app/shared';
import type { QueryKey, UseMutationResult } from '@tanstack/react-query';
import type { FormEvent, ReactNode } from 'react';
import {
  useDeliverStage,
  useFundStage,
  useOpenDispute,
  useProposeTermination,
  useProposeTermsChange,
  useRespondTermination,
  useRespondTermsChange,
  useReviewStage,
  useUpdateCasePublicity,
  useUpdateDispute,
} from './use-deal-flow';

const PANEL = 'space-y-3 rounded border border-slate-700 p-3 text-sm';
const SUBPANEL = 'space-y-2 rounded border border-slate-800 p-2';
const FIELD = 'mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1 text-sm';
const BUTTON =
  'rounded border border-slate-500 px-3 py-1 text-sm hover:bg-slate-800 disabled:opacity-50';
const BADGE = 'inline-block rounded border border-slate-600 px-2 py-0.5 text-xs';

const DATE = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString('ru-RU') : '—';
const MONEY = (value: number | null | undefined) =>
  value === null || value === undefined ? '—' : `${value.toLocaleString('ru-RU')} ₽`;

function submitForm(
  event: FormEvent<HTMLFormElement>,
  action: UseMutationResult<ProjectDeal, Error, FormData>,
  reset?: boolean,
) {
  event.preventDefault();
  const form = event.currentTarget;
  const submitter = (event.nativeEvent as SubmitEvent).submitter;
  const data = new FormData(form);
  if (submitter instanceof HTMLButtonElement && submitter.name) {
    data.set(submitter.name, submitter.value);
  }
  action.mutate(data, { onSuccess: () => reset && form.reset() });
}

function ActionForm({
  label,
  action,
  reset,
  success,
  children,
}: {
  label: string;
  action: UseMutationResult<ProjectDeal, Error, FormData>;
  reset?: boolean;
  success?: string;
  children: ReactNode;
}) {
  return (
    <form
      aria-label={label}
      className="space-y-2"
      onSubmit={(event) => submitForm(event, action, reset)}
    >
      {children}
      {action.error && <p role="alert">{action.error.message}</p>}
      {action.isSuccess && success && <p role="status">{success}</p>}
    </form>
  );
}

function StageCard({
  token,
  deal,
  stage,
  viewerRole,
  invalidateKeys,
}: {
  token: string;
  deal: ProjectDeal;
  stage: DealStage;
  viewerRole: 'customer' | 'executor';
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const deliver = useDeliverStage(token, deal.id, stage.id, invalidateKeys);
  const review = useReviewStage(
    token,
    deal.id,
    stage.id,
    stage.acceptanceCriteria.map((c) => c.id),
    invalidateKeys,
  );
  const fund = useFundStage(token, deal.id, stage.id, invalidateKeys);

  const canDeliver =
    viewerRole === 'executor' && (stage.status === 'in_progress' || stage.status === 'in_rework');
  const canReview = viewerRole === 'customer' && stage.status === 'under_acceptance';
  const canFund =
    viewerRole === 'customer' && stage.fundingStatus === 'unfunded' && stage.status !== 'cancelled';

  const latestSubmission = stage.submissions.at(-1);

  return (
    <section aria-label={`Этап ${stage.order}: ${stage.title}`} className={SUBPANEL}>
      <div className="flex flex-wrap items-center gap-2">
        <strong>
          Этап {stage.order}. {stage.title}
        </strong>
        <span className={BADGE}>{DEAL_STAGE_STATUS_LABELS[stage.status]}</span>
        <span className={BADGE}>{STAGE_FUNDING_STATUS_LABELS[stage.fundingStatus]}</span>
        {stage.isOverdue && <span className={BADGE}>Просрочка срока</span>}
        {stage.isAcceptanceOverdue && <span className={BADGE}>Просрочка приёмки заказчиком</span>}
        {stage.hasActiveDispute && <span className={BADGE}>Открыт спор</span>}
        {stage.escalatedToCurator && (
          <span className={BADGE}>Передано куратору (2+ доработки)</span>
        )}
        {stage.curatorHelpRequested && <span className={BADGE}>Запрошена помощь куратора</span>}
      </div>

      <p>
        Результат: {stage.deliverable} · Стоимость: {MONEY(stage.amountRub)} · Срок: {stage.dueDays}{' '}
        дн.
      </p>
      <p>
        Первоначальный срок: {DATE(stage.initialDeadlineAt)} · Актуальный срок:{' '}
        {DATE(stage.currentDeadlineAt)} · Фактически завершён: {DATE(stage.actualCompletedAt)}
      </p>
      {stage.delayReason && <p>Причина задержки: {DELAY_REASON_CODE_LABELS[stage.delayReason]}</p>}
      {stage.status === 'awaiting_start' && stage.fundingStatus === 'unfunded' && (
        <p role="note">
          Этап не начат и сроки не отсчитываются до резервирования оплаты заказчиком.
        </p>
      )}
      {stage.unilateralAcceptanceNote && <p role="status">{stage.unilateralAcceptanceNote}</p>}

      <div>
        <p className="font-medium">Критерии приёмки этапа:</p>
        <ul className="list-disc pl-5">
          {stage.acceptanceCriteria.map((criterion) => {
            const verdict = stage.latestCriteriaVerdicts[criterion.id];
            return (
              <li key={criterion.id}>
                {criterion.title}
                {verdict ? ` — ${ACCEPTANCE_CRITERION_VERDICT_LABELS[verdict]}` : ''}
              </li>
            );
          })}
        </ul>
      </div>

      {latestSubmission && (
        <div className="rounded border border-slate-800 p-2">
          <p className="font-medium">
            Сдача v{latestSubmission.version} от {DATE(latestSubmission.submittedAt)} (срок приёмки
            до {DATE(latestSubmission.acceptanceDueAt)})
          </p>
          <p>{latestSubmission.description}</p>
          {latestSubmission.usageInstructions && (
            <p>Инструкция по использованию: {latestSubmission.usageInstructions}</p>
          )}
          {latestSubmission.artifacts.length > 0 && (
            <ul className="list-disc pl-5">
              {latestSubmission.artifacts.map((artifact) => (
                <li key={artifact.id}>
                  [{artifact.kind === 'link' ? 'Ссылка' : 'Файл'}] {artifact.title}:{' '}
                  {artifact.urlOrReference}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {stage.reworkRequests.length > 0 && (
        <div>
          <p className="font-medium">История доработок ({stage.reworkIterationsCount}):</p>
          <ul className="list-disc pl-5">
            {stage.reworkRequests.map((req) => (
              <li key={req.id}>
                Итерация #{req.iteration} (
                {req.reviewScope === 'initial_unified'
                  ? 'единый первичный список замечаний'
                  : 'проверка исправлений, регрессий и скрытых дефектов'}
                ): {req.remarks}
                {req.escalatedToCurator ? ' · Передано куратору' : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {canFund && (
        <div>
          <button
            type="button"
            className={BUTTON}
            disabled={fund.isPending}
            onClick={() => fund.mutate(undefined)}
          >
            Зарезервировать оплату этапа {stage.order} ({MONEY(stage.amountRub)})
          </button>
          {fund.error && <p role="alert">{fund.error.message}</p>}
        </div>
      )}

      {canDeliver && (
        <details>
          <summary className="cursor-pointer font-medium">
            Передать на приёмку (Этап {stage.order})
          </summary>
          <ActionForm
            label={`Передать на приёмку этап «${stage.title}»`}
            action={deliver}
            reset
            success="Этап передан на приёмку"
          >
            <label className="block">
              Описание выполненных работ (обязательно)
              <textarea
                name="description"
                className={FIELD}
                required
                minLength={4}
                maxLength={3000}
              />
            </label>
            <fieldset className="space-y-1">
              <legend>Выполненные критерии приёмки</legend>
              {stage.acceptanceCriteria.map((criterion) => (
                <label key={criterion.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="fulfilledCriteriaIds"
                    value={criterion.id}
                    defaultChecked
                  />
                  <span>{criterion.title}</span>
                </label>
              ))}
            </fieldset>
            <label className="block">
              Результаты работ (файлы / ссылки, по одной строке «Название | ссылка или файл»)
              <textarea name="artifacts" className={FIELD} rows={2} />
            </label>
            <label className="block">
              {stage.usageInstructionsRequired
                ? 'Инструкция по использованию (обязательно по ТЗ)'
                : 'Инструкция по использованию (если предусмотрена ТЗ)'}
              <textarea
                name="usageInstructions"
                className={FIELD}
                rows={2}
                maxLength={3000}
                required={stage.usageInstructionsRequired === true}
              />
            </label>
            <button type="submit" className={BUTTON} disabled={deliver.isPending}>
              Передать на приёмку
            </button>
          </ActionForm>
        </details>
      )}

      {canReview && (
        <details open>
          <summary className="cursor-pointer font-medium">
            Приёмка этапа {stage.order} (проверка критериев)
          </summary>
          <ActionForm
            label={`Приёмка этапа «${stage.title}»`}
            action={review}
            success="Решение по приёмке этапа сохранено"
          >
            {stage.acceptanceCriteria.map((criterion) => (
              <label key={criterion.id} className="block">
                {criterion.title}
                <select name={`verdict-${criterion.id}`} className={FIELD} defaultValue="fulfilled">
                  {Object.entries(ACCEPTANCE_CRITERION_VERDICT_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label className="block">
              Описание замечаний / комментарий (обязательно для доработки и спора)
              <textarea name="remarks" className={FIELD} rows={2} maxLength={3000} />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                Подтверждающие материалы (по строкам)
                <textarea name="evidence" className={FIELD} rows={2} />
              </label>
              <label className="block">
                Предлагаемый срок исправления, дн. (необязательно)
                <input name="proposedFixDays" type="number" min={1} max={180} className={FIELD} />
              </label>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="launchedInProduction" defaultChecked />
              <span>Результат внедрён (переход к оценке эффективности FLOW 05 после закрытия)</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" name="action" value="accept" className={BUTTON}>
                Принять работу
              </button>
              <button type="submit" name="action" value="return_for_rework" className={BUTTON}>
                Отправить на доработку
              </button>
              <button type="submit" name="action" value="request_curator_help" className={BUTTON}>
                Запросить помощь куратора
              </button>
              <button type="submit" name="action" value="open_dispute" className={BUTTON}>
                Открыть спор
              </button>
            </div>
          </ActionForm>
        </details>
      )}
    </section>
  );
}

function TermsChangeItem({
  token,
  dealId,
  change,
  viewerRole,
  invalidateKeys,
}: {
  token: string;
  dealId: string;
  change: DealTermsChangeRequest;
  viewerRole: 'customer' | 'executor';
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const respond = useRespondTermsChange(token, dealId, change.id, invalidateKeys);
  const canConfirm =
    (change.status === 'pending_curator' || change.status === 'awaiting_parties') &&
    ((viewerRole === 'customer' && !change.customerConfirmed) ||
      (viewerRole === 'executor' && !change.contractorConfirmed));
  const canReserveAdditional =
    viewerRole === 'customer' && change.status === 'awaiting_additional_reserve';

  return (
    <div className={SUBPANEL}>
      <p>
        <strong>
          Изменение условий v{change.version} ({TERMS_CHANGE_REASON_LABELS[change.reasonCategory]})
        </strong>{' '}
        · Статус: {change.status}
      </p>
      <p>{change.description}</p>
      <p>
        Стоимость: {MONEY(change.previousCostRub)} → {MONEY(change.newCostRub)} · Срок:{' '}
        {change.previousTimelineDays} → {change.newTimelineDays} дн.
        {change.additionalReserveRequiredRub > 0 &&
          ` · Доп. резерв: ${MONEY(change.additionalReserveRequiredRub)}`}
      </p>
      <p>
        Куратор: {change.curatorApproved ? 'одобрено' : 'на проверке'} · Заказчик:{' '}
        {change.customerConfirmed ? 'да' : 'нет'} · Исполнитель:{' '}
        {change.contractorConfirmed ? 'да' : 'нет'}
      </p>
      {(canConfirm || canReserveAdditional) && (
        <ActionForm
          label={`Ответ на изменение условий v${change.version}`}
          action={respond}
          success="Ответ по изменению условий сохранён"
        >
          <div className="flex flex-wrap gap-2">
            {canConfirm && (
              <>
                <button type="submit" name="action" value="confirm" className={BUTTON}>
                  Подтвердить новые условия
                </button>
                <button type="submit" name="action" value="reject" className={BUTTON}>
                  Отклонить изменение
                </button>
              </>
            )}
            {canReserveAdditional && (
              <button
                type="submit"
                name="action"
                value="confirm_additional_reserve"
                className={BUTTON}
              >
                Зарезервировать доплату ({MONEY(change.additionalReserveRequiredRub)})
              </button>
            )}
          </div>
        </ActionForm>
      )}
    </div>
  );
}

function PartyDisputeItem({
  token,
  dealId,
  dispute,
  viewerRole,
  invalidateKeys,
}: {
  token: string;
  dealId: string;
  dispute: DealDisputeRecord;
  viewerRole: 'customer' | 'executor';
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const action = useUpdateDispute(token, dealId, dispute.id, invalidateKeys);
  const canAgree =
    dispute.status === 'awaiting_agreement' &&
    ((viewerRole === 'customer' && !dispute.customerAgreed) ||
      (viewerRole === 'executor' && !dispute.contractorAgreed));

  return (
    <div className={SUBPANEL}>
      <p>
        <strong>{DEAL_DISPUTE_STATUS_LABELS[dispute.status]}</strong>
        {dispute.category && ` · ${DISPUTE_CATEGORY_LABELS[dispute.category]}`} · Открыл:{' '}
        {dispute.openedByRole === 'customer' ? 'заказчик' : 'исполнитель'}
      </p>
      <p>{dispute.reason}</p>
      {dispute.desiredResolution && <p>Желаемый результат: {dispute.desiredResolution}</p>}
      {dispute.payoutSuspended && (
        <p>Перечисление спорной суммы приостановлено; ранее принятые этапы сохранены.</p>
      )}
      {dispute.proposedResolutionSummary && (
        <p>
          Проект решения куратора (
          {dispute.resolutionType ? DISPUTE_RESOLUTION_TYPE_LABELS[dispute.resolutionType] : '—'}):{' '}
          {dispute.proposedResolutionSummary}
        </p>
      )}
      {dispute.curatorDecision && <p>Решение: {dispute.curatorDecision}</p>}
      {canAgree && (
        <ActionForm
          label={`Согласование решения по спору ${dispute.id}`}
          action={action}
          success="Согласие по решению спора зафиксировано"
        >
          <input type="hidden" name="comment" value="Сторона подтвердила соглашение по спору" />
          <button type="submit" name="action" value="party_confirm_agreement" className={BUTTON}>
            Подтвердить соглашение по спору
          </button>
        </ActionForm>
      )}
    </div>
  );
}

function PartyTerminationItem({
  token,
  dealId,
  termination,
  viewerRole,
  invalidateKeys,
}: {
  token: string;
  dealId: string;
  termination: DealTerminationRecord;
  viewerRole: 'customer' | 'executor';
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const respond = useRespondTermination(token, dealId, termination.id, invalidateKeys);
  const canConfirm =
    termination.status === 'awaiting_counterparty' &&
    ((viewerRole === 'customer' && !termination.customerConfirmed) ||
      (viewerRole === 'executor' && !termination.contractorConfirmed));

  return (
    <div className={SUBPANEL}>
      <p>
        <strong>Прекращение сделки ({TERMINATION_SCENARIO_LABELS[termination.scenario]})</strong> ·{' '}
        Статус: {termination.status}
      </p>
      <p>
        Причина: {termination.reason} · {termination.description}
      </p>
      <p>
        Выполненные работы: {termination.completedWorkSummary} · Выплата исполнителю:{' '}
        {MONEY(termination.finalPayoutToContractorRub ?? termination.proposedPayoutToContractorRub)}{' '}
        · Возврат заказчику:{' '}
        {MONEY(termination.finalRefundToCustomerRub ?? termination.proposedRefundToCustomerRub)}
      </p>
      {termination.ipTransferTermsNote && <p>Права: {termination.ipTransferTermsNote}</p>}
      {canConfirm && (
        <ActionForm
          label={`Ответ по прекращению сделки ${termination.id}`}
          action={respond}
          success="Решение по прекращению сделки сохранено"
        >
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="action" value="confirm" className={BUTTON}>
              Подтвердить прекращение сделки
            </button>
            <button type="submit" name="action" value="reject" className={BUTTON}>
              Отклонить прекращение
            </button>
          </div>
        </ActionForm>
      )}
    </div>
  );
}

export function DealFlowPanel({
  token,
  deal,
  viewerRole,
  invalidateKeys,
}: {
  token: string;
  deal: ProjectDeal;
  viewerRole: 'customer' | 'executor';
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const proposeTerms = useProposeTermsChange(token, deal.id, invalidateKeys);
  const openDispute = useOpenDispute(token, deal.id, invalidateKeys);
  const proposeTermination = useProposeTermination(token, deal.id, invalidateKeys);
  const updatePublicity = useUpdateCasePublicity(token, deal.id, invalidateKeys);

  if (deal.format !== 'safe_deal') {
    return null;
  }

  const stages = deal.stages ?? [];
  const stageCriteria = stages.flatMap((stage) =>
    stage.acceptanceCriteria.map((criterion) => ({
      stageOrder: stage.order,
      stageTitle: stage.title,
      criterion,
    })),
  );
  const termsChanges = deal.termsChangeRequests ?? [];
  const terminations = deal.terminations ?? [];
  const finOps = deal.financialOperations ?? [];
  const attention = deal.attentionFlags;
  const closure = deal.closureSummary;

  return (
    <section aria-label={`Обзор и этапы сделки «${deal.projectTitle}»`} className={PANEL}>
      <header className="flex flex-wrap items-center gap-2">
        <h6 className="font-medium">Обзор и этапы (FLOW 04)</h6>
        {deal.dealOutcome && (
          <span className={BADGE}>Итог: {DEAL_OUTCOME_STATUS_LABELS[deal.dealOutcome]}</span>
        )}
        {deal.acceptancePeriodDays && (
          <span className={BADGE}>Срок приёмки: {deal.acceptancePeriodDays} дн.</span>
        )}
      </header>

      {attention?.requiresCuratorAttention && (
        <div role="status" className="rounded border border-amber-700 p-2">
          <p className="font-medium">Ситуация передана во внимание куратора:</p>
          <ul className="list-disc pl-5">
            {attention.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        {stages.map((stage) => (
          <StageCard
            key={stage.id}
            token={token}
            deal={deal}
            stage={stage}
            viewerRole={viewerRole}
            invalidateKeys={invalidateKeys}
          />
        ))}
      </div>

      {termsChanges.length > 0 && (
        <div className="space-y-2">
          <p className="font-medium">
            Запросы изменения условий (до согласования действуют прежние):
          </p>
          {termsChanges.map((change) => (
            <TermsChangeItem
              key={change.id}
              token={token}
              dealId={deal.id}
              change={change}
              viewerRole={viewerRole}
              invalidateKeys={invalidateKeys}
            />
          ))}
        </div>
      )}

      {stages.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">
            Изменение условий сделки (единый механизм FLOW 03/04)
          </summary>
          <ActionForm
            label={`Изменение условий сделки «${deal.projectTitle}»`}
            action={proposeTerms}
            reset
            success="Запрос на изменение условий отправлен куратору и второй стороне"
          >
            <label className="block">
              Причина изменения
              <select name="reasonCategory" className={FIELD}>
                {Object.entries(TERMS_CHANGE_REASON_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Уточнение причины (обязательно при выборе «Другое»)
              <input
                name="customReason"
                className={FIELD}
                maxLength={500}
                placeholder="Обязательно заполните при выборе причины «Другое»"
              />
            </label>
            <label className="block">
              Описание изменений (обязательно)
              <textarea
                name="description"
                className={FIELD}
                required
                minLength={4}
                maxLength={3000}
              />
            </label>
            <fieldset className="space-y-1">
              <legend>Затронутые этапы</legend>
              {stages.map((stage) => (
                <label key={stage.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="affectedStageIds"
                    value={stage.id}
                    defaultChecked={stage.status !== 'accepted'}
                  />
                  <span>
                    Этап {stage.order}: {stage.title}
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                Новая стоимость, ₽
                <input
                  name="newCostRub"
                  type="number"
                  min={0}
                  required
                  defaultValue={deal.agreedCostRub}
                  className={FIELD}
                />
              </label>
              <label className="block">
                Новый срок, дн.
                <input
                  name="newTimelineDays"
                  type="number"
                  min={1}
                  required
                  defaultValue={deal.agreedTimelineDays}
                  className={FIELD}
                />
              </label>
            </div>
            <label className="block">
              Обновлённые критерии приёмки (необязательно)
              <textarea name="updatedAcceptanceCriteria" className={FIELD} rows={2} />
            </label>
            <button type="submit" className={BUTTON} disabled={proposeTerms.isPending}>
              Отправить запрос на изменение условий
            </button>
          </ActionForm>
        </details>
      )}

      {deal.disputes.length > 0 && (
        <div className="space-y-2">
          <p className="font-medium">Споры по сделке:</p>
          {deal.disputes.map((dispute) => (
            <PartyDisputeItem
              key={dispute.id}
              token={token}
              dealId={deal.id}
              dispute={dispute}
              viewerRole={viewerRole}
              invalidateKeys={invalidateKeys}
            />
          ))}
        </div>
      )}

      <details>
        <summary className="cursor-pointer font-medium">Открыть спор по безопасной сделке</summary>
        <ActionForm
          label={`Открытие спора по сделке «${deal.projectTitle}»`}
          action={openDispute}
          reset
          success="Спор открыт и передан куратору"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              Категория спора
              <select name="category" className={FIELD}>
                {Object.entries(DISPUTE_CATEGORY_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Затронутый этап
              <select name="stageId" className={FIELD} defaultValue="">
                <option value="">Вся сделка</option>
                {stages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    Этап {stage.order}: {stage.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            Описание ситуации (обязательно)
            <textarea
              name="description"
              className={FIELD}
              required
              minLength={4}
              maxLength={3000}
            />
          </label>
          {stageCriteria.length > 0 && (
            <fieldset className="space-y-1">
              <legend>Связанные критерии приёмки</legend>
              {stageCriteria.map(({ stageOrder, stageTitle, criterion }) => (
                <label key={`${stageOrder}-${criterion.id}`} className="flex items-center gap-2">
                  <input type="checkbox" name="relatedCriteriaIds" value={criterion.id} />
                  <span>
                    Этап {stageOrder} ({stageTitle}): {criterion.title}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <label className="block">
            Связанные критерии и условия сделки
            <input name="relatedTermsNote" className={FIELD} maxLength={2000} />
          </label>
          <label className="block">
            Подтверждающие материалы (по строкам)
            <textarea name="evidence" className={FIELD} rows={2} />
          </label>
          <label className="block">
            Желаемый результат разрешения спора (обязательно)
            <textarea
              name="desiredResolution"
              className={FIELD}
              required
              minLength={4}
              maxLength={2000}
            />
          </label>
          <button type="submit" className={BUTTON} disabled={openDispute.isPending}>
            Открыть спор
          </button>
        </ActionForm>
      </details>

      {terminations.length > 0 && (
        <div className="space-y-2">
          <p className="font-medium">Запросы прекращения сделки:</p>
          {terminations.map((termination) => (
            <PartyTerminationItem
              key={termination.id}
              token={token}
              dealId={deal.id}
              termination={termination}
              viewerRole={viewerRole}
              invalidateKeys={invalidateKeys}
            />
          ))}
        </div>
      )}

      <details>
        <summary className="cursor-pointer font-medium">Инициировать прекращение сделки</summary>
        <ActionForm
          label={`Прекращение сделки «${deal.projectTitle}»`}
          action={proposeTermination}
          reset
          success="Запрос на прекращение сделки создан"
        >
          <label className="block">
            Сценарий прекращения
            <select name="scenario" className={FIELD} defaultValue="mutual_consent">
              {Object.entries(TERMINATION_SCENARIO_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Причина прекращения (обязательно)
            <input name="reason" className={FIELD} required minLength={4} maxLength={500} />
          </label>
          <label className="block">
            Описание ситуации (обязательно)
            <textarea
              name="description"
              className={FIELD}
              required
              minLength={4}
              maxLength={3000}
            />
          </label>
          <label className="block">
            Объём выполненных работ (обязательно)
            <textarea
              name="completedWorkSummary"
              className={FIELD}
              required
              minLength={2}
              maxLength={2000}
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              Предлагаемая выплата исполнителю, ₽
              <input
                name="proposedPayoutToContractorRub"
                type="number"
                min={0}
                defaultValue={0}
                className={FIELD}
              />
            </label>
            <label className="block">
              Предлагаемый возврат заказчику, ₽
              <input
                name="proposedRefundToCustomerRub"
                type="number"
                min={0}
                defaultValue={deal.agreedCostRub}
                className={FIELD}
              />
            </label>
          </div>
          <label className="block">
            Подтверждающие материалы (по строкам)
            <textarea name="evidence" className={FIELD} rows={2} />
          </label>
          <button type="submit" className={BUTTON} disabled={proposeTermination.isPending}>
            Предложить прекращение сделки
          </button>
        </ActionForm>
      </details>

      {finOps.length > 0 && (
        <div>
          <p className="font-medium">Финансовые операции (демо / платёжный партнёр):</p>
          <ul className="list-disc pl-5">
            {finOps.map((op) => (
              <li key={op.id}>
                {FINANCIAL_OPERATION_TYPE_LABELS[op.type]} · {MONEY(op.amountRub)} ·{' '}
                {FINANCIAL_OPERATION_STATUS_LABELS[op.status]}
                {op.partnerConfirmedAt ? ` (подтверждено ${DATE(op.partnerConfirmedAt)})` : ''}
                {op.failureReason ? ` · Ошибка: ${op.failureReason}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {closure && (
        <section aria-label="Итоги закрытия сделки" className={SUBPANEL}>
          <p className="font-medium">
            Закрытие сделки: {DEAL_OUTCOME_STATUS_LABELS[closure.outcome]} ({DATE(closure.closedAt)}
            )
          </p>
          <p>
            Стоимость план/факт: {MONEY(closure.plannedCostRub)} / {MONEY(closure.actualCostRub)} ·
            Срок план/факт: {closure.plannedTimelineDays} / {closure.actualTimelineDays} дн.
          </p>
          <p>
            Завершено этапов: {closure.completedStagesCount} из {closure.totalStagesCount} ·{' '}
            {closure.finalFinancialState}
          </p>
          <p>Принятые результаты: {closure.acceptedResultsSummary}</p>
          <p>
            Черновик кейса исполнителя:{' '}
            {CASE_PUBLICITY_CONTROL_LABELS[closure.casePublicityControl]}
          </p>
          {viewerRole === 'customer' && (
            <ActionForm
              label="Контроль публичности кейса исполнителя"
              action={updatePublicity}
              success="Настройка публичности кейса сохранена"
            >
              <label className="block">
                Режим публикации коммерческого кейса
                <select
                  name="publicity"
                  className={FIELD}
                  defaultValue={
                    closure.casePublicityControl === 'draft_awaiting_customer_control'
                      ? 'public_anonymous'
                      : closure.casePublicityControl
                  }
                >
                  <option value="public_with_client">
                    {CASE_PUBLICITY_CONTROL_LABELS.public_with_client}
                  </option>
                  <option value="public_anonymous">
                    {CASE_PUBLICITY_CONTROL_LABELS.public_anonymous}
                  </option>
                  <option value="private_hidden">
                    {CASE_PUBLICITY_CONTROL_LABELS.private_hidden}
                  </option>
                </select>
              </label>
              <button type="submit" className={BUTTON} disabled={updatePublicity.isPending}>
                Сохранить публичность кейса
              </button>
            </ActionForm>
          )}
        </section>
      )}
    </section>
  );
}
