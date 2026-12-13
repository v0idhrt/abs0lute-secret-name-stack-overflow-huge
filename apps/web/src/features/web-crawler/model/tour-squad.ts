import type { CrawlEvidenceItem } from '@app/shared';
import { etaHarvest, type Shot } from './camera-director';
import { CAMERA, frameGoal } from './camera-rig';
import { type Box, nearestEdge } from './crawler-canvas';
import type { DomToken, ScannedDocument } from './dom-scanner';
import type { DossierFact } from './site-dossier';
import {
  add,
  clamp,
  distance,
  type FootAnchor,
  facePoint,
  lerpVec,
  markArrival,
  multiply,
  type Spider,
  shiftSpiderY,
  stepSpiderWithVelocity,
  subtract,
  updateSpider,
  type Vec2,
} from './spider';
import {
  type AgentId,
  fieldOwner,
  ownerOf,
  RAPPEL_S,
  rappelProgress,
  repel,
  repelRadius,
  spawnDelay,
  squadSpider,
  type Zones,
} from './squad';

export interface Mission {
  kind: 'primary' | 'evidence' | 'verify' | 'patrol' | 'pin';
  token: DomToken;
  facts: DossierFact[];
  time: number;
  lockTime: number;
  readDuration: number;
  verified?: boolean;
  user?: boolean;
  pin?: boolean;
  holdAt?: number;
  heldSince?: number;
  target?: Vec2;
  waitHover?: number;
  arrived?: boolean;
}
export interface Agent {
  id: AgentId;
  spider: Spider;
  queue: Mission[];
  patrol: DomToken[];
  index: number;
  active?: Mission;
  anchor: Vec2;
  age: number;
  landed: boolean;
  harvestedAt?: number;
  lead: Vec2;
  previous: Vec2;
}
export const centerOf = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
export function makeAgent(id: AgentId, zones: Zones, postHop: boolean, scroll: number): Agent {
  const [lo, hi] = zones[id];
  const anchor = {
    x: zones.width * (id === '01' ? 0.62 : id === '02' ? 0.28 : 0.74),
    y: (lo + hi) / 2,
  };
  const body =
    id === '01' ? { x: Math.max(45, zones.width - 82), y: 68 } : { ...anchor, y: scroll - 30 };
  return {
    id,
    spider: squadSpider(id, body, zones.width),
    anchor,
    index: 0,
    queue: [],
    patrol: [],
    age: -spawnDelay(id, postHop),
    landed: id === '01',
    lead: { x: 0, y: 0 },
    previous: { ...body },
  };
}
export function deploy(agent: Agent, dt: number, scroll: number) {
  agent.age += dt;
  if (agent.landed) return true;
  if (agent.age < 0) return false;
  const { spider, anchor, age } = agent;
  const y = scroll - 30 + (anchor.y - scroll + 30) * rappelProgress(age);
  shiftSpiderY(spider, y - spider.body.y);
  for (const leg of spider.legs) {
    const reach = 0.55 + 0.45 * clamp((age - 0.28) / 0.14, 0, 1);
    leg.foot = lerpVec(spider.body, leg.swingFrom, reach);
  }
  updateSpider(spider, spider.body, 0);
  if (age >= RAPPEL_S) {
    agent.landed = true;
    markArrival(spider);
  }
  return agent.landed;
}
export function mission(
  kind: Mission['kind'],
  token: DomToken,
  readDuration: number,
  ...facts: DossierFact[]
): Mission {
  return { kind, token, readDuration, time: 0, lockTime: 0, facts };
}
export function anchorToken(fact: CrawlEvidenceItem, anchor: Vec2): DomToken {
  const box = { x: anchor.x - 20, y: anchor.y - 10, width: 40, height: 20 };
  return {
    id: `evidence:${fact.id}`,
    blockId: fact.blockId,
    kind: 'evidence',
    evidenceIds: [fact.id],
    text: fact.value,
    accent: 'coral',
    box,
    lineBox: box,
    beforeText: '',
    afterText: '',
  };
}
export function assignPage(
  agents: Agent[],
  zones: Zones,
  scan: ScannedDocument,
  items: readonly CrawlEvidenceItem[],
  harvested: Set<string>,
  height: number,
) {
  const find = (id: AgentId) => agents.find((a) => a.id === id) ?? agents.at(-1);
  for (const agent of agents) {
    agent.patrol = [];
    agent.queue = agent.queue.filter((m) => m.kind !== 'evidence');
    const active = agent.active;
    const measured = active?.facts[0] && scan.byEvidenceId.get(active.facts[0].id);
    if (active && measured)
      active.token = { ...measured, text: active.facts[0]?.value ?? measured.text };
  }
  for (const token of scan.tokens) {
    if (token.kind === 'evidence' && !token.primary && !token.element) continue;
    const fact = items.find((f) => token.evidenceIds.includes(f.id));
    find(ownerOf(token, zones, fact?.fieldKey))?.patrol.push(token);
  }
  for (const a of agents) {
    const first = a.patrol.find((t) => t.primary) ?? a.patrol[0];
    if (first?.primary) a.patrol = [first, ...a.patrol.filter((t) => t !== first)];
    a.anchor.x = zones.width * (a.id === '01' ? 0.62 : a.id === '02' ? 0.28 : 0.74);
    if (!a.landed) {
      const [lo, hi] = zones[a.id];
      const y = first ? centerOf(first.box).y + 34 : (lo + hi) / 2;
      a.anchor.y = clamp(y, lo, hi - 28);
    }
  }
  for (const fact of items) {
    if (harvested.has(fact.id) || agents.some((a) => a.active?.facts.some((f) => f.id === fact.id)))
      continue;
    const match = scan.byEvidenceId.get(fact.id) ?? scan.byBlockId.get(fact.blockId);
    const exact = match?.id === `ev-${fact.id}` || match?.blockId === fact.blockId;
    const owner = exact && match ? ownerOf(match, zones, fact.fieldKey) : fieldOwner(fact.fieldKey);
    let agent = find(owner);
    if (!agent) continue;
    if (agent.queue.length >= 2 && match) {
      const point = centerOf(match.box);
      agent =
        agents.find(
          (a) => !a.active && !a.queue.length && distance(a.spider.body, point) < height / 2,
        ) ?? agent;
    }
    const token =
      exact && match
        ? { ...match, blockId: fact.blockId, text: fact.value }
        : anchorToken(fact, match ? centerOf(match.box) : agent.anchor);
    agent.queue.push(mission('evidence', token, 1.25, fact));
  }
}
export function nextMission(a: Agent, done: boolean) {
  const first = a.patrol[0];
  if (a.index === 0 && first?.primary) {
    a.index++;
    if (!a.queue.some((m) => m.token.primary)) return mission('primary', first, 0.6);
  }
  const queued = a.queue.shift();
  if (queued) {
    if (queued.kind === 'evidence' && done) queued.readDuration = 1;
    return queued;
  }
  if (!a.patrol.length) return;
  const token = a.patrol[a.index++ % a.patrol.length];
  return token ? mission('patrol', token, 0.6) : undefined;
}
export function approach(
  agent: Agent,
  m: Mission,
  agents: Agent[],
  focus: AgentId,
  scan: ScannedDocument,
  width: number,
  dt: number,
) {
  const { spider } = agent;
  const { box } = m.token;
  const center = centerOf(box);
  const r = repelRadius(width);
  const rank = (a: Agent) => (a.id === focus ? 0 : Number(a.id));
  let target = { x: center.x + (spider.body.x < center.x ? -24 : 24), y: box.y + box.height + 24 };
  for (const other of agents) {
    if (other === agent || !other.landed) continue;
    const higher = rank(agent) > rank(other);
    if (
      higher &&
      other.active?.target &&
      distance(target, other.active.target) < r &&
      (m.waitHover ?? 0) < 0.6
    ) {
      m.waitHover = (m.waitHover ?? 0) + dt;
      updateSpider(spider, spider.body, dt);
      return false;
    }
    target = repel(target, other.spider.body, r);
  }
  m.target = { x: clamp(target.x, 30, width - 30), y: clamp(target.y, 30, scan.docHeight - 30) };
  m.time += dt;
  const anchor: FootAnchor = (desired, root, reach) => {
    let nearest: Vec2 | undefined;
    let gap = 15 * spider.scale;
    for (const candidate of scan.tokens) {
      const point = nearestEdge(desired, candidate.box);
      const d = distance(desired, point);
      if (d < gap && distance(point, root) < reach) {
        nearest = point;
        gap = d;
      }
    }
    return nearest;
  };
  const delta = subtract(m.target, spider.body);
  const remaining = Math.max(0.075, 1.35 - m.time);
  if (distance(spider.body, m.target) > Math.max(26, remaining * 95)) {
    stepSpiderWithVelocity(spider, multiply(delta, 1 / remaining), dt, { anchor });
  } else updateSpider(spider, m.target, dt, { anchor, speedMultiplier: m.user ? 1.65 : 1.45 });
  if (distance(spider.body, m.target) >= 19 * spider.scale && m.time < 1.35) return false;
  facePoint(spider, center, 1);
  spider.velocity = { x: 0, y: 0 };
  updateSpider(spider, spider.body, 0);
  return true;
}
export function planShot(
  a: Agent,
  width: number,
  height: number,
  maxScroll: number,
  dt: number,
  link?: Box,
  wide?: Vec2,
): Shot {
  const { spider, active: m } = a;
  const { body } = spider;
  const locked = m && m.lockTime > 0;
  const alpha = 1 - Math.exp(-dt / 0.15);
  const velocity = multiply(subtract(body, a.previous), 1 / Math.max(0.001, dt));
  a.lead = lerpVec(a.lead, velocity, alpha);
  a.previous = { ...body };
  const lead = (v: number) => clamp(v * CAMERA.leadSeconds, -0.12 * height, 0.12 * height);
  const point =
    wide ??
    (link
      ? lerpVec(body, centerOf(link), 0.6)
      : locked
        ? lerpVec(body, centerOf(m.token.box), 0.5)
        : add(body, { x: lead(a.lead.x), y: lead(a.lead.y) }));
  const zoom = wide ? 1 : link || locked ? CAMERA.zoomLock : CAMERA.zoomPatrol;
  return {
    id: a.id,
    kind: m?.kind,
    activity: !a.landed ? (a.age < 0 ? 'idle' : 'rappel') : locked ? 'read' : m ? 'walk' : 'idle',
    focusY: point.y,
    goal: frameGoal(
      point,
      { x: width / 2, y: height * (locked || link || wide ? 0.5 : 0.44) },
      zoom,
      width,
      height,
      maxScroll,
    ),
    etaHarvest: etaHarvest(
      m,
      83,
      m && !m.arrived ? distance(body, m.target ?? centerOf(m.token.box)) : 0,
    ),
    harvestedAt: a.harvestedAt,
  };
}
