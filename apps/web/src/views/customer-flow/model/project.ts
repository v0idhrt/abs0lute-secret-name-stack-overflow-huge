import {
  type ContractorSummary,
  MATCHING_EXAMPLES,
  type PublicPortfolioCaseDetail,
  TRANSACTIONAL_RELIABILITY_LABELS,
} from '@app/shared';
import {
  type CustomerCatalogueQuery,
  customerApi,
  type DemoState,
  caseExamples as examples,
  publicProfile,
  useCustomerQuery,
} from '@/entities/session';
import { approved, type Customer, snapshot, text } from './specification';

export const list = (c: Customer, key: string) => (Array.isArray(c[key]) ? c[key] : []);

const EXAMPLE_COVERS = ['contour', 'metric', 'studio'] as const;
const DIRECT_IMAGE_URL_RE = /^https?:\/\/.+\.(webp|png|jpe?g)(\?.*)?$/i;

function extractCasePhotos(mediaLinks?: string[]): string[] | undefined {
  if (!mediaLinks?.length) return undefined;
  const photos = mediaLinks.flatMap((link) => {
    if (link.startsWith('photo:')) return [link.slice(6)];
    if (
      (EXAMPLE_COVERS as readonly string[]).includes(link) ||
      link.startsWith('data:image/') ||
      link.startsWith('/') ||
      DIRECT_IMAGE_URL_RE.test(link)
    ) {
      return [link];
    }
    return [];
  });
  return photos.length ? photos : undefined;
}

export type CandidateEntry = {
  title: string;
  summary: string;
  photos?: string[];
  outcome: string;
  demo: boolean;
};

function profile(account: NonNullable<ReturnType<typeof publicProfile>>, c: Customer) {
  const sample = examples[account.identity];
  const query = [c.problem, c.goal, c.scope, c.notes, c.areas].join(' ').toLowerCase();
  const entries: CandidateEntry[] = account.cases.map(({ title, summary, photos }) => ({
    title,
    summary,
    photos,
    outcome: '',
    demo: false,
  }));
  if (sample)
    entries.push({
      photos: [account.identity],
      title: sample.title,
      summary: sample.summary,
      outcome: sample.outcome,
      demo: true,
    });
  const skills = [...new Set([...(sample?.skills ?? []), ...account.skills])];
  const matches = skills.filter((skill) => query.includes(skill.toLowerCase()));
  const hits = sample?.keywords.filter((word) => word.test(query)).length ?? 0;
  const related = entries.find((entry) =>
    entry.title
      ?.toLowerCase()
      .split(/\s+/)
      .some((word) => word.length > 4 && query.includes(word)),
  );
  const featured = related || entries[0];
  const reasons: string[] = [];
  if (matches.length)
    reasons.push('Под задачу подходят навыки команды — ' + matches.join(', ') + '.');
  if (!matches.length && hits && sample) reasons.push(sample.summary);
  else if (!matches.length && related)
    reasons.push('У команды есть опыт по вашей задаче — «' + related.title + '».');
  if (!reasons.length)
    reasons.push(
      skills.length
        ? 'Смежный опыт — ' +
            skills.slice(0, 2).join(', ') +
            '. Уточните соответствие требованиям на встрече.'
        : 'Компания прошла проверку. Совпадений по опыту пока нет.',
    );
  const details = [account.format, account.workMode, account.region, account.industries]
    .flat()
    .filter(Boolean)
    .join(' · ');
  return {
    id: account.identity,
    name: account.company,
    about: account.about || sample?.about || '',
    details,
    score: hits * 3 + matches.length * 2 + Number(!!related),
    reasons,
    skills,
    entries,
    featured,
    directions: [...new Set([...account.directions, ...(sample?.skills ?? [])])],
    technologies: account.technologies,
    level: account.level,
    results: account.results,
    useExamples: account.useExamples,
  };
}

export type Candidate = ReturnType<typeof profile> & {
  compatibility?: number;
  demo?: boolean;
  verified?: boolean;
  industries?: string[];
  solutionTypes?: string[];
  quote?: { price: number; weeks: number };
  budgetLabel?: string;
  timelineLabel?: string;
};

