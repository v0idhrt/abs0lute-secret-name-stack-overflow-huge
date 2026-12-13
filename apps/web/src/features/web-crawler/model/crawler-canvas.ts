import { type Frame, project } from './camera-rig';
import { CRAWLER_CFG, clamp, type Spider, spiderPose, type Vec2 } from './spider';
import { AGENT_SKINS, type AgentId, COMPACT_WIDTH } from './squad';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasTokenBox {
  id: string;
  box: Box;
  tagLabel?: string;
  telemetry?: string;
  harvested?: boolean;
  /** Lock animation age in seconds (0..∞) */
  lockAge?: number;
  /** True when currently locked/reading, false during approach */
  locked?: boolean;
  /** Optional point along the scanned line where the optical beam currently tracks */
  beamTarget?: Vec2;
  /** Accent variant for non-harvested chips (e.g. LINK, H1) */
  accent?: 'coral' | 'violet' | 'cyan';
  mode?: 'read' | 'hop' | 'user' | 'pinned';
  dashed?: boolean;
  pressAge?: number;
  pressAlpha?: number;
  owner?: AgentId;
  entity?: boolean;
}

export interface CrawlerScene {
  width: number;
  height: number;
  scroll: number;
  dpr: number;
  /** True when rendered over a light webpage or PoDelu paper habitat (default true) */
  lightSurface?: boolean;
  /** Currently targeted word/link/token */
  activeToken?: CanvasTokenBox;
  /** Previously harvested word/link boxes kept outlined on the page */
  harvestedTokens?: readonly CanvasTokenBox[];
  /** Optional idle pointer look target in document coordinates */
  idleLookAt?: Vec2;
  pressDepth?: number;
  clickPulse?: { point: Vec2; age: number };
}

export interface CrawlerPalette {
  bg: string;
  chassis: string;
  legStart: string;
  legMid1: string;
  legMid2: string;
  legEnd: string;
  coral: string;
  cyan: string;
  violet: string;
  mint: string;
  meta: string;
  halo: string;
}

interface PoDeluThemePalette {
  ceph: string;
  cephFill: string;
  abd: string;
  abdFill: string;
  legs: readonly [string, string, string, string];
  underHalo: string;
  j1: string;
  j2Fill: string;
  j2Ring: string;
  j3: string;
  footPlantTL: string;
  footPlantBR: string;
  footSwing: string;
  footOk: string;
  radar: string;
  radarOk: string;
  trailA: string;
  trailB: string;
  metaInk: string;
  eye: string;
  eyeGlint: string;
  beamFanStart: string;
  beamFanEnd: string;
  scanLine: string;
  word: {
    hair: string;
    tl: string;
    br: string;
    fill: string;
    chipBg: string;
    chipFg: string;
  };
  link: {
    hair: string;
    tl: string;
    br: string;
    fill: string;
    chipBg: string;
    chipFg: string;
    chipBorder: string;
  };
  entity: {
    chipBg: string;
    chipFg: string;
  };
}

export const PODELU_LIGHT: PoDeluThemePalette = {
  ceph: '#624dcc',
  cephFill: 'rgba(98, 77, 204, 0.11)',
  abd: '#18171c',
  abdFill: 'rgba(24, 23, 28, 0.06)',
  legs: ['#18171c', '#4a36ac', '#624dcc', '#7151df'],
  underHalo: 'rgba(252, 252, 252, 0.82)',
  j1: '#18171c',
  j2Fill: '#ffffff',
  j2Ring: '#624dcc',
  j3: '#624dcc',
  footPlantTL: '#624dcc',
  footPlantBR: '#18171c',
  footSwing: '#7151df',
  footOk: '#137440',
  radar: 'rgba(98, 77, 204, 0.30)',
  radarOk: 'rgba(19, 116, 64, 0.34)',
  trailA: 'rgba(98, 77, 204, 0.24)',
  trailB: 'rgba(24, 23, 28, 0.14)',
  metaInk: '#57555e',
  eye: '#624dcc',
  eyeGlint: '#ffffff',
  beamFanStart: 'rgba(113, 81, 223, 0.20)',
  beamFanEnd: 'rgba(113, 81, 223, 0)',
  scanLine: 'rgba(98, 77, 204, 0.68)',
  word: {
    hair: 'rgba(98, 77, 204, 0.30)',
    tl: '#624dcc',
    br: '#18171c',
    fill: 'rgba(98, 77, 204, 0.06)',
    chipBg: '#624dcc',
    chipFg: '#ffffff',
  },
  link: {
    hair: 'rgba(40, 88, 165, 0.30)',
    tl: '#2858a5',
    br: '#18171c',
    fill: 'rgba(40, 88, 165, 0.06)',
    chipBg: '#ffffff',
    chipFg: '#2858a5',
    chipBorder: '#2858a5',
  },
  entity: {
    chipBg: '#18171c',
    chipFg: '#d5cdfa',
  },
};

