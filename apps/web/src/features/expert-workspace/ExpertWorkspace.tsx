import {
  AI_SUITABILITY_VERDICT_LABELS,
  ALL_EXPERT_SHARED_MATERIAL_KEYS,
  DESIRED_TIMELINE_LABELS,
  type DesiredTimeline,
  type DiagnosticAnswerFormat,
  EXPERT_ADMISSION_STATUS_LABELS,
  EXPERT_AVAILABILITY_LABELS,
  EXPERT_CASCADE_TARGET_LABELS,
  EXPERT_CHANGE_CRITICALITY_LABELS,
  EXPERT_COMPETENCY_DICTIONARY_OPTIONS,
  EXPERT_CONCLUSION_FRESHNESS_LABELS,
  EXPERT_CUSTOMER_DECISION_LABELS,
  EXPERT_INDUSTRY_DICTIONARY_OPTIONS,
  EXPERT_INSPECTION_SUBJECT_LABELS,
  EXPERT_OVERALL_RESULT_LABELS,
  EXPERT_REQUEST_STATUS_LABELS,
  EXPERT_SECTION_REVIEW_TARGET_LABELS,
  EXPERT_SECTION_REVIEW_VERDICT_LABELS,
  EXPERT_SHARED_MATERIAL_LABELS,
  EXPERT_TECHNOLOGY_DICTIONARY_OPTIONS,
  type ExpertAllowedProjectMaterials,
  type ExpertAvailability,
  type ExpertCascadeTarget,
  type ExpertChangeCriticality,
  type ExpertConclusion,
  type ExpertMaterialRef,
  type ExpertOverallResult,
  type ExpertProfile,
  type ExpertProposedChange,
  type ExpertRequest,
  type ExpertRequestQueueItem,
  type ExpertRequestStatus,
  type ExpertSectionReview,
  type ExpertSectionReviewTarget,
  type ExpertSectionReviewVerdict,
  type ExpertSharedMaterialKey,
  type ExpertUser,
  type ExpertWorkCardResponse,
  SOLUTION_APPROACH_LABELS,
  type SolutionApproach,
} from '@app/shared';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { EMPTY_QUEUE_FILTERS, QueueFilterFields, type QueueFilterState } from './queue-filters';
import {
  ActionState,
  Area,
  BADGE,
  BUTTON,
  DATE,
  Field,
  lines,
  PANEL,
  QueryState,
  Select,
  SUBPANEL,
} from './ui';
import {
  useCreateExpertQuestions,
  useExpertMessagesFeed,
  useExpertQueue,
  useExpertRequest,
  useExpertWorkCard,
  useMyExpertProfile,
  usePublishExpertConclusion,
  useReturnExpertRequestToQueue,
  useSaveExpertWorkDraft,
  useSendExpertWorkspaceMessage,
  useUpdateMyExpertProfile,
  useWithdrawExpertConclusion,
} from './use-expert-workspace';

const SECTIONS = ['Экспертные заявки', 'Сообщения', 'Профиль'] as const;
type Section = (typeof SECTIONS)[number];

const ANSWER_FORMAT_LABELS: Record<DiagnosticAnswerFormat, string> = {
  free_text: 'Свободный текст',
  single_choice: 'Один вариант',
  multi_choice: 'Несколько вариантов',
  number_or_range: 'Число или диапазон',
  yes_no_unknown: 'Да / Нет / Не знаю',
  file_upload: 'Загрузка файла',
};

const RETURN_REASON_LABELS = {
  expert_declined: 'Отказ эксперта (нет профильной загрузки)',
  conflict_of_interest: 'Конфликт интересов',
  reassignment_needed: 'Требуется переназначение по другой причине',
} as const;

const SNAPSHOT_STATUS_LABELS = {
  questioning: 'опрос',
  awaiting_confirmation: 'подтверждение результатов',
  completed: 'завершена',
} as const;

function snapshotLabel(snapshot: ExpertRequest['currentProjectSnapshotVersion']) {
  return `диагностика: ${SNAPSHOT_STATUS_LABELS[snapshot.sessionStatus]}, ревизия предложения ${snapshot.proposalRevision}, ТЗ v${snapshot.tzVersion ?? '—'}`;
}

const newId = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function statusBadge(status: ExpertRequestStatus) {
  return <span className={BADGE}>{EXPERT_REQUEST_STATUS_LABELS[status]}</span>;
}

function QueueItemButton({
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
      <span className="block text-slate-400">
        {item.customerCompanyName} · {item.industry}
      </span>
      <span className="mt-1 flex flex-wrap gap-2">
        {statusBadge(item.status)}
        {item.inspectionSubjects.map((subject) => (
          <span key={subject} className={BADGE}>
            {EXPERT_INSPECTION_SUBJECT_LABELS[subject]}
          </span>
        ))}
      </span>
      <span className="mt-1 block text-xs text-slate-400">Предмет: {item.reason}</span>
      <span className="mt-1 block text-xs text-slate-400">
        Поступила: {DATE(item.submittedAt)} · Срок: {DATE(item.dueDate)}
      </span>
      <span className="mt-1 block text-xs text-slate-400">
        Ответственный эксперт: {item.assignedExpertName ?? 'не назначен'}
      </span>
    </button>
  );
}

