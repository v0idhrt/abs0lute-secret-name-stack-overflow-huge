import {
  type DiagnosticFinalResult,
  type DiagnosticRagRetrieval,
  type RagCaseMatch,
  SOLUTION_APPROACH_LABELS,
  type SolutionApproach,
} from '@app/shared';

export interface RagCase {
  id: string;
  details: Omit<RagCaseMatch, 'id' | 'similarity'>;
  embedding: number[];
}

const thermalProcess = /температур|обжиг|спекани|печ[ьи]|нагрев|охлажден/;
const mechanicalProcess = /вибрац|шпиндел|подшипник|станок|станк|чпу|прессован/;
const manufacturing = /оборудован|производств|цех|сварн|лить[ея]|детал|брак/;

// The remaining dimensions encode spelling and vocabulary outside the catalog.
const concepts = [
  /(?:^| )лид|заявк|воронк|продаж/,
  /crm|битрикс|bitrix|амосрм/,
  /поддержк|тикет|саппорт|helpdesk|первой линии/,
  /баз[аыеу] знани|confluence|notion|инструкц|онбординг|faq/,
  /документ|(?:^| )счет|накладн|ттн|упд|первич|бухгалт/,
  /1с|erp/,
  /скан|pdf|ocr|распознаван|фотограф/,
  /эдо|диадок|сбис|edi|xml/,
  /склад|wms|остатк|инвентар|штрихкод|пересорт/,
  /звонк|разговор|телефони|прослуш|речев/,
  /контрол[ья] качеств.{0,12}(?:звон|продаж|диалог|разговор)|чек.?лист|скрипт|\bqa\b/,
  /дашборд|отчет|аналитик[аиу] продаж|\bbi\b/,
  /интеграц|вебхук|webhook|\bapi\b|синхрон|rpa|перенос|копир/,
  /регламент|организац|ответственн|обучен/,
  /sla|маршрут|распредел|врем[яени]+ ответ|нагрузк/,
  /безопасност|152.?фз|персональн|доступ/,
  /коммерческ.{2,5}предлож|cpq|прайс|калькуляц/,
  manufacturing,
  thermalProcess,
  mechanicalProcess,
  /доставк|рейс|диспетчер|логистик|отгрузк/,
  /telegram|телеграм|whatsapp|мессенджер|форм[аы] с сайт/,
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replaceAll('1c', '1с')
    .replace(/[^а-яa-z0-9]+/g, ' ')
    .trim();
}

export function computeDeterministicRagEmbedding(text: string): number[] {
  const normalized = normalize(text);
  const vector = Array<number>(64).fill(0);
  const chars = ` ${normalized} `;
  // Signed hashing cancels accidental collisions between unrelated trigrams.
  for (let i = 0; i + 2 < chars.length; i++) {
    let hash = 2166136261;
    for (let j = i; j < i + 3; j++) hash = Math.imul(hash ^ chars.charCodeAt(j), 16777619);
    const bucket = concepts.length + ((hash >>> 1) % (64 - concepts.length));
    vector[bucket] = (vector[bucket] ?? 0) + (hash & 1 ? 1 : -1);
  }
  const scale = Math.hypot(...vector) || 1;
  for (const [i, pattern] of concepts.entries()) {
    if (pattern.test(normalized)) vector[i] = 1.65 * scale;
  }
  const norm = Math.hypot(...vector);
  if (!norm) vector[63] = 1;
  return vector.map((value) => value / (norm || 1));
}

export function approachNeedsAi(approach: SolutionApproach): boolean {
  return approach === 'ai_solution' || approach === 'combined_solution';
}

function seed(
  id: string,
  clusterTitle: string,
  industry: string,
  problemSummary: string,
  rootCauseSummary: string,
  solutionBlueprint: string,
  recommendedApproach: SolutionApproach,
  expectedPilotKpi: string,
): RagCase {
  return {
    id,
    details: {
      clusterTitle,
      industry,
      problemSummary,
      rootCauseSummary,
      solutionBlueprint,
      recommendedApproach,
      isAiNeeded: approachNeedsAi(recommendedApproach),
      expectedPilotKpi,
    },
    embedding: computeDeterministicRagEmbedding(problemSummary),
  };
}