export const PODELU_DARK: PoDeluThemePalette = {
  ceph: '#b9aaff',
  cephFill: 'rgba(185, 170, 255, 0.14)',
  abd: '#efecfa',
  abdFill: 'rgba(239, 236, 250, 0.07)',
  legs: ['#efecfa', '#d5cdfa', '#b9aaff', 'rgba(185, 170, 255, 0.80)'],
  underHalo: 'rgba(16, 16, 20, 0.78)',
  j1: '#fcfcfc',
  j2Fill: '#121215',
  j2Ring: '#b9aaff',
  j3: '#b9aaff',
  footPlantTL: '#b9aaff',
  footPlantBR: '#fcfcfc',
  footSwing: '#b9aaff',
  footOk: '#82e5ad',
  radar: 'rgba(185, 170, 255, 0.32)',
  radarOk: 'rgba(130, 229, 173, 0.36)',
  trailA: 'rgba(185, 170, 255, 0.28)',
  trailB: 'rgba(252, 252, 252, 0.14)',
  metaInk: '#c3bfce',
  eye: '#b9aaff',
  eyeGlint: '#101011',
  beamFanStart: 'rgba(185, 170, 255, 0.22)',
  beamFanEnd: 'rgba(185, 170, 255, 0)',
  scanLine: 'rgba(185, 170, 255, 0.72)',
  word: {
    hair: 'rgba(185, 170, 255, 0.32)',
    tl: '#b9aaff',
    br: '#fcfcfc',
    fill: 'rgba(185, 170, 255, 0.08)',
    chipBg: '#b9aaff',
    chipFg: '#17112c',
  },
  link: {
    hair: 'rgba(158, 194, 255, 0.32)',
    tl: '#9ec2ff',
    br: '#fcfcfc',
    fill: 'rgba(158, 194, 255, 0.08)',
    chipBg: 'rgba(24, 23, 28, 0.92)',
    chipFg: '#9ec2ff',
    chipBorder: '#9ec2ff',
  },
  entity: {
    chipBg: '#fcfcfc',
    chipFg: '#4a36ac',
  },
};

const DEFAULT_PALETTE: CrawlerPalette = {
  bg: '#faf9fc',
  chassis: '#624dcc',
  legStart: '#18171c',
  legMid1: '#4a36ac',
  legMid2: '#624dcc',
  legEnd: '#7151df',
  coral: '#624dcc',
  cyan: '#4a36ac',
  violet: '#2858a5',
  mint: '#137440',
  meta: '#57555e',
  halo: '#fcfcfc',
};

export function readCrawlerPalette(element?: HTMLElement | null): CrawlerPalette {
  if (!element || typeof getComputedStyle === 'undefined') return DEFAULT_PALETTE;
  const styles = getComputedStyle(element);
  const pick = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    bg: pick('--crawler-bg', DEFAULT_PALETTE.bg),
    chassis: pick('--crawler-chassis', DEFAULT_PALETTE.chassis),
    legStart: pick('--crawler-ink-strong', DEFAULT_PALETTE.legStart),
    legMid1: pick('--crawler-hover', DEFAULT_PALETTE.legMid1),
    legMid2: pick('--crawler-chassis', DEFAULT_PALETTE.legMid2),
    legEnd: pick('--crawler-focus', DEFAULT_PALETTE.legEnd),
    coral: pick('--crawler-chassis', DEFAULT_PALETTE.coral),
    cyan: pick('--crawler-hover', DEFAULT_PALETTE.cyan),
    violet: pick('--crawler-info', DEFAULT_PALETTE.violet),
    mint: pick('--crawler-mint', DEFAULT_PALETTE.mint),
    meta: pick('--crawler-meta', DEFAULT_PALETTE.meta),
    halo: pick('--crawler-bg', DEFAULT_PALETTE.halo),
  };
}

export function nearestEdge(point: Vec2, box: Box): Vec2 {
  const x = clamp(point.x, box.x, box.x + box.width);
  const y = clamp(point.y, box.y, box.y + box.height);
  if (x !== point.x || y !== point.y) return { x, y };
  const left = Math.abs(point.x - box.x);
  const right = Math.abs(box.x + box.width - point.x);
  const top = Math.abs(point.y - box.y);
  const bottom = Math.abs(box.y + box.height - point.y);
  switch (Math.min(left, right, top, bottom)) {
    case left:
      return { x: box.x, y };
    case right:
      return { x: box.x + box.width, y };
    case top:
      return { x, y: box.y };
    default:
      return { x, y: box.y + box.height };
  }
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function snapPx(value: number, dpr: number): number {
  return (Math.round(value * dpr) + (dpr % 2 === 1 ? 0.5 : 0)) / dpr;
}

/**
 * Draws a PoDelu chamfered tag chip with a 1:2 top-left cut (3×6px) and subtle 2px rounding.
 */
type CanvasLabel = { text: string; width: number };
const labelCaches = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasLabel>>();

function measureLabel(ctx: CanvasRenderingContext2D, text: string, limit = Infinity): CanvasLabel {
  let cache = labelCaches.get(ctx);
  if (!cache) {
    cache = new Map();
    labelCaches.set(ctx, cache);
  }
  const key = `${ctx.font}|${limit}|${text}`;
  const cached = cache.get(key);
  if (cached) return cached;

  let width = ctx.measureText(text).width;
  if (width > limit) {
    let lo = 0;
    let hi = text.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (ctx.measureText(`${text.slice(0, mid)}…`).width <= limit) lo = mid;
      else hi = mid;
    }
    text = `${text.slice(0, lo)}…`;
    width = ctx.measureText(text).width;
  }
  const label = { text, width };
  if (cache.size >= 256) cache.clear();
  cache.set(key, label);
  return label;
}

