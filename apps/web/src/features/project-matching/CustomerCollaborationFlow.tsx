import {
  ADDITIONAL_EXPENSES_STATE_LABELS,
  ALLOWED_DEAL_FORMAT_LABELS,
  COLLABORATION_LIFECYCLE_STATUS_LABELS,
  COMMERCIAL_PROPOSAL_STATUS_LABELS,
  CONTRACTOR_VERIFICATION_LABELS,
  type CommercialProposalVersion,
  DEAL_FORMAT_COMPARISON_ROWS,
  DEAL_FORMAT_LABELS,
  INTERACTION_SOURCE_KIND_LABELS,
  INTERACTION_UNIFIED_STATUS_LABELS,
  ORDER_PUBLICATION_LIFECYCLE_LABELS,
  PROPOSAL_START_CONDITION_LABELS,
  type ProjectCollaborationOverviewResponse,
  type ProjectInteractionItem,
  SAFE_DEAL_CUSTOMER_BENEFITS,
  SAFE_DEAL_CUSTOMER_HEADLINE,
  SAFE_DEAL_CUSTOMER_SUBHEADLINE,
  TRANSACTIONAL_RELIABILITY_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { BADGE, BUTTON, PANEL } from './ContractorProfile';
import {
  useMarkExternalMilestone,
  useProjectCollaborationOverview,
  useResumeProjectSearch,
  useReviewCommercialProposal,
  useSelectCollaborationFormat,
  useSetContractorFullTzAccess,
  useSuggestSafeDeal,
} from './use-customer-collaboration';

const INPUT = 'mt-1 block w-full rounded border border-slate-700 bg-slate-950 p-2 text-sm';

const MONEY = (value: number) => `${value.toLocaleString('ru-RU')} ₽`;

const AWAITED_PARTY_LABELS = {
  customer: 'Ожидается действие заказчика',
  executor: 'Ожидается действие исполнителя',
  both: 'Ожидается подтверждение обеих сторон',
  none: 'Действий не требуется',
} as const;

function CommercialProposalBlock({
  token,
  sessionId,
  proposal,
  versions,
}: {
  token: string;
  sessionId: string;
  proposal: CommercialProposalVersion;
  versions: CommercialProposalVersion[];
}) {
  const review = useReviewCommercialProposal(token, sessionId);
  const [comment, setComment] = useState('');
  const canReview = proposal.status === 'sent';

  return (
    <section
      aria-label={`Коммерческое предложение КП v${proposal.version}`}
      className="space-y-3 rounded border border-slate-700 bg-slate-950 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h6 className="font-medium">Экран 11. Коммерческое предложение КП v{proposal.version}</h6>
        <span className={BADGE}>ТЗ v{proposal.tzVersion}</span>
        <span className={BADGE}>{COMMERCIAL_PROPOSAL_STATUS_LABELS[proposal.status]}</span>
        {proposal.isTzOutdated && (
          <span className={BADGE}>ТЗ обновилось — требуется новая версия КП</span>
        )}
      </div>

      {proposal.isTzOutdated && (
        <p role="alert" className="rounded border border-slate-600 bg-slate-900 p-2">
          Внимание: данное КП подготовлено по устаревшей версии ТЗ (v{proposal.tzVersion}). Принятие
          заблокировано до отправки новой версии КП по актуальному ТЗ.
        </p>
      )}

      <dl className="grid gap-2 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-slate-400">Стоимость работ</dt>
          <dd className="font-medium">{MONEY(proposal.costRub)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">Срок реализации</dt>
          <dd className="font-medium">{proposal.timelineDays} дн.</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-slate-400">Результат работ</dt>
          <dd className="whitespace-pre-wrap">{proposal.deliverableSummary}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-slate-400">Условия начала работ</dt>
          <dd>
            {proposal.startConditions
              .map((code) => PROPOSAL_START_CONDITION_LABELS[code])
              .join('; ')}
            {proposal.customStartCondition ? ` (${proposal.customStartCondition})` : ''}
          </dd>
        </div>
      </dl>

      <div className="space-y-1 border-t border-slate-800 pt-2">
        <p className="font-medium">Дополнительные условия</p>
        {proposal.proposedApproach && (
          <p className="whitespace-pre-wrap">Подход к реализации: {proposal.proposedApproach}</p>
        )}
        <p>
          Расходы вне стоимости работ:{' '}
          {ADDITIONAL_EXPENSES_STATE_LABELS[proposal.additionalExpensesState]}
        </p>
        {proposal.oneTimeExpenses.length > 0 && (
          <div>
            <p className="text-xs text-slate-400">Разовые расходы вне сделки:</p>
            <ul className="list-disc pl-5">
              {proposal.oneTimeExpenses.map((expense) => (
                <li key={`${expense.title}-${expense.amountLabel}`}>
                  {expense.title} — {expense.amountLabel}
                </li>
              ))}
            </ul>
          </div>
        )}
        {proposal.recurringExpenses.length > 0 && (
          <div>
            <p className="text-xs text-slate-400">Регулярные расходы после запуска:</p>
            <ul className="list-disc pl-5">
              {proposal.recurringExpenses.map((expense) => (
                <li key={`${expense.title}-${expense.amountLabel}-${expense.periodicity}`}>
                  {expense.title} — {expense.amountLabel} ({expense.periodicity})
                </li>
              ))}
            </ul>
          </div>
        )}
        {proposal.scopeLimitations && (
          <p className="whitespace-pre-wrap">Ограничения объёма: {proposal.scopeLimitations}</p>
        )}
        {proposal.customerObligations && (
          <p className="whitespace-pre-wrap">
            Обязательства заказчика: {proposal.customerObligations}
          </p>
        )}
        {proposal.attachmentNames.length > 0 && (
          <p>Вложения КП: {proposal.attachmentNames.join(', ')}</p>
        )}
        {proposal.customerFeedback && <p>Комментарий заказчика: {proposal.customerFeedback}</p>}
        {proposal.rejectionOrWithdrawReason && (
          <p>Причина отклонения/отзыва: {proposal.rejectionOrWithdrawReason}</p>
        )}
      </div>

      <div className="space-y-1 rounded border border-slate-800 bg-slate-900 p-2">
        <p className="font-medium">Предварительный расчёт безопасной сделки</p>
        <p className="text-xs text-slate-400">{proposal.commissionPreview.tariffLabel}</p>
        <p>
          Работы: {MONEY(proposal.commissionPreview.worksCostRub)} · Комиссия (
          {proposal.commissionPreview.customerCommissionPercent}%):{' '}
          {MONEY(proposal.commissionPreview.customerCommissionRub)} · Итого к оплате:{' '}
          {MONEY(proposal.commissionPreview.customerTotalPayableRub)} · Резервирование:{' '}
          {MONEY(proposal.commissionPreview.reservationRequiredRub)} · Возврат за метрики: до{' '}
          {MONEY(proposal.commissionPreview.metricsRebatePotentialRub)}
        </p>
      </div>

      {canReview && (
        <div className="space-y-2 border-t border-slate-800 pt-2">
          <label className="block">
            Комментарий или причина решения (для запроса изменений / отклонения)
            <textarea
              className={INPUT}
              rows={2}
              maxLength={2000}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON}
              disabled={review.isPending || proposal.isTzOutdated}
              onClick={() =>
                review.mutate({
                  proposalId: proposal.id,
                  action: 'accept',
                  ...(comment.trim() ? { comment: comment.trim() } : {}),
                })
              }
            >
              Принять коммерческие условия
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={review.isPending}
              onClick={() =>
                review.mutate({
                  proposalId: proposal.id,
                  action: 'request_changes',
                  ...(comment.trim() ? { comment: comment.trim() } : {}),
                })
              }
            >
              Предложить изменения
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={review.isPending}
              onClick={() =>
                review.mutate({
                  proposalId: proposal.id,
                  action: 'reject',
                  ...(comment.trim() ? { comment: comment.trim() } : {}),
                })
              }
            >
              Отклонить предложение
            </button>
          </div>
          {review.error && <p role="alert">{review.error.message}</p>}
          {review.isSuccess && <p role="status">Решение по КП сохранено</p>}
        </div>
      )}

      {versions.length > 1 && (
        <details className="border-t border-slate-800 pt-2">
          <summary className="cursor-pointer font-medium">
            История версий КП ({versions.length})
          </summary>
          <ul className="mt-2 space-y-1">
            {versions.map((ver) => (
              <li key={ver.id} className="rounded border border-slate-800 p-2 text-xs">
                КП v{ver.version} · ТЗ v{ver.tzVersion} ·{' '}
                {COMMERCIAL_PROPOSAL_STATUS_LABELS[ver.status]} · {MONEY(ver.costRub)} ·{' '}
                {ver.timelineDays} дн.
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function SafeDealSellingScreen({
  token,
  sessionId,
  item,
  acceptedProposal,
}: {
  token: string;
  sessionId: string;
  item: ProjectInteractionItem;
  acceptedProposal: CommercialProposalVersion | null;
}) {
  const selectFormat = useSelectCollaborationFormat(token, sessionId);
  const [allowExternalOverride, setAllowExternalOverride] = useState(false);
  const [note, setNote] = useState('');

  const negotiation = item.formatNegotiation;
  const isSafeDealOnly = negotiation.allowedDealFormat === 'safe_deal_only';
  const externalDisabled = selectFormat.isPending || (isSafeDealOnly && !allowExternalOverride);
  const preview = acceptedProposal?.commissionPreview ?? null;

  return (
    <section
      aria-label={`Выбор формата сотрудничества — ${item.contractorName}`}
      className="space-y-4 rounded border border-slate-600 bg-slate-900 p-4"
    >
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={BADGE}>Экран 12 · Выбор формата сделки</span>
          <span className={BADGE}>
            {COLLABORATION_LIFECYCLE_STATUS_LABELS[negotiation.lifecycleStatus]}
          </span>
          <span className={BADGE}>{ALLOWED_DEAL_FORMAT_LABELS[negotiation.allowedDealFormat]}</span>
        </div>
        <h5 className="text-base font-medium text-slate-100">{SAFE_DEAL_CUSTOMER_HEADLINE}</h5>
        <p className="text-slate-300">{SAFE_DEAL_CUSTOMER_SUBHEADLINE}</p>
      </header>

      {negotiation.lifecycleStatus === 'awaiting_format_confirmation' &&
        negotiation.selectedFormat && (
          <p role="status" className="rounded border border-slate-700 bg-slate-950 p-2">
            Выбран формат «{DEAL_FORMAT_LABELS[negotiation.selectedFormat]}». Ожидается
            подтверждение со стороны исполнителя.
          </p>
        )}

      <div className="space-y-2">
        <h6 className="font-medium">Преимущества безопасной сделки для заказчика</h6>
        <ul className="grid gap-2 sm:grid-cols-2">
          {SAFE_DEAL_CUSTOMER_BENEFITS.map((benefit) => (
            <li key={benefit.id} className="rounded border border-slate-800 bg-slate-950 p-3">
              <p className="font-medium text-slate-100">{benefit.title}</p>
              <p className="mt-1 text-xs text-slate-300">{benefit.description}</p>
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-2 overflow-x-auto">
        <h6 className="font-medium">Сравнение форматов сотрудничества</h6>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-700">
              <th className="p-2">Критерий</th>
              <th className="p-2">Безопасная сделка (рекомендуемый формат)</th>
              <th className="p-2">Внешняя сделка</th>
            </tr>
          </thead>
          <tbody>
            {DEAL_FORMAT_COMPARISON_ROWS.map((row) => (
              <tr key={row.criterion} className="border-b border-slate-800">
                <th scope="row" className="p-2 font-medium text-slate-200">
                  {row.criterion}
                </th>
                <td className="p-2 text-slate-200">{row.safeDeal}</td>
                <td className="p-2 text-slate-400">{row.externalDeal}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {preview && acceptedProposal && (
        <div className="space-y-2 rounded border border-slate-700 bg-slate-950 p-3">
          <h6 className="font-medium">
            Финансовый блок (по принятому КП v{acceptedProposal.version})
          </h6>
          <p className="text-xs text-slate-400">{preview.tariffLabel}</p>
          <dl className="grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-slate-400">Согласованная стоимость работ</dt>
              <dd className="font-medium">{MONEY(preview.worksCostRub)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">
                Стоимость сопровождения безопасной сделки ({preview.customerCommissionPercent}%)
              </dt>
              <dd className="font-medium">{MONEY(preview.customerCommissionRub)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Итого к оплате</dt>
              <dd className="font-medium">{MONEY(preview.customerTotalPayableRub)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Сумма резервирования</dt>
              <dd className="font-medium">{MONEY(preview.reservationRequiredRub)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Потенциальный возврат за метрики</dt>
              <dd className="font-medium">до {MONEY(preview.metricsRebatePotentialRub)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Распределение комиссии</dt>
              <dd>{preview.commissionSplitSummary}</dd>
            </div>
          </dl>
          <div className="border-t border-slate-800 pt-2 text-xs">
            <p>
              Расходы вне сделки:{' '}
              {ADDITIONAL_EXPENSES_STATE_LABELS[acceptedProposal.additionalExpensesState]}
            </p>
            {acceptedProposal.oneTimeExpenses.length > 0 && (
              <p>
                Разовые расходы:{' '}
                {acceptedProposal.oneTimeExpenses
                  .map((e) => `${e.title} (${e.amountLabel})`)
                  .join(', ')}
              </p>
            )}
            {acceptedProposal.recurringExpenses.length > 0 && (
              <p>
                Регулярные расходы:{' '}
                {acceptedProposal.recurringExpenses
                  .map((e) => `${e.title} (${e.amountLabel}, ${e.periodicity})`)
                  .join(', ')}
              </p>
            )}
          </div>
        </div>
      )}

      {isSafeDealOnly && (
        <label className="flex items-start gap-2 rounded border border-slate-700 bg-slate-950 p-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={allowExternalOverride}
            onChange={(event) => setAllowExternalOverride(event.target.checked)}
          />
          Снять ограничение «Только безопасная сделка» и разрешить внешний формат
        </label>
      )}

      <label className="block">
        Комментарий к выбору формата (опционально)
        <input
          type="text"
          className={INPUT}
          maxLength={1000}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded border border-slate-400 bg-slate-700 px-3 py-2 text-sm font-medium text-slate-100 hover:bg-slate-600 disabled:opacity-50"
          disabled={selectFormat.isPending}
          onClick={() =>
            selectFormat.mutate({
              threadId: item.threadId,
              format: 'safe_deal',
              allowExternalOverride: false,
              ...(note.trim() ? { note: note.trim() } : {}),
            })
          }
        >
          Оформить безопасную сделку
        </button>
        <button
          type="button"
          className={BUTTON}
          disabled={externalDisabled}
          onClick={() =>
            selectFormat.mutate({
              threadId: item.threadId,
              format: 'external',
              allowExternalOverride,
              ...(note.trim() ? { note: note.trim() } : {}),
            })
          }
        >
          Сотрудничать самостоятельно
        </button>
      </div>
      {selectFormat.error && <p role="alert">{selectFormat.error.message}</p>}
      {selectFormat.isSuccess && (
        <p role="status">Формат сотрудничества выбран и отправлен на подтверждение исполнителю</p>
      )}
    </section>
  );
}

function InteractionCard({
  token,
  sessionId,
  item,
}: {
  token: string;
  sessionId: string;
  item: ProjectInteractionItem;
}) {
  const tzAccess = useSetContractorFullTzAccess(token, sessionId);
  const suggestSafeDeal = useSuggestSafeDeal(token, sessionId);
  const externalMilestone = useMarkExternalMilestone(token, sessionId);

  const negotiation = item.formatNegotiation;
  const acceptedProposal =
    item.proposalVersions.find((ver) => ver.id === negotiation.acceptedProposalVersionId) ??
    item.activeCommercialProposal;
  const showSellingScreen =
    negotiation.lifecycleStatus === 'commercial_terms_accepted' ||
    negotiation.lifecycleStatus === 'awaiting_format_confirmation';
  const showExternalMilestones =
    negotiation.selectedFormat === 'external' &&
    (negotiation.lifecycleStatus === 'external_collaboration_agreed' ||
      negotiation.lifecycleStatus === 'in_progress');

  return (
    <article aria-label={item.contractorName} className={PANEL}>
      <header className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <span className={BADGE}>
            {CONTRACTOR_VERIFICATION_LABELS[item.contractorVerificationStatus]}
          </span>
          <span className={BADGE}>
            {TRANSACTIONAL_RELIABILITY_LABELS[item.transactionalReliabilityLevel]}
          </span>
          <span className={BADGE}>{INTERACTION_UNIFIED_STATUS_LABELS[item.unifiedStatus]}</span>
          <span className={BADGE}>
            {COLLABORATION_LIFECYCLE_STATUS_LABELS[negotiation.lifecycleStatus]}
          </span>
          {item.sources.map((source) => (
            <span key={source} className={BADGE}>
              {INTERACTION_SOURCE_KIND_LABELS[source]}
            </span>
          ))}
          <span className={BADGE}>
            {item.hasFullTzAccess ? 'Полное ТЗ открыто' : 'Только краткий бриф'}
          </span>
        </div>
        <h5 className="font-medium text-slate-100">{item.contractorName}</h5>
        <p className="text-slate-400">{item.contractorHeadline}</p>
        <p>
          Стоимость: {item.proposedCostLabel ?? 'уточняется'} · Срок:{' '}
          {item.proposedTimelineLabel ?? 'уточняется'}
          {item.attachedCaseIds.length > 0
            ? ` · Прикреплено кейсов: ${item.attachedCaseIds.length}`
            : ''}
        </p>
        {item.coverLetter && <p className="whitespace-pre-wrap">{item.coverLetter}</p>}
        {item.terminationReason && (
          <p className="text-slate-400">Причина: {item.terminationReason}</p>
        )}
      </header>

      <div className="space-y-1 rounded border border-slate-800 bg-slate-950 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={BADGE}>{AWAITED_PARTY_LABELS[item.nextAction.awaitedParty]}</span>
          {item.nextAction.requiresCustomerAttention && (
            <span className={BADGE}>Требует вашего внимания</span>
          )}
          {negotiation.safeDealSuggestedByRole && (
            <span className={BADGE}>
              Безопасная сделка предложена (
              {negotiation.safeDealSuggestedByRole === 'customer' ? 'заказчиком' : 'исполнителем'})
            </span>
          )}
        </div>
        <p>{item.nextAction.summary}</p>
        {item.nextAction.whatToConfirm && (
          <p className="text-slate-300">Что подтвердить: {item.nextAction.whatToConfirm}</p>
        )}
        {item.nextAction.changedConditionsNote && (
          <p className="text-slate-300">Изменения: {item.nextAction.changedConditionsNote}</p>
        )}
        {item.nextAction.blockedReason && (
          <p role="alert" className="text-slate-200">
            Ограничение: {item.nextAction.blockedReason}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON}
          disabled={tzAccess.isPending}
          onClick={() =>
            tzAccess.mutate({
              contractorId: item.contractorId,
              granted: !item.hasFullTzAccess,
            })
          }
        >
          {item.hasFullTzAccess ? 'Закрыть доступ к полному ТЗ' : 'Открыть полное ТЗ исполнителю'}
        </button>
        <button
          type="button"
          className={BUTTON}
          disabled={suggestSafeDeal.isPending}
          onClick={() => suggestSafeDeal.mutate({ threadId: item.threadId })}
        >
          Предложить безопасную сделку
        </button>
      </div>
      {tzAccess.error && <p role="alert">{tzAccess.error.message}</p>}
      {tzAccess.isSuccess && <p role="status">Доступ к полному ТЗ обновлён</p>}
      {suggestSafeDeal.error && <p role="alert">{suggestSafeDeal.error.message}</p>}
      {suggestSafeDeal.isSuccess && <p role="status">Предложение о безопасной сделке отправлено</p>}

      {item.activeCommercialProposal && (
        <CommercialProposalBlock
          token={token}
          sessionId={sessionId}
          proposal={item.activeCommercialProposal}
          versions={item.proposalVersions}
        />
      )}

      {showSellingScreen && (
        <SafeDealSellingScreen
          token={token}
          sessionId={sessionId}
          item={item}
          acceptedProposal={acceptedProposal}
        />
      )}

      {showExternalMilestones && (
        <div className="space-y-2 rounded border border-slate-700 bg-slate-950 p-3">
          <p className="font-medium">Этапы внешнего сотрудничества</p>
          {negotiation.externalWorkStartedAt && (
            <p className="text-xs text-slate-400">
              Старт работ отмечен:{' '}
              {new Date(negotiation.externalWorkStartedAt).toLocaleString('ru-RU')}
            </p>
          )}
          {negotiation.externalWorkCompletedAt && (
            <p className="text-xs text-slate-400">
              Завершение отмечено:{' '}
              {new Date(negotiation.externalWorkCompletedAt).toLocaleString('ru-RU')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!negotiation.externalWorkStartedAt && (
              <button
                type="button"
                className={BUTTON}
                disabled={externalMilestone.isPending}
                onClick={() =>
                  externalMilestone.mutate({
                    threadId: item.threadId,
                    milestone: 'work_started',
                  })
                }
              >
                Отметить начало работ
              </button>
            )}
            {negotiation.externalWorkStartedAt && !negotiation.externalWorkCompletedAt && (
              <button
                type="button"
                className={BUTTON}
                disabled={externalMilestone.isPending}
                onClick={() =>
                  externalMilestone.mutate({
                    threadId: item.threadId,
                    milestone: 'work_completed',
                  })
                }
              >
                Отметить завершение внешнего сотрудничества
              </button>
            )}
          </div>
          {externalMilestone.error && <p role="alert">{externalMilestone.error.message}</p>}
          {externalMilestone.isSuccess && <p role="status">Этап внешнего сотрудничества отмечен</p>}
        </div>
      )}
    </article>
  );
}

function CollaborationOverviewContent({
  token,
  overview,
}: {
  token: string;
  overview: ProjectCollaborationOverviewResponse;
}) {
  const resumeSearch = useResumeProjectSearch(token, overview.sessionId);
  const [resumeReason, setResumeReason] = useState('');
  const [reopenMarketplaceOrder, setReopenMarketplaceOrder] = useState(true);

  const primaryInteraction = overview.primaryContractorId
    ? overview.interactions.find((item) => item.contractorId === overview.primaryContractorId)
    : null;
  const hasWorkInProgress = overview.interactions.some(
    (item) => item.formatNegotiation.lifecycleStatus === 'in_progress',
  );
  const canResumeSearch = overview.primaryContractorId !== null && !hasWorkInProgress;

  return (
    <div className="space-y-4 text-sm text-slate-200">
      <header className={PANEL}>
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-medium">Предложения и согласование КП (FLOW 02)</h4>
          <span className={BADGE}>ТЗ v{overview.currentTzVersion}</span>
          <span className={BADGE}>
            Публикация: {ORDER_PUBLICATION_LIFECYCLE_LABELS[overview.publicationLifecycle]}
          </span>
          <span className={BADGE}>{ALLOWED_DEAL_FORMAT_LABELS[overview.allowedDealFormat]}</span>
          {overview.attentionCount > 0 && (
            <span className={BADGE}>Требует внимания: {overview.attentionCount}</span>
          )}
        </div>
        <p>{overview.projectTitle}</p>
        {overview.primaryContractorId && (
          <p>
            Основной исполнитель:{' '}
            <strong>{primaryInteraction?.contractorName ?? overview.primaryContractorId}</strong>
            {overview.activeDealId ? ` · Сделка: ${overview.activeDealId}` : ''}
          </p>
        )}

        {canResumeSearch && (
          <div className="space-y-2 border-t border-slate-800 pt-3">
            <label className="block">
              Причина отмены выбора (опционально)
              <input
                type="text"
                className={INPUT}
                maxLength={1000}
                value={resumeReason}
                onChange={(event) => setResumeReason(event.target.value)}
              />
            </label>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={reopenMarketplaceOrder}
                onChange={(event) => setReopenMarketplaceOrder(event.target.checked)}
              />
              Снова открыть публикацию заказа на бирже
            </label>
            <button
              type="button"
              className={BUTTON}
              disabled={resumeSearch.isPending}
              onClick={() =>
                resumeSearch.mutate({
                  reopenMarketplaceOrder,
                  ...(resumeReason.trim() ? { reason: resumeReason.trim() } : {}),
                })
              }
            >
              Отменить выбор исполнителя и возобновить поиск
            </button>
          </div>
        )}
        {resumeSearch.error && <p role="alert">{resumeSearch.error.message}</p>}
        {resumeSearch.isSuccess && (
          <p role="status">Выбор исполнителя отменён, поиск возобновлён</p>
        )}
      </header>

      <section aria-label="Единый список предложений" className="space-y-3">
        <h5 className="font-medium">
          Взаимодействия с исполнителями ({overview.interactions.length})
        </h5>
        {overview.interactions.length === 0 && (
          <p>Пока нет активных откликов, приглашений или коммерческих предложений.</p>
        )}
        {overview.interactions.map((item) => (
          <InteractionCard
            key={item.threadId}
            token={token}
            sessionId={overview.sessionId}
            item={item}
          />
        ))}
      </section>

      <section aria-label="История статусов сотрудничества" className={PANEL}>
        <h5 className="font-medium">История статусов проекта</h5>
        {overview.statusHistory.length === 0 ? (
          <p>Событий согласования пока нет.</p>
        ) : (
          <ol className="space-y-2">
            {overview.statusHistory.map((entry) => (
              <li key={entry.id} className="rounded border border-slate-800 bg-slate-950 p-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <strong>{entry.actorName}</strong>
                  <time dateTime={entry.createdAt}>
                    {new Date(entry.createdAt).toLocaleString('ru-RU')}
                  </time>
                  {entry.tzVersion && <span>ТЗ v{entry.tzVersion}</span>}
                  {entry.proposalVersion && <span>КП v{entry.proposalVersion}</span>}
                  {entry.dealFormat && <span>{DEAL_FORMAT_LABELS[entry.dealFormat]}</span>}
                </div>
                <p>{entry.summary}</p>
                {entry.reason && <p className="text-xs text-slate-400">Причина: {entry.reason}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

export function CustomerCollaborationFlow({
  token,
  sessionId,
}: {
  token: string;
  sessionId: string;
}) {
  const { data, isPending, error, refetch } = useProjectCollaborationOverview(
    token,
    sessionId,
    true,
  );

  if (isPending) return <p role="status">Загрузка предложений и КП…</p>;
  if (error) {
    return (
      <p role="alert">
        {error.message}{' '}
        <button type="button" className={BUTTON} onClick={() => void refetch()}>
          Повторить
        </button>
      </p>
    );
  }
  if (!data) {
    return (
      <section aria-label="Предложения и КП (FLOW 02)" className={PANEL}>
        <p>Данные FLOW 02 пока недоступны для этого проекта.</p>
      </section>
    );
  }

  return <CollaborationOverviewContent token={token} overview={data} />;
}
