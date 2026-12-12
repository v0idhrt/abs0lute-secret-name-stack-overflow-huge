import { describe, expect, it } from 'vitest';
import example from './__fixtures__/example.json';
import expected from './__fixtures__/expected.json';
import { assess, cosine, overlap, ratio, recommend } from './core-matcher';

describe('matching.py', () => {
  // Полный вывод recommend(**query, contractors=..., cases=...) из исходного Python.
  for (const key of Object.keys(example.queries) as (keyof typeof example.queries)[]) {
    it(`golden: ${key}`, () => {
      const { business, task } = example.queries[key];
      expect(recommend(business, task, example.contractors, example.cases)).toStrictEqual(
        expected[key],
      );
    });
  }
  it('отличает отсутствие данных от несовпадения', () => {
    expect(overlap(['A'], null)).toBeNull();
    expect(overlap(['A'], [])).toBe(0);
    expect(overlap(['A', 'a', 'b'], ['a'])).toBe(0.5);
    expect(overlap([], ['a'])).toBeNull();
    expect(ratio(0, 1)).toBeNull();
    expect(ratio(1, Infinity)).toBeNull();
    expect(cosine(null, [1])).toBeNull();
    expect(cosine([1], [-1])).toBe(0);
    for (const v of [[0], [NaN], [Infinity], [1, 2]]) expect(() => cosine([1], v)).toThrow();
  });
  it('учитывает условия отклика при допуске и отборе по limit', () => {
    const query = example.queries.intake;
    const { candidates, excluded } = recommend(
      query.business,
      query.task,
      example.contractors,
      example.cases,
      {
        limit: 1,
        quotes: { route: { price_rub: 1e8, lead_days: 999 }, flow: { price_rub: 1, lead_days: 1 } },
      },
    );
    expect(candidates.map((c) => [c.id, c.status, c.similarity])).toEqual([
      ['flow', 'compatible', 0.787],
    ]);
    expect(excluded.find((c) => c.id === 'route')?.checks).toContainEqual(
      expect.objectContaining({ field: 'budget', status: 'conflict', actual: 1e8 }),
    );
    expect(
      assess({ deadline_days: 10 }, { id: 'x', lead_days: 8 }, { price_rub: 20, lead_days: null }),
    ).toEqual([
      { field: 'availability', status: 'unknown', hard: true },
      { field: 'deadline', status: 'match', actual: 8, limit: 10, hard: false },
    ]);
  });
});
