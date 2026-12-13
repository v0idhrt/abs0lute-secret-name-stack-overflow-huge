export interface Vec2 {
  x: number;
  y: number;
}

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const subtract = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const multiply = (v: Vec2, factor: number): Vec2 => ({ x: v.x * factor, y: v.y * factor });
export const length = (v: Vec2): number => Math.hypot(v.x, v.y);
export const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const perp = (v: Vec2): Vec2 => ({ x: -v.y, y: v.x });
export const negate = (v: Vec2): Vec2 => ({ x: -v.x, y: -v.y });
export const unit = (angle: number): Vec2 => ({ x: Math.cos(angle), y: Math.sin(angle) });
export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function normalize(v: Vec2, fallback: Vec2 = { x: 1, y: 0 }): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-8) return { x: fallback.x, y: fallback.y };
  return { x: v.x / len, y: v.y / len };
}

export function lerpVec(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function rotateVec(v: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

function saturateVec(v: Vec2, maxLen: number): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len <= maxLen || len < 1e-8) return v;
  const k = maxLen / len;
  return { x: v.x * k, y: v.y * k };
}

function quadBezier(p0: Vec2, p1: Vec2, p2: Vec2, t: number): Vec2 {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

function reflectAcrossLine(point: Vec2, lineStart: Vec2, lineEnd: Vec2): Vec2 {
  const ab = subtract(lineEnd, lineStart);
  const abLenSq = ab.x * ab.x + ab.y * ab.y;
  if (abLenSq < 1e-8) return point;
  const ap = subtract(point, lineStart);
  const proj = (ap.x * ab.x + ap.y * ab.y) / abLenSq;
  const closest = { x: lineStart.x + ab.x * proj, y: lineStart.y + ab.y * proj };
  return { x: 2 * closest.x - point.x, y: 2 * closest.y - point.y };
}

/**
 * Clean-room proportions & locomotion constants scaled ×0.76 for PoDelu's
 * compact architectural instrument silhouette:
 * Interlocking П (cephalothorax) + U (abdomen) 1:2-chamfered chassis + 8 4-segment legs.
 */
export const CRAWLER_SCALE = 0.76;

export const CRAWLER_CFG = {
  ceph: { len: 17, wid: 11, stroke: 2, chamfer: { along: 5, across: 2.5 } },
  abd: { len: 23, wid: 16, stroke: 2, gap: -3, chamfer: { along: 6, across: 3 } },
  seg: [6, 26, 24, 17] as const, // coxa, femur, patella/tibia, tarsus (ΣL = 73)
  totalReach: 73,
  fabrikReach: 67, // L1 + L2 + L3
  rootX: [6, 2.5, -1.5, -5.5] as const,
  restAngDeg: [38, 78, 112, 146] as const,
  restReach: [0.8, 0.7, 0.68, 0.76] as const,
  lineW: [2.0, 1.65, 1.35, 1.05] as const,
  beta: 0.65, // duty factor (fraction of cycle spent in stance)
  vMax: 75, // nimble px/s at scale = 1
  fixedStep: 1 / 120,
  maxSubsteps: 4,
} as const;

const TWO_PI = Math.PI * 2;
const SWING_END = TWO_PI * (1 - CRAWLER_CFG.beta); // phase in [0, SWING_END) = swing, [SWING_END, 2π) = stance
const MAX_RINGS = 12;
const MAX_TRAILS = 64;
const RING_DURATION = 0.45;
const TRAIL_DURATION = 0.9;
const TRAIL_SAMPLE_INTERVAL = 0.045;

export interface FootRing {
  x: number;
  y: number;
  age: number;
  duration: number;
  onToken: boolean;
}

export interface TrailCrumb {
  x: number;
  y: number;
  age: number;
  duration: number;
}

export interface CrawlerLeg {
  /** -1 = left, +1 = right in body frame (+x forward, +y right) */
  side: -1 | 1;
  /** 0 = front pair .. 3 = rear pair */
  index: 0 | 1 | 2 | 3;
  /** CPG + Tegotae oscillator phase in [0, 2π) */
  phase: number;
  /** True while foot is planted on the page */
  stance: boolean;
  /** Current foot position in world/document coordinates */
  foot: Vec2;
  /** Swing origin in world coordinates */
  swingFrom: Vec2;
  /** Swing target in world coordinates */
  swingTo: Vec2;
  /** Whether the foot landed on a DOM word/link/token */
  onToken: boolean;
  /** Time since last touchdown */
  plantedFor: number;
  /** 5 solved joint vertices: v0 coxa root .. v4 tarsus tip */
  joints: [Vec2, Vec2, Vec2, Vec2, Vec2];
  /** Accumulator for emitting fading trail micro-glyphs while airborne */
  trailTimer: number;
}

export interface Spider {
  /** Cephalothorax center in world/document coordinates */
  body: Vec2;
  /** Linear velocity (px/s) */
  velocity: Vec2;
  /** Cephalothorax heading (rad) */
  heading: number;
  /** Angular velocity (rad/s) */
  angularVelocity: number;
  /** Damped abdomen yaw (rad) */
  abdHeading: number;
  /** Abdomen yaw including subtle gait nod (rad) */
  abdHeadingNod: number;
  /** Spine joint position between ceph and abdomen */
  spine: Vec2;
  /** Abdomen center in world coordinates */
  abdCenter: Vec2;
  /** Optical eye world position (at 70% of ceph length) */
  eye: Vec2;
  /** Scale factor (1.0 on desktop, ~0.8 on narrow viewports) */
  scale: number;
  /** Total simulated seconds */
  elapsed: number;
  /** Fixed-step accumulator */
  accumulator: number;
  /** Rest-pose foot centroid offset in body frame */
  restCentroidOffset: Vec2;
  /** 8 legs: 4 left (-1, 0..3), 4 right (+1, 0..3) */
  legs: CrawlerLeg[];
  /** Expanding radar rings on touchdown (max 12) */
  rings: FootRing[];
  /** Fading micro-glyph crumbs along swinging tarsus tips (max 64) */
  trails: TrailCrumb[];
}

export interface SpiderStepEnv {
  /** Optional foothold snap (e.g. to nearby DOM word/link/token) */
  anchor?: FootAnchor;
  /** Optional text baseline snap within ±5px */
  snapToBaseline?: (y: number, radius?: number) => number;
  /** Speed multiplier (e.g. 1.5 when stream already completed) */
  speedMultiplier?: number;
}

export type FootAnchor = (desired: Vec2, root: Vec2, reach: number) => Vec2 | undefined;

export interface SolvedLegPose {
  side: -1 | 1;
  index: 0 | 1 | 2 | 3;
  joints: [Vec2, Vec2, Vec2, Vec2, Vec2];
  root: Vec2;
  foot: Vec2;
  planted: boolean;
  onToken: boolean;
  stepping: boolean;
  swingProgress: number;
  plantedFor: number;
}

export interface FabrikOptions {
  /** Previous joint positions (warm start gives organic whip during stepping) */
  prev?: readonly Vec2[];
  /** Body center (used to bias knee outward away from chassis) */
  body?: Vec2;
  /** Unit forward heading vector (used to bias knee slightly backward) */
  headingVec?: Vec2;
  /** Fallback outward unit direction when target coincides with v1 */
  fallbackDir?: Vec2;
  /** Maximum iterations (default 10) */
  maxIterations?: number;
}

export interface FabrikResult {
  joints: [Vec2, Vec2, Vec2, Vec2, Vec2];
  bendSide: number;
  tipError: number;
}

function legRestDirLocal(side: -1 | 1, index: 0 | 1 | 2 | 3): Vec2 {
  const rad = (CRAWLER_CFG.restAngDeg[index] * Math.PI) / 180;
  return { x: Math.cos(rad), y: side * Math.sin(rad) };
}

function legRootWorld(
  body: Vec2,
  heading: number,
  scale: number,
  side: -1 | 1,
  index: 0 | 1 | 2 | 3,
): Vec2 {
  const local = {
    x: CRAWLER_CFG.rootX[index] * scale,
    y: side * (CRAWLER_CFG.ceph.wid * 0.5) * scale,
  };
  return add(body, rotateVec(local, heading));
}

function legRestWorld(
  body: Vec2,
  heading: number,
  scale: number,
  side: -1 | 1,
  index: 0 | 1 | 2 | 3,
): Vec2 {
  const v0 = legRootWorld(body, heading, scale, side, index);
  const dir = rotateVec(legRestDirLocal(side, index), heading);
  const reach = CRAWLER_CFG.restReach[index] * CRAWLER_CFG.totalReach * scale;
  return add(v0, multiply(dir, reach));
}

function legCoxaEnd(
  v0: Vec2,
  heading: number,
  scale: number,
  side: -1 | 1,
  index: 0 | 1 | 2 | 3,
): Vec2 {
  const dir = rotateVec(legRestDirLocal(side, index), heading);
  return add(v0, multiply(dir, CRAWLER_CFG.seg[0] * scale));
}

/**
 * Target CPG phase φ*(side, k) implementing alternating-tetrapod contralateral
 * anti-phase (π) and an ipsilateral back-to-front metachronal wave.
 */
export function targetCpgPhase(side: -1 | 1, index: 0 | 1 | 2 | 3): number {
  const raw = (side < 0 ? Math.PI : 0) + index * (Math.PI - 0.15 * Math.PI);
  return ((raw % TWO_PI) + TWO_PI) % TWO_PI;
}

/**
 * Biased 2D FABRIK solver for a 4-segment (5-vertex) spider leg where v0 -> v1 is
 * the rigid coxa stub and [v1, v2, v3, v4] is solved for segment lengths L[1..3].
 *
 * Guarantees finite coordinates at D = 0 and D > R3, preserves a consistent outward
 * arch side without zig-zagging, and maintains exact segment lengths.
 */
export function solveFabrikChain(
  v0: Vec2,
  v1: Vec2,
  targetFoot: Vec2,
  segLengths: readonly [number, number, number, number],
  options: FabrikOptions = {},
): FabrikResult {
  const l1 = segLengths[1];
  const l2 = segLengths[2];
  const l3 = segLengths[3];
  const r3 = l1 + l2 + l3;
  const coxaDir = normalize(subtract(v1, v0), options.fallbackDir ?? { x: 1, y: 0 });
  const headingVec = options.headingVec ? normalize(options.headingVec) : { x: 1, y: 0 };
  const body = options.body ?? v0;

  const rawDelta = subtract(targetFoot, v1);
  let distToGoal = length(rawDelta);
  const dir = distToGoal > 1e-6 ? multiply(rawDelta, 1 / distToGoal) : coxaDir;
  const maxReach = 0.995 * r3;
  const goal = distToGoal > maxReach ? add(v1, multiply(dir, maxReach)) : { ...targetFoot };
  if (distToGoal > maxReach) distToGoal = maxReach;

  const mid = lerpVec(v1, goal, 0.5);
  let normal = perp(dir);
  const outwardFromBody = subtract(mid, body);
  if (dot(normal, outwardFromBody) < 0) normal = negate(normal);
  // Bias slightly backward along body axis for authentic arachnid knee silhouette
  const biased = add(normal, multiply(headingVec, -0.35));
  normal = normalize(biased, normal);
  // Ensure normal still has a clear perpendicular component relative to dir
  if (Math.abs(cross(normal, dir)) < 0.15) {
    normal = perp(dir);
    if (dot(normal, outwardFromBody) < 0) normal = negate(normal);
  }

  const archPeak = 0.45 * Math.sqrt(Math.max(0, r3 * r3 - distToGoal * distToGoal));
  const ctrl = add(mid, multiply(normal, 2 * archPeak));
  const t1 = l1 / r3;
  const t2 = (l1 + l2) / r3;

  const ideal2 = quadBezier(v1, ctrl, goal, t1);
  const ideal3 = quadBezier(v1, ctrl, goal, t2);
  const rawSide = Math.sign(cross(subtract(ctrl, v1), dir));
  const bendSide = rawSide === 0 ? 1 : rawSide;

  let j2 = options.prev?.[2] ? lerpVec(options.prev[2], ideal2, 0.5) : ideal2;
  let j3 = options.prev?.[3] ? lerpVec(options.prev[3], ideal3, 0.5) : ideal3;
  let j4 = { ...goal };

  // Keep warm-started seed on the chosen bend side before iterating
  if (distToGoal > 1e-4) {
    if (Math.sign(cross(subtract(j2, v1), subtract(goal, v1))) === -bendSide) {
      j2 = ideal2;
    }
    if (Math.sign(cross(subtract(j3, v1), subtract(goal, v1))) === -bendSide) {
      j3 = ideal3;
    }
  }

  const maxIterations = options.maxIterations ?? 12;
  const chordDir = distToGoal > 1e-4 ? dir : coxaDir;
  const bendNormal =
    cross(perp(chordDir), chordDir) * bendSide > 0 ? perp(chordDir) : negate(perp(chordDir));

  for (let iter = 0; iter < maxIterations; iter++) {
    // Backward pass from goal to v1
    j4 = { ...goal };
    j3 = add(j4, multiply(normalize(subtract(j3, j4), bendNormal), l3));
    j2 = add(j3, multiply(normalize(subtract(j2, j3), negate(chordDir)), l2));

    // Forward pass from fixed v1 to v4
    j2 = add(v1, multiply(normalize(subtract(j2, v1), bendNormal), l1));
    j3 = add(j2, multiply(normalize(subtract(j3, j2), chordDir), l2));
    j4 = add(j3, multiply(normalize(subtract(j4, j3), chordDir), l3));

    // Enforce single-sided arch (no zig-zag flips)
    let flipped = false;
    if (distToGoal > 1e-3) {
      const chord = subtract(goal, v1);
      if (Math.sign(cross(subtract(j2, v1), chord)) === -bendSide) {
        j2 = reflectAcrossLine(j2, v1, goal);
        flipped = true;
      }
      if (Math.sign(cross(subtract(j3, v1), chord)) === -bendSide) {
        j3 = reflectAcrossLine(j3, v1, goal);
        flipped = true;
      }
    }

    if (!flipped && distance(j4, goal) < 0.08) break;
  }

  // Final segment-length-preserving guarantee if last iteration flipped a single vertex
  if (distToGoal > 1e-3) {
    const chord = subtract(goal, v1);
    const s2 = Math.sign(cross(subtract(j2, v1), chord));
    const s3 = Math.sign(cross(subtract(j3, v1), chord));
    if (s2 === -bendSide && s3 === -bendSide) {
      j2 = reflectAcrossLine(j2, v1, goal);
      j3 = reflectAcrossLine(j3, v1, goal);
      j4 = reflectAcrossLine(j4, v1, goal);
    } else if (s2 === -bendSide || s3 === -bendSide) {
      // Do one clean pass from the ideal curve so both bend side and exact lengths hold
      j2 = ideal2;
      j3 = ideal3;
      for (let iter = 0; iter < 10; iter++) {
        j4 = { ...goal };
        j3 = add(j4, multiply(normalize(subtract(j3, j4), bendNormal), l3));
        j2 = add(j3, multiply(normalize(subtract(j2, j3), negate(chordDir)), l2));
        j2 = add(v1, multiply(normalize(subtract(j2, v1), bendNormal), l1));
        j3 = add(j2, multiply(normalize(subtract(j3, j2), chordDir), l2));
        j4 = add(j3, multiply(normalize(subtract(j4, j3), chordDir), l3));
        if (distance(j4, goal) < 0.08) break;
      }
    }
  }

  const joints: [Vec2, Vec2, Vec2, Vec2, Vec2] = [{ ...v0 }, { ...v1 }, j2, j3, j4];
  return {
    joints,
    bendSide,
    tipError: distance(j4, goal),
  };
}

function updateDerivedChassis(spider: Spider): void {
  const s = spider.scale;
  const hdg = unit(spider.heading);
  spider.spine = subtract(spider.body, multiply(hdg, CRAWLER_CFG.ceph.len * 0.5 * s));
  const l1Phase = spider.legs[0]?.phase ?? 0;
  spider.abdHeadingNod = spider.abdHeading + 0.05 * Math.sin(l1Phase);
  const abdOffset = (CRAWLER_CFG.abd.gap + CRAWLER_CFG.abd.len * 0.5) * s;
  spider.abdCenter = subtract(spider.spine, multiply(unit(spider.abdHeadingNod), abdOffset));
  // Optical eye sits just inside the front П-crossbar (+0.26 * len from center)
  spider.eye = add(spider.body, multiply(hdg, CRAWLER_CFG.ceph.len * 0.26 * s));
}

function solveAllLegs(spider: Spider): void {
  const s = spider.scale;
  const segLengths: [number, number, number, number] = [
    CRAWLER_CFG.seg[0] * s,
    CRAWLER_CFG.seg[1] * s,
    CRAWLER_CFG.seg[2] * s,
    CRAWLER_CFG.seg[3] * s,
  ];
  const hdg = unit(spider.heading);
  const maxTotal = CRAWLER_CFG.totalReach * s;

  for (const leg of spider.legs) {
    const v0 = legRootWorld(spider.body, spider.heading, s, leg.side, leg.index);
    const v1 = legCoxaEnd(v0, spider.heading, s, leg.side, leg.index);
    const restDir = rotateVec(legRestDirLocal(leg.side, leg.index), spider.heading);

    // Clamp kinematic foot within reachable band of v1 while keeping planted feet exact
    let targetFoot = leg.foot;
    const fromRoot = subtract(targetFoot, v0);
    const rootDist = length(fromRoot);
    if (rootDist > maxTotal * 0.99) {
      targetFoot = add(v0, multiply(normalize(fromRoot, restDir), maxTotal * 0.99));
    }

    const solved = solveFabrikChain(v0, v1, targetFoot, segLengths, {
      prev: leg.joints,
      body: spider.body,
      headingVec: hdg,
      fallbackDir: restDir,
      maxIterations: 8,
    });
    leg.joints = solved.joints;
  }
}

export function createSpider(body: Vec2, scale = 1, initialPhases?: readonly number[]): Spider {
  const heading = 0;
  const legs: CrawlerLeg[] = [];
  let sumLocalX = 0;
  let sumLocalY = 0;
  let legIdx = 0;

  for (const side of [-1, 1] as const) {
    for (const index of [0, 1, 2, 3] as const) {
      const rest = legRestWorld(body, heading, scale, side, index);
      sumLocalX += (rest.x - body.x) / scale;
      sumLocalY += (rest.y - body.y) / scale;
      const v0 = legRootWorld(body, heading, scale, side, index);
      const v1 = legCoxaEnd(v0, heading, scale, side, index);
      const rawPhase = initialPhases?.[legIdx] ?? targetCpgPhase(side, index);
      const phase = ((rawPhase % TWO_PI) + TWO_PI) % TWO_PI;
      // Start all feet planted in rest pose unless explicit initial phases place a leg in swing
      const stance = initialPhases ? phase >= SWING_END : true;
      const initialPhase = initialPhases
        ? phase
        : SWING_END + (targetCpgPhase(side, index) / TWO_PI) * (TWO_PI - SWING_END);
      legs.push({
        side,
        index,
        phase: initialPhase,
        stance,
        foot: { ...rest },
        swingFrom: { ...rest },
        swingTo: { ...rest },
        onToken: false,
        plantedFor: 1,
        joints: [v0, v1, lerpVec(v1, rest, 0.35), lerpVec(v1, rest, 0.7), { ...rest }],
        trailTimer: 0,
      });
      legIdx++;
    }
  }

  const spider: Spider = {
    body: { ...body },
    velocity: { x: 0, y: 0 },
    heading,
    angularVelocity: 0,
    abdHeading: heading,
    abdHeadingNod: heading,
    spine: { ...body },
    abdCenter: { ...body },
    eye: { ...body },
    scale,
    elapsed: 0,
    accumulator: 0,
    restCentroidOffset: { x: -sumLocalX / 8, y: -sumLocalY / 8 },
    legs,
    rings: [],
    trails: [],
  };

  updateDerivedChassis(spider);
  solveAllLegs(spider);
  return spider;
}

function computeSwingTarget(
  spider: Spider,
  leg: CrawlerLeg,
  freq: number,
  swingDuration: number,
  env?: SpiderStepEnv,
): { point: Vec2; onToken: boolean } {
  const s = spider.scale;
  const speed = length(spider.velocity);
  const velDir = speed > 1e-3 ? multiply(spider.velocity, 1 / speed) : unit(spider.heading);
  const predictedBody = add(spider.body, multiply(spider.velocity, swingDuration * 0.55));
  const predictedHeading = spider.heading + spider.angularVelocity * swingDuration * 0.35;
  const restPredicted = legRestWorld(predictedBody, predictedHeading, s, leg.side, leg.index);

  const stride = freq > 1e-4 ? (speed * CRAWLER_CFG.beta) / freq : 0;
  const lead = Math.min(stride * 0.5, 0.28 * CRAWLER_CFG.totalReach * s);
  let desired = add(restPredicted, multiply(velDir, lead));

  if (env?.snapToBaseline) {
    desired = { x: desired.x, y: env.snapToBaseline(desired.y, 4 * s) };
  }

  const v0Pred = legRootWorld(predictedBody, predictedHeading, s, leg.side, leg.index);
  const maxReach = 0.92 * CRAWLER_CFG.totalReach * s;
  let onToken = false;

  if (env?.anchor) {
    const anchored = env.anchor(desired, v0Pred, maxReach);
    if (anchored) {
      desired = anchored;
      onToken = true;
    }
  }

  // Clamp swing target strictly inside safe leg reach from current and predicted root
  const v0Now = legRootWorld(spider.body, spider.heading, s, leg.side, leg.index);
  const dNow = subtract(desired, v0Now);
  if (length(dNow) > maxReach) {
    desired = add(v0Now, multiply(normalize(dNow), maxReach));
  }

  return { point: desired, onToken };
}

function pushRing(spider: Spider, x: number, y: number, onToken: boolean): void {
  spider.rings.push({ x, y, age: 0, duration: RING_DURATION, onToken });
  if (spider.rings.length > MAX_RINGS) {
    spider.rings.splice(0, spider.rings.length - MAX_RINGS);
  }
}

function pushTrail(spider: Spider, x: number, y: number): void {
  spider.trails.push({
    x,
    y,
    age: 0,
    duration: TRAIL_DURATION,
  });
  if (spider.trails.length > MAX_TRAILS) {
    spider.trails.splice(0, spider.trails.length - MAX_TRAILS);
  }
}

function stepPhysicsSubstep(
  spider: Spider,
  target: Vec2,
  dt: number,
  env?: SpiderStepEnv,
  forcedVelocity?: Vec2,
): void {
  const s = spider.scale;
  const totalReach = CRAWLER_CFG.totalReach * s;
  const vMax = CRAWLER_CFG.vMax * s * (env?.speedMultiplier ?? 1);

  // 1. Body spring-damper pulled toward target + centroid of planted feet
  if (forcedVelocity) {
    spider.velocity = { ...forcedVelocity };
    spider.body = add(spider.body, multiply(spider.velocity, dt));
    const speed = length(spider.velocity);
    if (speed > 1e-3) {
      const targetHeading = Math.atan2(spider.velocity.y, spider.velocity.x);
      const angAcc = 28 * wrapAngle(targetHeading - spider.heading) - 8.5 * spider.angularVelocity;
      spider.angularVelocity = clamp(spider.angularVelocity + angAcc * dt, -3, 3);
      spider.heading = wrapAngle(spider.heading + spider.angularVelocity * dt);
    } else {
      spider.angularVelocity *= Math.exp(-12 * dt);
    }
  } else {
    let csX = 0;
    let csY = 0;
    let stanceCount = 0;
    for (const leg of spider.legs) {
      if (leg.stance) {
        csX += leg.foot.x;
        csY += leg.foot.y;
        stanceCount++;
      }
    }
    const centroid =
      stanceCount > 0 ? { x: csX / stanceCount, y: csY / stanceCount } : { ...spider.body };
    const offsetWorld = rotateVec(multiply(spider.restCentroidOffset, s), spider.heading);
    const toTarget = subtract(target, spider.body);
    const targetDist = length(toTarget);

    const kT = 9;
    const kC = 5;
    const cB = 7;

    if (targetDist < 0.75 * s && length(spider.velocity) < 3.5 * s) {
      spider.velocity = multiply(spider.velocity, Math.exp(-16 * dt));
      if (length(spider.velocity) < 0.4 * s) {
        spider.velocity = { x: 0, y: 0 };
      }
    } else {
      const pullTarget = multiply(saturateVec(toTarget, 60 * s), kT);
      const pullFeet = multiply(subtract(add(centroid, offsetWorld), spider.body), kC);
      const damping = multiply(spider.velocity, -cB);
      const accel = add(add(pullTarget, pullFeet), damping);
      spider.velocity = saturateVec(add(spider.velocity, multiply(accel, dt)), vMax);
      spider.body = add(spider.body, multiply(spider.velocity, dt));
    }

    const speed = length(spider.velocity);
    const headingGoal =
      speed > 8 * s
        ? Math.atan2(spider.velocity.y, spider.velocity.x)
        : targetDist > 4 * s
          ? Math.atan2(toTarget.y, toTarget.x)
          : spider.heading;
    const angAcc = 28 * wrapAngle(headingGoal - spider.heading) - 8.5 * spider.angularVelocity;
    spider.angularVelocity = clamp(spider.angularVelocity + angAcc * dt, -3, 3);
    spider.heading = wrapAngle(spider.heading + spider.angularVelocity * dt);
  }

  // Abdomen damped yaw lag (Ijspeert-inspired spine articulation)
  spider.abdHeading = wrapAngle(
    spider.abdHeading + wrapAngle(spider.heading - spider.abdHeading) * (1 - Math.exp(-dt / 0.22)),
  );

  // 2. Tegotae + CPG phase oscillators
  const speed = length(spider.velocity);
  const headingVec = unit(spider.heading);
  const moving = speed >= 4 * s;
  const freq = moving ? 0.5 + 0.9 * Math.min(1, speed / Math.max(1, vMax)) : 0;
  const baseOmega = TWO_PI * freq;
  const swingOmegaIdle = Math.max(12, TWO_PI * 0.9);
  const sigma = 3.2; // Tegotae local ground-reaction feedback
  const kappa = moving ? 2.4 * (freq / 1.4) : 0; // CPG coupling prior

  // Compute local ground-reaction proxy N_i per side
  const gLoad = new Array<number>(8).fill(0);
  const sideLoadSum = { left: 0, right: 0 };
  for (let i = 0; i < 8; i++) {
    const leg = spider.legs[i];
    if (!leg?.stance) continue;
    const rel = subtract(leg.foot, spider.body);
    const behind = Math.max(0, -dot(rel, headingVec) - 0.15 * totalReach);
    const g = clamp(1 - behind / (0.5 * totalReach), 0, 1);
    gLoad[i] = g;
    if (leg.side < 0) sideLoadSum.left += g;
    else sideLoadSum.right += g;
  }

  const phases = spider.legs.map((l) => l.phase);
  const targetPhases = spider.legs.map((l) => targetCpgPhase(l.side, l.index));

  for (let i = 0; i < 8; i++) {
    const leg = spider.legs[i];
    if (!leg) continue;
    const v0 = legRootWorld(spider.body, spider.heading, s, leg.side, leg.index);
    const rest = legRestWorld(spider.body, spider.heading, s, leg.side, leg.index);
    const rootDist = distance(leg.foot, v0);
    const restDist = CRAWLER_CFG.restReach[leg.index] * totalReach;
    const sideTotal = leg.side < 0 ? sideLoadSum.left : sideLoadSum.right;
    const nLoad = leg.stance ? (0.5 * (gLoad[i] ?? 0)) / Math.max(1e-3, sideTotal) : 0;

    // Count currently planted legs so Tegotae can prevent too many simultaneous swings
    let plantedNow = 0;
    for (const other of spider.legs) {
      if (other.stance) plantedNow++;
    }

    let dPhi = 0;
    if (!leg.stance) {
      // Swinging legs ALWAYS finish their swing promptly (even when body stops)
      let coupling = 0;
      if (moving) {
        const opp = i < 4 ? i + 4 : i - 4;
        const neighbors = [opp];
        if (leg.index > 0) neighbors.push(i - 1);
        if (leg.index < 3) neighbors.push(i + 1);
        for (const j of neighbors) {
          coupling += Math.sin(
            (phases[j] ?? 0) - leg.phase - ((targetPhases[j] ?? 0) - (targetPhases[i] ?? 0)),
          );
        }
      }
      const wSw = moving ? baseOmega : swingOmegaIdle;
      dPhi = Math.max(moving ? baseOmega * 0.55 : swingOmegaIdle, wSw + kappa * coupling);
    } else if (moving) {
      // Stance phase during motion: CPG coupling + Tegotae ground-reaction feedback + stretch reflex
      const opp = i < 4 ? i + 4 : i - 4;
      const neighbors = [opp];
      if (leg.index > 0) neighbors.push(i - 1);
      if (leg.index < 3) neighbors.push(i + 1);
      let coupling = 0;
      for (const j of neighbors) {
        coupling += Math.sin(
          (phases[j] ?? 0) - leg.phase - ((targetPhases[j] ?? 0) - (targetPhases[i] ?? 0)),
        );
      }
      // Map stance phase [SWING_END, 2π) to [π, 2π) so cos ≈ -1 after touchdown and +1 before lift-off
      const stanceProgress = clamp((leg.phase - SWING_END) / (TWO_PI - SWING_END), 0, 1);
      const stanceAngle = Math.PI + stanceProgress * Math.PI;
      const tegotae = -sigma * nLoad * Math.cos(stanceAngle);
      const reflex = rootDist > 1.15 * restDist ? 8 : 0;
      dPhi = Math.max(0, baseOmega + tegotae + kappa * coupling + reflex);

      // Stability guard: if only 4 legs are planted, hold non-overstretched stance legs before lift-off
      if (plantedNow <= 4 && leg.phase + dPhi * dt >= TWO_PI && rootDist < 0.94 * totalReach) {
        dPhi = 0;
      }
    } else {
      // Idle settle: freeze phase once near rest; re-step stretched legs quickly one at a time
      const distFromRest = distance(leg.foot, rest);
      if (distFromRest > 10.5 * s && plantedNow === 8) {
        dPhi = 14;
      } else {
        dPhi = 0;
      }
    }

    const prevPhase = leg.phase;
    let nextPhase = prevPhase + dPhi * dt;

    // Hard reach safety: force lift-off before any planted foot can ever exceed ΣL from root
    const forceLift = leg.stance && rootDist >= 0.96 * totalReach;

    if (!leg.stance && nextPhase >= SWING_END) {
      // Touchdown
      leg.stance = true;
      leg.foot = { ...leg.swingTo };
      // Clamp landed foot strictly within ΣL
      const toLanded = subtract(leg.foot, v0);
      if (length(toLanded) > 0.97 * totalReach) {
        leg.foot = add(v0, multiply(normalize(toLanded), 0.97 * totalReach));
      }
      leg.plantedFor = 0;
      pushRing(spider, leg.foot.x, leg.foot.y, leg.onToken);
    } else if (leg.stance && (nextPhase >= TWO_PI || forceLift)) {
      // Lift-off
      nextPhase = forceLift ? 0 : nextPhase - TWO_PI;
      leg.stance = false;
      leg.swingFrom = { ...leg.foot };
      const swDur = SWING_END / Math.max(baseOmega, swingOmegaIdle);
      const computed = computeSwingTarget(spider, leg, Math.max(freq, 0.5), swDur, env);
      leg.swingTo = computed.point;
      leg.onToken = computed.onToken;
      leg.trailTimer = 0;
    }

    leg.phase = ((nextPhase % TWO_PI) + TWO_PI) % TWO_PI;

    if (leg.stance) {
      leg.plantedFor += dt;
      // Guarantee invariant 4: no planted foot ever exceeds ΣL from its root
      const delta = subtract(leg.foot, v0);
      if (length(delta) > 0.99 * totalReach) {
        leg.foot = add(v0, multiply(normalize(delta), 0.99 * totalReach));
      }
    } else {
      // Blend moving target during swing for responsive turning
      if (moving) {
        const swDur = SWING_END / Math.max(baseOmega, swingOmegaIdle);
        const updated = computeSwingTarget(spider, leg, freq, swDur, env);
        leg.swingTo = lerpVec(leg.swingTo, updated.point, 0.2);
        leg.onToken = updated.onToken;
      }
      const sProg = clamp(leg.phase / SWING_END, 0, 1);
      const eased = sProg * sProg * (3 - 2 * sProg);
      const outward = rotateVec(legRestDirLocal(leg.side, leg.index), spider.heading);
      leg.foot = add(
        lerpVec(leg.swingFrom, leg.swingTo, eased),
        multiply(outward, 3.8 * s * Math.sin(Math.PI * sProg)),
      );
      leg.trailTimer += dt;
      if (leg.trailTimer >= TRAIL_SAMPLE_INTERVAL) {
        leg.trailTimer -= TRAIL_SAMPLE_INTERVAL;
        pushTrail(spider, leg.foot.x, leg.foot.y);
      }
    }
  }

  ageSpiderEffects(spider, dt);
}

// Once planted, a reading spider only needs its short-lived trail and ring effects.
export function ageSpiderEffects(spider: Spider, dt: number) {
  // Age rings and trail crumbs
  for (let i = spider.rings.length - 1; i >= 0; i--) {
    const ring = spider.rings[i];
    if (!ring) continue;
    ring.age += dt;
    if (ring.age >= ring.duration) spider.rings.splice(i, 1);
  }
  for (let i = spider.trails.length - 1; i >= 0; i--) {
    const crumb = spider.trails[i];
    if (!crumb) continue;
    crumb.age += dt;
    if (crumb.age >= crumb.duration) spider.trails.splice(i, 1);
  }

  spider.elapsed += dt;
}

/**
 * Advances the spider simulation using a fixed 1/120s accumulator (max 4 substeps/frame).
 * Accepts either a legacy FootAnchor callback or the full SpiderStepEnv object.
 */
export function updateSpider(
  spider: Spider,
  target: Vec2,
  delta: number,
  envOrAnchor?: SpiderStepEnv | FootAnchor,
): void {
  const dt = clamp(delta, 0, 0.05);
  const env: SpiderStepEnv | undefined =
    typeof envOrAnchor === 'function' ? { anchor: envOrAnchor } : envOrAnchor;

  if (dt <= 0) {
    updateDerivedChassis(spider);
    solveAllLegs(spider);
    return;
  }

  spider.accumulator += dt;
  let steps = 0;
  while (spider.accumulator >= CRAWLER_CFG.fixedStep && steps < CRAWLER_CFG.maxSubsteps) {
    stepPhysicsSubstep(spider, target, CRAWLER_CFG.fixedStep, env);
    spider.accumulator -= CRAWLER_CFG.fixedStep;
    steps++;
  }
  if (steps === 0) {
    stepPhysicsSubstep(spider, target, dt, env);
    spider.accumulator = 0;
  }
  // Fixed substeps use foot positions only. Solve the visible pose once per frame.
  updateDerivedChassis(spider);
  solveAllLegs(spider);
}

/**
 * Deterministic constant-velocity drive helper for gait analysis & invariant tests.
 */
export function stepSpiderWithVelocity(
  spider: Spider,
  velocity: Vec2,
  delta: number,
  env?: SpiderStepEnv,
): void {
  const dt = clamp(delta, 0, 0.05);
  if (dt <= 0) return;
  spider.accumulator += dt;
  let steps = 0;
  while (spider.accumulator >= CRAWLER_CFG.fixedStep && steps < CRAWLER_CFG.maxSubsteps) {
    stepPhysicsSubstep(spider, spider.body, CRAWLER_CFG.fixedStep, env, velocity);
    spider.accumulator -= CRAWLER_CFG.fixedStep;
    steps++;
  }
  if (steps === 0) {
    stepPhysicsSubstep(spider, spider.body, dt, env, velocity);
    spider.accumulator = 0;
  }
  // Fixed substeps use foot positions only. Solve the visible pose once per frame.
  updateDerivedChassis(spider);
  solveAllLegs(spider);
}

/**
 * Shifts the entire spider body, legs, joints, rings, and trails vertically
 * when preserving viewport position across page transitions.
 */
export function shiftSpiderY(spider: Spider, dy: number): void {
  if (Math.abs(dy) < 1e-6) return;
  spider.body.y += dy;
  for (const leg of spider.legs) {
    leg.foot.y += dy;
    leg.swingFrom.y += dy;
    leg.swingTo.y += dy;
    for (const joint of leg.joints) {
      joint.y += dy;
    }
  }
  for (const ring of spider.rings) ring.y += dy;
  for (const crumb of spider.trails) crumb.y += dy;
  updateDerivedChassis(spider);
}

export function gripLink(spider: Spider, topLeft: Vec2, bottomRight: Vec2) {
  for (const leg of spider.legs) {
    if (leg.index !== 0) continue;
    leg.foot = leg.side < 0 ? { ...topLeft } : { ...bottomRight };
    leg.stance = true;
    leg.onToken = true;
  }
  updateDerivedChassis(spider);
  solveAllLegs(spider);
}

export function facePoint(spider: Spider, point: Vec2, amount: number) {
  const heading = Math.atan2(point.y - spider.body.y, point.x - spider.body.x);
  spider.heading += wrapAngle(heading - spider.heading) * amount;
}

export function markArrival(spider: Spider) {
  spider.rings.length = 0;
  spider.trails.length = 0;
  for (const leg of spider.legs.filter(({ index }) => index % 2 === 0)) {
    pushRing(spider, leg.foot.x, leg.foot.y, false);
  }
}

/**
 * Returns the current solved 5-vertex pose for all 8 legs.
 */
export function spiderPose(spider: Spider): SolvedLegPose[] {
  return spider.legs.map((leg) => ({
    side: leg.side,
    index: leg.index,
    joints: leg.joints,
    root: leg.joints[0],
    foot: leg.joints[4],
    planted: leg.stance,
    onToken: leg.stance && leg.onToken,
    stepping: !leg.stance,
    swingProgress: leg.stance ? 1 : clamp(leg.phase / SWING_END, 0, 1),
    plantedFor: leg.plantedFor,
  }));
}