export function backendCandidate(
  contractor: ContractorSummary,
  cases?: PublicPortfolioCaseDetail[],
): Candidate {
  const demo =
    contractor.isDemoSyntheticData ?? contractor.reputationSnapshot?.isDemoSyntheticData ?? false;
  const entries: CandidateEntry[] = cases
    ? cases
        .filter((entry) => entry.verificationStatus === 'verified')
        .map((entry) => ({
          title: entry.title,
          summary: entry.solutionDelivered,
          photos: extractCasePhotos(entry.mediaLinks),
          outcome: entry.verifiedResults
            .map(
              (metric) =>
                metric.metricName +
                ' · ' +
                metric.beforeValueLabel +
                ' → ' +
                metric.afterValueLabel +
                ' ' +
                metric.unit,
            )
            .join(' · '),
          demo,
        }))
    : contractor.cases
        .filter(
          (entry) =>
            !entry.isNda &&
            (entry.verificationLevel === 'verified' ||
              (!entry.verificationLevel && !!entry.verifiedResultKpi)),
        )
        .map((entry) => ({
          title: entry.title,
          summary: entry.solutionDelivered,
          photos: extractCasePhotos(
            'mediaLinks' in entry && Array.isArray(entry.mediaLinks) ? entry.mediaLinks : undefined,
          ),
          outcome: entry.verifiedResultKpi,
          demo,
        }));
  const results = (contractor.reputationSnapshot?.verifiedImplementationResults ?? [])
    .filter((metric) => metric.isPubliclyDisclosed)
    .map((metric) => ({
      title: metric.metricName,
      summary:
        metric.contextNote ?? metric.measurementPeriodLabel ?? metric.verificationStatusLabel,
      outcome: metric.beforeValueLabel + ' → ' + metric.afterValueLabel + ' ' + metric.unit,
      delivery: metric.verificationStatusLabel,
      impact: metric.effectState === 'positive' ? 1 : metric.effectState === 'negative' ? -1 : 0,
    }));
  return {
    id: contractor.id,
    name: contractor.name,
    about: contractor.description,
    details: [contractor.city, ...contractor.industries].filter(Boolean).join(' · '),
    score: 0,
    reasons: [],
    skills: [...new Set(contractor.competencies)],
    entries,
    featured: entries[0],
    directions: [...new Set(contractor.services)],
    technologies: [...new Set(contractor.systemsStack)],
    level:
      TRANSACTIONAL_RELIABILITY_LABELS[
        contractor.transactionalReputation?.level ?? 'no_safe_deals'
      ],
    results,
    useExamples: false,
    demo,
    industries: contractor.industries,
    solutionTypes: contractor.solutionTypes,
    budgetLabel: contractor.typicalBudgetRangeLabel,
    timelineLabel: contractor.typicalTimelineLabel,
  };
}

export function matchingExamples(
  previews: readonly {
    key: (typeof MATCHING_EXAMPLES)[number]['key'];
    name: string;
  }[] = MATCHING_EXAMPLES,
): Candidate[] {
  return previews.map(({ key, name }): Candidate => {
    const { about, skills, title, summary, outcome } = examples[key];
    const featured = { title, summary, outcome, photos: [key], demo: true };
    return {
      id: `matching-example-${key}`,
      name,
      about,
      details: '',
      score: 0,
      reasons: [],
      skills,
      entries: [featured],
      featured,
      directions: skills,
      technologies: [],
      level: 'Демонстрационный профиль',
      results: [],
      useExamples: false,
      demo: true,
    };
  });
}

export function useCatalogue(query: CustomerCatalogueQuery = {}, enabled = true) {
  return useCustomerQuery(
    ['catalogue', query],
    async () => {
      const first = await customerApi.catalogue({ ...query, page: 1, pageSize: 100 });
      const remaining = Math.ceil((first.totalCount ?? 0) / 100) - 1;
      const pages = await Promise.all(
        Array.from({ length: Math.max(remaining, 0) }, (_, index) =>
          customerApi.catalogue({ ...query, page: index + 2, pageSize: 100 }),
        ),
      );
      return [first, ...pages].flatMap(({ contractors }) =>
        contractors.map(({ contractor }) => backendCandidate(contractor)),
      );
    },
    { enabled },
  );
}

