import {
  DEAL_DISPUTE_STATUS_LABELS,
  DEAL_OUTCOME_STATUS_LABELS,
  DEAL_STAGE_STATUS_LABELS,
  DELAY_FAULT_PARTY_LABELS,
  type DealDisputeRecord,
  type DealFinancialOperation,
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
  useConfirmFinancialOperation,
  useRespondTermination,
  useRespondTermsChange,
  useUnilateralAcceptance,
  useUpdateDispute,
} from './use-deal-flow';

const PANEL = 'space-y-3 rounded border border-slate-700 p-3 text-sm';
const SUBPANEL = 'space-y-2 rounded border border-slate-800 p-2';
const FIELD = 'mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1 text-sm';
const BUTTON =
  'rounded border border-slate-500 px-3 py-1 text-sm hover:bg-slate-800 disabled:opacity-50';
const BADGE = 'inline-block rounded border border-slate-600 px-2 py-0.5 text-xs';

const MONEY = (value: number | null | undefined) =>
  value === null || value === undefined ? '—' : `${value.toLocaleString('ru-RU')} ₽`;
const DATE = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString('ru-RU') : '—';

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

function CuratorForm({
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

function CuratorDisputeControl({
  token,
  dealId,
  dispute,
  invalidateKeys,
}: {
  token: string;
  dealId: string;
  dispute: DealDisputeRecord;
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const action = useUpdateDispute(token, dealId, dispute.id, invalidateKeys);
  return (
    <div className={SUBPANEL}>
      <div className="flex flex-wrap gap-2">
        <span className={BADGE}>{DEAL_DISPUTE_STATUS_LABELS[dispute.status]}</span>
        {dispute.category && (
          <span className={BADGE}>{DISPUTE_CATEGORY_LABELS[dispute.category]}</span>
        )}
        {dispute.expertInvolved && <span className={BADGE}>Привлечён профильный эксперт</span>}
      </div>
      <p>
        Открыл: {dispute.openedByRole === 'customer' ? 'заказчик' : 'исполнитель'} ·{' '}
        {dispute.reason}
      </p>
      {dispute.desiredResolution && <p>Желаемый результат: {dispute.desiredResolution}</p>}
      {dispute.expertNote && <p>Комментарий эксперта: {dispute.expertNote}</p>}
      {dispute.status === 'awaiting_agreement' && (
        <p>
          Согласие сторон: заказчик — {dispute.customerAgreed ? 'да' : 'нет'}, исполнитель —{' '}
          {dispute.contractorAgreed ? 'да' : 'нет'}.
        </p>
      )}
      {dispute.status !== 'resolved' && (
        <CuratorForm
          label={`Рассмотрение спора ${dispute.id}`}
          action={action}
          reset
          success="Действие куратора по спору выполнено"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              Вариант решения спора
              <select name="resolutionType" className={FIELD} defaultValue="rework">
                {Object.entries(DISPUTE_RESOLUTION_TYPE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Ответственная сторона (если применимо)
              <select name="faultParty" className={FIELD} defaultValue="">
                <option value="">Без фиксации вины</option>
                {Object.entries(DELAY_FAULT_PARTY_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              Выплата исполнителю, ₽ (опционально)
              <input name="payoutToContractorRub" type="number" min={0} className={FIELD} />
            </label>
            <label className="block">
              Возврат заказчику, ₽ (опционально)
              <input name="refundToCustomerRub" type="number" min={0} className={FIELD} />
            </label>
          </div>
          <label className="block">
            Комментарий куратора / проект соглашения (обязательно)
            <textarea name="comment" className={FIELD} required minLength={2} maxLength={2000} />
          </label>
          <label className="block">
            Основание по регламенту Ассоциации и платёжного партнёра (обязательно при решении по
            регламенту)
            <input name="regulationBasisNote" className={FIELD} maxLength={2000} />
          </label>
          <div className="flex flex-wrap gap-2">
            {dispute.status === 'open' && (
              <button type="submit" name="action" value="start_review" className={BUTTON}>
                Взять на рассмотрение
              </button>
            )}
            <button type="submit" name="action" value="involve_expert" className={BUTTON}>
              Подключить профильного эксперта
            </button>
            <button type="submit" name="action" value="propose_resolution" className={BUTTON}>
              Предложить решение сторонам
            </button>
            <button type="submit" name="action" value="resolve_by_regulation" className={BUTTON}>
              Разрешить по регламенту Ассоциации
            </button>
          </div>
        </CuratorForm>
      )}
    </div>
  );
}

function CuratorTermsChangeControl({
  token,
  dealId,
  change,
  invalidateKeys,
}: {
  token: string;
  dealId: string;
  change: DealTermsChangeRequest;
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const respond = useRespondTermsChange(token, dealId, change.id, invalidateKeys);
  return (
    <div className={SUBPANEL}>
      <p>
        <strong>
          Изменение условий v{change.version} ({TERMS_CHANGE_REASON_LABELS[change.reasonCategory]})
        </strong>{' '}
        · {change.status}
      </p>
      <p>{change.description}</p>
      <p>
        Стоимость: {MONEY(change.previousCostRub)} → {MONEY(change.newCostRub)} · Срок:{' '}
        {change.previousTimelineDays} → {change.newTimelineDays} дн.
      </p>
      {change.status === 'pending_curator' && (
        <CuratorForm
          label={`Проверка изменения условий v${change.version}`}
          action={respond}
          success="Решение куратора по изменению условий сохранено"
        >
          <label className="block">
            Комментарий куратора
            <input name="comment" className={FIELD} maxLength={2000} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="action" value="curator_approve" className={BUTTON}>
              Одобрить условия
            </button>
            <button type="submit" name="action" value="curator_reject" className={BUTTON}>
              Отклонить изменение
            </button>
          </div>
        </CuratorForm>
      )}
    </div>
  );
}

function CuratorTerminationControl({
  token,
  dealId,
  termination,
  invalidateKeys,
}: {
  token: string;
  dealId: string;
  termination: DealTerminationRecord;
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const respond = useRespondTermination(token, dealId, termination.id, invalidateKeys);
  return (
    <div className={SUBPANEL}>
      <p>
        <strong>Прекращение сделки ({TERMINATION_SCENARIO_LABELS[termination.scenario]})</strong> ·{' '}
        {termination.status}
      </p>
      <p>
        Причина: {termination.reason} · Выполнено: {termination.completedWorkSummary}
      </p>
      {termination.status === 'awaiting_curator' && (
        <CuratorForm
          label={`Финализация прекращения сделки ${termination.id}`}
          action={respond}
          success="Прекращение сделки финализировано"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              Итоговая выплата исполнителю, ₽
              <input
                name="finalPayoutToContractorRub"
                type="number"
                min={0}
                defaultValue={termination.proposedPayoutToContractorRub}
                className={FIELD}
              />
            </label>
            <label className="block">
              Итоговый возврат заказчику, ₽
              <input
                name="finalRefundToCustomerRub"
                type="number"
                min={0}
                defaultValue={termination.proposedRefundToCustomerRub}
                className={FIELD}
              />
            </label>
          </div>
          <label className="block">
            Передача прав на результаты и исходники
            <input
              name="ipTransferTermsNote"
              className={FIELD}
              defaultValue="Права передаются согласно условиям сделки и объёму принятых работ."
            />
          </label>
          <label className="block">
            Комментарий куратора
            <input name="comment" className={FIELD} maxLength={2000} />
          </label>
          <button type="submit" name="action" value="curator_finalize" className={BUTTON}>
            Зафиксировать прекращение и расчёт
          </button>
        </CuratorForm>
      )}
    </div>
  );
}

function CuratorFinancialOpControl({
  token,
  dealId,
  op,
  invalidateKeys,
}: {
  token: string;
  dealId: string;
  op: DealFinancialOperation;
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const confirm = useConfirmFinancialOperation(token, dealId, op.id, invalidateKeys);
  const canConfirm = op.status === 'pending' || op.status === 'processing';
  return (
    <div className={SUBPANEL}>
      <p>
        {FINANCIAL_OPERATION_TYPE_LABELS[op.type]} · {MONEY(op.amountRub)} ·{' '}
        <strong>{FINANCIAL_OPERATION_STATUS_LABELS[op.status]}</strong>
        {op.partnerConfirmedAt ? ` (${DATE(op.partnerConfirmedAt)})` : ''}
      </p>
      {canConfirm && (
        <CuratorForm
          label={`Подтверждение финансовой операции ${op.id}`}
          action={confirm}
          success="Статус финансовой операции обновлён"
        >
          <label className="block">
            Референс платёжного партнёра (демо)
            <input name="partnerReference" className={FIELD} placeholder="partner-tx-001" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="status" value="completed" className={BUTTON}>
              Подтвердить выполнение (демо)
            </button>
            <button type="submit" name="status" value="failed" className={BUTTON}>
              Отметить ошибку операции
            </button>
          </div>
        </CuratorForm>
      )}
    </div>
  );
}

function UnilateralAcceptanceControl({
  token,
  dealId,
  stage,
  invalidateKeys,
}: {
  token: string;
  dealId: string;
  stage: DealStage;
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const action = useUnilateralAcceptance(token, dealId, stage.id, invalidateKeys);
  return (
    <div className={SUBPANEL}>
      <p className="font-medium">
        Просрочка приёмки заказчиком по этапу «{stage.title}» (срок до {DATE(stage.acceptanceDueAt)}
        )
      </p>
      <p className="text-xs text-slate-400">
        MVP: рассматривается вручную, финансовые операции демонстрационные; в продуктивной версии
        требует согласованного юридического регламента и поддержки платёжного партнёра.
      </p>
      <CuratorForm
        label={`Односторонняя приёмка этапа «${stage.title}»`}
        action={action}
        success="Односторонняя приёмка зафиксирована"
      >
        <label className="block">
          Обоснование проверки обстоятельств по регламенту (обязательно)
          <textarea
            name="regulationBasisNote"
            className={FIELD}
            required
            minLength={4}
            maxLength={2000}
          />
        </label>
        <button type="submit" className={BUTTON} disabled={action.isPending}>
          Оформить одностороннюю приёмку (MVP/демо)
        </button>
      </CuratorForm>
    </div>
  );
}

export function CuratorFlow04DealPanel({
  token,
  deal,
  invalidateKeys,
}: {
  token: string;
  deal: ProjectDeal;
  invalidateKeys: ReadonlyArray<QueryKey>;
}) {
  const stages = deal.stages ?? [];
  const termsChanges = deal.termsChangeRequests ?? [];
  const terminations = deal.terminations ?? [];
  const finOps = deal.financialOperations ?? [];
  const overdueAcceptanceStages = stages.filter(
    (s) => s.status === 'under_acceptance' && s.isAcceptanceOverdue,
  );
  const rep = deal.reputationTransfer;

  return (
    <section aria-label={`Контур FLOW 04 сделки «${deal.projectTitle}»`} className={PANEL}>
      <h6 className="font-medium">Приёмка, споры, расчёты и закрытие (FLOW 04)</h6>

      {deal.attentionFlags?.requiresCuratorAttention && (
        <div role="status" className="rounded border border-amber-700 p-2">
          <p className="font-medium">Причины внимания куратора:</p>
          <ul className="list-disc pl-5">
            {deal.attentionFlags.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      {stages.length > 0 && (
        <div>
          <p className="font-medium">Этапы сделки:</p>
          <ul className="list-disc pl-5">
            {stages.map((stage) => (
              <li key={stage.id}>
                Этап {stage.order}: {stage.title} — {DEAL_STAGE_STATUS_LABELS[stage.status]} ·{' '}
                {STAGE_FUNDING_STATUS_LABELS[stage.fundingStatus]} · Доработок:{' '}
                {stage.reworkIterationsCount}
                {stage.escalatedToCurator ? ' (эскалировано куратору)' : ''}
                {stage.curatorHelpRequested
                  ? ` (помощь куратора: ${stage.curatorHelpNote ?? ''})`
                  : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {overdueAcceptanceStages.map((stage) => (
        <UnilateralAcceptanceControl
          key={stage.id}
          token={token}
          dealId={deal.id}
          stage={stage}
          invalidateKeys={invalidateKeys}
        />
      ))}

      {deal.disputes.map((dispute) => (
        <CuratorDisputeControl
          key={dispute.id}
          token={token}
          dealId={deal.id}
          dispute={dispute}
          invalidateKeys={invalidateKeys}
        />
      ))}

      {termsChanges.map((change) => (
        <CuratorTermsChangeControl
          key={change.id}
          token={token}
          dealId={deal.id}
          change={change}
          invalidateKeys={invalidateKeys}
        />
      ))}

      {terminations.map((termination) => (
        <CuratorTerminationControl
          key={termination.id}
          token={token}
          dealId={deal.id}
          termination={termination}
          invalidateKeys={invalidateKeys}
        />
      ))}

      {finOps.length > 0 && (
        <div className="space-y-2">
          <p className="font-medium">Финансовые операции (подтверждение платёжного партнёра):</p>
          {finOps.map((op) => (
            <CuratorFinancialOpControl
              key={op.id}
              token={token}
              dealId={deal.id}
              op={op}
              invalidateKeys={invalidateKeys}
            />
          ))}
        </div>
      )}

      {(rep || (deal.activeViolationIds?.length ?? 0) > 0) && (
        <div className={SUBPANEL}>
          <p className="font-medium">Передача данных в рейтинг и репутацию (FLOW 06):</p>
          {rep && (
            <>
              <p>
                Учитывается в репутации: {rep.countsInReputation ? 'да' : 'нет'} · Приёмка:{' '}
                {rep.acceptanceOutcome ?? 'в процессе'} · Задержка: {rep.delayResponsibility} ·
                Нарушение обязательств: {rep.obligationBreachStatus}
                {rep.cooperationOutcome
                  ? ` · Итог: ${DEAL_OUTCOME_STATUS_LABELS[rep.cooperationOutcome]}`
                  : ''}
              </p>
              <p>
                Срок план/факт: {rep.plannedTimelineDays} / {rep.actualTimelineDays ?? '—'} дн.
              </p>
            </>
          )}
          {(deal.activeViolationIds?.length ?? 0) > 0 && (
            <p>Активные подтверждённые нарушения: {deal.activeViolationIds?.join(', ')}</p>
          )}
        </div>
      )}
    </section>
  );
}