export const RAG_SEED_CASES: RagCase[] = [
  seed(
    'lead-sync',
    'Приём лидов',
    'Услуги',
    'Теряем лиды и заявки из Telegram при ручном переносе в amoCRM и Битрикс24',
    'Формы сайта и мессенджеры не связаны с CRM',
    'Принимать события по webhook, создавать сделки по API с проверкой дублей и повтором при сбое.',
    'system_integration',
    'Не менее 99% обращений попадают в CRM за минуту',
  ),
  seed(
    'lead-sla',
    'Скорость реакции на лид',
    'Розница',
    'Заявки зависают в CRM без распределения, нарушен SLA первого ответа',
    'Нет очереди дежурных и контроля просрочки',
    'Настроить маршрутизацию по сменам и эскалацию руководителю в CRM.',
    'existing_software_config',
    '90% лидов получают ответ за 15 минут',
  ),
  seed(
    'edo',
    'Обмен первичными документами',
    'Опт',
    'Счета и УПД из ЭДО Диадок в XML вручную заносят в 1С',
    'Не настроено сопоставление номенклатуры',
    'Подключить стандартный обмен ЭДО с 1С, проверку ИНН и сверку итоговых сумм.',
    'system_integration',
    '95% УПД проводятся без ручного ввода',
  ),
  seed(
    'qa-rules',
    'Критерии оценки',
    'Контактный центр',
    'Контроль качества звонков без чек-листа и регламента дает спорные оценки',
    'Нет согласованных критериев',
    'Согласовать шкалу ошибок и провести двойную оценку 50 диалогов.',
    'organizational_change',
    'Совпадение оценок двух проверяющих выше 90%',
  ),
  seed(
    'stock',
    'Учёт запасов',
    'Логистика',
    'Расходятся складские остатки WMS и 1С, пересорт при инвентаризации',
    'Движения фиксируются в конце смены',
    'Сканировать штрихкод при каждом движении, передавать события в 1С и сверять остатки.',
    'system_integration',
    'Расхождения менее 1% позиций',
  ),
  seed(
    'invoice-ocr',
    'Распознавание первички',
    'Перевозки',
    'Бухгалтеры вручную вводят сканы PDF накладных ТТН и счетов в 1С',
    'У контрагентов разные бланки',
    'Извлекать поля через OCR, сверять с заказом в 1С и отправлять сомнительные поля оператору.',
    'combined_solution',
    'Сократить время обработки документа на 60%',
  ),
  seed(
    'support-rag',
    'Ответы первой линии',
    'ИТ-услуги',
    'Поддержка перегружена типовыми тикетами, ответы ищут в базе знаний Confluence и Notion',
    'Сотрудники повторно составляют одинаковые ответы',
    'Дать операторам RAG-помощника по проверенным статьям с цитатами и передачей сложных вопросов эксперту.',
    'ai_solution',
    'Снизить медиану времени ответа на 30% без потери качества',
  ),
  seed(
    'speech',
    'Речевая аналитика',
    'Телемаркетинг',
    'Прослушиваем малую долю звонков, контроль качества по скрипту не масштабируется',
    'Ручная выборка пропускает нарушения',
    'Транскрибировать разговоры, проверять пункты скрипта и согласовывать спорные оценки с руководителем.',
    'ai_solution',
    'Оценивать 90% диалогов при точности выявления нарушений от 85%',
  ),
  seed(
    'cpq',
    'Подготовка КП',
    'B2B',
    'Коммерческие предложения долго собирают из прайсов, ошибки калькуляции CPQ',
    'Условия разбросаны по каталогам',
    'Собирать черновик КП по описанию потребности, считать цены по правилам CPQ и утверждать скидки вручную.',
    'combined_solution',
    'Готовить черновик за 10 минут',
  ),
  seed(
    'bi',
    'Управленческая отчётность',
    'Дистрибуция',
    'Отчеты по продажам вручную сводят в Excel вместо BI дашборда',
    'Нет единого источника показателей',
    'Создать витрину фактов, обновление по расписанию и контроль баланса.',
    'algorithmic_automation',
    'Сократить подготовку отчёта до 5 минут',
  ),
  seed(
    'dispatch',
    'Планирование рейсов',
    'Транспорт',
    'Диспетчеры срывают сроки доставки при ручном планировании рейсов',
    'Не учитываются окна доставки и вместимость машин',
    'Внедрить планировщик с ограничениями на загрузку и время приёмки.',
    'off_the_shelf_software',
    'Снизить опоздания на 20%',
  ),
  seed(
    'access',
    'Управление правами',
    'Финансы',
    'Нет регламента отзыва доступа к персональным данным по 152-ФЗ',
    'Задержка уведомлений при увольнении',
    'Назначить владельцев ролей, связать кадровые события с отзывом прав и вести журнал проверок.',
    'process_optimization',
    'Закрывать права в день увольнения',
  ),
];