const CHIP = {
  font: {
    full: '600 9.5px "Onest Variable", "Golos Text", system-ui, sans-serif',
    compact: '600 9px system-ui',
  },
  padX: { full: 5, compact: 3 },
  height: { full: 15, compact: 13 },
  limit: { full: 150, compact: 112 },
} as const;

function chipSize(ctx: CanvasRenderingContext2D, text: string, compact: boolean) {
  ctx.font = compact ? CHIP.font.compact : CHIP.font.full;
  const { text: label, width } = measureLabel(
    ctx,
    text,
    compact ? CHIP.limit.compact : CHIP.limit.full,
  );
  return {
    label,
    width: Math.ceil(width) + (compact ? CHIP.padX.compact : CHIP.padX.full) * 2,
    height: compact ? CHIP.height.compact : CHIP.height.full,
  };
}

function drawChamferedChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  fill: string,
  ink: string,
  borderColor?: string,
  alignRightOfBox = false,
  accent?: string,
  compact = false,
): void {
  ctx.save();
  const { label, width: labelWidth, height: h } = chipSize(ctx, text, compact);
  const padX = compact ? CHIP.padX.compact : CHIP.padX.full;
  const w = labelWidth;
  const drawX = alignRightOfBox ? x - w - 3 : x;
  const drawY = y;
  const cutX = compact ? 2 : 3;
  const cutY = cutX * 2;
  const r = 2;

  ctx.beginPath();
  ctx.moveTo(drawX + cutX, drawY);
  ctx.lineTo(drawX + w - r, drawY);
  ctx.quadraticCurveTo(drawX + w, drawY, drawX + w, drawY + r);
  ctx.lineTo(drawX + w, drawY + h - r);
  ctx.quadraticCurveTo(drawX + w, drawY + h, drawX + w - r, drawY + h);
  ctx.lineTo(drawX + r, drawY + h);
  ctx.quadraticCurveTo(drawX, drawY + h, drawX, drawY + h - r);
  ctx.lineTo(drawX, drawY + cutY);
  ctx.closePath();

  ctx.fillStyle = fill;
  ctx.fill();
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  if (accent) {
    ctx.fillStyle = accent;
    ctx.fillRect(drawX, drawY + cutY, 2, h - cutY - 1);
  }
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, drawX + padX + 0.5, drawY + h * 0.53);
  ctx.restore();
}

function drawRoundedRadarSquare(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfSide: number,
  heading: number,
): void {
  const r = halfSide * 0.3;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(heading);
  ctx.beginPath();
  ctx.moveTo(-halfSide + r, -halfSide);
  ctx.lineTo(halfSide - r, -halfSide);
  ctx.quadraticCurveTo(halfSide, -halfSide, halfSide, -halfSide + r);
  ctx.lineTo(halfSide, halfSide - r);
  ctx.quadraticCurveTo(halfSide, halfSide, halfSide - r, halfSide);
  ctx.lineTo(-halfSide + r, halfSide);
  ctx.quadraticCurveTo(-halfSide, halfSide, -halfSide, halfSide - r);
  ctx.lineTo(-halfSide, -halfSide + r);
  ctx.quadraticCurveTo(-halfSide, -halfSide, -halfSide + r, -halfSide);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawMiniLogoFoot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  halfSide: number,
  arm: number,
  tlColor: string,
  brColor: string,
  lineW: number,
): void {
  const x0 = x - halfSide;
  const y0 = y - halfSide;
  const x1 = x + halfSide;
  const y1 = y + halfSide;

  ctx.save();
  ctx.lineWidth = lineW;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';

  // Top-left L-bracket (PoDelu brand)
  ctx.beginPath();
  ctx.moveTo(x0, y0 + arm);
  ctx.lineTo(x0, y0);
  ctx.lineTo(x0 + arm, y0);
  ctx.strokeStyle = tlColor;
  ctx.stroke();

  // Bottom-right L-bracket (PoDelu ink)
  ctx.beginPath();
  ctx.moveTo(x1 - arm, y1);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1, y1 - arm);
  ctx.strokeStyle = brColor;
  ctx.stroke();
  ctx.restore();
}

/** A label never sits closer than this to a spider's body: its legs and callsign stay readable. */
const LABEL_CLEARANCE = { x: 140, y: 56 };

