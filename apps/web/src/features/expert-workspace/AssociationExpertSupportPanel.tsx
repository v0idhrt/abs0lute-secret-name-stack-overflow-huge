import {
  EXPERT_ADMISSION_STATUS_LABELS,
  EXPERT_AVAILABILITY_LABELS,
  EXPERT_CONCLUSION_FRESHNESS_LABELS,
  EXPERT_CUSTOMER_DECISION_LABELS,
  EXPERT_INSPECTION_SUBJECT_LABELS,
  EXPERT_OVERALL_RESULT_LABELS,
  EXPERT_REQUEST_STATUS_LABELS,
  EXPERT_SHARED_MATERIAL_LABELS,
  type ExpertAdmissionStatus,
  type ExpertProfile,
  type ExpertRequestQueueItem,
} from '@app/shared';
import { useState } from 'react';
import {
  EMPTY_QUEUE_FILTERS,
  QueueFilterFields,
  type QueueFilterState,
  toQueueQuery,
} from './queue-filters';
import {
  ActionState,
  Area,
  BADGE,
  BUTTON,
  DATE,
  Field,
  PANEL,
  QueryState,
  Select,
  SUBPANEL,
} from './ui';
import {
  useAllExpertProfiles,
  useAssignExpertToRequest,
  useExpertQueue,
  useExpertRequest,
  useManageExpertAdmission,
  useMarkExpertUnavailable,
} from './use-expert-workspace';

const DEFAULT_UNAVAILABLE_NOTICE =
  'В настоящий момент нет свободного профильного специалиста Ассоциации по выбранной тематике. Проект сохранён — вы можете продолжить основной флоу самостоятельно или обратиться позже.';

function expertLabel(profile: ExpertProfile) {
  return `${profile.fullName} · ${EXPERT_ADMISSION_STATUS_LABELS[profile.admissionStatus]}`;
}

function AssociationQueueItem({
  item,
  active,
  onSelect,
}: {
  item: ExpertRequestQueueItem;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button type="button" className={`${PANEL} text-left`} aria-pressed={active} onClick={onSelect}>
      <span className="block font-medium">{item.projectTitle}</span>
      <span className="block text-xs text-slate-400">
        {item.customerCompanyName} · {item.industry}
      </span>
      <span className="mt-1 flex flex-wrap gap-2">
        <span className={BADGE}>{EXPERT_REQUEST_STATUS_LABELS[item.status]}</span>
        {item.assignedExpertUserId === null ? (
          <span className={BADGE}>Не распределена</span>
        ) : (
          <span className={BADGE}>Эксперт: {item.assignedExpertName ?? 'назначен'}</span>
        )}
        {item.openQuestionsCount > 0 && (
          <span className={BADGE}>Открытых вопросов: {item.openQuestionsCount}</span>
        )}
      </span>
      <span className="mt-1 block text-xs text-slate-400">
        Поступила: {DATE(item.submittedAt)} · Срок: {DATE(item.dueDate)}
      </span>
      <span className="mt-1 block text-xs text-slate-400">
        {item.inspectionSubjects
          .map((subject) => EXPERT_INSPECTION_SUBJECT_LABELS[subject])
          .join(', ')}
      </span>
    </button>
  );
}

