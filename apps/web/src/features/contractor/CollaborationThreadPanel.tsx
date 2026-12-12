import {
  ADDITIONAL_EXPENSES_STATE_LABELS,
  ALLOWED_DEAL_FORMAT_LABELS,
  COMMERCIAL_PROPOSAL_STATUS_LABELS,
  type CommercialProposalVersion,
  calculateSafeDealCommissionPreview,
  PROPOSAL_START_CONDITION_LABELS,
  SAFE_DEAL_CONTRACTOR_BENEFITS,
  SAFE_DEAL_CONTRACTOR_HEADLINE,
  SAFE_DEAL_CONTRACTOR_SUBHEADLINE,
  type ThreadCollaborationStateResponse,
} from '@app/shared';
import { useState } from 'react';
import { Area, button, Check, Field, Form, grid, panel, Select } from './controls';
import {
  useCreateProposal,
  useExternalMilestone,
  useRespondFormat,
  useSuggestSafeDeal,
  useThreadCollaboration,
  useWithdrawProposal,
} from './use-contractor-collaboration';

const rub = (value: number) => `${value.toLocaleString('ru-RU')} ₽`;

export function CollaborationThreadPanel({ token, threadId }: { token: string; threadId: string }) {
  const query = useThreadCollaboration(token, threadId);
  if (query.isPending) return <p role="status">Загрузка…</p>;
  if (!query.data) return <p>Состояние FLOW 02 для этой переписки пока недоступно.</p>;
  const state = query.data;
  const negotiation = state.formatNegotiation;
  const safeDealAwaiting =
    negotiation.selectedFormat === 'safe_deal' &&
    negotiation.lifecycleStatus === 'awaiting_format_confirmation';
  const externalSelected = negotiation.selectedFormat === 'external';
  return (
    <div className="space-y-3">
      <p>Следующее действие: {state.nextAction.summary}</p>
      {state.nextAction.blockedReason && <p>{state.nextAction.blockedReason}</p>}
      <p>Допустимый формат сделки: {ALLOWED_DEAL_FORMAT_LABELS[state.allowedDealFormat]}</p>
      {safeDealAwaiting && (
        <SafeDealContractorScreen token={token} threadId={threadId} state={state} />
      )}
      {externalSelected && <ExternalDealCard token={token} threadId={threadId} state={state} />}
      <ProposalSection token={token} threadId={threadId} state={state} />
      <SafeDealSuggestion token={token} threadId={threadId} />
    </div>
  );
}

function SafeDealContractorScreen({
  token,
  threadId,
  state,
}: {
  token: string;
  threadId: string;
  state: ThreadCollaborationStateResponse;
}) {
  const respond = useRespondFormat(token, threadId, 'external');
  const preview = calculateSafeDealCommissionPreview(state.activeProposal?.costRub ?? 0);
  return (
    <section className={panel} aria-label="Экран 13. Безопасная сделка исполнителя">
      <h3>{SAFE_DEAL_CONTRACTOR_HEADLINE}</h3>
      <p>{SAFE_DEAL_CONTRACTOR_SUBHEADLINE}</p>
      <ul className="list-disc space-y-1 pl-5">
        {SAFE_DEAL_CONTRACTOR_BENEFITS.map((benefit) => (
          <li key={benefit.id}>
            <strong>{benefit.title}</strong> — {benefit.description}
          </li>
        ))}
      </ul>
      <div className="space-y-1 rounded border border-slate-700 p-3">
        <p>Согласованная стоимость работ: {rub(preview.worksCostRub)}</p>
        <p>
          Комиссия платформы с исполнителя: {preview.contractorCommissionPercent}% (
          {rub(preview.contractorCommissionRub)})
        </p>
        <p>Итоговая сумма к получению исполнителем: {rub(preview.contractorNetPayoutRub)}</p>
        <p>{preview.payoutTermsSummary}</p>
        <p>{preview.tariffLabel}</p>
      </div>
      <Form
        label="Подтверждение безопасной сделки исполнителем"
        action={respond}
        success="Формат сотрудничества подтверждён"
      >
        <div className="flex flex-wrap gap-2">
          <button type="submit" name="action" value="confirm" className={button}>
            Подтвердить безопасную сделку
          </button>
          <button
            type="submit"
            name="action"
            value="propose_other_format"
            className={button}
            disabled={state.allowedDealFormat === 'safe_deal_only'}
          >
            Предложить внешний формат
          </button>
          <button type="submit" name="action" value="return_to_negotiation" className={button}>
            Вернуться к обсуждению условий
          </button>
          <button type="submit" name="action" value="decline" className={button}>
            Отказаться от сотрудничества
          </button>
        </div>
      </Form>
    </section>
  );
}