function drawTokenBox(
  ctx: CanvasRenderingContext2D,
  token: CanvasTokenBox,
  theme: PoDeluThemePalette,
  dpr: number,
  isActive: boolean,
  muted: boolean,
  compact: boolean,
  /** Spider bodies (world px) that field labels must not be printed over. */
  avoid: readonly Vec2[] = [],
): void {
  const padX = 3;
  const padY = 2;
  const cx = token.box.x + token.box.width * 0.5;
  const cy = token.box.y + token.box.height * 0.5;
  const overlapsSpider = (x: number, y: number, w: number, h: number) =>
    avoid.some(
      (body) =>
        Math.abs(body.x - (x + w * 0.5)) < LABEL_CLEARANCE.x &&
        Math.abs(body.y - (y + h * 0.5)) < LABEL_CLEARANCE.y,
    );
  const lockScale =
    isActive && token.locked && token.lockAge !== undefined
      ? 1 + 0.45 * (1 - easeOutCubic(token.lockAge / 0.18))
      : 1;

  const halfW = (token.box.width * 0.5 + padX) * lockScale;
  const halfH = (token.box.height * 0.5 + padY) * lockScale;
  const x1 = snapPx(cx - halfW, dpr);
  const y1 = snapPx(cy - halfH, dpr);
  const w = Math.max(4, Math.round(halfW * 2));
  const h = Math.max(4, Math.round(halfH * 2));

  const isLink = token.mode === 'hop' || (token.accent === 'violet' && !token.harvested);
  const isUser = token.mode === 'user' || token.mode === 'pinned';
  const isEntity = token.entity || isUser || (token.accent === 'cyan' && !token.harvested);
  const boxStyle = isLink ? theme.link : theme.word;

  ctx.save();
  // Soft PoDelu tint wash
  if (!muted) {
    const pinned = token.mode === 'pinned';
    ctx.globalAlpha = token.pressAlpha ?? (pinned ? 0.1 : isActive ? 1 : 0.72);
    ctx.fillStyle =
      token.pressAlpha !== undefined ? theme.link.tl : pinned ? theme.ceph : boxStyle.fill;
    ctx.fillRect(x1, y1, w, h);

    // 1px hairline perimeter
    ctx.globalAlpha = isActive ? 1 : 0.72;
    ctx.strokeStyle = boxStyle.hair;
    ctx.lineWidth = 1;
    if (token.dashed) ctx.setLineDash([3, 3]);
    ctx.strokeRect(x1, y1, w, h);
    ctx.setLineDash([]);
  }
  // Opposing PoDelu L-corner brackets: top-left in brand/info, bottom-right in ink
  const arm = Math.min(5, w * 0.32, h * 0.38);
  ctx.lineWidth = isActive ? 1.5 : 1.2;
  ctx.globalAlpha = muted ? 0.6 : isActive ? 0.98 : 0.78;

  if (!token.dashed) {
    ctx.beginPath();
    ctx.moveTo(x1, y1 + arm);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 + arm, y1);
    ctx.strokeStyle = boxStyle.tl;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x1 + w - arm, y1 + h);
    ctx.lineTo(x1 + w, y1 + h);
    ctx.lineTo(x1 + w, y1 + h - arm);
    ctx.strokeStyle = boxStyle.br;
    ctx.stroke();
  }

  // Chamfered PoDelu tag badge
  if (token.tagLabel && (token.harvested || isActive)) {
    const accent =
      token.owner && token.harvested
        ? AGENT_SKINS[token.owner][theme === PODELU_LIGHT ? 'light' : 'dark'].ring
        : undefined;
    const pressed = isLink && token.pressAge !== undefined;
    const chipBg = pressed
      ? theme.link.tl
      : isLink
        ? theme.link.chipBg
        : isEntity
          ? theme.entity.chipBg
          : theme.word.chipBg;
    const chipFg = pressed
      ? theme === PODELU_LIGHT
        ? '#ffffff'
        : '#121215'
      : isLink
        ? theme.link.chipFg
        : isEntity
          ? theme.entity.chipFg
          : theme.word.chipFg;
    const chipBorder = isLink ? theme.link.chipBorder : isUser ? theme.ceph : undefined;
    ctx.globalAlpha = isActive ? 0.98 : 0.88;
    // Left of the box, under it, above it, right of it, then pushed a spider-height away:
    // the first spot clear of every spider wins; a label that fits nowhere is dropped.
    const size = chipSize(ctx, token.tagLabel, compact);
    const inside = y1 + Math.max(0, (h - size.height) * 0.5);
    const left = x1 - 1;
    const below = y1 + h + 3;
    const above = y1 - size.height - 3;
    const clear = LABEL_CLEARANCE.y;
    const spots = [
      !isUser && token.mode !== 'hop' && x1 > 168 ? { x: x1 - size.width - 3, y: inside } : null,
      { x: left, y: below },
      { x: left, y: above },
      { x: x1 + w + 3, y: inside },
      { x: left, y: above - clear },
      { x: left, y: below + clear },
    ];
    const spot = spots.find(
      (candidate) =>
        candidate !== null && !overlapsSpider(candidate.x, candidate.y, size.width, size.height),
    );
    if (spot) {
      drawChamferedChip(
        ctx,
        spot.x,
        spot.y,
        token.tagLabel,
        chipBg,
        chipFg,
        chipBorder,
        false,
        accent,
        compact,
      );
    }
  }

  // Tabular micro-telemetry top-right of active box. While the spider's own callsign already
  // says "читаю…", repeating it on the frame is visual noise; on phones the callsign is short.
  if (isActive && token.telemetry) {
    ctx.font = '500 9.5px "Onest Variable", system-ui, sans-serif';
    const tw = measureLabel(ctx, token.telemetry).width;
    const tx = x1 + w - tw;
    const ty = y1 - 4;
    const repeatsCallsign =
      !compact && token.locked && !token.harvested && token.telemetry === 'читаю…';
    if (!repeatsCallsign && !overlapsSpider(tx, ty - 10, tw, 12)) {
      ctx.fillStyle = token.harvested ? theme.footOk : theme.metaInk;
      ctx.globalAlpha = 0.85;
      ctx.fillText(token.telemetry, tx, ty);
    }
  }
  if (token.pressAge !== undefined) {
    ctx.strokeStyle = theme.link.tl;
    ctx.lineWidth = 1;
    for (const delay of [0, 0.09]) {
      const progress = (token.pressAge - delay) / 0.42;
      if (progress < 0 || progress > 1) continue;
      ctx.globalAlpha = 1 - progress;
      drawRoundedRadarSquare(ctx, cx, cy, 4 + 18 * easeOutCubic(progress), 0);
    }
  }
  ctx.restore();
}