function AssociationRequestCard({
  token,
  requestId,
  profiles,
}: {
  token: string;
  requestId: string;
  profiles: ExpertProfile[];
}) {
  const query = useExpertRequest(token, requestId);
  const assign = useAssignExpertToRequest(token);
  const unavailable = useMarkExpertUnavailable(token);
  const request = query.data;
  const [expertUserId, setExpertUserId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState(DEFAULT_UNAVAILABLE_NOTICE);

  const admittedExperts = profiles.filter((profile) => profile.admissionStatus === 'admitted');
  const expertOptions: Record<string, string> = { '': 'Выберите эксперта' };
  for (const profile of admittedExperts) {
    expertOptions[profile.userId] = expertLabel(profile);
  }
  const selectedExpert = admittedExperts.find((profile) => profile.userId === expertUserId);

  return (
    <>
      <QueryState query={query} />
      {request && (
        <section aria-label="Заявка экспертного сопровождения" className={PANEL}>
          <header className="space-y-1">
            <h4 className="font-medium">{request.projectTitle}</h4>
            <p className="text-slate-400">
              {request.requestNumber} · {request.customerCompanyName} · {request.industry}
            </p>
            <div className="flex flex-wrap gap-2">
              <span className={BADGE}>{EXPERT_REQUEST_STATUS_LABELS[request.status]}</span>
              <span className={BADGE}>
                {EXPERT_CONCLUSION_FRESHNESS_LABELS[request.conclusionFreshness]}
              </span>
              <span className={BADGE}>
                {EXPERT_CUSTOMER_DECISION_LABELS[request.customerDecision]}
              </span>
            </div>
          </header>

          <dl className="grid gap-2 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-slate-400">Предмет проверки</dt>
              <dd>
                {request.inspectionSubjects
                  .map((subject) => EXPERT_INSPECTION_SUBJECT_LABELS[subject])
                  .join(', ')}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Причина обращения</dt>
              <dd>{request.reason}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Срок выполнения</dt>
              <dd>{DATE(request.dueDate)}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Ответственный эксперт</dt>
              <dd>{request.assignedExpert?.fullName ?? 'не назначен'}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-slate-400">Переданные материалы</dt>
              <dd>
                {request.sharedMaterialsChecklist
                  .map((key) => EXPERT_SHARED_MATERIAL_LABELS[key])
                  .join(', ')}
              </dd>
            </div>
          </dl>

          <section aria-label="Назначение эксперта" className={SUBPANEL}>
            <h5 className="font-medium">
              {request.assignedExpertUserId ? 'Переназначить эксперта' : 'Назначить эксперта'}
            </h5>
            {admittedExperts.length === 0 && (
              <p className="text-amber-300">Нет допущенных Ассоциацией экспертов.</p>
            )}
            <Select
              label="Допущенный эксперт"
              value={expertUserId}
              onChange={setExpertUserId}
              options={expertOptions}
            />
            {selectedExpert && (
              <div className={SUBPANEL}>
                <p>{selectedExpert.headline}</p>
                <p className="text-xs text-slate-400">
                  Доступность: {EXPERT_AVAILABILITY_LABELS[selectedExpert.availability]} · Активных
                  заявок: {selectedExpert.activeRequestsCount}
                </p>
                <p className="text-xs text-slate-400">
                  Компетенции: {selectedExpert.competencies.join(', ')}
                </p>
              </div>
            )}
            <Field
              label="Срок выполнения (YYYY-MM-DD)"
              value={dueDate}
              onChange={setDueDate}
              placeholder={request.dueDate?.slice(0, 10) ?? '2026-01-01'}
            />
            <Area label="Комментарий к назначению" value={note} onChange={setNote} />
            <button
              type="button"
              className={BUTTON}
              disabled={!expertUserId || assign.isPending}
              onClick={() =>
                assign.mutate({
                  requestId,
                  expertUserId,
                  ...(dueDate.trim() ? { dueDate: dueDate.trim() } : {}),
                  ...(note.trim() ? { note: note.trim() } : {}),
                })
              }
            >
              {request.assignedExpertUserId ? 'Переназначить эксперта' : 'Назначить эксперта'}
            </button>
            <ActionState action={assign} success="Эксперт назначен на заявку" />
          </section>

          <section aria-label="Недоступность эксперта" className={SUBPANEL}>
            <h5 className="font-medium">Сообщить о недоступности эксперта</h5>
            <Area
              label="Сообщение заказчику"
              value={notice}
              onChange={setNotice}
              required
              minLength={5}
              maxLength={1000}
            />
            <button
              type="button"
              className={BUTTON}
              disabled={notice.trim().length < 5 || unavailable.isPending}
              onClick={() => unavailable.mutate({ requestId, notice: notice.trim() })}
            >
              Сообщить о недоступности эксперта
            </button>
            <ActionState action={unavailable} success="Информация о недоступности сохранена" />
          </section>

          <section aria-label="Экспертное заключение заявки" className={SUBPANEL}>
            <h5 className="font-medium">Экспертное заключение</h5>
            {request.latestConclusion ? (
              <>
                <p>
                  v{request.latestConclusion.version} ·{' '}
                  {EXPERT_OVERALL_RESULT_LABELS[request.latestConclusion.overallResult]} ·{' '}
                  {EXPERT_CUSTOMER_DECISION_LABELS[request.latestConclusion.customerDecision]}
                </p>
                <p className="whitespace-pre-wrap">{request.latestConclusion.shortSummary}</p>
                <p className="text-xs text-slate-400">
                  Опубликовано: {DATE(request.latestConclusion.publishedAt)}
                </p>
              </>
            ) : (
              <p>Заключение ещё не сформировано.</p>
            )}
          </section>
        </section>
      )}
    </>
  );
}

function AdmissionRow({ token, profile }: { token: string; profile: ExpertProfile }) {
  const action = useManageExpertAdmission(token);
  const [status, setStatus] = useState<ExpertAdmissionStatus>(profile.admissionStatus);

  return (
    <li className="space-y-2 rounded border border-slate-700 p-3">
      <div>
        <p className="font-medium">{profile.fullName}</p>
        <p className="text-xs text-slate-400">
          {profile.email} · {profile.headline}
        </p>
      </div>
      <p className="text-xs text-slate-400">
        Компетенции: {profile.competencies.join(', ') || 'не указаны'}
      </p>
      <p className="text-xs text-slate-400">
        Доступность: {EXPERT_AVAILABILITY_LABELS[profile.availability]} · Активных заявок:{' '}
        {profile.activeRequestsCount}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Select
          label="Статус допуска"
          value={status}
          onChange={(value) => setStatus(value as ExpertAdmissionStatus)}
          options={EXPERT_ADMISSION_STATUS_LABELS}
        />
        <button
          type="button"
          className={BUTTON}
          disabled={action.isPending || status === profile.admissionStatus}
          onClick={() => action.mutate({ expertUserId: profile.userId, admissionStatus: status })}
        >
          Сохранить допуск
        </button>
      </div>
      <ActionState action={action} success="Статус допуска обновлён" />
    </li>
  );
}

export function AssociationExpertSupportPanel({ token }: { token: string }) {
  const [filters, setFilters] = useState<QueueFilterState>(EMPTY_QUEUE_FILTERS);
  const queue = useExpertQueue(token, toQueueQuery(filters));
  const profilesQuery = useAllExpertProfiles(token);
  const profiles = profilesQuery.data ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const items = queue.data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId) ?? items[0] ?? null;

  const expertOptions: Record<string, string> = {
    '': 'Все эксперты',
    unassigned: 'Нераспределённые',
  };
  for (const profile of profiles) {
    expertOptions[profile.userId] = expertLabel(profile);
  }

  return (
    <section aria-label="Экспертное сопровождение Ассоциации" className="space-y-5">
      <header className="space-y-1">
        <h2 className="text-lg font-medium">Экспертное сопровождение (FLOW 07)</h2>
        <p className="text-xs text-slate-400">
          07.03 — очередь всех экспертных заявок, ручное назначение и переназначение экспертов,
          управление допуском (07.06).
        </p>
      </header>

      <QueueFilterFields filters={filters} onChange={setFilters} expertOptions={expertOptions} />

      <QueryState query={queue} />
      {queue.data && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <section aria-label="Очередь всех экспертных заявок" className="space-y-2">
            <h3 className="font-medium">Все заявки ({items.length})</h3>
            {items.length === 0 && <p>Заявок с выбранными фильтрами нет.</p>}
            {items.map((item) => (
              <AssociationQueueItem
                key={item.id}
                item={item}
                active={selected?.id === item.id}
                onSelect={() => setSelectedId(item.id)}
              />
            ))}
          </section>
          <section aria-label="Карточка заявки Ассоциации" className="space-y-3">
            <h3 className="font-medium">Карточка заявки</h3>
            {selected ? (
              <AssociationRequestCard
                key={selected.id}
                token={token}
                requestId={selected.id}
                profiles={profiles}
              />
            ) : (
              <p>Выберите заявку из очереди.</p>
            )}
          </section>
        </div>
      )}

      <section aria-label="Управление допуском экспертов" className={PANEL}>
        <header>
          <h3 className="font-medium">07.06 — Допуск экспертов Ассоциации</h3>
          <p className="text-xs text-slate-400">
            Изменение статуса допуска: на рассмотрении, допущен, приостановлен, отозван.
          </p>
        </header>
        <QueryState query={profilesQuery} />
        {profilesQuery.data && (
          <ul className="space-y-2">
            {profilesQuery.data.length === 0 && <li>Профили экспертов не найдены.</li>}
            {profilesQuery.data.map((profile) => (
              <AdmissionRow key={profile.userId} token={token} profile={profile} />
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