function ExternalDealCard({
  token,
  threadId,
  state,
}: {
  token: string;
  threadId: string;
  state: ThreadCollaborationStateResponse;
}) {
  const respond = useRespondFormat(token, threadId, 'safe_deal');
  const milestone = useExternalMilestone(token, threadId);
  const negotiation = state.formatNegotiation;
  const awaiting = negotiation.lifecycleStatus === 'awaiting_format_confirmation';
  const agreed =
    negotiation.lifecycleStatus === 'external_collaboration_agreed' ||
    negotiation.lifecycleStatus === 'in_progress';
  const proposal = state.activeProposal;
  return (
    <section className={panel} aria-label="Карточка внешней сделки">
      <h3>Внешнее сотрудничество согласуется прямо в чате</h3>
      <p>Версия ТЗ: ТЗ v{state.currentTzVersion}</p>
      <p>
        Стоимость: {proposal ? rub(proposal.costRub) : '—'} · Срок:{' '}
        {proposal ? `${proposal.timelineDays} дн.` : '—'}
      </p>
      <p>Результат работ: {proposal?.deliverableSummary ?? '—'}</p>
      <p>Формат: Внешнее сотрудничество (без транзакционной репутации)</p>
      {awaiting && (
        <Form
          label="Подтверждение внешнего сотрудничества"
          action={respond}
          success="Внешнее сотрудничество подтверждено"
        >
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="action" value="confirm" className={button}>
              Подтвердить внешнее сотрудничество
            </button>
            <button type="submit" name="action" value="propose_other_format" className={button}>
              Предложить безопасную сделку
            </button>
            <button type="submit" name="action" value="decline" className={button}>
              Отказаться
            </button>
          </div>
        </Form>
      )}
      {agreed && (
        <Form label="Этапы внешней сделки" action={milestone} success="Этап отмечен">
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="milestone" value="work_started" className={button}>
              Отметить начало работ
            </button>
            <button type="submit" name="milestone" value="work_completed" className={button}>
              Отметить завершение сотрудничества
            </button>
          </div>
        </Form>
      )}
      <p>
        Старт работ: {negotiation.externalWorkStartedAt ?? 'не отмечен'} · Завершение:{' '}
        {negotiation.externalWorkCompletedAt ?? 'не отмечено'}
      </p>
    </section>
  );
}

