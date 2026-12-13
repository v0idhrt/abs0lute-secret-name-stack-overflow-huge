import { expect, it } from 'vitest';
import {
  createCamera,
  frameGoal,
  panLimit,
  project,
  rigTransform,
  springStep,
  stepCamera,
  unproject,
} from './camera-rig';

it('covers the viewport even with a stale pan during a zoom dip and inverts screen coordinates', () => {
  for (let i = 0; i <= 120; i++) {
    const w = 317 + ((i * 123) % 1080),
      h = 210 + ((i * 57) % 608);
    const zoom = 1 + i / 1000;
    const cam = frameGoal(
      { x: Math.sin(i) * w * 2, y: Math.cos(i) * h * 4 },
      { x: w / 2, y: h * 0.44 },
      zoom,
      w,
      h,
      i % 2 ? h * 2 : 0,
    );
    expect(Math.abs(cam.panY)).toBeLessThanOrEqual(panLimit(zoom, h));
    cam.panX += i % 2 ? 1000 : -1000;
    cam.panY -= cam.panX;
    rigTransform(cam, w, h);
    const start = project({ x: 0, y: 0 }, cam, w, h),
      end = project({ x: w, y: h }, cam, w, h);
    expect(Math.max(start.x, start.y, w - end.x, h - end.y)).toBeLessThanOrEqual(1e-8);
    const p = { x: i * 3, y: i * 2 };
    const roundTrip = project(unproject(p, cam, w, h), cam, w, h);
    expect(roundTrip.x).toBeCloseTo(p.x, 8);
    expect(roundTrip.y).toBeCloseTo(p.y, 8);
  }
});
it('converges monotonically at 32ms without overshoot', () => {
  let state = { x: -31, v: 0 };
  for (let i = 0; i < 200; i++) {
    const next = springStep(state.x, state.v, 500, 6, 0.032);
    expect(next.x).toBeGreaterThanOrEqual(state.x);
    expect(next.x).toBeLessThanOrEqual(500);
    state = next;
  }
  expect(state.x).toBeCloseTo(500, 6);
});
it('dips to 1.005 mid-arc and returns to a stationary goal', () => {
  const cam = createCamera();
  const cut = { kind: 'arc' as const, t0: 0, duration: 1000, from: { ...cam } };
  const goal = { zoom: 1.095, scroll: 900, panX: 12, panY: 0 };
  stepCamera(cam, goal, 0.016, 500, cut);
  expect(cam.zoom).toBeCloseTo(1.005);
  expect(cam.scroll).toBe(450);
  stepCamera(cam, goal, 0.016, 1000, cut);
  expect(cam).toMatchObject({ ...goal, vZoom: 0, vScroll: 0 });
});