export function rankRagCases(
  query: string,
  candidates: RagCase[],
  embedding: number[],
): RagCaseMatch[] {
  const words = new Set(
    normalize(query)
      .split(' ')
      .filter((word) => word.length > 3),
  );
  return candidates
    .map(({ id, details, embedding: vector }) => {
      const cosine = vector.reduce((sum, value, i) => sum + value * (embedding[i] ?? 0), 0);
      const overlap = new Set(
        normalize(details.problemSummary)
          .split(' ')
          .filter((word) => words.has(word)),
      );
      const similarity = Math.max(0, Math.min(1, cosine + Math.min(0.12, overlap.size * 0.04)));
      return { id, ...details, similarity };
    })
    .filter((match) => match.similarity >= 0.36)
    .sort((a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id))
    .slice(0, 3);
}

export function describeRetrieval(matches: RagCaseMatch[]): DiagnosticRagRetrieval {
  const score = matches[0]?.similarity ?? 0;
  const coverage = score >= 0.58 ? 'strong' : score >= 0.36 ? 'partial' : 'none';
  return {
    matches,
    coverage,
    expertReviewRecommended: coverage === 'none',
    outOfRagFallbackReason:
      coverage === 'none'
        ? 'В базе RAG нет похожего кейса. Используем универсальную диагностику процесса и рекомендуем проверку техническим экспертом на шаге 4.1.'
        : null,
  };
}

// Only controlled vocabulary may cross the customer boundary. Never store free-form
// notes, LLM text, company names, or the original task card in the shared catalog.
export function approvedRagCase(
  id: string,
  { taskCard, aiAssessment }: DiagnosticFinalResult,
): RagCase {
  const query = normalize(taskCard.originalUserQuery);
  const thermal = thermalProcess.test(query);
  const mechanical = mechanicalProcess.test(query);
  const equipment = thermal || mechanical || manufacturing.test(query);
  const clusterTitle = thermal
    ? 'Отклонения температурного режима'
    : mechanical
      ? 'Нестабильная работа механического узла'
      : equipment
        ? 'Стабильность производственного процесса'
        : 'Нестандартный операционный процесс';
  const pilot = thermal
    ? 'Сравнить температурные кривые годных и бракованных партий.'
    : mechanical
      ? 'Сопоставить сигналы датчиков с журналом простоев на одном узле.'
      : 'Проверить на одном участке и сопоставить с исходными замерами.';
  const approach = aiAssessment.recommendedApproach;
  const details: RagCase['details'] = {
    clusterTitle,
    industry: equipment ? 'Производство' : 'Межотраслевой кейс',
    problemSummary: `${clusterTitle}. Требуется выявлять отклонения до окончания цикла.`,
    rootCauseSummary: taskCard.rootCauses.length
      ? 'Узкое место выявлено при разборе этапов процесса с заказчиком.'
      : 'Недостаточно данных для локализации причины сбоя.',
    solutionBlueprint: `${SOLUTION_APPROACH_LABELS[approach]}. ${pilot} Согласовать критерии расширения.`,
    recommendedApproach: approach,
    isAiNeeded: aiAssessment.isAiNeeded,
    expectedPilotKpi: mechanical
      ? 'Снижение доли внеплановых простоев'
      : 'Снижение доли отклонений от согласованной нормы на пилотном участке',
  };
  return { id, details, embedding: computeDeterministicRagEmbedding(taskCard.originalUserQuery) };
}