function ProposalSection({
  token,
  threadId,
  state,
}: {
  token: string;
  threadId: string;
  state: ThreadCollaborationStateResponse;
}) {
  const active = state.activeProposal;
  const withdraw = useWithdrawProposal(token, active?.id ?? '');
  return (
    <>
      <section className={panel} aria-label="Коммерческое предложение">
        <h3>Коммерческое предложение (КП)</h3>
        <p>
          Проект: {state.projectTitle} · Заказчик: {state.customerDisplayLabel} · Актуальная версия
          ТЗ: ТЗ v{state.currentTzVersion}
        </p>
        {active ? (
          <ActiveProposal proposal={active} />
        ) : (
          <p>Активного КП пока нет — сформируйте первую версию.</p>
        )}
        {active && (active.status === 'sent' || active.status === 'changes_requested') && (
          <Form label="Отзыв КП" action={withdraw} success="КП отозвано">
            <Field label="Причина отзыва (необязательно)" name="reason" maxLength={1000} />
            <button type="submit" className={button}>
              Отозвать КП
            </button>
          </Form>
        )}
        {state.proposalVersions.length > 0 && (
          <details>
            <summary>История версий КП</summary>
            <ol className="space-y-1">
              {state.proposalVersions.map((proposal) => (
                <li key={proposal.id}>
                  КП v{proposal.version} · {COMMERCIAL_PROPOSAL_STATUS_LABELS[proposal.status]} ·{' '}
                  {rub(proposal.costRub)} · {proposal.timelineDays} дн. · ТЗ v{proposal.tzVersion}
                </li>
              ))}
            </ol>
          </details>
        )}
      </section>
      <ProposalComposer token={token} threadId={threadId} state={state} />
    </>
  );
}

function ActiveProposal({ proposal }: { proposal: CommercialProposalVersion }) {
  return (
    <article className="space-y-2 rounded border border-slate-700 p-3">
      <h4>Актуальное КП · версия {proposal.version}</h4>
      <p>Статус: {COMMERCIAL_PROPOSAL_STATUS_LABELS[proposal.status]}</p>
      {proposal.isTzOutdated && <p role="alert">ТЗ обновилось — сформируйте новую версию КП</p>}
      {proposal.status === 'changes_requested' && proposal.customerFeedback && (
        <p>Комментарий заказчика: {proposal.customerFeedback}</p>
      )}
      <p>
        Стоимость работ: {rub(proposal.costRub)} · Срок реализации: {proposal.timelineDays}{' '}
        календарных дней
      </p>
      <p>Результат работ: {proposal.deliverableSummary}</p>
      <p>
        Условия начала работ:{' '}
        {proposal.startConditions
          .map((condition) => PROPOSAL_START_CONDITION_LABELS[condition])
          .join('; ')}
        {proposal.customStartCondition ? ` — ${proposal.customStartCondition}` : ''}
      </p>
      <p>
        Состояние дополнительных расходов:{' '}
        {ADDITIONAL_EXPENSES_STATE_LABELS[proposal.additionalExpensesState]}
      </p>
      {proposal.oneTimeExpenses.length > 0 && (
        <p>
          Разовые расходы:{' '}
          {proposal.oneTimeExpenses
            .map((expense) => `${expense.title} — ${expense.amountLabel}`)
            .join('; ')}
        </p>
      )}
      {proposal.recurringExpenses.length > 0 && (
        <p>
          Регулярные расходы:{' '}
          {proposal.recurringExpenses
            .map((expense) => `${expense.title} — ${expense.amountLabel} ${expense.periodicity}`)
            .join('; ')}
        </p>
      )}
      {proposal.attachmentNames.length > 0 && (
        <p>Файлы КП: {proposal.attachmentNames.join(', ')}</p>
      )}
      <p>
        Безопасная сделка: комиссия с исполнителя{' '}
        {proposal.commissionPreview.contractorCommissionPercent}% · к получению{' '}
        {rub(proposal.commissionPreview.contractorNetPayoutRub)}
      </p>
    </article>
  );
}

