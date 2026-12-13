import { describe, expect, it } from 'vitest';
import {
  CRAWLER_CFG,
  createSpider,
  cross,
  distance,
  solveFabrikChain,
  spiderPose,
  stepSpiderWithVelocity,
  subtract,
  updateSpider,
  wrapAngle,
} from './spider';

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('crawler spider v2 (FABRIK + Tegotae/CPG)', () => {
  it('Invariant 1 (FABRIK): 1000 random targets with D <= 0.98R preserve segment lengths, tip accuracy, and bend side', () => {
    const rng = mulberry32(4207);
    const v0 = { x: 100, y: 120 };
    const v1 = { x: 100 + CRAWLER_CFG.seg[0], y: 120 };
    const seg = CRAWLER_CFG.seg;
    const r3 = CRAWLER_CFG.fabrikReach;

    // Also verify degenerate D = 0 and unreachable D > R3 targets stay finite
    for (const edgeTarget of [v1, { x: v1.x + 250, y: v1.y - 180 }]) {
      const edge = solveFabrikChain(v0, v1, edgeTarget, seg, {
        body: { x: 92, y: 120 },
        headingVec: { x: 1, y: 0 },
      });
      for (const joint of edge.joints) {
        expect(Number.isFinite(joint.x)).toBe(true);
        expect(Number.isFinite(joint.y)).toBe(true);
      }
      expect(distance(edge.joints[1], edge.joints[2])).toBeCloseTo(seg[1], 1);
      expect(distance(edge.joints[2], edge.joints[3])).toBeCloseTo(seg[2], 1);
      expect(distance(edge.joints[3], edge.joints[4])).toBeCloseTo(seg[3], 1);
    }

    for (let i = 0; i < 1000; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = (0.08 + rng() * 0.9) * r3;
      const target = {
        x: v1.x + Math.cos(angle) * radius,
        y: v1.y + Math.sin(angle) * radius,
      };
      const result = solveFabrikChain(v0, v1, target, seg, {
        body: { x: 92, y: 112 },
        headingVec: { x: 1, y: 0 },
      });
      const [j0, j1, j2, j3, j4] = result.joints;
      expect(distance(j0, j1)).toBeCloseTo(seg[0], 4);
      expect(Math.abs(distance(j1, j2) - seg[1])).toBeLessThanOrEqual(0.5);
      expect(Math.abs(distance(j2, j3) - seg[2])).toBeLessThanOrEqual(0.5);
      expect(Math.abs(distance(j3, j4) - seg[3])).toBeLessThanOrEqual(0.5);
      expect(distance(j4, target)).toBeLessThan(1.0);

      const chord = subtract(target, j1);
      const side2 = Math.sign(cross(subtract(j2, j1), chord));
      const side3 = Math.sign(cross(subtract(j3, j1), chord));
      if (side2 !== 0) expect(side2).toBe(result.bendSide);
      if (side3 !== 0) expect(side3).toBe(result.bendSide);
    }
  });

  it('Invariant 2 (Tegotae + CPG gait): 12s straight walk at 60px/s from random phases keeps >=4 feet planted in >=95% frames and contralateral anti-phase', () => {
    const rng = mulberry32(1337);
    const randomPhases = Array.from({ length: 8 }, () => rng() * Math.PI * 2);
    const spider = createSpider({ x: 80, y: 200 }, 1, randomPhases);

    const dt = 1 / 60;
    const totalFrames = 12 * 60;
    const evalStart = 8 * 60;
    let evalFrames = 0;
    let stableFrames = 0;
    const pairPhaseErrorSums = [0, 0, 0, 0];
    const touched = new Set<number>();

    for (let frame = 0; frame < totalFrames; frame++) {
      stepSpiderWithVelocity(spider, { x: 60, y: 0 }, dt);
      const pose = spiderPose(spider);
      expect(pose).toHaveLength(8);
      for (let i = 0; i < 8; i++) {
        if (pose[i]?.stepping) touched.add(i);
      }

      if (frame >= evalStart) {
        evalFrames++;
        const planted = pose.filter((leg) => leg.planted).length;
        if (planted >= 4) stableFrames++;

        for (let k = 0; k < 4; k++) {
          const leftPhase = spider.legs[k]?.phase ?? 0;
          const rightPhase = spider.legs[k + 4]?.phase ?? 0;
          const err = Math.abs(wrapAngle(rightPhase - leftPhase - Math.PI));
          pairPhaseErrorSums[k] = (pairPhaseErrorSums[k] ?? 0) + err;
        }
      }
    }

    expect(touched.size).toBe(8);
    expect(stableFrames / evalFrames).toBeGreaterThanOrEqual(0.95);
    for (let k = 0; k < 4; k++) {
      const meanErr = (pairPhaseErrorSums[k] ?? 0) / evalFrames;
      expect(meanErr).toBeLessThan(0.6);
    }
    expect(spider.rings.length).toBeLessThanOrEqual(12);
    expect(spider.trails.length).toBeLessThanOrEqual(64);
  });

  it('Invariant 3 (Stop): after v -> 0, all 8 feet plant within 1.5s and phases freeze', () => {
    const spider = createSpider({ x: 80, y: 120 }, 1);
    const dt = 1 / 60;

    // Walk briskly for 2s so multiple legs are mid-swing
    for (let i = 0; i < 120; i++) {
      stepSpiderWithVelocity(spider, { x: 65, y: 0 }, dt);
    }

    // Stop velocity and simulate 1.5s
    for (let i = 0; i < 90; i++) {
      stepSpiderWithVelocity(spider, { x: 0, y: 0 }, dt);
    }

    const pose = spiderPose(spider);
    expect(pose.every((leg) => leg.planted)).toBe(true);

    // Verify phases stay frozen across subsequent frames
    const frozenPhases = spider.legs.map((leg) => leg.phase);
    for (let i = 0; i < 30; i++) {
      stepSpiderWithVelocity(spider, { x: 0, y: 0 }, dt);
    }
    expect(spider.legs.map((leg) => leg.phase)).toEqual(frozenPhases);
  });

  it('Invariant 4 (Reach bound) and deterministic convergence toward target', () => {
    const target = { x: 320, y: 210 };
    const run = () => {
      const spider = createSpider({ x: 60, y: 70 }, 0.85);
      const maxReach = CRAWLER_CFG.totalReach * spider.scale;
      let plantedOnToken = false;

      for (let i = 0; i < 360; i++) {
        updateSpider(spider, target, 1 / 60, {
          anchor: (desired) => desired,
          snapToBaseline: (y) => Math.round(y / 18) * 18,
        });
        const pose = spiderPose(spider);
        for (const leg of pose) {
          if (leg.planted) {
            expect(distance(leg.foot, leg.root)).toBeLessThanOrEqual(maxReach + 0.01);
          }
          if (leg.onToken) plantedOnToken = true;
        }
      }
      return { spider, plantedOnToken };
    };

    const first = run();
    const second = run();
    expect(first.plantedOnToken).toBe(true);
    expect(distance(first.spider.body, target)).toBeLessThan(8);
    expect(first.spider.body).toEqual(second.spider.body);
    expect(first.spider.heading).toEqual(second.spider.heading);
    expect(first.spider.abdHeading).toEqual(second.spider.abdHeading);
  });
});