function AllowedMaterials({ materials }: { materials: ExpertAllowedProjectMaterials }) {
  const permitted = new Set(materials.permittedKeys);
  const details: Record<ExpertSharedMaterialKey, ReactNode> = {
    business_profile: materials.businessProfile ? (
      <div className="space-y-1">
        <p>
          {materials.businessProfile.profile.companyName} ·{' '}
          {materials.businessProfile.profile.industry.value}
        </p>
        <p>{materials.businessProfile.profile.businessDescription.value}</p>
        <p>
          Используемые системы:{' '}
          {materials.businessProfile.systems.map((system) => system.name).join(', ') ||
            'не указаны'}
        </p>
      </div>
    ) : (
      <p>Профиль бизнеса не передан.</p>
    ),
    diagnostic_answers: materials.diagnosticAnswers ? (
      <div className="space-y-1">
        <p>Исходный запрос: {materials.diagnosticAnswers.rawQuery}</p>
        <ul className="list-disc pl-5">
          {materials.diagnosticAnswers.turns.map((turn) => (
            <li key={turn.id}>
              {turn.question.title}: {turn.answerDisplay}
            </li>
          ))}
        </ul>
      </div>
    ) : (
      <p>Ответы диагностики не переданы.</p>
    ),
    facts_and_hypotheses: materials.factsAndHypotheses ? (
      <div className="space-y-1">
        <ul className="list-disc pl-5">
          {materials.factsAndHypotheses.facts.map((fact) => (
            <li key={fact.key}>
              {fact.label}: {fact.value}
            </li>
          ))}
        </ul>
        <ul className="list-disc pl-5">
          {materials.factsAndHypotheses.hypotheses.map((hypothesis) => (
            <li key={hypothesis.id}>{hypothesis.title}</li>
          ))}
        </ul>
        {materials.factsAndHypotheses.problemProposal && (
          <p>
            Предложение проблемы: {materials.factsAndHypotheses.problemProposal.problemStatement}
          </p>
        )}
      </div>
    ) : (
      <p>Факты и гипотезы не переданы.</p>
    ),
    solution_and_economics: materials.solutionAndEconomics ? (
      <div className="space-y-1">
        <p>
          Решение:{' '}
          {materials.solutionAndEconomics.proposedSolution
            ? SOLUTION_APPROACH_LABELS[materials.solutionAndEconomics.proposedSolution]
            : 'не выбрано'}
        </p>
        <p>
          Бюджет: {materials.solutionAndEconomics.estimatedBudgetFormatted ?? 'не определён'} ·
          Срок:{' '}
          {materials.solutionAndEconomics.desiredTimeline
            ? DESIRED_TIMELINE_LABELS[materials.solutionAndEconomics.desiredTimeline]
            : 'не определён'}
        </p>
        {materials.solutionAndEconomics.aiAssessment && (
          <p>
            Оценка целесообразности ИИ:{' '}
            {
              AI_SUITABILITY_VERDICT_LABELS[
                materials.solutionAndEconomics.aiAssessment.aiSuitabilityVerdict
              ]
            }
          </p>
        )}
      </div>
    ) : (
      <p>Решение и экономика не переданы.</p>
    ),
    technical_spec: materials.technicalSpec ? (
      <div className="space-y-1">
        <p>
          ТЗ «{materials.technicalSpec.title}» · версия {materials.technicalSpec.version}
        </p>
        <p>{materials.technicalSpec.executiveSummary}</p>
        <p>Разделов ТЗ: {materials.technicalSpec.sections.length}</p>
      </div>
    ) : (
      <p>ТЗ не передано.</p>
    ),
    project_documents: materials.projectDocuments ? (
      <ul className="list-disc pl-5">
        {materials.projectDocuments.map((document) => (
          <li key={document.id}>
            {document.originalName} · {Math.max(1, Math.round(document.sizeBytes / 1024))} КБ
          </li>
        ))}
      </ul>
    ) : (
      <p>Документы проекта не переданы.</p>
    ),
  };

  return (
    <section aria-label="Разрешённые материалы проекта" className={SUBPANEL}>
      <h5 className="font-medium">Материалы проекта, разрешённые заказчиком</h5>
      <div>
        <h6 className="font-medium">ИИ-резюме материалов</h6>
        <p className="whitespace-pre-wrap text-slate-300">
          {materials.aiMaterialsSummary || 'ИИ-резюме материалов пока не сформировано.'}
        </p>
      </div>
      <ul className="space-y-2">
        {ALL_EXPERT_SHARED_MATERIAL_KEYS.map((key) => (
          <li key={key}>
            <strong>{EXPERT_SHARED_MATERIAL_LABELS[key]}:</strong>{' '}
            {permitted.has(key) ? details[key] : 'Не передан заказчиком.'}
          </li>
        ))}
      </ul>
      <div>
        <h6 className="font-medium">Разделы, не переданные заказчиком</h6>
        {materials.redactedKeys.length === 0 ? (
          <p>Все разделы переданы.</p>
        ) : (
          <ul className="list-disc pl-5 text-slate-400">
            {materials.redactedKeys.map((key) => (
              <li key={key}>{EXPERT_SHARED_MATERIAL_LABELS[key]}</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function SectionReviewEditor({
  reviews,
  onChange,
}: {
  reviews: ExpertSectionReview[];
  onChange: (reviews: ExpertSectionReview[]) => void;
}) {
  const [section, setSection] = useState<ExpertSectionReviewTarget>('problem_and_causes');
  const [verdict, setVerdict] = useState<ExpertSectionReviewVerdict>('correct');
  const [rationale, setRationale] = useState('');
  const [proposedChangeSummary, setProposedChangeSummary] = useState('');
  const [missingInformation, setMissingInformation] = useState('');
  const [risksAndConstraints, setRisksAndConstraints] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const resetFields = () => {
    setRationale('');
    setProposedChangeSummary('');
    setMissingInformation('');
    setRisksAndConstraints('');
    setEditingIndex(null);
  };

  const startEdit = (index: number) => {
    const review = reviews[index];
    if (!review) return;
    setSection(review.section);
    setVerdict(review.verdict);
    setRationale(review.rationale);
    setProposedChangeSummary(review.proposedChangeSummary ?? '');
    setMissingInformation(review.missingInformation ?? '');
    setRisksAndConstraints(review.risksAndConstraints ?? '');
    setEditingIndex(index);
  };

  const save = () => {
    if (rationale.trim().length < 3) return;
    const next: ExpertSectionReview = {
      section,
      verdict,
      rationale: rationale.trim(),
      ...(proposedChangeSummary.trim()
        ? { proposedChangeSummary: proposedChangeSummary.trim() }
        : {}),
      ...(missingInformation.trim() ? { missingInformation: missingInformation.trim() } : {}),
      ...(risksAndConstraints.trim() ? { risksAndConstraints: risksAndConstraints.trim() } : {}),
    };
    onChange(
      editingIndex === null
        ? [...reviews, next]
        : reviews.map((review, index) => (index === editingIndex ? next : review)),
    );
    resetFields();
  };

  return (
    <section aria-label="Проверка разделов материалов" className={SUBPANEL}>
      <h5 className="font-medium">Рабочая область проверки разделов</h5>
      {reviews.length === 0 && <p>Проверок пока нет.</p>}
      <ul className="space-y-2">
        {reviews.map((review, index) => (
          <li
            key={`${review.section}-${review.verdict}-${review.rationale}`}
            className="rounded border border-slate-700 p-2"
          >
            <p>
              <strong>{EXPERT_SECTION_REVIEW_TARGET_LABELS[review.section]}</strong> ·{' '}
              {EXPERT_SECTION_REVIEW_VERDICT_LABELS[review.verdict]}
            </p>
            <p>{review.rationale}</p>
            {review.proposedChangeSummary && <p>Изменение: {review.proposedChangeSummary}</p>}
            {review.missingInformation && <p>Не хватает: {review.missingInformation}</p>}
            {review.risksAndConstraints && <p>Риски: {review.risksAndConstraints}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON} onClick={() => startEdit(index)}>
                Редактировать проверку
              </button>
              <button
                type="button"
                className={BUTTON}
                onClick={() => onChange(reviews.filter((_, itemIndex) => itemIndex !== index))}
              >
                Удалить проверку
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 md:grid-cols-2">
        <Select
          label="Проверяемый раздел"
          value={section}
          onChange={(value) => setSection(value as ExpertSectionReviewTarget)}
          options={EXPERT_SECTION_REVIEW_TARGET_LABELS}
        />
        <Select
          label="Результат проверки"
          value={verdict}
          onChange={(value) => setVerdict(value as ExpertSectionReviewVerdict)}
          options={EXPERT_SECTION_REVIEW_VERDICT_LABELS}
        />
      </div>
      <Area
        label="Обоснование проверки"
        value={rationale}
        onChange={setRationale}
        required
        minLength={3}
        maxLength={2000}
      />
      <Area
        label="Предлагаемое изменение"
        value={proposedChangeSummary}
        onChange={setProposedChangeSummary}
        maxLength={2000}
      />
      <Area
        label="Недостающая информация"
        value={missingInformation}
        onChange={setMissingInformation}
        maxLength={2000}
      />
      <Area
        label="Риски и ограничения"
        value={risksAndConstraints}
        onChange={setRisksAndConstraints}
        maxLength={2000}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON}
          disabled={rationale.trim().length < 3}
          onClick={save}
        >
          {editingIndex === null ? 'Добавить проверку раздела' : 'Сохранить проверку раздела'}
        </button>
        {editingIndex !== null && (
          <button type="button" className={BUTTON} onClick={resetFields}>
            Отменить редактирование
          </button>
        )}
      </div>
    </section>
  );
}

function QuestionsBlock({ token, request }: { token: string; request: ExpertRequest }) {
  const create = useCreateExpertQuestions(token, request.id);
  const [targetSection, setTargetSection] = useState<ExpertSectionReviewTarget>('technical_spec');
  const [questionText, setQuestionText] = useState('');
  const [answerFormat, setAnswerFormat] = useState<DiagnosticAnswerFormat>('free_text');
  const [optionsText, setOptionsText] = useState('');
  const choice = answerFormat === 'single_choice' || answerFormat === 'multi_choice';

  const submit = () => {
    const options = lines(optionsText).map((label, index) => ({
      id: `option-${index + 1}`,
      label,
    }));
    create.mutate({
      questions: [
        {
          targetSection,
          questionText: questionText.trim(),
          answerFormat,
          options: choice ? options : [],
        },
      ],
    });
  };

  return (
    <section aria-label="Запрос дополнительных сведений" className={SUBPANEL}>
      <h5 className="font-medium">Запрос дополнительных сведений у заказчика</h5>
      <div className="grid gap-3 md:grid-cols-2">
        <Select
          label="Раздел вопроса"
          value={targetSection}
          onChange={(value) => setTargetSection(value as ExpertSectionReviewTarget)}
          options={EXPERT_SECTION_REVIEW_TARGET_LABELS}
        />
        <Select
          label="Формат ответа"
          value={answerFormat}
          onChange={(value) => setAnswerFormat(value as DiagnosticAnswerFormat)}
          options={ANSWER_FORMAT_LABELS}
        />
      </div>
      <Area
        label="Текст вопроса"
        value={questionText}
        onChange={setQuestionText}
        required
        minLength={3}
        maxLength={2000}
      />
      {choice && (
        <Area
          label="Варианты ответа (по одному на строку)"
          value={optionsText}
          onChange={setOptionsText}
          rows={4}
        />
      )}
      <button
        type="button"
        className={BUTTON}
        disabled={
          questionText.trim().length < 3 || create.isPending || !request.conflictOfInterestConfirmed
        }
        onClick={submit}
      >
        Отправить вопрос заказчику
      </button>
      {!request.conflictOfInterestConfirmed && (
        <p className="text-xs text-amber-300">
          Сначала подтвердите отсутствие конфликта интересов и сохраните черновик.
        </p>
      )}
      <ActionState action={create} success="Вопрос отправлен заказчику" />

      <div>
        <h6 className="font-medium">Заданные вопросы и ответы заказчика</h6>
        {request.questions.length === 0 && <p>Вопросов пока нет.</p>}
        <ul className="space-y-2">
          {request.questions.map((question) => (
            <li key={question.id} className="rounded border border-slate-700 p-2">
              <p className="text-slate-400">
                {EXPERT_SECTION_REVIEW_TARGET_LABELS[question.targetSection]} ·{' '}
                {ANSWER_FORMAT_LABELS[question.answerFormat]}
              </p>
              <p className="font-medium">{question.questionText}</p>
              <p>
                Статус: {question.status === 'open' ? 'ожидает ответа' : question.status}
                {question.isUnknownAnswer && ' · Заказчик не знает ответа'}
              </p>
              {question.answerDisplay && <p>Ответ: {question.answerDisplay}</p>}
              {question.answerText && <p>Ответ: {question.answerText}</p>}
              {question.options.length > 0 && (
                <p className="text-slate-400">
                  Варианты: {question.options.map((option) => option.label).join(', ')}
                </p>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ProposedChangesEditor({
  changes,
  onChange,
}: {
  changes: ExpertProposedChange[];
  onChange: (changes: ExpertProposedChange[]) => void;
}) {
  const [targetSection, setTargetSection] = useState<ExpertCascadeTarget>('technical_requirements');
  const [originalValue, setOriginalValue] = useState('');
  const [newValue, setNewValue] = useState('');
  const [rationale, setRationale] = useState('');
  const [criticality, setCriticality] = useState<ExpertChangeCriticality>('major');
  const [recommendedApproach, setRecommendedApproach] = useState('');
  const [definedBudgetRub, setDefinedBudgetRub] = useState('');
  const [desiredTimeline, setDesiredTimeline] = useState('');
  const [addedConstraint, setAddedConstraint] = useState('');

  const add = () => {
    if (!originalValue.trim() || !newValue.trim() || rationale.trim().length < 3) return;
    const budget = Number(definedBudgetRub);
    const structuredPatch = {
      ...(recommendedApproach
        ? { recommendedApproach: recommendedApproach as SolutionApproach }
        : {}),
      ...(definedBudgetRub.trim() && Number.isFinite(budget) ? { definedBudgetRub: budget } : {}),
      ...(desiredTimeline ? { desiredTimeline: desiredTimeline as DesiredTimeline } : {}),
      ...(addedConstraint.trim() ? { addedConstraint: addedConstraint.trim() } : {}),
    };
    onChange([
      ...changes,
      {
        id: newId('change'),
        targetSection,
        originalValue: originalValue.trim(),
        newValue: newValue.trim(),
        rationale: rationale.trim(),
        criticality,
        ...(Object.keys(structuredPatch).length > 0 ? { structuredPatch } : {}),
      },
    ]);
    setOriginalValue('');
    setNewValue('');
    setRationale('');
    setRecommendedApproach('');
    setDefinedBudgetRub('');
    setDesiredTimeline('');
    setAddedConstraint('');
  };

  return (
    <section aria-label="Предлагаемые изменения" className={SUBPANEL}>
      <h5 className="font-medium">Предлагаемые изменения (конструктор карточек)</h5>
      {changes.length === 0 && <p>Изменения ещё не добавлены.</p>}
      <ul className="space-y-2">
        {changes.map((change, index) => (
          <li key={change.id} className="rounded border border-slate-700 p-2">
            <p>
              <strong>{EXPERT_CASCADE_TARGET_LABELS[change.targetSection]}</strong> ·{' '}
              {EXPERT_CHANGE_CRITICALITY_LABELS[change.criticality]}
            </p>
            <p>
              Было: {change.originalValue} → Стало: {change.newValue}
            </p>
            <p>Обоснование: {change.rationale}</p>
            <button
              type="button"
              className={BUTTON}
              onClick={() => onChange(changes.filter((_, itemIndex) => itemIndex !== index))}
            >
              Удалить изменение
            </button>
          </li>
        ))}
      </ul>
      <Select
        label="Изменяемый раздел"
        value={targetSection}
        onChange={(value) => setTargetSection(value as ExpertCascadeTarget)}
        options={EXPERT_CASCADE_TARGET_LABELS}
      />
      <Area label="Исходное значение" value={originalValue} onChange={setOriginalValue} required />
      <Area label="Новое значение" value={newValue} onChange={setNewValue} required />
      <Area label="Обоснование изменения" value={rationale} onChange={setRationale} required />
      <div className="grid gap-3 md:grid-cols-2">
        <Select
          label="Критичность"
          value={criticality}
          onChange={(value) => setCriticality(value as ExpertChangeCriticality)}
          options={EXPERT_CHANGE_CRITICALITY_LABELS}
        />
        <Select
          label="Рекомендуемый подход (опционально)"
          value={recommendedApproach}
          onChange={setRecommendedApproach}
          options={{ '': 'Не указывать', ...SOLUTION_APPROACH_LABELS }}
        />
        <Field
          label="Бюджет, ₽ (опционально)"
          value={definedBudgetRub}
          onChange={setDefinedBudgetRub}
          inputMode="numeric"
        />
        <Select
          label="Срок (опционально)"
          value={desiredTimeline}
          onChange={setDesiredTimeline}
          options={{ '': 'Не указывать', ...DESIRED_TIMELINE_LABELS }}
        />
      </div>
      <Field
        label="Техническое ограничение (опционально)"
        value={addedConstraint}
        onChange={setAddedConstraint}
      />
      <button
        type="button"
        className={BUTTON}
        disabled={!originalValue.trim() || !newValue.trim() || rationale.trim().length < 3}
        onClick={add}
      >
        Добавить предлагаемое изменение
      </button>
    </section>
  );
}

function AdditionalMaterialsEditor({
  materials,
  onChange,
}: {
  materials: ExpertMaterialRef[];
  onChange: (materials: ExpertMaterialRef[]) => void;
}) {
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');

  const add = () => {
    if (!label.trim()) return;
    onChange([
      ...materials,
      {
        id: newId('material'),
        label: label.trim(),
        url: url.trim() || null,
      },
    ]);
    setLabel('');
    setUrl('');
  };

  return (
    <section aria-label="Дополнительные материалы заключения" className={SUBPANEL}>
      <h5 className="font-medium">Дополнительные материалы заключения</h5>
      {materials.length === 0 && <p>Материалы не добавлены.</p>}
      <ul className="space-y-1">
        {materials.map((material, index) => (
          <li key={material.id}>
            {material.label}
            {material.url ? ` · ${material.url}` : ''}{' '}
            <button
              type="button"
              className={BUTTON}
              onClick={() => onChange(materials.filter((_, itemIndex) => itemIndex !== index))}
            >
              Удалить материал
            </button>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Название материала" value={label} onChange={setLabel} />
        <Field label="Ссылка" value={url} onChange={setUrl} />
      </div>
      <button type="button" className={BUTTON} disabled={!label.trim()} onClick={add}>
        Добавить материал
      </button>
    </section>
  );
}

function ConclusionSummary({ conclusion }: { conclusion: ExpertConclusion }) {
  return (
    <section aria-label="Текущее заключение эксперта" className={SUBPANEL}>
      <h5 className="font-medium">
        Заключение v{conclusion.version} · {EXPERT_OVERALL_RESULT_LABELS[conclusion.overallResult]}
      </h5>
      <p className="text-slate-400">
        Статус публикации: {conclusion.publicationStatus} · Решение заказчика:{' '}
        {EXPERT_CUSTOMER_DECISION_LABELS[conclusion.customerDecision]}
      </p>
      <p className="whitespace-pre-wrap">{conclusion.shortSummary}</p>
      <p className="text-slate-400">
        Проверенные разделы:{' '}
        {conclusion.reviewedSections
          .map((review) => EXPERT_SECTION_REVIEW_TARGET_LABELS[review.section])
          .join(', ')}
      </p>
      {conclusion.identifiedProblems.length > 0 && (
        <div>
          <h6 className="font-medium">Обнаруженные проблемы</h6>
          <ul className="list-disc pl-5">
            {conclusion.identifiedProblems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
      {conclusion.proposedChanges.length > 0 && (
        <div>
          <h6 className="font-medium">Предлагаемые изменения</h6>
          <ul className="list-disc pl-5">
            {conclusion.proposedChanges.map((change) => (
              <li key={change.id}>
                {EXPERT_CASCADE_TARGET_LABELS[change.targetSection]}: {change.originalValue} →{' '}
                {change.newValue}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p>Дальнейшие действия: {conclusion.nextActions}</p>
      <p className="text-slate-400">
        Опубликовано: {DATE(conclusion.publishedAt)} · Применено:{' '}
        {conclusion.appliedAt ? DATE(conclusion.appliedAt) : 'нет'}
      </p>
    </section>
  );
}

function ConclusionEditor({
  token,
  request,
  sectionReviews,
}: {
  token: string;
  request: ExpertRequest;
  sectionReviews: ExpertSectionReview[];
}) {
  const publish = usePublishExpertConclusion(token, request.id);
  const withdraw = useWithdrawExpertConclusion(token, request.id);
  const [overallResult, setOverallResult] = useState<ExpertOverallResult>('materials_correct');
  const [shortSummary, setShortSummary] = useState('');
  const [reviewedSections, setReviewedSections] = useState<ExpertSectionReview[]>([]);
  const [identifiedProblems, setIdentifiedProblems] = useState('');
  const [proposedChanges, setProposedChanges] = useState<ExpertProposedChange[]>([]);
  const [alternativeSolutions, setAlternativeSolutions] = useState('');
  const [risksAndConstraints, setRisksAndConstraints] = useState('');
  const [missingData, setMissingData] = useState('');
  const [nextActions, setNextActions] = useState(
    'Скорректировать материалы проекта согласно замечаниям эксперта и повторно проверить ТЗ.',
  );
  const [additionalMaterials, setAdditionalMaterials] = useState<ExpertMaterialRef[]>([]);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [manualSection, setManualSection] = useState<ExpertSectionReviewTarget>('technical_spec');
  const [manualVerdict, setManualVerdict] = useState<ExpertSectionReviewVerdict>('correct');
  const [manualRationale, setManualRationale] = useState('');

  const latest = request.latestConclusion;
  const canWithdraw =
    latest !== null && latest.publicationStatus === 'published' && latest.appliedAt === null;
  const canPublish =
    request.conflictOfInterestConfirmed &&
    reviewedSections.length > 0 &&
    shortSummary.trim().length >= 10 &&
    nextActions.trim().length >= 5 &&
    !publish.isPending;

  return (
    <section aria-label="Формирование экспертного заключения" className={SUBPANEL}>
      <h5 className="font-medium">Экспертное заключение (07.05)</h5>
      <dl className="grid gap-2 text-xs text-slate-400 sm:grid-cols-2">
        <div>
          <dt>Версия проверяемых материалов</dt>
          <dd>{snapshotLabel(request.submittedSnapshotVersion)}</dd>
        </div>
        <div>
          <dt>Текущая версия проекта</dt>
          <dd>{snapshotLabel(request.currentProjectSnapshotVersion)}</dd>
        </div>
        <div>
          <dt>Текущая версия заключения</dt>
          <dd>{latest ? `v${latest.version}` : 'не сформировано'}</dd>
        </div>
      </dl>

      {request.conclusionFreshness === 'outdated_project_changed' && (
        <p
          role="alert"
          className="rounded border border-amber-700 bg-amber-950/40 p-2 text-amber-200"
        >
          {EXPERT_CONCLUSION_FRESHNESS_LABELS.outdated_project_changed}
        </p>
      )}

      {latest && <ConclusionSummary conclusion={latest} />}

      <Select
        label="Общий результат проверки"
        value={overallResult}
        onChange={(value) => setOverallResult(value as ExpertOverallResult)}
        options={EXPERT_OVERALL_RESULT_LABELS}
      />
      <Area
        label="Краткое резюме"
        value={shortSummary}
        onChange={setShortSummary}
        required
        minLength={10}
        maxLength={4000}
      />

      <section aria-label="Проверенные разделы заключения" className={SUBPANEL}>
        <h6 className="font-medium">Проверенные разделы</h6>
        <p className="text-xs text-slate-400">
          Берутся из рабочей области проверки разделов. Добавьте проверку в блоке выше, чтобы
          включить раздел в заключение.
        </p>
        {reviewedSections.length === 0 ? (
          <p>Проверенные разделы не выбраны.</p>
        ) : (
          <ul className="list-disc pl-5">
            {reviewedSections.map((review) => (
              <li key={`${review.section}-${review.verdict}-${review.rationale}`}>
                {EXPERT_SECTION_REVIEW_TARGET_LABELS[review.section]} ·{' '}
                {EXPERT_SECTION_REVIEW_VERDICT_LABELS[review.verdict]}
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className={BUTTON}
          disabled={sectionReviews.length === 0}
          onClick={() => setReviewedSections(sectionReviews)}
        >
          Использовать проверенные разделы из рабочей области
        </button>
        <details className="rounded border border-slate-700 p-2">
          <summary className="cursor-pointer text-xs text-slate-300">
            Заполнить проверенный раздел вручную
          </summary>
          <div className="mt-2 space-y-2">
            <div className="grid gap-3 md:grid-cols-2">
              <Select
                label="Раздел заключения"
                value={manualSection}
                onChange={(value) => setManualSection(value as ExpertSectionReviewTarget)}
                options={EXPERT_SECTION_REVIEW_TARGET_LABELS}
              />
              <Select
                label="Результат раздела"
                value={manualVerdict}
                onChange={(value) => setManualVerdict(value as ExpertSectionReviewVerdict)}
                options={EXPERT_SECTION_REVIEW_VERDICT_LABELS}
              />
            </div>
            <Area
              label="Обоснование раздела заключения"
              value={manualRationale}
              onChange={setManualRationale}
              required
              minLength={3}
              maxLength={2000}
            />
            <button
              type="button"
              className={BUTTON}
              disabled={manualRationale.trim().length < 3}
              onClick={() => {
                setReviewedSections([
                  ...reviewedSections,
                  {
                    section: manualSection,
                    verdict: manualVerdict,
                    rationale: manualRationale.trim(),
                  },
                ]);
                setManualRationale('');
              }}
            >
              Добавить раздел в заключение
            </button>
          </div>
        </details>
      </section>

      <Area
        label="Обнаруженные проблемы (по одной на строку)"
        value={identifiedProblems}
        onChange={setIdentifiedProblems}
        rows={4}
      />
      <ProposedChangesEditor changes={proposedChanges} onChange={setProposedChanges} />
      <Area
        label="Альтернативные решения (по одному на строку)"
        value={alternativeSolutions}
        onChange={setAlternativeSolutions}
      />
      <Area
        label="Риски и ограничения (по одному на строку)"
        value={risksAndConstraints}
        onChange={setRisksAndConstraints}
      />
      <Area
        label="Недостающие данные (по одному на строку)"
        value={missingData}
        onChange={setMissingData}
      />
      <Area label="Дальнейшие действия" value={nextActions} onChange={setNextActions} required />
      <AdditionalMaterialsEditor
        materials={additionalMaterials}
        onChange={setAdditionalMaterials}
      />

      <button
        type="button"
        className={BUTTON}
        disabled={!canPublish}
        onClick={() =>
          publish.mutate({
            overallResult,
            shortSummary: shortSummary.trim(),
            reviewedSections,
            identifiedProblems: lines(identifiedProblems),
            proposedChanges,
            alternativeSolutions: lines(alternativeSolutions),
            risksAndConstraints: lines(risksAndConstraints),
            missingData: lines(missingData),
            nextActions: nextActions.trim(),
            additionalMaterials,
          })
        }
      >
        Сформировать / Опубликовать заключение
      </button>
      <ActionState action={publish} success="Заключение опубликовано" />
      {!request.conflictOfInterestConfirmed && (
        <p className="text-xs text-amber-300">
          Публикация доступна после подтверждения отсутствия конфликта интересов.
        </p>
      )}

      {canWithdraw && latest && (
        <div className={SUBPANEL}>
          <h6 className="font-medium">Отзыв неприменённого заключения</h6>
          <Area
            label="Причина отзыва"
            value={withdrawReason}
            onChange={setWithdrawReason}
            required
          />
          <button
            type="button"
            className={BUTTON}
            disabled={withdrawReason.trim().length < 3 || withdraw.isPending}
            onClick={() =>
              withdraw.mutate({ conclusionId: latest.id, reason: withdrawReason.trim() })
            }
          >
            Отозвать заключение
          </button>
          <ActionState action={withdraw} success="Заключение отозвано" />
        </div>
      )}
    </section>
  );
}

function WorkCardBody({ token, data }: { token: string; data: ExpertWorkCardResponse }) {
  const { request } = data;
  const saveDraft = useSaveExpertWorkDraft(token, request.id);
  const returnToQueue = useReturnExpertRequestToQueue(token, request.id);
  const [conflictConfirmed, setConflictConfirmed] = useState(request.conflictOfInterestConfirmed);
  const [reviews, setReviews] = useState<ExpertSectionReview[]>(data.sectionReviewsDraft);
  const [returnReason, setReturnReason] =
    useState<keyof typeof RETURN_REASON_LABELS>('expert_declined');
  const [returnComment, setReturnComment] = useState('');

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h3 className="text-lg font-medium">{request.projectTitle}</h3>
        <p className="text-slate-400">
          {request.requestNumber} · {request.customerCompanyName} · {request.industry}
        </p>
        <div className="flex flex-wrap gap-2">
          {statusBadge(request.status)}
          <span className={BADGE}>Предмет: {request.reason}</span>
          <span className={BADGE}>Срок: {DATE(request.dueDate)}</span>
        </div>
      </header>

      <AllowedMaterials materials={data.allowedMaterials} />

      <section aria-label="Конфликт интересов" className={SUBPANEL}>
        <h5 className="font-medium">Конфликт интересов</h5>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={conflictConfirmed}
            onChange={(event) => setConflictConfirmed(event.target.checked)}
          />
          Подтверждаю отсутствие конфликта интересов
        </label>
        {request.conflictOfInterestConfirmed && (
          <p className="text-xs text-emerald-300">Конфликт интересов уже подтверждён.</p>
        )}
      </section>

      <SectionReviewEditor reviews={reviews} onChange={setReviews} />
      <button
        type="button"
        className={BUTTON}
        disabled={saveDraft.isPending}
        onClick={() =>
          saveDraft.mutate({
            conflictOfInterestConfirmed: conflictConfirmed,
            sectionReviewsDraft: reviews,
          })
        }
      >
        Сохранить черновик
      </button>
      <ActionState action={saveDraft} success="Черновик проверки сохранён" />

      <QuestionsBlock token={token} request={request} />

      <section aria-label="Возврат заявки на переназначение" className={SUBPANEL}>
        <h5 className="font-medium">Вернуть заявку на переназначение</h5>
        <Select
          label="Причина возврата"
          value={returnReason}
          onChange={(value) => setReturnReason(value as keyof typeof RETURN_REASON_LABELS)}
          options={RETURN_REASON_LABELS}
        />
        <Area
          label="Комментарий для Ассоциации"
          value={returnComment}
          onChange={setReturnComment}
          required
          minLength={3}
          maxLength={1000}
        />
        <button
          type="button"
          className={BUTTON}
          disabled={returnComment.trim().length < 3 || returnToQueue.isPending}
          onClick={() =>
            returnToQueue.mutate({
              reasonType: returnReason,
              comment: returnComment.trim(),
            })
          }
        >
          Вернуть заявку на переназначение
        </button>
        <ActionState action={returnToQueue} success="Заявка возвращена в очередь Ассоциации" />
      </section>

      <ConclusionEditor token={token} request={request} sectionReviews={reviews} />
    </div>
  );
}

function ExpertWorkCard({ token, requestId }: { token: string; requestId: string }) {
  const workCard = useExpertWorkCard(token, requestId);
  return (
    <>
      <QueryState query={workCard} />
      {workCard.data && <WorkCardBody key={requestId} token={token} data={workCard.data} />}
    </>
  );
}

function ExpertRequestsSection({ token }: { token: string }) {
  const [filters, setFilters] = useState<QueueFilterState>(EMPTY_QUEUE_FILTERS);
  const queue = useExpertQueue(token, {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.subject ? { subject: filters.subject } : {}),
    ...(filters.dueFilter ? { dueFilter: filters.dueFilter } : {}),
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const items = queue.data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId) ?? items[0] ?? null;

  return (
    <section aria-label="Экспертные заявки" className="space-y-4">
      <header>
        <h2 className="text-lg font-medium">07.03 — Очередь экспертных заявок</h2>
        <p className="text-xs text-slate-400">
          Назначенные вам заявки Ассоциации. Фильтруйте по статусу, предмету проверки и сроку.
        </p>
      </header>
      <QueueFilterFields filters={filters} onChange={setFilters} />
      <QueryState query={queue} />
      {queue.data && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <section aria-label="Очередь экспертных заявок" className="space-y-2">
            <h3 className="font-medium">Мои заявки ({items.length})</h3>
            {items.length === 0 && <p>Назначенных заявок с выбранными фильтрами нет.</p>}
            {items.map((item) => (
              <QueueItemButton
                key={item.id}
                item={item}
                active={selected?.id === item.id}
                onSelect={() => setSelectedId(item.id)}
              />
            ))}
          </section>
          <section aria-label="Рабочая карточка эксперта" className="space-y-3">
            <h3 className="font-medium">07.04 — Рабочая карточка эксперта</h3>
            {selected ? (
              <ExpertWorkCard token={token} requestId={selected.id} />
            ) : (
              <p>Выберите заявку из очереди.</p>
            )}
          </section>
        </div>
      )}
    </section>
  );
}

function ExpertMessagesSection({ token }: { token: string }) {
  const feed = useExpertMessagesFeed(token);
  const threads = feed.data?.threads ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = threads.find((thread) => thread.requestId === selectedId) ?? threads[0] ?? null;
  const requestQuery = useExpertRequest(token, selected?.requestId ?? '');
  const send = useSendExpertWorkspaceMessage(token, selected?.requestId ?? '');
  const [body, setBody] = useState('');
  const messages = requestQuery.data?.messages ?? [];

  return (
    <section aria-label="Сообщения эксперта" className="space-y-4">
      <header>
        <h2 className="text-lg font-medium">Сообщения</h2>
        <p className="text-xs text-slate-400">Переписка с заказчиками по экспертным заявкам.</p>
      </header>
      <QueryState query={feed} />
      {feed.data && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <section aria-label="Треды сообщений" className="space-y-2">
            {threads.length === 0 && <p>Тредов переписки пока нет.</p>}
            {threads.map((thread) => (
              <button
                key={thread.requestId}
                type="button"
                className={`${PANEL} text-left`}
                aria-pressed={selected?.requestId === thread.requestId}
                onClick={() => {
                  setSelectedId(thread.requestId);
                  setBody('');
                }}
              >
                <span className="block font-medium">{thread.projectTitle}</span>
                <span className="block text-xs text-slate-400">{thread.customerCompanyName}</span>
                <span className="mt-1 flex flex-wrap gap-2">
                  {statusBadge(thread.status)}
                  <span className={BADGE}>Сообщений: {thread.messagesCount}</span>
                  <span className={BADGE}>Вопросов: {thread.openQuestionsCount}</span>
                </span>
                <span className="mt-1 block text-xs text-slate-400">
                  {thread.lastMessage
                    ? `${thread.lastMessage.senderName}: ${thread.lastMessage.body}`
                    : 'Сообщений пока нет.'}
                </span>
              </button>
            ))}
          </section>
          <section aria-label="Переписка по заявке" className={PANEL}>
            {selected ? (
              <>
                <h3 className="font-medium">{selected.projectTitle}</h3>
                <QueryState query={requestQuery} />
                <ul className="space-y-2">
                  {messages.length === 0 && <li>Сообщений пока нет.</li>}
                  {messages.map((message) => (
                    <li key={message.id} className="rounded border border-slate-700 p-2">
                      <p className="text-xs text-slate-400">
                        {message.senderName} ({message.senderRole}) · {DATE(message.createdAt)}
                      </p>
                      <p className="whitespace-pre-wrap">{message.body}</p>
                    </li>
                  ))}
                </ul>
                <Area
                  label="Сообщение заказчику"
                  value={body}
                  onChange={setBody}
                  required
                  minLength={1}
                  maxLength={4000}
                />
                <button
                  type="button"
                  className={BUTTON}
                  disabled={!body.trim() || send.isPending}
                  onClick={() => {
                    send.mutate({ body: body.trim(), attachments: [] });
                    setBody('');
                  }}
                >
                  Отправить сообщение
                </button>
                <ActionState action={send} success="Сообщение отправлено" />
              </>
            ) : (
              <p>Выберите тред переписки.</p>
            )}
          </section>
        </div>
      )}
    </section>
  );
}

function Multiselect({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<string>;
  selected: string[];
  onChange: (selected: string[]) => void;
}) {
  return (
    <label className="block min-w-0">
      {label}
      <select
        multiple
        className={`${'mt-1 block w-full rounded border border-slate-600 bg-slate-950 p-2 text-sm text-slate-100'}`}
        value={selected}
        onChange={(event) =>
          onChange(Array.from(event.target.selectedOptions, (option) => option.value))
        }
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function ProfileEditor({ token, profile }: { token: string; profile: ExpertProfile }) {
  const update = useUpdateMyExpertProfile(token);
  const [headline, setHeadline] = useState(profile.headline);
  const [experienceDescription, setExperienceDescription] = useState(profile.experienceDescription);
  const [competencies, setCompetencies] = useState<string[]>(profile.competencies);
  const [industryExperience, setIndustryExperience] = useState<string[]>(
    profile.industryExperience,
  );
  const [technologyExperience, setTechnologyExperience] = useState<string[]>(
    profile.technologyExperience,
  );
  const [supportingMaterials, setSupportingMaterials] = useState<ExpertMaterialRef[]>(
    profile.supportingMaterials,
  );
  const [availability, setAvailability] = useState<ExpertAvailability>(profile.availability);
  const [materialLabel, setMaterialLabel] = useState('');
  const [materialUrl, setMaterialUrl] = useState('');

  const union = (options: ReadonlyArray<string>, selected: string[]) =>
    Array.from(new Set([...options, ...selected]));

  return (
    <div className="space-y-4">
      <section aria-label="Данные эксперта" className={PANEL}>
        <h3 className="font-medium">07.06 — Профиль эксперта</h3>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">ФИО</dt>
            <dd>{profile.fullName}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Email</dt>
            <dd>{profile.email}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Статус допуска Ассоциации</dt>
            <dd>{EXPERT_ADMISSION_STATUS_LABELS[profile.admissionStatus]}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Активные заявки</dt>
            <dd>{profile.activeRequestsCount}</dd>
          </div>
        </dl>
      </section>

      <section aria-label="Редактирование профиля эксперта" className={PANEL}>
        <Field
          label="Краткая специализация"
          value={headline}
          onChange={setHeadline}
          maxLength={200}
        />
        <Area
          label="Описание профессионального опыта"
          value={experienceDescription}
          onChange={setExperienceDescription}
          required
          minLength={10}
          maxLength={4000}
        />
        <Multiselect
          label="Компетенции"
          options={union(EXPERT_COMPETENCY_DICTIONARY_OPTIONS, competencies)}
          selected={competencies}
          onChange={setCompetencies}
        />
        <Multiselect
          label="Отраслевой опыт"
          options={union(EXPERT_INDUSTRY_DICTIONARY_OPTIONS, industryExperience)}
          selected={industryExperience}
          onChange={setIndustryExperience}
        />
        <Multiselect
          label="Технологический опыт"
          options={union(EXPERT_TECHNOLOGY_DICTIONARY_OPTIONS, technologyExperience)}
          selected={technologyExperience}
          onChange={setTechnologyExperience}
        />

        <section aria-label="Подтверждающие материалы" className={SUBPANEL}>
          <h6 className="font-medium">Подтверждающие материалы</h6>
          {supportingMaterials.length === 0 && <p>Материалы не добавлены.</p>}
          <ul className="space-y-1">
            {supportingMaterials.map((material, index) => (
              <li key={material.id}>
                {material.label}
                {material.url ? ` · ${material.url}` : ''}{' '}
                <button
                  type="button"
                  className={BUTTON}
                  onClick={() =>
                    setSupportingMaterials(
                      supportingMaterials.filter((_, itemIndex) => itemIndex !== index),
                    )
                  }
                >
                  Удалить материал
                </button>
              </li>
            ))}
          </ul>
          <div className="grid gap-3 md:grid-cols-2">
            <Field
              label="Название материала профиля"
              value={materialLabel}
              onChange={setMaterialLabel}
            />
            <Field
              label="Ссылка на материал профиля"
              value={materialUrl}
              onChange={setMaterialUrl}
            />
          </div>
          <button
            type="button"
            className={BUTTON}
            disabled={!materialLabel.trim()}
            onClick={() => {
              setSupportingMaterials([
                ...supportingMaterials,
                {
                  id: newId('profile-material'),
                  label: materialLabel.trim(),
                  url: materialUrl.trim() || null,
                },
              ]);
              setMaterialLabel('');
              setMaterialUrl('');
            }}
          >
            Добавить подтверждающий материал
          </button>
        </section>

        <Select
          label="Доступность"
          value={availability}
          onChange={(value) => setAvailability(value as ExpertAvailability)}
          options={EXPERT_AVAILABILITY_LABELS}
        />

        <button
          type="button"
          className={BUTTON}
          disabled={
            update.isPending ||
            experienceDescription.trim().length < 10 ||
            competencies.length === 0
          }
          onClick={() =>
            update.mutate({
              ...(headline.trim() ? { headline: headline.trim() } : {}),
              experienceDescription: experienceDescription.trim(),
              competencies,
              industryExperience,
              technologyExperience,
              supportingMaterials,
              availability,
            })
          }
        >
          Сохранить профиль
        </button>
        <ActionState action={update} success="Профиль эксперта сохранён" />
      </section>
    </div>
  );
}

function ExpertProfileSection({ token }: { token: string }) {
  const profile = useMyExpertProfile(token);
  return (
    <section aria-label="Профиль эксперта" className="space-y-4">
      <header>
        <h2 className="text-lg font-medium">Профиль</h2>
        <p className="text-xs text-slate-400">
          Данные профиля и справочники компетенций, отраслей и технологий.
        </p>
      </header>
      <QueryState query={profile} />
      {profile.data && (
        <ProfileEditor key={profile.data.userId} token={token} profile={profile.data} />
      )}
    </section>
  );
}

export function ExpertWorkspace({
  user,
  token,
  onLogout,
}: {
  user: ExpertUser;
  token: string;
  onLogout: () => void;
}) {
  const [section, setSection] = useState<Section>('Экспертные заявки');
  return (
    <section
      aria-label="Кабинет эксперта Ассоциации"
      className="mx-auto w-full max-w-6xl space-y-5 break-words p-3 text-sm text-slate-200 sm:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <h1 className="text-xl">{user.fullName}</h1>
          <div className="flex flex-wrap gap-2">
            <span className={BADGE}>Профильный эксперт Ассоциации</span>
            {user.isDemo && <span className={BADGE}>Демо</span>}
          </div>
        </div>
        <button type="button" className={BUTTON} onClick={onLogout}>
          Выйти
        </button>
      </header>

      <nav aria-label="Разделы кабинета эксперта" className="flex flex-wrap gap-2">
        {SECTIONS.map((option) => (
          <button
            key={option}
            type="button"
            className={BUTTON}
            aria-pressed={section === option}
            onClick={() => setSection(option)}
          >
            {option}
          </button>
        ))}
      </nav>

      {section === 'Экспертные заявки' && <ExpertRequestsSection token={token} />}
      {section === 'Сообщения' && <ExpertMessagesSection token={token} />}
      {section === 'Профиль' && <ExpertProfileSection token={token} />}
    </section>
  );
}
