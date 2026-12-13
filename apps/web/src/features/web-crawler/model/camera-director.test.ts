import { expect, it } from 'vitest';
import {
  createDirector,
  cutKind,
  DIRECTOR,
  etaHarvest,
  readingStep,
  type Shot,
  stepDirector,
} from './camera-director';
import { createCamera } from './camera-rig';
import { AGENT_IDS } from './squad';

const cam = createCamera();
function shot(id: Shot['id'], extra: Partial<Shot> = {}): Shot {
  return { id, activity: 'walk', etaHarvest: Infinity, goal: cam, focusY: 150, ...extra };
}
const input = { cam, height: 300, mode: 'auto' as const, shots: AGENT_IDS.map((id) => shot(id)) };
it('cycles active patrols only, after the shot and rhythm guards', () => {
  const first = createDirector();
  expect(stepDirector(first, input, 3399).focus).toBe('01');
  const second = stepDirector(first, input, 3400);
  expect(second.focus).toBe('02');
  expect(stepDirector(second, input, 6800).focus).toBe('03');
  expect(
    stepDirector(
      first,
      { ...input, shots: [shot('01'), shot('02', { activity: 'idle' }), shot('03')] },
      3500,
    ).focus,
  ).toBe('03');
});
it('respects manual focus, a temporary pin, H0 through the arrival tail and the final shot', () => {
  const manual = { ...input, mode: '03' as const };
  const a = stepDirector(createDirector(), manual, 100);
  expect(a.focus).toBe('03');
  const urgent = { ...manual, shots: [shot('01'), shot('02', { etaHarvest: 0.3 }), shot('03')] };
  expect(stepDirector(a, urgent, 6000).focus).toBe('03');
  const b = stepDirector(a, { ...urgent, pinOwner: '02' }, 6100);
  expect(b.focus).toBe('02');
  expect(stepDirector(b, manual, 6699).focus).toBe('02');
  const back = stepDirector(b, manual, 6700);
  expect(back.focus).toBe('03');
  const hop = stepDirector(back, { ...input, hopping: true }, 6800);
  expect(hop.focus).toBe('01');
  const arrival = stepDirector(hop, { ...input, hopping: true }, 9100);
  expect(stepDirector(arrival, input, 9999).reason).toBe('hop');
  expect(stepDirector(back, { ...input, final: true }, 14000).reason).toBe('final');
});
it('holds a simultaneous second fact until the camera has arrived, then gives it 380 ms of live reading', () => {
  const shots = [
    shot('01', { etaHarvest: 0.1 }),
    shot('02', { kind: 'verify', etaHarvest: 0.38, focusY: 1600, goal: { ...cam, scroll: 1450 } }),
  ];
  const first = createDirector();
  expect(stepDirector(first, { ...input, shots }, 3000).focus).toBe('01');
  shots[0] = shot('01', { harvestedAt: 3000 });
  expect(stepDirector(first, { ...input, shots }, 3499).focus).toBe('01');
  const second = stepDirector(first, { ...input, shots }, 3500);
  expect(second.focus).toBe('02');
  expect(second.reason).toBe('profile');
  expect(second.cut).toMatchObject({ duration: 1100, kind: 'arc' });
  const m = { kind: 'verify', time: 1, readDuration: 1.15, lockTime: 0.2 };
  let now = 3500;
  const arrivedAt = 3500 + 1100 * 0.85;
  while (m.lockTime < 0.52 * m.readDuration) {
    Object.assign(m, readingStep(m, 0.01, now, now >= arrivedAt));
    if (now > 3520 && now < arrivedAt)
      expect(etaHarvest(m, 80, 0)).toBeCloseTo(DIRECTOR.PRECUT_LEAD);
    now += 10;
    expect(now).toBeLessThan(5500);
  }
  expect(now - 10 - arrivedAt).toBeGreaterThanOrEqual(380);
  expect(cutKind(cam, shot('02'), 300)).toEqual({ kind: 'whip', duration: 520 });
});
it('guards P3 against rapid cuts and releases a manual off-screen hold after 1200ms', () => {
  const urgent = {
    ...input,
    shots: [shot('01'), shot('02', { etaHarvest: 0.85, kind: 'evidence' })],
  };
  expect(stepDirector(createDirector(), urgent, 1599).focus).toBe('01');
  expect(stepDirector(createDirector(), urgent, 1600).reason).toBe('evidence');
  const m = { kind: 'evidence', time: 1, readDuration: 1.25, lockTime: 0.26 };
  Object.assign(m, readingStep(m, 0.03, 0, false));
  expect(m.lockTime).toBeCloseTo(0.27);
  Object.assign(m, readingStep(m, 0.03, 1200, false));
  expect(readingStep(m, 0.03, 1230, false).lockTime).toBeGreaterThan(m.lockTime);
});
