import {
  CORE_MATCHER_GENERIC_TAGS,
  type CoreMatcherBusiness,
  type CoreMatcherCandidateResult,
  type CoreMatcherCase,
  type CoreMatcherCheck,
  type CoreMatcherComponents,
  type CoreMatcherContractor,
  type CoreMatcherQuote,
  type CoreMatcherRecommendOutput,
  type CoreMatcherTask,
} from '@app/shared';

export const RULES = {
  task_case: { weight: 50, features: { semantic: 35, process: 25, tools: 25, solution: 15 } },
  task_contractor: { weight: 25, features: { specializations: 50, tools: 30, solution: 20 } },
  business_case: {
    weight: 15,
    features: {
      industry: 25,
      size: 15,
      channels: 15,
      systems: 20,
      model: 10,
      branches: 15,
      volume: 15,
    },
  },
  business_contractor: { weight: 10, features: { industry: 60, systems: 40 } },
} as const;

// Компенсированное суммирование, как в sum() Python 3.12+.
function sum(values: number[]) {
  let total = 0;
  let correction = 0;
  for (const value of values) {
    const next = total + value;
    correction += Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total;
    total = next;
  }
  return total + correction;
}

// Math.hypot округляет норму в V8 и JavaScriptCore по-разному.
// Разложение Деккера сохраняет остаток квадрата для поправки к корню.
function squareError(x: number) {
  const split = 134217729 * x;
  const hi = split - (split - x);
  const lo = x - hi;
  return hi * hi - x * x + 2 * hi * lo + lo * lo;
}

function norm(vector: number[]) {
  const max = vector.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  const scale = 2 ** Math.min(1023, Math.floor(Math.log2(max)));
  const scaled = vector.map((x) => x / scale);
  const squares = scaled.map((x) => x * x);
  const root = Math.sqrt(sum(squares));
  const residual = sum([...squares, -root * root, ...scaled.map(squareError), -squareError(root)]);
  return (root + residual / (2 * root)) * scale;
}

type Vector = number[] | null | undefined;
export function cosine(left: Vector, right: Vector) {
  if (left == null || right == null) return null;
  if (left.length !== right.length)
    throw new Error('Размерности эмбеддингов задачи и кейса различаются.');
  for (const vector of [left, right]) {
    if (!vector.some(Boolean) || !vector.every(Number.isFinite))
      throw new Error('Нужен ненулевой эмбеддинг из конечных чисел.');
  }
  const a = norm(left);
  const b = norm(right);
  const score = sum(left.map((x, i) => (x / a) * ((right[i] as number) / b)));
  return Math.max(0, Math.min(1, score));
}

type Values = string | string[] | null | undefined;
export function overlap(required: Values, actual: Values) {
  if (!required?.length || actual == null) return null;
  const values = (x: string | string[]) =>
    new Set((Array.isArray(x) ? x : [x]).map((v) => String(v).toLowerCase()));
  const targets = values(required);
  const available = values(actual);
  return [...targets].filter((v) => available.has(v)).length / targets.size;
}

export function ratio(a?: number | null, b?: number | null) {
  return a != null && b != null && a > 0 && b > 0 && Number.isFinite(a) && Number.isFinite(b)
    ? Math.min(a, b) / Math.max(a, b)
    : null;
}

type Group = keyof CoreMatcherComponents;
const groups = Object.keys(RULES) as Group[];
export function aggregate(features: Record<Group, Record<string, number | null>>) {
  const components = {} as CoreMatcherComponents;
  let total = 0;
  for (const name of groups) {
    const rule = RULES[name];
    const values = features[name];
    const weights = Object.entries(rule.features);
    const known = weights.filter(([key]) => values[key] != null);
    const available = sum(known.map(([, weight]) => weight));
    if (available) total += rule.weight;
    components[name] = {
      score: available
        ? sum(known.map(([key, weight]) => weight * (values[key] ?? 0))) / available
        : null,
      coverage: available / sum(weights.map(([, weight]) => weight)),
      weights: Object.fromEntries(known.map(([key, weight]) => [key, weight / available])),
      values,
      weight: 0,
    };
  }
  for (const name of groups) {
    if (components[name].score != null) components[name].weight = RULES[name].weight / total;
  }
  return {
    similarity: total
      ? sum(groups.map((name) => components[name].weight * (components[name].score ?? 0)))
      : null,
    coverage:
      sum(groups.map((name) => RULES[name].weight * components[name].coverage)) /
      sum(groups.map((name) => RULES[name].weight)),
    components,
  };
}