export interface DrawAgent {
  id: AgentId;
  spider: Spider;
  role: string;
  activeToken?: CanvasTokenBox;
  pressDepth?: number;
  thread?: number;
  holding?: boolean;
  regroup?: boolean;
  final?: boolean;
}
export function drawCrawler(
  ctx: CanvasRenderingContext2D,
  spider: Spider,
  _palette: CrawlerPalette,
  scene: CrawlerScene,
) {
  drawScene(
    ctx,
    [{ id: '01', role: '', spider, activeToken: scene.activeToken, pressDepth: scene.pressDepth }],
    scene,
    '01',
  );
}
export function drawScene(
  ctx: CanvasRenderingContext2D,
  agents: DrawAgent[],
  scene: CrawlerScene,
  focus: AgentId,
) {
  const { width, height, scroll, dpr, lightSurface = true } = scene;
  const theme = lightSurface ? PODELU_LIGHT : PODELU_DARK;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(0, -scroll);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';

  if (scene.clickPulse) {
    const { point, age } = scene.clickPulse;
    ctx.save();
    ctx.strokeStyle = theme.ceph;
    ctx.globalAlpha = 1 - clamp(age / 0.3, 0, 1);
    ctx.lineWidth = 1;
    drawRoundedRadarSquare(ctx, point.x, point.y, 6 + age * 40, 0);
    ctx.restore();
  }

  // 3. Inline DOM word/link PoDelu bracket boxes & chamfered badges.
  // Only the focused spider earns text: callsign labels of the squad are drawn once, in
  // drawSpider, and floating field/token labels around the other spiders merged into noise.
  const bodies = agents.map((a) => a.spider.body);
  const quiet = (token: CanvasTokenBox): CanvasTokenBox =>
    token.owner && token.owner !== focus ? { ...token, tagLabel: undefined } : token;
  if (scene.harvestedTokens) {
    for (const token of scene.harvestedTokens) {
      if (agents.some((a) => a.activeToken?.id === token.id)) continue;
      if (token.box.y + token.box.height < scroll - 24 || token.box.y > scroll + height + 24) {
        continue;
      }
      drawTokenBox(
        ctx,
        quiet({ ...token, harvested: true }),
        theme,
        dpr,
        false,
        false,
        width < COMPACT_WIDTH,
        bodies,
      );
    }
  }

  for (const agent of agents) {
    const token = agent.activeToken;
    if (
      token &&
      token.box.y + token.box.height >= scroll - 32 &&
      token.box.y <= scroll + height + 32
    ) {
      const focused = agent.id === focus;
      drawTokenBox(
        ctx,
        focused ? token : { ...token, tagLabel: undefined },
        theme,
        dpr,
        focused,
        !focused,
        width < COMPACT_WIDTH,
        bodies,
      );
    }
  }
  const main = agents.find((a) => a.id === focus);
  for (const agent of agents) if (agent !== main) drawSpider(ctx, agent, scene, false);
  if (main) drawSpider(ctx, main, scene, true);
  ctx.restore();
}

