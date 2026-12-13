import { describe, expect, it } from 'vitest';
import { createSpider, distance, solveLegIK, spiderPose, updateSpider } from './spider';

describe('crawler spider', () => {
  it('solves both segments near the hip and when the target is outside of reach', () => {
    const hip = { x: 4, y: 6 };
    for (const target of [hip, { x: 51, y: 6 }, { x: 200, y: 60 }]) {
      for (const side of [-1, 1]) {
        const { knee, toe } = solveLegIK(hip, target, 22, 25, side);
        expect([knee.x, knee.y, toe.x, toe.y].every(Number.isFinite)).toBe(true);
        expect(distance(hip, knee)).toBeCloseTo(22, 5);
        expect(distance(knee, toe)).toBeCloseTo(25, 5);
        expect(distance(hip, toe)).toBeLessThan(47);
      }
    }
  });

  it('alternates the two wave groups while keeping other feet grounded', () => {
    const spider = createSpider({ x: 40, y: 40 });
    const touched = new Set<number>();
    let plantedOnBlock = false;
    for (let frame = 0; frame < 70; frame++) {
      updateSpider(spider, { x: 500, y: 180 }, 1 / 60, (point) => point);
      const pose = spiderPose(spider);
      pose.forEach((leg, index) => {
        if (leg.stepping) touched.add(index);
      });
      plantedOnBlock ||= pose.some((leg) => leg.planted);
      expect(pose).toHaveLength(8);
      expect(pose.some((leg) => !leg.stepping)).toBe(true);
    }
    expect(touched.size).toBe(8);
    expect(plantedOnBlock).toBe(true);
  });

  it('converges to a target in a deterministic, finite pose', () => {
    const target = { x: 210, y: 190 };
    const run = () => {
      const spider = createSpider({ x: 40, y: 40 }, 0.75);
      for (let i = 0; i < 240; i++) updateSpider(spider, target, 1 / 60);
      return spider;
    };
    const spider = run();
    expect(distance(spider.body, target)).toBeLessThan(0.6);
    expect(spider).toEqual(run());
  });
});
