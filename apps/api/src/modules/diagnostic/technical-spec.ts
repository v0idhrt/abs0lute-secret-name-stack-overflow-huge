import {
  type AiSuitabilityAssessment,
  type BusinessProfile,
  DESIRED_TIMELINE_LABELS,
  type DiagnosticBusinessTaskCard,
  SOLUTION_APPROACH_LABELS,
  type TechnicalSpecification,
} from '@app/shared';

type Terms = Pick<
  TechnicalSpecification,
  'desiredTimeline' | 'definedBudgetRub' | 'estimatedBudgetRange'
>;

const REQUIREMENTS: Record<AiSuitabilityAssessment['recommendedApproach'], string> = {
  organizational_change:
    'Назначить ответственного за каждый этап, установить сроки и порядок эскалации просрочек.',
  process_optimization:
    'Исключить дублирующие операции и фиксировать время прохождения каждого этапа.',
  existing_software_config:
    'Настроить обязательные поля, права, статусы и уведомления в используемой системе.',
  off_the_shelf_software:
    'Настроить рабочий процесс в выбранном продукте, проверить импорт данных и доступы по ролям.',
  algorithmic_automation:
    'Проверять входные данные, применять согласованные правила обработки и передавать исключения оператору.',
  system_integration:
    'Сопоставлять поля источника и приёмника, исключать дубли и повторять неудачные передачи с записью ошибки.',
  ai_solution:
    'Обрабатывать входные данные моделью, направлять неуверенные результаты на проверку человеку и сохранять исправления.',
  custom_development:
    'Реализовать ввод и проверку данных, управление статусами и журнал изменений с разграничением доступа.',
  combined_solution:
    'Передавать данные между системами, применять правила для типовых случаев и проверять результаты ИИ на исключениях.',
  no_implementation_needed:
    'Зафиксировать исходные затраты времени и частоту ошибок, определить условия повторной оценки внедрения.',
};

function describeTerms(terms: Terms) {
  const budget =
    terms.definedBudgetRub === null
      ? 'не указан'
      : `${terms.definedBudgetRub.toLocaleString('ru-RU')} ₽`;
  return `Желаемый срок — ${DESIRED_TIMELINE_LABELS[terms.desiredTimeline]}. Ориентировочная стоимость — ${terms.estimatedBudgetRange.formattedLabel}. Бюджет заказчика — ${budget}.`;
}

export function approveTechnicalSpecification(
  spec: TechnicalSpecification,
  terms: Pick<Terms, 'desiredTimeline' | 'definedBudgetRub'>,
): TechnicalSpecification {
  // Preserves spec.version and expert verification metadata (expertVerifiedTzVersion, etc.)
  // when the customer approves the already-verified current TZ version without regenerating it.
  const approved: TechnicalSpecification = {
    ...spec,
    ...terms,
    approvedAt: new Date().toISOString(),
  };
  approved.sections = spec.sections.map((section) =>
    section.id === 'timeline_budget' ? { ...section, content: describeTerms(approved) } : section,
  );
  return approved;
}

export function generateTechnicalSpecification(
  input: Terms & {
    version: number;
    generatedAt: string;
    profile: BusinessProfile;
    description?: string;
    taskCard: DiagnosticBusinessTaskCard;
    assessment: AiSuitabilityAssessment;
    additionalFunctionalRequirements?: string[];
  },
): TechnicalSpecification {
  const {
    profile,
    taskCard: card,
    assessment,
    version,
    generatedAt,
    desiredTimeline,
    definedBudgetRub,
    estimatedBudgetRange,
  } = input;
  const approach = SOLUTION_APPROACH_LABELS[assessment.recommendedApproach];
  const context = [
    profile.companyName,
    profile.website,
    profile.industry.value,
    input.description ?? profile.businessDescription.value,
    profile.activities.value.join(', '),
    profile.employeeRange && `Штат — ${profile.employeeRange} сотрудников`,
  ]
    .filter(Boolean)
    .join('\n');
  const systems = card.identifiedFacts
    .filter((f) => /систем|объём операций/i.test(f.label))
    .map((f) => `${f.label} — ${f.value}`);
  const extraRequirements = (input.additionalFunctionalRequirements ?? [])
    .map((item) => item.trim())
    .filter(Boolean);
  return {
    version,
    generatedAt,
    approvedAt: null,
    title: `Техническое задание для ${profile.companyName}`,
    executiveSummary: `${card.confirmedProblem} Цель — ${card.desiredOutcome}. ${approach}.`,
    recommendedApproach: assessment.recommendedApproach,
    isAiNeeded: assessment.isAiNeeded,
    estimatedBudgetRange,
    desiredTimeline,
    definedBudgetRub,
    // Every newly generated TZ version starts unverified until an expert verifies this exact version.
    expertVerifiedTzVersion: null,
    expertVerifiedConclusionId: null,
    expertVerifiedByName: null,
    expertVerifiedAt: null,
    sections: [
      { id: 'business_context', title: 'Контекст бизнеса', content: context },
      {
        id: 'problem',
        title: 'Проблема и причины',
        content: [card.confirmedProblem, ...card.rootCauses.map((item) => item.cause)].join('\n'),
      },
      { id: 'outcome', title: 'Целевой результат', content: card.desiredOutcome },
      {
        id: 'approach',
        title: 'Рекомендуемый подход и роль ИИ',
        content: `${approach}. ${assessment.isAiNeeded ? 'Требуется ИИ' : 'ИИ не требуется'}. ${assessment.rationale}`,
      },
      {
        id: 'requirements',
        title: 'Функциональные требования',
        content: [
          `Процесс — ${card.affectedProcesses.at(-1)?.replace(/^L2: /, '')}.`,
          REQUIREMENTS[assessment.recommendedApproach],
          assessment.suggestedNextStep,
          ...extraRequirements,
          ...card.symptoms.map(
            (symptom) => `Проверить на пилоте устранение симптома «${symptom}».`,
          ),
        ].join('\n'),
      },
      {
        id: 'integrations',
        title: 'Интеграции и ограничения',
        content: [...systems, ...card.knownConstraints].join('\n'),
      },
      { id: 'timeline_budget', title: 'Сроки и бюджет', content: describeTerms(input) },
    ],
  };
}