export function candidates(state: DemoState, real = false): Candidate[] {
  if (real && !state.showcaseProjects) return [];
  return Object.values(state.accounts)
    .flatMap((account) => {
      if (account.identity === state.contractor?.contractorId) return [];
      const visible = publicProfile(account);
      return visible
        ? [{ ...profile(visible, state.customer), demo: Boolean(examples[account.identity]) }]
        : [];
    })
    .sort((a, b) => b.score - a.score);
}

function range(min: string, max: string, unit: string) {
  const format = (n: string) => Number(n).toLocaleString('ru-RU');
  if (!min && !max) return 'По договорённости';
  const value =
    min && max ? format(min) + '–' + format(max) : min ? 'от ' + format(min) : 'до ' + format(max);
  return value + ' ' + unit;
}

export function terms(c: Customer) {
  return {
    price: range(text(c, 'priceMin'), text(c, 'priceMax'), '₽'),
    time: range(text(c, 'weeksMin'), text(c, 'weeksMax'), 'нед.'),
  };
}

type Invitation = DemoState['invites'][number];

export function send(state: DemoState, ids: string[]) {
  const c = state.customer;
  if (!approved(c) || c.chosenTeam) return;
  const id = text(c, 'draftId') || crypto.randomUUID();
  c.draftId = id;
  const available = candidates(state);
  const failed: string[] = [];
  const { price, time } = terms(c);
  const letter = text(c, 'letter').trim();
  for (const recipient of new Set(ids)) {
    if (state.invites.some((invite) => invite.id === id && invite.recipient === recipient))
      continue;
    const team = available.find((team) => team.id === recipient);
    if (!team) {
      failed.push(recipient);
      continue;
    }
    const invite: Invitation = {
      id,
      recipient,
      customerName: text(c, 'company'),
      createdAt: new Date().toISOString(),
      scale: text(c, 'scale'),
      version: text(c, 'version') || '1',
      status: 'Новое',
      title: (text(c, 'problem') || 'Новый проект').slice(0, 100),
      industry: text(c, 'industry'),
      problem: text(c, 'problem'),
      summary: text(c, 'scope'),
      notes: text(c, 'notes'),
      letter,
      spec: snapshot(c) + '\n\nЖелаемые условия\nБюджет — ' + price + '\nСрок — ' + time,
      budget: Number(c.priceMax || c.priceMin) || undefined,
      weeks: Number(c.weeksMax || c.weeksMin) || undefined,
    };
    state.invites.push(invite);
    c['team:' + recipient] = team.name;
    c['seen:' + recipient] = invite.status;
  }
  c.sent = state.invites.filter((i) => i.id === id).map((i) => i.recipient);
  c.failed = failed;
  c.picked = [
    ...new Set([
      ...list(c, 'picked').filter((item) => !ids.includes(item) && !c.sent.includes(item)),
      ...failed,
    ]),
  ];
  if (!c.picked.length) c.letter = '';
}

export async function sendCustomerInvitations(c: Customer, ids: string[]) {
  const sessionId = text(c, 'sessionId');
  const tzVersion = Number(c.version);
  const session = await customerApi.getSession(sessionId);
  const tzSnapshot = session.result?.technicalSpec;
  if (
    !tzSnapshot ||
    tzSnapshot.version !== tzVersion ||
    session.tzDocument?.approvedVersion !== tzVersion
  )
    throw new Error('ТЗ изменилось. Проверьте актуальную версию перед отправкой');
  return customerApi.sendProposals(sessionId, {
    contractorIds: ids,
    coverLetter: text(c, 'letter').trim(),
    tzVersion,
    tzSnapshot,
    notes: text(c, 'notes'),
  });
}