function drawSpider(
  ctx: CanvasRenderingContext2D,
  agent: DrawAgent,
  world: CrawlerScene,
  focused: boolean,
) {
  const { spider, id, activeToken, pressDepth } = agent;
  const screenY = spider.body.y - world.scroll;
  if (!agent.thread && (screenY < -85 || screenY > world.height + 85)) return;
  const { height, scroll, lightSurface = true } = world;
  const scene = { activeToken, pressDepth, idleLookAt: focused ? world.idleLookAt : undefined };
  const skin = AGENT_SKINS[id][lightSurface ? 'light' : 'dark'];
  const theme = {
    ...(lightSurface ? PODELU_LIGHT : PODELU_DARK),
    ...skin,
    j2Ring: skin.ring,
    j3: skin.ring,
    footPlantTL: skin.ring,
  };
  const s = spider.scale;
  const pose = spiderPose(spider);
  const opacity = focused ? 1 : agent.regroup ? 0.5 : 0.72;
  ctx.save();
  if (agent.thread) {
    ctx.save();
    ctx.strokeStyle = skin.ring;
    ctx.globalAlpha = agent.thread;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(spider.body.x, scroll);
    ctx.lineTo(spider.body.x, spider.body.y);
    ctx.stroke();
    ctx.restore();
  }
  // 1. Trail micro-squares along sweeping tarsus tips (alternating brand / ink)
  if (spider.trails.length > 0) {
    ctx.save();
    for (let idx = 0; idx < spider.trails.length; idx++) {
      const crumb = spider.trails[idx];
      if (!crumb) continue;
      if (crumb.y < scroll - 20 || crumb.y > scroll + height + 20) continue;
      const alpha = clamp(1 - crumb.age / (crumb.duration * (focused ? 1 : 0.5)), 0, 1);
      ctx.globalAlpha = alpha * (focused ? 1 : 0.6);
      ctx.fillStyle = idx % 2 === 0 ? theme.trailA : theme.trailB;
      const sz = 1.6 * Math.max(0.85, s);
      ctx.fillRect(crumb.x - sz * 0.5, crumb.y - sz * 0.5, sz, sz);
    }
    ctx.restore();
  }

  // 2. Touchdown radar squares (30% rounded corners, rotated along spider heading)
  ctx.save();
  for (const ring of spider.rings) {
    if (!focused && !ring.onToken && !agent.thread) continue;
    if (ring.y < scroll - 30 || ring.y > scroll + height + 30) continue;
    const progress = clamp(ring.age / ring.duration, 0, 1);
    const halfSide = (4 + 13 * easeOutCubic(progress)) * s;
    ctx.globalAlpha = (1 - progress) * (focused ? 1 : 0.5);
    ctx.strokeStyle = ring.onToken ? theme.radarOk : theme.radar;
    ctx.lineWidth = 1;
    drawRoundedRadarSquare(ctx, ring.x, ring.y, halfSide, spider.heading);
  }
  ctx.restore();

  ctx.globalAlpha = opacity;
  // 4. 8 Compact 4-segment legs (coxa -> femur -> tibia -> tarsus)
  ctx.save();
  ctx.lineCap = 'round';
  for (let seg = 0; seg < 4; seg++) {
    const baseW = (CRAWLER_CFG.lineW[seg] ?? 1.1) * Math.max(0.85, s);
    ctx.beginPath();
    for (const leg of pose) {
      const a = leg.joints[seg];
      const b = leg.joints[seg + 1];
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    // Subtle surface halo guarantees crisp contrast over photos & banners
    ctx.globalAlpha = focused ? 1 : 0.5;
    ctx.strokeStyle = theme.underHalo;
    ctx.lineWidth = baseW + 1.5;
    ctx.stroke();

    ctx.globalAlpha = opacity;
    ctx.strokeStyle = theme.legs[seg] ?? theme.ceph;
    ctx.lineWidth = baseW;
    ctx.stroke();
  }
  ctx.restore();

  // 5. Interlocking PoDelu Logo Chassis: U-bracket Abdomen + П-bracket Cephalothorax
  const cephW = CRAWLER_CFG.ceph.len * s;
  const cephH = CRAWLER_CFG.ceph.wid * s;
  const cephStroke = CRAWLER_CFG.ceph.stroke * s;
  const cAlong = CRAWLER_CFG.ceph.chamfer.along * s;
  const cAcross = CRAWLER_CFG.ceph.chamfer.across * s;

  const abdW = CRAWLER_CFG.abd.len * s;
  const abdH = CRAWLER_CFG.abd.wid * s;
  const abdStroke = CRAWLER_CFG.abd.stroke * s;
  const aAlong = CRAWLER_CFG.abd.chamfer.along * s;
  const aAcross = CRAWLER_CFG.abd.chamfer.across * s;

  // 5a. Rear Abdomen: Open-front U-bracket with 1:2 chamfer on rear-right corner
  ctx.save();
  ctx.translate(spider.abdCenter.x, spider.abdCenter.y + (scene.pressDepth ?? 0));
  ctx.rotate(spider.abdHeadingNod);

  const xBack = -abdW * 0.5;
  const xFront = abdW * 0.5;
  const yAbdL = -abdH * 0.5;
  const yAbdR = abdH * 0.5;

  // Subtle translucent chamber fill + internal instrument hairlines
  ctx.beginPath();
  ctx.moveTo(xFront, yAbdL);
  ctx.lineTo(xBack, yAbdL);
  ctx.lineTo(xBack, yAbdR - aAcross);
  ctx.lineTo(xBack + aAlong, yAbdR);
  ctx.lineTo(xFront, yAbdR);
  ctx.closePath();
  ctx.fillStyle = theme.abdFill;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(xBack + 2 * s, 0);
  ctx.lineTo(xFront - 3 * s, 0);
  ctx.moveTo(-abdW * 0.14, yAbdL + 1.5 * s);
  ctx.lineTo(-abdW * 0.14, yAbdR - 1.5 * s);
  ctx.moveTo(abdW * 0.16, yAbdL + 1.5 * s);
  ctx.lineTo(abdW * 0.16, yAbdR - 1.5 * s);
  ctx.strokeStyle = theme.abd;
  ctx.globalAlpha = opacity * 0.24;
  ctx.lineWidth = 0.75;
  ctx.stroke();

  // Halo + U-bracket stroke (open at xFront)
  ctx.globalAlpha = opacity;
  ctx.beginPath();
  ctx.moveTo(xFront, yAbdL);
  ctx.lineTo(xBack, yAbdL);
  ctx.lineTo(xBack, yAbdR - aAcross);
  ctx.lineTo(xBack + aAlong, yAbdR);
  ctx.lineTo(xFront, yAbdR);
  ctx.strokeStyle = theme.underHalo;
  ctx.lineWidth = abdStroke + 1.8;
  ctx.stroke();
  ctx.strokeStyle = theme.abd;
  ctx.lineWidth = abdStroke;
  ctx.stroke();
  ctx.restore();

  // 5b. Front Cephalothorax: Open-rear П-bracket interlocking 3px inside Abdomen, 1:2 chamfer on front-left
  ctx.save();
  ctx.translate(spider.body.x, spider.body.y + (scene.pressDepth ?? 0));
  ctx.rotate(spider.heading);

  const xRear = -cephW * 0.5;
  const xNose = cephW * 0.5;
  const yCephL = -cephH * 0.5;
  const yCephR = cephH * 0.5;

  ctx.beginPath();
  ctx.moveTo(xRear, yCephL);
  ctx.lineTo(xNose - cAlong, yCephL);
  ctx.lineTo(xNose, yCephL + cAcross);
  ctx.lineTo(xNose, yCephR);
  ctx.lineTo(xRear, yCephR);
  ctx.closePath();
  ctx.fillStyle = theme.cephFill;
  ctx.fill();

  // Halo + П-bracket stroke (open at xRear)
  ctx.beginPath();
  ctx.moveTo(xRear, yCephL);
  ctx.lineTo(xNose - cAlong, yCephL);
  ctx.lineTo(xNose, yCephL + cAcross);
  ctx.lineTo(xNose, yCephR);
  ctx.lineTo(xRear, yCephR);
  ctx.strokeStyle = theme.underHalo;
  ctx.lineWidth = cephStroke + 1.8;
  ctx.stroke();
  ctx.strokeStyle = theme.ceph;
  ctx.lineWidth = cephStroke;
  ctx.stroke();

  // 2×2 coxa socket notches along outer П-flanks at rootX
  const sock = 1.8 * s;
  ctx.fillStyle = theme.ceph;
  for (const side of [-1, 1] as const) {
    const sy = side * (cephH * 0.5 + 0.6 * s);
    for (const rx of CRAWLER_CFG.rootX) {
      ctx.fillRect(rx * s - sock * 0.5, sy - sock * 0.5, sock, sock);
    }
  }
  ctx.restore();

  // 6. Oriented Square Joints (J1 solid, J2 hollow instrument frame, J3 solid) & Mini-Logo Feet
  // Batch the eight oriented squares of each segment into a single canvas path.
  ctx.save();
  for (const segment of [1, 2, 3] as const) {
    const half = (segment === 1 ? 1.35 : segment === 2 ? 1.6 : 1.1) * Math.max(0.85, s);
    ctx.beginPath();
    for (const leg of pose) {
      const point = leg.joints[segment];
      const next = leg.joints[segment + 1];
      if (!next) continue;
      const dx = next.x - point.x,
        dy = next.y - point.y;
      const ratio = half / Math.max(0.001, Math.hypot(dx, dy));
      const u = (dx - dy) * ratio,
        v = (dy + dx) * ratio;
      ctx.moveTo(point.x + u, point.y + v);
      ctx.lineTo(point.x - v, point.y + u);
      ctx.lineTo(point.x - u, point.y - v);
      ctx.lineTo(point.x + v, point.y - u);
      ctx.closePath();
    }
    ctx.fillStyle = segment === 1 ? theme.j1 : segment === 2 ? theme.j2Fill : theme.j3;
    ctx.fill();
    if (segment === 2) {
      ctx.strokeStyle = theme.j2Ring;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
  for (const leg of pose) {
    const v4 = leg.joints[4];
    // Foot (v4): mini-PoDelu opposing L-brackets when planted on token, crisp square otherwise
    if (leg.planted && leg.onToken) {
      drawMiniLogoFoot(
        ctx,
        v4.x,
        v4.y,
        3.0 * Math.max(0.85, s),
        2.5 * Math.max(0.85, s),
        theme.footOk,
        theme.footPlantBR,
        1.1,
      );
    } else if (leg.planted) {
      drawMiniLogoFoot(
        ctx,
        v4.x,
        v4.y,
        2.4 * Math.max(0.85, s),
        2.0 * Math.max(0.85, s),
        theme.footPlantTL,
        theme.footPlantBR,
        1.0,
      );
    } else {
      const sw = 1.8 * Math.max(0.85, s);
      ctx.fillStyle = theme.footSwing;
      ctx.fillRect(v4.x - sw * 0.5, v4.y - sw * 0.5, sw, sw);
    }
  }
  ctx.restore();

  // 7. Square Optical Sensor Eye & Tapered Scan Beam
  ctx.save();
  const beamPoint = scene.activeToken
    ? (scene.activeToken.beamTarget ?? nearestEdge(spider.eye, scene.activeToken.box))
    : scene.idleLookAt;

  if (beamPoint) {
    const locked = Boolean(scene.activeToken?.locked);
    const dx = beamPoint.x - spider.eye.x;
    const dy = beamPoint.y - spider.eye.y;
    const dist = Math.hypot(dx, dy);

    if (focused && dist > 2) {
      // Tapered 6px translucent lavender optical fan
      const nx = (-dy / dist) * 3.2 * s;
      const ny = (dx / dist) * 3.2 * s;
      const grad = ctx.createLinearGradient(spider.eye.x, spider.eye.y, beamPoint.x, beamPoint.y);
      grad.addColorStop(0, theme.beamFanStart);
      grad.addColorStop(1, theme.beamFanEnd);
      ctx.beginPath();
      ctx.moveTo(spider.eye.x, spider.eye.y);
      ctx.lineTo(beamPoint.x + nx, beamPoint.y + ny);
      ctx.lineTo(beamPoint.x - nx, beamPoint.y - ny);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Central 1px scan ray
    ctx.beginPath();
    ctx.moveTo(spider.eye.x, spider.eye.y);
    ctx.lineTo(beamPoint.x, beamPoint.y);
    if (!locked || !focused) {
      ctx.setLineDash([2.5, 3]);
      ctx.lineDashOffset = -spider.elapsed * 38;
      ctx.globalAlpha = focused && scene.activeToken ? 0.72 : 0.35;
    } else {
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.92;
    }
    ctx.strokeStyle = theme.scanLine;
    ctx.lineWidth = 1;
    ctx.stroke();

    if (locked && focused) {
      ctx.setLineDash([]);
      const tipSz = 2.4;
      ctx.fillStyle = theme.ceph;
      ctx.fillRect(beamPoint.x - tipSz * 0.5, beamPoint.y - tipSz * 0.5, tipSz, tipSz);
    }
  }

  ctx.globalAlpha = opacity;
  // Square sensor eye rotated with cephalothorax + 1px glint
  ctx.save();
  ctx.translate(spider.eye.x, spider.eye.y + (scene.pressDepth ?? 0));
  ctx.rotate(spider.heading);
  const eyeSz = 3.2 * s;
  const glintSz = 1.1 * s;
  ctx.fillStyle = theme.eye;
  ctx.fillRect(-eyeSz * 0.5, -eyeSz * 0.5, eyeSz, eyeSz);
  ctx.fillStyle = theme.eyeGlint;
  ctx.fillRect(-glintSz * 0.2, -glintSz * 0.5, glintSz, glintSz);
  ctx.restore();

  ctx.restore();
  if (agent.role) {
    const action =
      activeToken?.mode === 'hop'
        ? 'переход'
        : activeToken?.locked
          ? 'читаю…'
          : activeToken
            ? 'иду к цели'
            : 'осмотр';
    const phone = world.width < COMPACT_WIDTH;
    const label = agent.final
      ? `${id} ✓`
      : focused
        ? `${id} · ${agent.role}${phone ? '' : ` · ${action}`}`
        : id;
    const compact = phone || (!focused && !agent.final);
    const x = spider.body.x + 14 * s,
      y = spider.body.y - 22 * s;
    const box = activeToken?.box;
    const flip = box && y + 16 >= box.y - 18 && y <= box.y + box.height + 20;
    const w = agent.final ? 38 : !focused ? 18 : phone ? 118 : 162;
    ctx.globalAlpha = agent.holding
      ? 0.81 + 0.09 * Math.sin((spider.elapsed * Math.PI * 2) / 0.9)
      : opacity;
    drawChamferedChip(
      ctx,
      clamp(flip ? spider.body.x - w : x, 4, world.width - w - 4),
      flip ? spider.body.y + 20 : y,
      label,
      skin.plateBg,
      skin.plateFg,
      skin.plateBorder,
      false,
      undefined,
      compact,
    );
  }
  ctx.restore();
}
export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  agents: DrawAgent[],
  scene: CrawlerScene,
  cam: Frame,
  focus: AgentId,
  now: number,
  reticleAt?: number,
) {
  const { width, height, scroll, dpr, lightSurface = true } = scene;
  const theme = lightSurface ? PODELU_LIGHT : PODELU_DARK;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const radarX: { top?: number; bottom?: number } = {};
  for (const a of agents) {
    const skin = AGENT_SKINS[a.id][lightSurface ? 'light' : 'dark'];
    const body = a.spider.body;
    const p = project({ x: body.x, y: body.y - scroll }, cam, width, height);
    if (a.id !== focus) {
      if (p.y >= 0 && p.y <= height) continue;
      const sign = p.y < 0 ? -1 : 1;
      // Leave room for the camera controls above and the HUD below.
      const edge = sign < 0 ? 'top' : 'bottom';
      const min = sign < 0 ? Math.min(width / 2, 206) : 18;
      const max = sign < 0 ? width - 18 : Math.max(width / 2, width - 225);
      let x = clamp(p.x, min, max);
      const neighbor = radarX[edge];
      if (neighbor !== undefined && Math.abs(neighbor - x) < 35) {
        x = neighbor + 35 <= max ? neighbor + 35 : neighbor - 35;
      }
      radarX[edge] = x;
      const y = sign < 0 ? 7 : height - 7;
      ctx.save();
      ctx.globalAlpha = a.activeToken?.locked ? 0.9 - 0.1 * Math.cos((now * Math.PI) / 800) : 0.8;
      ctx.fillStyle = lightSurface ? 'rgba(255,255,255,.85)' : 'rgba(18,18,21,.85)';
      ctx.fillRect(x - 16, y - 8 * sign - 7, 32, 14);
      ctx.strokeStyle = skin.ring;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 5, y);
      ctx.lineTo(x, y + 4 * sign);
      ctx.lineTo(x + 5, y);
      ctx.stroke();
      ctx.fillStyle = skin.ring;
      ctx.font = '600 8.5px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(a.id + (sign < 0 ? ' ↑' : ' ↓'), x, y - 8 * sign + 3);
      ctx.restore();
      continue;
    }
    if (reticleAt === undefined) continue;
    const ms = now - reticleAt;
    // Only the 240ms aiming reticle: the callsign chip lives in drawSpider (drawn once).
    if (ms < 0 || ms > 240) continue;
    ctx.save();
    const r = 36 - 12 * easeOutCubic(ms / 240);
    ctx.globalAlpha = 0.9 * Math.min(ms / 60, (240 - ms) / 180);
    ctx.lineWidth = 1.5;
    for (const dx of [-1, 1])
      for (const dy of [-1, 1]) {
        const x = p.x + r * dx,
          y = p.y + r * dy;
        ctx.strokeStyle = dx === dy ? theme.ceph : theme.footPlantBR;
        ctx.beginPath();
        ctx.moveTo(x - 9 * dx, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y - 9 * dy);
        ctx.stroke();
      }
    ctx.restore();
  }
}
