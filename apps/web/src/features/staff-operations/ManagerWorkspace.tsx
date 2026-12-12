import {
  CASE_COMPLETION_STATUS_LABELS,
  CASE_VERIFICATION_STATUS_LABELS,
  CONTRACTOR_LEGAL_STATUS_LABELS,
  CONTRACTOR_ORGANIZATION_FORMAT_LABELS,
  CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS,
  type ContractorFullProfile,
  type ContractorPortfolioCase,
  type DocumentAccessLogEntry,
  type InspectConfidentialDocumentResponse,
  type ManagerUser,
  type ManagerVerificationQueueItem,
  SOLUTION_APPROACH_LABELS,
  SUPPORTING_DOCUMENT_KIND_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { AssociationExpertSupportPanel } from '@/features/expert-workspace';
import { Area, BADGE, BUTTON, Form, PANEL, QueryState, Select } from './ui';
import {
  useDecideCase,
  useDecideContractor,
  useInspectDocument,
  useManagerQueue,
} from './use-staff-operations';

const FILTERS = [
  { key: 'all', label: 'Все', statuses: null },
  { key: 'pending_review', label: 'На проверке', statuses: ['pending_review'] },
  {
    key: 'needs_clarification',
    label: 'Требуются уточнения',
    statuses: ['needs_clarification'],
  },
  { key: 'approved', label: 'Одобрено', statuses: ['approved'] },
  {
    key: 'closed',
    label: 'Отклонено / Приостановлено',
    statuses: ['rejected', 'suspended'],
  },
] as const;

type FilterKey = (typeof FILTERS)[number]['key'];

const DATE = (value: string | null) => (value ? new Date(value).toLocaleString('ru-RU') : '—');
const RUB = (value: number | null) =>
  value === null ? 'нет данных' : `${value.toLocaleString('ru-RU')} ₽`;

function matchesFilter(item: ManagerVerificationQueueItem, filter: FilterKey) {
  const config = FILTERS.find((entry) => entry.key === filter);
  if (!config?.statuses) return true;
  return (config.statuses as readonly string[]).includes(item.contractor.verificationStatus);
}

function QueueItemButton({
  item,
  active,
  onSelect,
}: {
  item: ManagerVerificationQueueItem;
  active: boolean;
  onSelect: () => void;
}) {
  const { contractor } = item;
  return (
    <button type="button" className={`${PANEL} text-left`} aria-pressed={active} onClick={onSelect}>
      <span className="block font-medium">{contractor.displayName}</span>
      <span className="block text-slate-400">{contractor.headline}</span>
      <span className="mt-1 flex flex-wrap gap-2">
        <span className={BADGE}>
          {CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS[contractor.verificationStatus]}
        </span>
        {item.pendingCasesCount > 0 && (
          <span className={BADGE}>Кейсов на проверке: {item.pendingCasesCount}</span>
        )}
        {item.duplicateDocumentFlagsCount > 0 && (
          <span className={BADGE}>Дубликатов документов: {item.duplicateDocumentFlagsCount}</span>
        )}
      </span>
    </button>
  );
}

function DocumentRow({
  token,
  contractorId,
  caseId,
  document,
  inspected,
  onInspected,
}: {
  token: string;
  contractorId: string;
  caseId: string;
  document: ContractorPortfolioCase['supportingDocuments'][number];
  inspected: InspectConfidentialDocumentResponse | undefined;
  onInspected: (result: InspectConfidentialDocumentResponse) => void;
}) {
  const inspect = useInspectDocument(token, contractorId, caseId, document.id);
  return (
    <div className="space-y-2 border-t border-slate-700 pt-2">
      <p>
        {SUPPORTING_DOCUMENT_KIND_LABELS[document.kind]} · {document.fileName} ·{' '}
        {Math.max(1, Math.round(document.sizeBytes / 1024))} КБ
      </p>
      <p className="font-mono text-xs text-slate-400">SHA-256: {document.sha256}</p>
      {document.duplicateOfDocumentIds.length > 0 && (
        <p role="alert" className="text-amber-300">
          Документ совпадает по SHA-256 с другими загруженными файлами:{' '}
          {document.duplicateOfDocumentIds.join(', ')}
        </p>
      )}
      <button
        type="button"
        className={BUTTON}
        disabled={inspect.isPending}
        onClick={() => inspect.mutate(undefined, { onSuccess: onInspected })}
      >
        Просмотреть документ (с записью в журнал доступа)
      </button>
      {inspect.error && <p role="alert">{inspect.error.message}</p>}
      {inspected && (
        <div className="space-y-2 rounded border border-slate-700 bg-slate-950 p-3">
          <p>Предпросмотр содержимого:</p>
          <pre className="whitespace-pre-wrap text-xs">{inspected.previewText}</pre>
          {inspected.presignedDownloadUrl && (
            <a
              className="underline"
              href={inspected.presignedDownloadUrl}
              target="_blank"
              rel="noreferrer"
            >
              Скачать оригинал
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function CaseDecision({
  token,
  contractorId,
  item,
}: {
  token: string;
  contractorId: string;
  item: ContractorPortfolioCase;
}) {
  const action = useDecideCase(token, contractorId, item.id);
  return (
    <Form
      label={`Решение по кейсу «${item.title}»`}
      action={action}
      reset
      success="Решение по кейсу сохранено"
    >
      <p>
        Текущий статус: {CASE_VERIFICATION_STATUS_LABELS[item.verificationStatus]}
        {item.managerReviewComment && ` · Комментарий менеджера: ${item.managerReviewComment}`}
      </p>
      <Area
        name="comment"
        label="Комментарий менеджера (обязательно)"
        required
        minLength={2}
        maxLength={2000}
        defaultValue={item.managerReviewComment ?? ''}
      />
      <Area
        name="verifiedFacts"
        label="Подтверждённые факты (по одному на строку)"
        defaultValue={item.verifiedFacts?.join('\n') ?? ''}
      />
      <Select
        name="completionStatus"
        label="Статус завершённости проекта"
        options={{ '': 'Не менять', ...CASE_COMPLETION_STATUS_LABELS }}
        defaultValue={item.completionStatus ?? ''}
      />
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="decision" value="verified" className={BUTTON}>
          Подтвердить кейс
        </button>
        <button type="submit" name="decision" value="partially_verified" className={BUTTON}>
          Частично подтвердить факты
        </button>
        <button type="submit" name="decision" value="needs_clarification" className={BUTTON}>
          Запросить уточнения
        </button>
        <button type="submit" name="decision" value="rejected" className={BUTTON}>
          Отклонить
        </button>
      </div>
    </Form>
  );
}

function CaseCard({
  token,
  contractorId,
  item,
  inspectedById,
  onInspected,
}: {
  token: string;
  contractorId: string;
  item: ContractorPortfolioCase;
  inspectedById: Record<string, InspectConfidentialDocumentResponse>;
  onInspected: (result: InspectConfidentialDocumentResponse) => void;
}) {
  return (
    <section aria-label={`Кейс «${item.title}»`} className={PANEL}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h6 className="font-medium">{item.title}</h6>
          <p className="text-slate-400">
            {item.clientIndustry} · {item.periodLabel} ·{' '}
            {item.projectKind === 'commercial' ? 'Коммерческий кейс' : 'Некоммерческий кейс'}
          </p>
        </div>
        <span className={BADGE}>{CASE_VERIFICATION_STATUS_LABELS[item.verificationStatus]}</span>
      </header>
      <div className="flex flex-wrap gap-2">
        {item.isNda && <span className={BADGE}>NDA</span>}
        {item.origin === 'platform_safe_deal' && <span className={BADGE}>Безопасная сделка</span>}
        {item.safeDealBadge && <span className={BADGE}>Проверенные метрики</span>}
        {item.completionStatus && (
          <span className={BADGE}>{CASE_COMPLETION_STATUS_LABELS[item.completionStatus]}</span>
        )}
      </div>
      {item.verifiedFacts && item.verifiedFacts.length > 0 && (
        <div>
          <h6 className="font-medium">Подтверждённые факты</h6>
          <ul className="list-disc pl-5">
            {item.verifiedFacts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </div>
      )}
      <p>Задача: {item.businessProblem}</p>
      <p>Решение: {item.solutionDescription}</p>
      <p>
        Роль исполнителя: {item.contractorRole} · Вклад: {item.contractorContribution}
      </p>
      <p>
        {SOLUTION_APPROACH_LABELS[item.approach]} · {item.usedAi ? 'С ИИ' : 'Без ИИ'} ·{' '}
        {item.technologies.join(', ')}
      </p>
      <p>Подтверждённый результат: {item.resultDescription}</p>
      <p>
        Стоимость: {RUB(item.costRub)} · Юрлицо исполнения:{' '}
        {item.executionLegalEntityName ?? 'текущее'} {item.executionLegalEntityInn ?? ''}
      </p>
      {item.executionLegalEntityRelationNote && (
        <p>Связь с юрлицом: {item.executionLegalEntityRelationNote}</p>
      )}
      <div className="space-y-2">
        <h6 className="font-medium">Закрытые подтверждающие документы (S3)</h6>
        {item.supportingDocuments.length === 0 && <p>Документы не приложены.</p>}
        {item.supportingDocuments.map((document) => (
          <DocumentRow
            key={document.id}
            token={token}
            contractorId={contractorId}
            caseId={item.id}
            document={document}
            inspected={inspectedById[document.id]}
            onInspected={onInspected}
          />
        ))}
      </div>
      <CaseDecision token={token} contractorId={contractorId} item={item} />
    </section>
  );
}

function AdmissionDecision({
  token,
  contractor,
}: {
  token: string;
  contractor: ContractorFullProfile;
}) {
  const action = useDecideContractor(token, contractor.id);
  return (
    <section className="space-y-3" aria-label="Допуск исполнителя">
      <h5 className="font-medium">Решение по допуску исполнителя</h5>
      <Form
        label="Решение по допуску исполнителя"
        action={action}
        success="Решение по допуску сохранено"
      >
        <Area
          name="comment"
          label="Комментарий менеджера (обязательно)"
          required
          minLength={2}
          maxLength={2000}
        />
        <div className="flex flex-wrap gap-2">
          <button type="submit" name="decision" value="approved" className={BUTTON}>
            Одобрено
          </button>
          <button type="submit" name="decision" value="needs_clarification" className={BUTTON}>
            Требуются уточнения
          </button>
          <button type="submit" name="decision" value="rejected" className={BUTTON}>
            Отклонено
          </button>
          <button type="submit" name="decision" value="suspended" className={BUTTON}>
            Приостановить допуск
          </button>
        </div>
      </Form>
      <div>
        <h6 className="font-medium">История решений менеджера</h6>
        {contractor.verificationDecisionHistory.length === 0 && <p>Решений пока нет.</p>}
        <ul className="space-y-2">
          {contractor.verificationDecisionHistory.map((record) => (
            <li key={record.id} className="rounded border border-slate-700 p-2">
              <p>
                {CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS[record.decision]} · {record.decidedByName}{' '}
                · {DATE(record.decidedAt)}
              </p>
              <p className="whitespace-pre-wrap">{record.comment}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ApplicationPanel({
  token,
  item,
  inspectedById,
  onInspected,
}: {
  token: string;
  item: ManagerVerificationQueueItem;
  inspectedById: Record<string, InspectConfidentialDocumentResponse>;
  onInspected: (result: InspectConfidentialDocumentResponse) => void;
}) {
  const { contractor, relatedLegalEntities } = item;
  const legal = contractor.legalProfile;
  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h4 className="font-medium">{contractor.displayName}</h4>
        <p className="text-slate-400">{contractor.headline}</p>
        <span className={BADGE}>
          {CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS[contractor.verificationStatus]}
        </span>
      </header>

      {contractor.additionalInfoForManager && (
        <aside
          aria-label="Приватный комментарий исполнителя"
          className="rounded border border-amber-700 bg-amber-950/40 p-3"
        >
          <p className="text-xs font-medium uppercase tracking-wide text-amber-300">
            Только для менеджера
          </p>
          <p className="whitespace-pre-wrap">{contractor.additionalInfoForManager}</p>
        </aside>
      )}

      {contractor.financialDiscrepancyAlert.hasDiscrepancy && (
        <div role="alert" className="rounded border border-red-700 bg-red-950/40 p-3">
          <p className="font-medium">Финансовое расхождение</p>
          <p>
            Заявленные кейсы: {RUB(contractor.financialDiscrepancyAlert.claimedPortfolioCostRub)} ·
            публичная выручка: {RUB(contractor.financialDiscrepancyAlert.reportedRevenueRub)}
            {contractor.financialDiscrepancyAlert.ratio !== null &&
              ` · соотношение ${contractor.financialDiscrepancyAlert.ratio}×`}
          </p>
          <p>{contractor.financialDiscrepancyAlert.explanationHint}</p>
        </div>
      )}

      <section aria-label="Основные и юридические данные" className={PANEL}>
        <h5 className="font-medium">Основные и юридические данные</h5>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Организационный формат</dt>
            <dd>{CONTRACTOR_ORGANIZATION_FORMAT_LABELS[contractor.organizationFormat]}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Юридический статус</dt>
            <dd>{CONTRACTOR_LEGAL_STATUS_LABELS[legal.legalStatus]}</dd>
          </div>
          <div>
            <dt className="text-slate-400">ИНН</dt>
            <dd className="font-mono">{legal.inn ?? 'Не указан'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">ОГРН / ОГРНИП</dt>
            <dd className="font-mono">{legal.ogrnOrOgrnip ?? 'Не указан'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Дата регистрации</dt>
            <dd>{legal.registrationDate ?? 'Не указана'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Регион</dt>
            <dd>{legal.regionName ?? 'Не указан'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Представитель</dt>
            <dd>
              {legal.representativeFullName ?? 'Не указан'}
              {legal.representativePosition ? ` · ${legal.representativePosition}` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Статус юрлица</dt>
            <dd>{legal.entityStatus ?? 'Не указан'}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Услуги</dt>
            <dd>{contractor.services.join(', ') || 'Не указаны'}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Типы решений</dt>
            <dd>{contractor.solutionTypes.join(', ') || 'Не указаны'}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Стек и ИТ-системы</dt>
            <dd>{contractor.technologies.join(', ') || 'Не указаны'}</dd>
          </div>
        </dl>
        {legal.financialSummary && (
          <div>
            <h6 className="font-medium">
              Публичная отчётность за {legal.financialSummary.reportingYear}
            </h6>
            <p>
              Выручка {RUB(legal.financialSummary.revenueRub)} · чистая прибыль{' '}
              {RUB(legal.financialSummary.netProfitRub)} · численность:{' '}
              {legal.financialSummary.headcount ?? 'нет данных'}
            </p>
            <p>{legal.financialSummary.revenueTrendLabel}</p>
          </div>
        )}
      </section>

      <section aria-label="Связанные юридические лица" className={PANEL}>
        <h5 className="font-medium">Связанные юридические лица (кейсы через другой ИНН)</h5>
        {relatedLegalEntities.length === 0 && <p>Кейсов через другие юрлица не заявлено.</p>}
        {relatedLegalEntities.length > 0 && (
          <table className="w-full text-left text-xs">
            <thead>
              <tr>
                <th className="pr-3">ИНН</th>
                <th className="pr-3">Наименование</th>
                <th className="pr-3">Кейсы</th>
                <th>Примечания</th>
              </tr>
            </thead>
            <tbody>
              {relatedLegalEntities.map((entity) => (
                <tr key={entity.inn}>
                  <td className="pr-3 font-mono">{entity.inn}</td>
                  <td className="pr-3">{entity.legalName ?? 'Не указано'}</td>
                  <td className="pr-3">{entity.caseIds.join(', ')}</td>
                  <td>{entity.relationNotes.join('; ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-label="Антифрод документов" className={PANEL}>
        <h5 className="font-medium">Антифрод документов по SHA-256</h5>
        {item.duplicateDocumentFlagsCount > 0 ? (
          <p role="alert" className="text-amber-300">
            Обнаружены дубликаты документов по SHA-256: {item.duplicateDocumentFlagsCount}. Сверьте
            договоры и акты перед подтверждением кейсов.
          </p>
        ) : (
          <p>Дубликаты документов не обнаружены.</p>
        )}
      </section>

      <section aria-label="Кейсы портфолио" className="space-y-3">
        <h5 className="font-medium">Портфолио и подтверждающие документы</h5>
        {contractor.cases.length === 0 && <p>Кейсы не заявлены.</p>}
        {contractor.cases.map((item) => (
          <CaseCard
            key={item.id}
            token={token}
            contractorId={contractor.id}
            item={item}
            inspectedById={inspectedById}
            onInspected={onInspected}
          />
        ))}
      </section>

      <AdmissionDecision token={token} contractor={contractor} />
    </div>
  );
}

function AccessLog({ entries }: { entries: DocumentAccessLogEntry[] }) {
  return (
    <section aria-label="Журнал доступа к документам" className={PANEL}>
      <h5 className="font-medium">Журнал доступа к документам</h5>
      {entries.length === 0 && <p>Записей пока нет.</p>}
      <ul className="space-y-1 text-xs">
        {entries.map((entry) => (
          <li key={entry.id}>
            {DATE(entry.accessedAt)} · {entry.accessedByName} ({entry.accessedByRole}) ·{' '}
            {entry.action} · документ {entry.documentId}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ManagerWorkspace({
  user,
  token,
  onLogout,
}: {
  user: ManagerUser;
  token: string;
  onLogout: () => void;
}) {
  const queue = useManagerQueue(token);
  const [view, setView] = useState<'primary' | 'association'>('primary');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspected, setInspected] = useState<InspectConfidentialDocumentResponse[]>([]);

  const items = (queue.data?.items ?? []).filter((item) => matchesFilter(item, filter));
  const selected = items.find((item) => item.contractor.id === selectedId) ?? items[0] ?? null;
  const inspectedById = Object.fromEntries(inspected.map((entry) => [entry.document.id, entry]));
  const accessLog = Array.from(
    new Map(
      [
        ...inspected.map((entry) => entry.accessLogEntry),
        ...(queue.data?.recentDocumentAccessLog ?? []),
      ].map((entry) => [entry.id, entry]),
    ).values(),
  );
  const onInspected = (result: InspectConfidentialDocumentResponse) =>
    setInspected((current) => [
      result,
      ...current.filter((e) => e.document.id !== result.document.id),
    ]);

  return (
    <section
      aria-label="Кабинет менеджера верификации"
      className="mx-auto w-full max-w-6xl space-y-5 break-words p-3 text-sm text-slate-200 sm:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <h1 className="text-xl">{user.fullName}</h1>
          <div className="flex flex-wrap gap-2">
            <span className={BADGE}>Менеджер верификации</span>
            {user.isDemo && <span className={BADGE}>Демо</span>}
          </div>
        </div>
        <button type="button" className={BUTTON} onClick={onLogout}>
          Выйти
        </button>
      </header>

      <nav aria-label="Режим кабинета менеджера" className="flex flex-wrap gap-2">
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
          aria-pressed={view === 'association'}
          onClick={() => setView('association')}
        >
          Экспертное сопровождение (FLOW 07)
        </button>
      </nav>

      {view === 'association' ? (
        <AssociationExpertSupportPanel token={token} />
      ) : (
        <>
          <QueryState query={queue} />

          {queue.data && (
            <>
              <nav aria-label="Фильтр статусов" className="flex flex-wrap gap-2">
                {FILTERS.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    className={BUTTON}
                    aria-pressed={filter === entry.key}
                    onClick={() => {
                      setFilter(entry.key);
                      setSelectedId(null);
                    }}
                  >
                    {entry.label}
                  </button>
                ))}
              </nav>

              <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <section aria-label="Очередь заявок" className="space-y-2">
                  <h4 className="font-medium">Очередь заявок</h4>
                  {items.length === 0 && <p>Заявок с выбранным статусом нет.</p>}
                  {items.map((item) => (
                    <QueueItemButton
                      key={item.contractor.id}
                      item={item}
                      active={selected?.contractor.id === item.contractor.id}
                      onSelect={() => setSelectedId(item.contractor.id)}
                    />
                  ))}
                </section>
                <section aria-label="Проверка заявки" className="space-y-3">
                  {selected ? (
                    <ApplicationPanel
                      token={token}
                      item={selected}
                      inspectedById={inspectedById}
                      onInspected={onInspected}
                    />
                  ) : (
                    <p>Выберите заявку для проверки.</p>
                  )}
                </section>
              </div>

              <AccessLog entries={accessLog} />
            </>
          )}
        </>
      )}
    </section>
  );
}
