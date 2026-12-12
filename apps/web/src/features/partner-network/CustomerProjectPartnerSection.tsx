import {
  PARTNER_CASE_OUTCOME_STATUS_LABELS,
  PARTNER_CASE_STAGE_LABELS,
  PARTNER_CUSTOMER_CONSENT_STATUS_LABELS,
  PARTNER_INTERACTION_MODEL_DESCRIPTIONS,
  PARTNER_INTERACTION_MODEL_LABELS,
  PARTNER_TYPE_LABELS,
} from '@app/shared';
import { useState } from 'react';
import {
  ActionState,
  Area,
  BADGE,
  BUTTON,
  BUTTON_SECONDARY,
  formatDateTime,
  PANEL,
  SUBPANEL,
} from './ui';
import {
  useCustomerProjectPartnerCase,
  useDecidePartnerCustomerConsent,
} from './use-partner-network';

export interface CustomerProjectPartnerSectionProps {
  token: string;
  sessionId: string;
}

export function CustomerProjectPartnerSection({
  token,
  sessionId,
}: CustomerProjectPartnerSectionProps) {
  const caseQuery = useCustomerProjectPartnerCase(token, sessionId);
  const partnerCase = caseQuery.data?.partnerCase ?? null;
  const consentMutation = useDecidePartnerCustomerConsent(
    token,
    partnerCase?.id ?? null,
    sessionId,
  );

  const [customerNote, setCustomerNote] = useState('');
  const [sharedConfidentialNote, setSharedConfidentialNote] = useState('');

  if (caseQuery.isLoading || caseQuery.isError || !partnerCase) {
    return null;
  }

  const isGranted = partnerCase.customerConsentStatus === 'granted';

  const handleDecision = async (decision: 'granted' | 'declined' | 'revoked') => {
    try {
      await consentMutation.mutateAsync({
        decision,
        ...(customerNote.trim() ? { customerNote: customerNote.trim() } : {}),
        ...(decision === 'granted' && sharedConfidentialNote.trim()
          ? { sharedConfidentialNote: sharedConfidentialNote.trim() }
          : {}),
      });
      setCustomerNote('');
      setSharedConfidentialNote('');
    } catch {
      // Rendered by ActionState
    }
  };

  return (
    <section aria-label="Отраслевая экспертиза и согласие заказчика (FLOW 09)" className={PANEL}>
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="space-y-1">
          <h4 className="text-sm font-semibold text-slate-100">
            Отраслевая экспертиза партнёрской сети · {partnerCase.caseNumber}
          </h4>
          <p className="text-xs text-slate-400">
            Привлечение профильного партнёра Ассоциации координируется куратором.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className={BADGE}>{PARTNER_CASE_STAGE_LABELS[partnerCase.stage]}</span>
          <span className={BADGE}>
            {PARTNER_CUSTOMER_CONSENT_STATUS_LABELS[partnerCase.customerConsentStatus]}
          </span>
        </div>
      </header>

      <div className="space-y-1 text-xs">
        <p className="text-slate-300">
          <span className="text-slate-400">Основание привлечения:</span>{' '}
          {partnerCase.expertiseReason}
        </p>
        {partnerCase.interactionModel && (
          <div className={SUBPANEL}>
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-slate-100">
                Модель взаимодействия:{' '}
                {PARTNER_INTERACTION_MODEL_LABELS[partnerCase.interactionModel]}
              </strong>
              <span className={BADGE}>
                {partnerCase.keepsCaseInEcosystem
                  ? 'Кейс остаётся в экосистеме платформы'
                  : 'Реферальная передача вне платформы'}
              </span>
            </div>
            <p className="text-slate-300">
              {PARTNER_INTERACTION_MODEL_DESCRIPTIONS[partnerCase.interactionModel]}
            </p>
            {partnerCase.ecosystemExitReason && (
              <p className="text-slate-300">
                <span className="text-slate-400">Обоснование реферальной передачи:</span>{' '}
                {partnerCase.ecosystemExitReason}
              </p>
            )}
          </div>
        )}
      </div>

      {partnerCase.partnerSummary && (
        <section aria-label="Подобранный партнёр" className={SUBPANEL}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h5 className="font-medium text-slate-100">
                Подобранный партнёр: {partnerCase.partnerSummary.displayName}
              </h5>
              {partnerCase.partnerSummary.organizationName && (
                <p className="text-slate-400">{partnerCase.partnerSummary.organizationName}</p>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {partnerCase.partnerSummary.partnerTypes.map((type) => (
                <span key={type} className={BADGE}>
                  {PARTNER_TYPE_LABELS[type]}
                </span>
              ))}
            </div>
          </div>
          <p className="text-slate-300">{partnerCase.partnerSummary.experienceSummary}</p>
          <p className="text-slate-300">
            <span className="text-slate-400">Отрасли:</span>{' '}
            {partnerCase.partnerSummary.industries.join(', ')}
          </p>
          <p className="text-slate-300">
            <span className="text-slate-400">Специализации:</span>{' '}
            {partnerCase.partnerSummary.specializations.join(', ')}
          </p>
        </section>
      )}

      <details className={SUBPANEL}>
        <summary className="cursor-pointer font-medium text-slate-200 hover:text-white">
          Обезличенный квалифицированный бриф (8 полей), передаваемый партнёру до согласия
        </summary>
        <p className="mt-2 text-slate-400">{partnerCase.leadBrief.confidentialityNotice}</p>
        <dl className="mt-2 grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Отрасль</dt>
            <dd>{partnerCase.leadBrief.industry}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Масштаб бизнеса</dt>
            <dd>{partnerCase.leadBrief.businessScale}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Выявленная проблема</dt>
            <dd>{partnerCase.leadBrief.identifiedProblem}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Результаты первичной диагностики</dt>
            <dd>{partnerCase.leadBrief.primaryDiagnosticSummary}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Цели заказчика</dt>
            <dd>{partnerCase.leadBrief.customerGoals}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Необходимая экспертиза</dt>
            <dd>{partnerCase.leadBrief.requiredExpertise}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Бюджет</dt>
            <dd>{partnerCase.leadBrief.budgetRange}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Сроки</dt>
            <dd>{partnerCase.leadBrief.timelineExpectation}</dd>
          </div>
        </dl>
      </details>

      <section aria-label="Шлюз согласия заказчика на раскрытие контактов" className={SUBPANEL}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="font-medium text-slate-100">
            Согласие на передачу контактных данных партнёру
          </h5>
          <span className={BADGE}>
            {partnerCase.contactsDisclosedToPartner
              ? 'Контакты открыты партнёру'
              : 'Контакты скрыты до вашего согласия'}
          </span>
        </div>

        <p className="text-slate-300">
          Статус:{' '}
          <strong>
            {PARTNER_CUSTOMER_CONSENT_STATUS_LABELS[partnerCase.customerConsentStatus]}
          </strong>
          {partnerCase.customerConsentDecidedAt && (
            <span className="text-slate-400">
              {' '}
              · обновлено {formatDateTime(partnerCase.customerConsentDecidedAt)}
            </span>
          )}
        </p>

        {partnerCase.customerConsentNote && (
          <p className="text-slate-300">
            <span className="text-slate-400">Ваш комментарий:</span>{' '}
            {partnerCase.customerConsentNote}
          </p>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Area
            label="Примечание для куратора (необязательно)"
            rows={2}
            maxLength={1500}
            value={customerNote}
            onChange={setCustomerNote}
            placeholder="Например: удобно созвониться во вторник после 14:00"
          />
          {!isGranted && (
            <Area
              label="Конфиденциальная заметка для партнёра при согласии (необязательно)"
              rows={2}
              maxLength={1500}
              value={sharedConfidentialNote}
              onChange={setSharedConfidentialNote}
              placeholder="Дополнительный контакт или контекст, раскрываемый только после согласия"
            />
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {!isGranted ? (
            <>
              <button
                type="button"
                className={BUTTON}
                disabled={consentMutation.isPending}
                onClick={() => void handleDecision('granted')}
              >
                Согласовать передачу контактов партнёру
              </button>
              <button
                type="button"
                className={BUTTON_SECONDARY}
                disabled={consentMutation.isPending}
                onClick={() => void handleDecision('declined')}
              >
                Отклонить передачу контактов
              </button>
            </>
          ) : (
            <button
              type="button"
              className={BUTTON_SECONDARY}
              disabled={consentMutation.isPending}
              onClick={() => void handleDecision('revoked')}
            >
              Отозвать согласие
            </button>
          )}
        </div>

        <ActionState action={consentMutation} success="Решение по согласию сохранено" />
      </section>

      {partnerCase.expertDiagnosticSummaryForPlatform && (
        <section aria-label="Резюме возврата на платформу" className={SUBPANEL}>
          <h5 className="font-medium text-slate-100">
            Итоги отраслевой диагностики (возврат кейса на платформу)
          </h5>
          <p className="whitespace-pre-wrap text-slate-200">
            {partnerCase.expertDiagnosticSummaryForPlatform}
          </p>
        </section>
      )}

      {(partnerCase.outcomeStatus || partnerCase.outcomeSummary) && (
        <section aria-label="Итог сотрудничества с партнёром" className={SUBPANEL}>
          <h5 className="font-medium text-slate-100">Итог сотрудничества</h5>
          {partnerCase.outcomeStatus && (
            <p className="font-medium text-slate-200">
              {PARTNER_CASE_OUTCOME_STATUS_LABELS[partnerCase.outcomeStatus]}
            </p>
          )}
          {partnerCase.outcomeSummary && (
            <p className="whitespace-pre-wrap text-slate-300">{partnerCase.outcomeSummary}</p>
          )}
        </section>
      )}
    </section>
  );
}
