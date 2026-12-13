import type { CrawlFieldKey, CrawlRenderMode } from '@app/shared';
import type { DomToken } from './dom-scanner';
import {
  add,
  CRAWLER_SCALE,
  clamp,
  createSpider,
  distance,
  multiply,
  normalize,
  subtract,
  targetCpgPhase,
  type Vec2,
} from './spider';

export const AGENT_IDS = ['01', '02', '03'] as const;
export type AgentId = (typeof AGENT_IDS)[number];
export function roleOf(id: AgentId, size: number) {
  return id === '01'
    ? 'Разведка'
    : id === '03'
      ? 'Реквизиты'
      : size === 2
        ? 'Услуги и реквизиты'
        : 'Услуги и стек';
}
export const AGENT_SKINS = {
  '01': {
    light: {
      ceph: '#624dcc',
      legs: ['#18171c', '#4a36ac', '#624dcc', '#7151df'],
      ring: '#624dcc',
      eye: '#624dcc',
      plateBg: '#624dcc',
      plateFg: '#ffffff',
      plateBorder: '#624dcc',
    },
    dark: {
      ceph: '#b9aaff',
      legs: ['#efecfa', '#d5cdfa', '#b9aaff', 'rgba(185,170,255,.8)'],
      ring: '#b9aaff',
      eye: '#b9aaff',
      plateBg: '#b9aaff',
      plateFg: '#17112c',
      plateBorder: '#b9aaff',
    },
  },
  '02': {
    light: {
      ceph: '#4a36ac',
      legs: ['#18171c', '#2b2541', '#4a36ac', '#5b48c2'],
      ring: '#4a36ac',
      eye: '#4a36ac',
      plateBg: '#18171c',
      plateFg: '#d5cdfa',
      plateBorder: '#4a36ac',
    },
    dark: {
      ceph: '#d5cdfa',
      legs: ['#efecfa', '#c3bfce', '#9d8cf0', '#d5cdfa'],
      ring: '#d5cdfa',
      eye: '#d5cdfa',
      plateBg: '#fcfcfc',
      plateFg: '#4a36ac',
      plateBorder: '#d5cdfa',
    },
  },
  '03': {
    light: {
      ceph: '#137440',
      legs: ['#18171c', '#1f2a24', '#137440', '#2e8a5a'],
      ring: '#137440',
      eye: '#137440',
      plateBg: '#ffffff',
      plateFg: '#137440',
      plateBorder: '#137440',
    },
    dark: {
      ceph: '#82e5ad',
      legs: ['#efecfa', '#cfe9db', '#82e5ad', '#a9f0c8'],
      ring: '#82e5ad',
      eye: '#82e5ad',
      plateBg: '#121215',
      plateFg: '#82e5ad',
      plateBorder: '#82e5ad',
    },
  },
} as const;
export const COMPACT_WIDTH = 480;
export const squadScale = (width: number) => (width < COMPACT_WIDTH ? 0.6 : CRAWLER_SCALE);

export function squadSize(width: number, mode?: CrawlRenderMode, instant = false) {
  return instant ? 1 : width < COMPACT_WIDTH || mode === 'brief_dom' ? 2 : 3;
}
export function squadSpider(id: AgentId, body: Vec2, width: number) {
  const offset = AGENT_IDS.indexOf(id) * 0.37 * Math.PI;
  const phases = ([-1, 1] as const).flatMap((side) =>
    ([0, 1, 2, 3] as const).map((index) => targetCpgPhase(side, index) + offset),
  );
  return createSpider(body, squadScale(width), phases);
}
export const PACE = {
  INTRO_S: 1.6,
  HOP_S: 2,
  PAGE_DWELL_MIN_S: 2,
  PAGE_DWELL_MAX_S: 6.5,
  ACT2_TARGET_S: 10,
} as const;
export function pageDwellTarget(count: number) {
  const n = Math.max(1, count);
  return clamp(
    (PACE.ACT2_TARGET_S - PACE.INTRO_S - PACE.HOP_S * (n - 1)) / n,
    PACE.PAGE_DWELL_MIN_S,
    PACE.PAGE_DWELL_MAX_S,
  );
}
export function spawnDelay(id: AgentId, postHop: boolean) {
  return id === '01' ? 0 : id === '02' ? (postHop ? 0.28 : 0.6) : postHop ? 0.52 : 1.2;
}
export const RAPPEL_S = 0.42;
export function rappelProgress(age: number) {
  const t = clamp(age / RAPPEL_S, 0, 1) - 1;
  return 1 + 1.6 * t ** 3 + 0.6 * t ** 2;
}
export function computeZones(tokens: readonly DomToken[], d: number, w: number, h: number) {
  let navBottom = d * 0.12,
    footerTop = d * 0.7;
  for (const token of tokens) {
    const { box, region, primary, kind } = token;
    if (region === 'nav' || primary) navBottom = Math.max(navBottom, box.y + box.height);
    if ((region === 'footer' || kind === 'inn' || kind === 'contact') && box.y > d * 0.5)
      footerTop = Math.min(footerTop, box.y);
  }
  const top = Math.min(d * 0.6, Math.max(navBottom + 0.18 * h, 0.3 * d));
  const bottom = Math.min(footerTop - 0.1 * h, 0.7 * d);
  return {
    width: w,
    short: d < 1.2 * h,
    '01': [0, top],
    '02': [top - 0.06 * d, bottom + 0.06 * d],
    '03': [bottom, d],
  } as const;
}
export type Zones = ReturnType<typeof computeZones>;
export function fieldOwner(field: CrawlFieldKey): AgentId {
  if (field === 'company' || field === 'industry') return '01';
  if (field === 'services' || field === 'software') return '02';
  return '03';
}
export function ownerOf(
  token: Pick<DomToken, 'box' | 'kind' | 'region' | 'primary' | 'element'>,
  zones: Zones,
  field?: CrawlFieldKey,
  hop = false,
): AgentId {
  if (hop) return '01';
  const hint = token.element?.closest('[data-zone]')?.getAttribute('data-zone');
  if (hint === '01' || hint === '02' || hint === '03') return hint;
  if (token.region === 'nav' || token.primary) return '01';
  if (token.region === 'footer' || token.kind === 'inn' || token.kind === 'contact') return '03';
  if (field) return fieldOwner(field);
  const { x, y, width, height } = token.box;
  const center = y + height / 2;
  if (center < zones['01'][1]) return '01';
  if (zones.short) return x + width / 2 < zones.width / 2 ? '02' : '03';
  return center >= zones['03'][0] ? '03' : '02';
}
export const repelRadius = (width: number) => 110 * clamp(width / 640, 0.7, 1);
export function repel(target: Vec2, other: Vec2, radius: number) {
  const gap = distance(target, other);
  return gap >= radius ? target : add(other, multiply(normalize(subtract(target, other)), radius));
}
