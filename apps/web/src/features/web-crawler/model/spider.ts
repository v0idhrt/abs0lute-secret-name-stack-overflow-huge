export interface Vec2 {
  x: number;
  y: number;
}

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const subtract = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const multiply = (v: Vec2, factor: number): Vec2 => ({ x: v.x * factor, y: v.y * factor });
const unit = (angle: number): Vec2 => ({ x: Math.cos(angle), y: Math.sin(angle) });
export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function solveLegIK(hip: Vec2, target: Vec2, femur: number, tibia: number, side: number) {
  const reach = distance(hip, target);
  const angle = reach === 0 ? 0 : Math.atan2(target.y - hip.y, target.x - hip.x);
  const length = clamp(reach, Math.abs(femur - tibia) + 0.001, femur + tibia - 0.001);
  const bend = Math.acos(
    clamp((femur ** 2 + length ** 2 - tibia ** 2) / (2 * femur * length), -1, 1),
  );
  return {
    knee: add(hip, multiply(unit(angle + side * bend), femur)),
    toe: add(hip, multiply(unit(angle), length)),
  };
}

const HIP_FORWARD = [13, 5, -4, -12];
const FOOT_FORWARD = [32, 15, -12, -31];
const FOOT_OUTWARD = [20, 34, 34, 21];
const FEMUR = 22;
const TIBIA = 25;
const STEP_SECONDS = 0.16;

interface LegStep {
  from: Vec2;
  to: Vec2;
  onBlock: boolean;
  elapsed: number;
}

interface Leg {
  side: number;
  index: number;
  group: number;
  foot: Vec2;
  onBlock: boolean;
  plantedFor: number;
  step?: LegStep;
}

export interface Spider {
  body: Vec2;
  heading: number;
  scale: number;
  elapsed: number;
  gaitElapsed: number;
  group: number;
  legs: Leg[];
}

export type FootAnchor = (desired: Vec2, hip: Vec2, reach: number) => Vec2 | undefined;

function localPoint(spider: Spider, ahead: number, outward: number): Vec2 {
  return add(
    spider.body,
    multiply(
      add(
        multiply(unit(spider.heading), ahead),
        multiply(unit(spider.heading + Math.PI / 2), outward),
      ),
      spider.scale,
    ),
  );
}

export function createSpider(body: Vec2, scale = 1): Spider {
  const spider: Spider = {
    body,
    scale,
    heading: 0,
    elapsed: 0,
    gaitElapsed: 0,
    group: 0,
    legs: [],
  };
  for (const side of [-1, 1]) {
    for (let index = 0; index < 4; index++) {
      spider.legs.push({
        side,
        index,
        group: (index + Number(side > 0)) % 2,
        foot: localPoint(spider, FOOT_FORWARD[index], side * FOOT_OUTWARD[index]),
        onBlock: false,
        plantedFor: 1,
      });
    }
  }
  return spider;
}

function hipOf(spider: Spider, leg: Leg) {
  return localPoint(spider, HIP_FORWARD[leg.index], leg.side * 7);
}

export function updateSpider(spider: Spider, target: Vec2, delta: number, anchor?: FootAnchor) {
  const dt = clamp(delta, 0, 0.032);
  const remaining = distance(spider.body, target);
  const moving = remaining > 0.5;
  if (moving) {
    const direction = subtract(target, spider.body);
    const turn = Math.atan2(direction.y, direction.x) - spider.heading;
    spider.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * dt));
    const speed = clamp(remaining * 6, 30, 175) * spider.scale;
    spider.body = add(
      spider.body,
      multiply(direction, Math.min(remaining, speed * dt) / remaining),
    );
  }
  spider.elapsed += dt;
  spider.gaitElapsed += dt;
  for (const leg of spider.legs) {
    leg.plantedFor += dt;
    if (!leg.step) continue;
    leg.step.elapsed += dt;
    if (leg.step.elapsed < STEP_SECONDS) continue;
    leg.foot = leg.step.to;
    leg.onBlock = leg.step.onBlock;
    leg.step = undefined;
    leg.plantedFor = 0;
  }

  if (spider.gaitElapsed >= STEP_SECONDS && !spider.legs.some(({ step }) => step)) {
    spider.gaitElapsed = 0;
    spider.group = 1 - spider.group;
  }

  const reach = (FEMUR + TIBIA) * spider.scale;
  for (const leg of spider.legs) {
    if (leg.step || leg.group !== spider.group || spider.gaitElapsed > 0.06) continue;
    const hip = hipOf(spider, leg);
    const desired = localPoint(
      spider,
      FOOT_FORWARD[leg.index] + (moving ? 4 : 0),
      leg.side * FOOT_OUTWARD[leg.index],
    );
    const planted = anchor?.(desired, hip, reach * 0.84);
    const next = planted ?? desired;
    if (distance(leg.foot, next) > 11 * spider.scale || distance(leg.foot, hip) > reach * 0.85) {
      leg.step = { from: leg.foot, to: next, onBlock: Boolean(planted), elapsed: 0 };
    }
  }
}

export function spiderPose(spider: Spider) {
  return spider.legs.map((leg) => {
    const hip = hipOf(spider, leg);
    const t = leg.step ? clamp(leg.step.elapsed / STEP_SECONDS, 0, 1) : 0;
    const eased = t * t * (3 - 2 * t);
    const foot = leg.step
      ? add(add(leg.step.from, multiply(subtract(leg.step.to, leg.step.from), eased)), {
          x: 0,
          y: -Math.sin(Math.PI * t) * 6 * spider.scale,
        })
      : leg.foot;
    const { knee, toe } = solveLegIK(
      hip,
      foot,
      FEMUR * spider.scale,
      TIBIA * spider.scale,
      leg.side,
    );
    return {
      hip,
      knee,
      toe,
      planted: !leg.step && leg.onBlock && distance(toe, foot) < 0.01,
      plantedFor: leg.plantedFor,
      stepping: Boolean(leg.step),
    };
  });
}