function ProposalComposer({
  token,
  threadId,
  state,
}: {
  token: string;
  threadId: string;
  state: ThreadCollaborationStateResponse;
}) {
  const create = useCreateProposal(token, threadId);
  const [costRub, setCostRub] = useState('');
  const [startConditions, setStartConditions] = useState<string[]>([]);
  const [expensesState, setExpensesState] = useState('none');
  const preview = calculateSafeDealCommissionPreview(Number(costRub) || 0);
  const toggleCondition = (code: string, checked: boolean) =>
    setStartConditions((current) =>
      checked ? [...current, code] : current.filter((item) => item !== code),
    );
  return (
    <Form
      label="Создание коммерческого предложения"
      action={create}
      success="КП отправлено заказчику"
    >
      <h4>Новая версия КП</h4>
      <div className={grid}>
        <Field
          label="Стоимость работ, ₽"
          name="costRub"
          type="number"
          min={0}
          required
          value={costRub}
          onChange={(event) => setCostRub(event.target.value)}
        />
        <Field
          label="Срок реализации, календарных дней"
          name="timelineDays"
          type="number"
          min={1}
          required
        />
      </div>
      <Area
        label="Результат работ"
        name="deliverableSummary"
        required
        minLength={3}
        maxLength={3000}
      />
      <fieldset className="space-y-2">
        <legend>Условия начала работ</legend>
        {Object.entries(PROPOSAL_START_CONDITION_LABELS).map(([code, label]) => (
          <Check
            key={code}
            name="startConditions"
            value={code}
            label={label}
            checked={startConditions.includes(code)}
            onChange={(event) => toggleCondition(code, event.target.checked)}
          />
        ))}
      </fieldset>
      {startConditions.includes('custom') && (
        <Field label="Собственное условие старта" name="customStartCondition" maxLength={500} />
      )}
      <div className="space-y-1 rounded border border-slate-700 p-3">
        <h4>Предварительный расчёт безопасной сделки</h4>
        <p>Стоимость работ: {rub(preview.worksCostRub)}</p>
        <p>
          Комиссия с исполнителя: {preview.contractorCommissionPercent}% (
          {rub(preview.contractorCommissionRub)})
        </p>
        <p>Итоговая сумма к получению исполнителем: {rub(preview.contractorNetPayoutRub)}</p>
        <p>{preview.tariffLabel}</p>
      </div>
      <details>
        <summary>Дополнительные условия КП</summary>
        <Area label="Предлагаемый подход" name="proposedApproach" maxLength={2000} />
        <Select
          label="Состояние дополнительных расходов"
          name="additionalExpensesState"
          options={ADDITIONAL_EXPENSES_STATE_LABELS}
          value={expensesState}
          onChange={(event) => setExpensesState(event.target.value)}
        />
        {expensesState === 'specified' && (
          <>
            <div className={grid}>
              <Field label="Название разового расхода" name="oneTimeTitle" maxLength={200} />
              <Field
                label="Сумма или диапазон разового расхода"
                name="oneTimeAmountLabel"
                maxLength={160}
              />
            </div>
            <div className={grid}>
              <Field label="Название регулярного расхода" name="recurringTitle" maxLength={200} />
              <Field
                label="Сумма или диапазон регулярного расхода"
                name="recurringAmountLabel"
                maxLength={160}
              />
              <Field
                label="Периодичность регулярного расхода"
                name="recurringPeriodicity"
                maxLength={120}
              />
            </div>
          </>
        )}
        <Area
          label="Ограничения и исключения из объёма работ"
          name="scopeLimitations"
          maxLength={2000}
        />
        <Area
          label="Дополнительные обязательства заказчика"
          name="customerObligations"
          maxLength={2000}
        />
        <Field label="Прикреплённые файлы КП (через запятую)" name="attachmentNames" />
      </details>
      <button type="submit" className={button}>
        Сформировать КП
      </button>
      {state.activeProposal?.isTzOutdated && (
        <p>Новая версия КП будет связана с актуальной версией ТЗ.</p>
      )}
    </Form>
  );
}

function SafeDealSuggestion({ token, threadId }: { token: string; threadId: string }) {
  const suggest = useSuggestSafeDeal(token, threadId);
  return (
    <section className={panel} aria-label="Предложение безопасной сделки">
      <h3>Безопасная сделка в переговорах</h3>
      <Form
        label="Предложить безопасную сделку"
        action={suggest}
        success="Предложение безопасной сделки отправлено"
      >
        <Area label="Комментарий к предложению (необязательно)" name="note" maxLength={1000} />
        <button type="submit" className={button}>
          Предложить безопасную сделку в переговорах
        </button>
      </Form>
    </section>
  );
}
