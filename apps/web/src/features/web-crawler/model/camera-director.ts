import type { CameraCut, Frame } from './camera-rig';
import type { AgentId } from './squad';

export const DIRECTOR = {
  PRECUT_LEAD: 0.38,
  RHYTHM_MS: 3400,
  MIN_SHOT_MS: 1600,
  MAX_SHOT_MS: 5200,
  POST_HARVEST_MS: 500,
  PIN_TAIL_MS: 600,
  HOP_TAIL_MS: 900,
  FINAL_SHOT_MS: 2400,
  HOLD_MAX_MS: 1200,
} as const;
export type CameraMode = 'auto' | AgentId;
type CutReason =
  | 'manual'
  | 'pin'
  | 'hop'
  | 'arrive'
  | 'evidence'
  | 'profile'
  | 'rhythm'
  | 'final'
  | 'resume';
export interface DirectorState {
  focus: AgentId;
  shotStartedAt: number;
  hardHoldUntil: number;
  reason: CutReason;
  cut?: CameraCut;
  reticleAt?: number;
}
export function createDirector(now = 0): DirectorState {
  return { focus: '01', shotStartedAt: now, hardHoldUntil: now + 1500, reason: 'arrive' };
}
export interface Shot {
  id: AgentId;
  activity: 'walk' | 'read' | 'idle' | 'rappel' | 'hop';
  kind?: string;
  etaHarvest: number;
  goal: Frame;
  focusY: number;
  harvestedAt?: number;
}
interface DirectorInput {
  mode: CameraMode;
  shots: Shot[];
  cam: Frame;
  height: number;
  pinOwner?: AgentId;
  hopping?: boolean;
  final?: boolean;
  userOverride?: boolean;
  resume?: boolean;
  instant?: boolean;
}
export function cutKind(cam: Frame, to: Shot, height: number) {
  const whip =
    Math.abs(to.focusY - cam.scroll - height / 2) <= 0.75 * height &&
    Math.abs(to.goal.zoom - cam.zoom) < 0.03;
  return whip
    ? ({ kind: 'whip', duration: 520 } as const)
    : ({
        kind: 'arc',
        duration: 620 + Math.min(480, Math.abs(to.goal.scroll - cam.scroll) * 0.35),
      } as const);
}
export function stepDirector(
  state: DirectorState,
  input: DirectorInput,
  now: number,
): DirectorState {
  const { mode, shots, cam, height, pinOwner } = input;
  if (input.instant) return createDirector(now);
  if (input.userOverride) return { ...state, cut: undefined, reticleAt: undefined };
  const current = shots.find((s) => s.id === state.focus);
  const base =
    state.cut && now > state.cut.t0 + state.cut.duration ? { ...state, cut: undefined } : state;
  function select(id: AgentId, reason: CutReason, tail = 0): DirectorState {
    const target = shots.find((s) => s.id === id) ?? shots[0];
    if (!target) return base;
    const hold = now + tail;
    if (target.id === state.focus && reason !== 'resume' && reason !== 'final') {
      return { ...base, reason, hardHoldUntil: hold };
    }
    const transition =
      reason === 'resume' ? { kind: 'whip' as const, duration: 520 } : cutKind(cam, target, height);
    return {
      focus: target.id,
      reason,
      shotStartedAt: now,
      hardHoldUntil: hold,
      cut: { ...transition, t0: now, from: { ...cam } },
      reticleAt: now + transition.duration * 0.8,
    };
  }
  if (pinOwner) return select(pinOwner, 'pin', DIRECTOR.PIN_TAIL_MS);
  if (current && state.reason === 'pin' && now < state.hardHoldUntil) return base;
  if (input.resume) return select(mode === 'auto' ? state.focus : mode, 'resume');
  if (mode !== 'auto') return select(mode, 'manual');
  if (input.hopping) return select('01', 'hop', DIRECTOR.HOP_TAIL_MS);
  if (input.final) return state.reason === 'final' ? base : select('01', 'final');
  if (!current || state.reason === 'final') return select('01', 'resume');
  const elapsed = now - state.shotStartedAt;
  if (now < state.hardHoldUntil || elapsed < DIRECTOR.MIN_SHOT_MS) return base;
  if (now - (current.harvestedAt ?? -Infinity) < DIRECTOR.POST_HARVEST_MS) return base;
  if (
    current.etaHarvest <= DIRECTOR.PRECUT_LEAD ||
    ((state.reason === 'evidence' || state.reason === 'profile') &&
      Number.isFinite(current.etaHarvest))
  )
    return base;
  const urgent = shots
    .filter(
      (s) =>
        s.etaHarvest <=
        DIRECTOR.PRECUT_LEAD + (s === current ? 0 : cutKind(cam, s, height).duration / 1000),
    )
    .sort((a, b) => a.etaHarvest - b.etaHarvest)[0];
  if (urgent) return select(urgent.id, urgent.kind === 'verify' ? 'profile' : 'evidence');
  if (
    elapsed < DIRECTOR.RHYTHM_MS ||
    Number.isFinite(current.etaHarvest) ||
    (current.activity === 'read' && elapsed < DIRECTOR.MAX_SHOT_MS)
  )
    return base;
  const index = shots.indexOf(current);
  const next = [...shots.slice(index + 1), ...shots.slice(0, index)].find(
    (s) => s.activity !== 'idle',
  );
  return next ? select(next.id, 'rhythm') : base;
}

interface Reading {
  kind: string;
  verified?: boolean;
  readDuration: number;
  time: number;
  lockTime: number;
  holdAt?: number;
  heldSince?: number;
}
export function etaHarvest(m: Reading | undefined, speed: number, dist: number) {
  if (!m || m.verified || (m.kind !== 'evidence' && m.kind !== 'verify')) return Infinity;
  const flash = m.readDuration * 0.52;
  return m.lockTime > 0
    ? Math.max(0, flash - m.lockTime)
    : Math.min(dist / Math.max(speed, 60), Math.max(0, 1.35 - m.time)) + flash;
}
// Freeze at the last pre-flash boundary. The release frame still shows the full reading window.
export function readingStep(m: Reading, dt: number, now: number, inFrame: boolean) {
  const holdAt = Math.max(0, m.readDuration * 0.52 - DIRECTOR.PRECUT_LEAD);
  if (!m.verified && !inFrame && m.lockTime + dt >= holdAt && m.lockTime <= holdAt) {
    const heldSince = m.heldSince ?? now;
    if (now - heldSince < DIRECTOR.HOLD_MAX_MS) return { lockTime: holdAt, holdAt, heldSince };
  }
  return {
    lockTime: m.lockTime + (inFrame && m.holdAt !== undefined ? 0 : dt),
    holdAt: undefined,
    heldSince: undefined,
  };
}