export function compare(
  task: CoreMatcherTask,
  business: CoreMatcherBusiness,
  item: CoreMatcherCase,
  contractor: CoreMatcherContractor,
) {
  const tools = task.required_integrations;
  return aggregate({
    task_case: {
      semantic: cosine(task.embedding, item.embedding),
      process: overlap(task.process_id, item.process_id),
      tools: overlap(tools, item.integrations),
      solution: overlap(task.solution_type, item.solution_type),
    },
    task_contractor: {
      specializations: overlap(task.specializations, contractor.specializations),
      tools: overlap(tools, contractor.integrations),
      solution: overlap(task.solution_type, contractor.solution_types),
    },
    business_case: {
      industry: overlap(business.industry, item.industry),
      size: overlap(business.business_size, item.business_size),
      channels: overlap(business.channels, item.channels),
      model: overlap(business.business_model, item.business_model),
      branches: ratio(business.branch_count, item.branch_count),
      volume: ratio(business.monthly_leads, item.monthly_leads),
      systems: overlap(business.systems, item.integrations),
    },
    business_contractor: {
      industry: overlap(business.industry, contractor.industries),
      systems: overlap(business.systems, contractor.integrations),
    },
  });
}

export function assess(
  task: CoreMatcherTask,
  contractor: CoreMatcherContractor,
  quote: CoreMatcherQuote = {},
) {
  const checks: CoreMatcherCheck[] = [];
  function check(
    field: CoreMatcherCheck['field'],
    matches: boolean | number | null | undefined,
    hard: boolean,
    details: Pick<CoreMatcherCheck, 'tool' | 'actual' | 'limit'> = {},
  ) {
    checks.push({
      field,
      status: matches == null ? 'unknown' : matches ? 'match' : 'conflict',
      hard,
      ...details,
    });
  }
  for (const tool of task.required_integrations ?? [])
    check('integration', overlap(tool, contractor.integrations), true, { tool });
  check('availability', contractor.available, true);
  const price = quote.price_rub;
  const budget = task.budget_rub;
  if (price == null || budget != null)
    check(
      'budget',
      price == null || budget == null ? null : price <= budget,
      Boolean(task.budget_hard),
      { actual: price ?? null, limit: budget ?? null },
    );
  const deadline = task.deadline_days;
  if (deadline != null) {
    const days = quote.lead_days ?? contractor.lead_days;
    check('deadline', days == null ? null : days <= deadline, Boolean(task.deadline_hard), {
      actual: days ?? null,
      limit: deadline,
    });
  }
  return checks;
}

function conflicts(item: CoreMatcherCandidateResult) {
  return item.checks.filter((c) => c.status === 'conflict').length;
}

export function recommend(
  business: CoreMatcherBusiness,
  task: CoreMatcherTask,
  contractors: readonly CoreMatcherContractor[],
  cases: readonly CoreMatcherCase[],
  { quotes = {}, limit = 5 }: { quotes?: Record<string, CoreMatcherQuote>; limit?: number } = {},
): CoreMatcherRecommendOutput {
  if (!Number.isInteger(limit) || limit < 1)
    throw new Error('limit должен быть положительным целым числом.');
  if (task.budget_hard && task.budget_rub == null)
    throw new Error('Для budget_hard укажите budget_rub.');
  if (task.deadline_hard && task.deadline_days == null)
    throw new Error('Для deadline_hard укажите deadline_days.');
  const people = new Map<string, CoreMatcherContractor>();
  for (const person of contractors) {
    if (people.has(person.id)) throw new Error(`Повторный идентификатор специалиста: ${person.id}`);
    people.set(person.id, person);
  }
  const tags = new Set(task.tags);
  for (const tag of CORE_MATCHER_GENERIC_TAGS) tags.delete(tag);
  const best = new Map<string, CoreMatcherCandidateResult>();
  for (const item of cases) {
    const matched = item.tags?.some((tag) => tags.has(tag));
    if (!matched && !(task.process_id && task.process_id === item.process_id)) continue;
    const person = people.get(item.contractor);
    if (!person) throw new Error(`Не найден автор кейса ${item.id}: ${item.contractor}`);
    const result = compare(task, business, item, person);
    if (result.similarity == null) continue;
    const verified = item.evidence === 'verified' || item.evidence === 'verified_demo';
    const prev = best.get(person.id);
    if (prev && (prev.verified !== verified ? prev.verified : prev.similarity >= result.similarity))
      continue;
    const checks = assess(task, person, quotes[person.id]);
    const hard = new Set(checks.filter((c) => c.hard).map((c) => c.status));
    best.set(person.id, {
      ...result,
      similarity: result.similarity,
      id: person.id,
      name: person.name ?? person.id,
      case_id: item.id,
      case_title: item.title ?? null,
      verified,
      process_match_only: !matched,
      checks,
      status: hard.has('conflict')
        ? 'excluded'
        : hard.has('unknown')
          ? 'needs_confirmation'
          : 'compatible',
    });
  }
  const candidates: CoreMatcherCandidateResult[] = [];
  const excluded: CoreMatcherCandidateResult[] = [];
  for (const item of best.values()) {
    item.similarity = Math.round(item.similarity * 1000) / 1000;
    (item.status === 'excluded' ? excluded : candidates).push(item);
  }
  candidates.sort(
    (a, b) =>
      Number(b.status === 'compatible') - Number(a.status === 'compatible') ||
      Number(b.verified) - Number(a.verified) ||
      conflicts(a) - conflicts(b) ||
      b.similarity - a.similarity ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return {
    candidates: candidates.slice(0, limit).sort((a, b) => b.similarity - a.similarity),
    excluded,
  };
}
