import { clamp, type Vec2 } from './spider';

export const CAMERA = {
  zoomPatrol: 1.045,
  zoomLock: 1.095,
  zoomArc: 1.005,
  zoomWide: 1,
  pressKick: 0.012, // одномоментно vZoom += pressKick * omegaZoom * 2
  omegaScroll: 6.0, // 2 % за ≈ 0.97 с — мягкое «ведение»
  omegaPan: 5.0,
  omegaZoom: 3.6, // зум медленный и кинематографичный (≈ 1.6 с)
  omegaScrollWhip: 8.5, // во время whip-смены плана (п. 3.3)
  maxScrollSpeed: 1600, // px/с, ограничение vScroll
  leadSeconds: 0.3,
  edgeEpsilon: 0.5,
  overscan: 1.1, // запас разрешения холста (I5)
  userOverrideMs: 2500,
  settleSnap: 0.0005, // |zoom − goal| < snap → zoom = goal (перерастеризация текста)
} as const;

export interface Frame {
  scroll: number;
  panX: number;
  panY: number;
  zoom: number;
}
export function createCamera() {
  return {
    scroll: 0,
    panX: 0,
    panY: 0,
    zoom: 1,
    vScroll: 0,
    vPanX: 0,
    vPanY: 0,
    vZoom: 0,
    userOverrideUntil: 0,
  };
}
export type CameraState = ReturnType<typeof createCamera>;
export const panLimit = (zoom: number, size: number) =>
  Math.max(0, ((zoom - 1) * size) / 2 - CAMERA.edgeEpsilon);
export function clampFrame(cam: Frame, width: number, height: number) {
  cam.zoom = Math.max(1, cam.zoom);
  const x = panLimit(cam.zoom, width),
    y = panLimit(cam.zoom, height);
  cam.panX = clamp(cam.panX, -x, x);
  cam.panY = clamp(cam.panY, -y, y);
}
export function frameGoal(
  f: Vec2,
  s: Vec2,
  zoom: number,
  width: number,
  height: number,
  maxScroll: number,
): Frame {
  const cx = width / 2,
    cy = height / 2;
  const scroll = clamp(f.y - cy - (s.y - cy) / zoom, 0, maxScroll);
  const goal = {
    zoom,
    scroll,
    panX: s.x - cx - zoom * (f.x - cx),
    panY: s.y - cy - zoom * (f.y - scroll - cy),
  };
  clampFrame(goal, width, height);
  return goal;
}
export function project(p: Vec2, cam: Frame, w: number, h: number): Vec2 {
  return {
    x: w / 2 + cam.zoom * (p.x - w / 2) + cam.panX,
    y: h / 2 + cam.zoom * (p.y - h / 2) + cam.panY,
  };
}
export function unproject(p: Vec2, cam: Frame, w: number, h: number): Vec2 {
  return {
    x: w / 2 + (p.x - cam.panX - w / 2) / cam.zoom,
    y: h / 2 + (p.y - cam.panY - h / 2) / cam.zoom,
  };
}
export function springStep(x: number, v: number, goal: number, omega: number, dt: number) {
  const d = x - goal,
    e = Math.exp(-omega * dt),
    t = (v + omega * d) * dt;
  return { x: goal + (d + t) * e, v: (v - omega * t) * e };
}
export interface CameraCut {
  kind: 'arc' | 'whip';
  t0: number;
  duration: number;
  from: Frame;
}
export function stepCamera(
  cam: CameraState,
  goal: Frame,
  dt: number,
  now: number,
  cut?: CameraCut,
) {
  if (cut?.kind === 'arc') {
    const u = clamp((now - cut.t0) / cut.duration, 0, 1);
    const e = u < 0.5 ? 4 * u ** 3 : 1 - 4 * (1 - u) ** 3;
    const tween = (key: keyof Frame) => cut.from[key] + (goal[key] - cut.from[key]) * e;
    const z = tween('zoom');
    cam.zoom = z - (z - CAMERA.zoomArc) * Math.sin(Math.PI * u);
    cam.scroll = tween('scroll');
    cam.panX = tween('panX');
    cam.panY = tween('panY');
    cam.vZoom = cam.vScroll = cam.vPanX = cam.vPanY = 0;
    return;
  }
  const pan = cut ? 7 : CAMERA.omegaPan;
  const x = springStep(cam.panX, cam.vPanX, goal.panX, pan, dt);
  const y = springStep(cam.panY, cam.vPanY, goal.panY, pan, dt);
  const z = springStep(cam.zoom, cam.vZoom, goal.zoom, CAMERA.omegaZoom, dt);
  const s = springStep(
    cam.scroll,
    cam.vScroll,
    goal.scroll,
    cut ? CAMERA.omegaScrollWhip : CAMERA.omegaScroll,
    dt,
  );
  cam.panX = x.x;
  cam.vPanX = x.v;
  cam.panY = y.x;
  cam.vPanY = y.v;
  cam.zoom = z.x;
  cam.vZoom = z.v;
  if (Math.abs(z.x - goal.zoom) < CAMERA.settleSnap && Math.abs(z.v) < 0.005) {
    cam.zoom = goal.zoom;
    cam.vZoom = 0;
  }
  const max = CAMERA.maxScrollSpeed;
  cam.scroll += clamp(s.x - cam.scroll, -max * dt, max * dt);
  cam.vScroll = clamp(s.v, -max, max);
}
export function rigTransform(cam: Frame, width: number, height: number) {
  clampFrame(cam, width, height);
  return `translate3d(${cam.panX}px, ${cam.panY}px, 0) scale(${cam.zoom})`;
}
