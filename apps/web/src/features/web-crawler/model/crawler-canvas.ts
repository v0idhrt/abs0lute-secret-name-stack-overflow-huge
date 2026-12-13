import { CRAWLER_CFG, clamp, type Spider, spiderPose, type Vec2 } from './spider';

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
}

export interface CrawlerScene {
  width: number;
  height: number;
  scroll: number;
  dpr: number;
  /** True when rendered over a bright/light real webpage so contrast under-strokes strengthen */
  lightSurface?: boolean;
  /** Currently targeted word/link/token */
  activeToken?: CanvasTokenBox;
  /** Previously harvested word/link boxes kept outlined on the page */
  harvestedTokens?: readonly CanvasTokenBox[];
  /** Optional idle pointer look target in document coordinates */
  idleLookAt?: Vec2;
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

const DEFAULT_PALETTE: CrawlerPalette = {
  bg: '#07070b',
  chassis: '#b9aaff',
  legStart: '#b9aaff',
  legMid1: '#aac0ff',
  legMid2: '#9cc8ff',
  legEnd: '#8ec5ff',
  coral: '#ff5470',
  cyan: '#8ec5ff',
  violet: '#7151df',
  mint: '#82e5ad',
  meta: '#6e7390',
  halo: '#07070b',
};

export function readCrawlerPalette(element?: HTMLElement | null): CrawlerPalette {
  if (!element || typeof getComputedStyle === 'undefined') return DEFAULT_PALETTE;
  const styles = getComputedStyle(element);
  const pick = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    bg: pick('--crawler-bg', DEFAULT_PALETTE.bg),
    chassis: pick('--crawler-chassis', DEFAULT_PALETTE.chassis),
    legStart: pick('--crawler-chassis', DEFAULT_PALETTE.legStart),
    legMid1: '#aac0ff',
    legMid2: '#9cc8ff',
    legEnd: pick('--crawler-cyan', DEFAULT_PALETTE.legEnd),
    coral: pick('--crawler-coral', DEFAULT_PALETTE.coral),
    cyan: pick('--crawler-cyan', DEFAULT_PALETTE.cyan),
    violet: pick('--crawler-focus', DEFAULT_PALETTE.violet),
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

function drawBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  fill: string,
  ink: string,
  alignRightOfBox = false,
): void {
  ctx.save();
  ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  const metrics = ctx.measureText(text);
  const padX = 4;
  const h = 13;
  const w = Math.ceil(metrics.width) + padX * 2;
  const drawX = alignRightOfBox ? x - w - 3 : x;
  const drawY = y;
  ctx.fillStyle = fill;
  ctx.fillRect(drawX, drawY, w, h);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, drawX + padX, drawY + h * 0.52);
  ctx.restore();
}

function drawTokenBox(
  ctx: CanvasRenderingContext2D,
  token: CanvasTokenBox,
  palette: CrawlerPalette,
  dpr: number,
  lightSurface: boolean,
  isActive: boolean,
): void {
  const padX = 3;
  const padY = 2;
  const cx = token.box.x + token.box.width * 0.5;
  const cy = token.box.y + token.box.height * 0.5;
  const lockScale =
    isActive && token.locked && token.lockAge !== undefined
      ? 1 + 0.6 * (1 - easeOutCubic(token.lockAge / 0.18))
      : 1;

  const halfW = (token.box.width * 0.5 + padX) * lockScale;
  const halfH = (token.box.height * 0.5 + padY) * lockScale;
  const x1 = snapPx(cx - halfW, dpr);
  const y1 = snapPx(cy - halfH, dpr);
  const w = Math.max(4, Math.round(halfW * 2));
  const h = Math.max(4, Math.round(halfH * 2));

  const accentColor = token.harvested
    ? palette.coral
    : token.accent === 'violet'
      ? palette.violet
      : palette.cyan;

  ctx.save();
  if (lightSurface) {
    ctx.strokeStyle = 'rgba(7, 7, 11, 0.55)';
    ctx.lineWidth = isActive ? 2.6 : 2.0;
    ctx.strokeRect(x1, y1, w, h);
  }

  ctx.strokeStyle = accentColor;
  ctx.globalAlpha = isActive ? (token.locked ? 0.95 : 0.72) : 0.5;
  ctx.lineWidth = 1;
  ctx.strokeRect(x1, y1, w, h);

  // Crisp 90-degree 4px corner ticks for the active token box
  if (isActive) {
    const arm = Math.min(5, w * 0.3, h * 0.35);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    // top-left
    ctx.moveTo(x1, y1 + arm);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 + arm, y1);
    // top-right
    ctx.moveTo(x1 + w - arm, y1);
    ctx.lineTo(x1 + w, y1);
    ctx.lineTo(x1 + w, y1 + arm);
    // bottom-left
    ctx.moveTo(x1, y1 + h - arm);
    ctx.lineTo(x1, y1 + h);
    ctx.lineTo(x1 + arm, y1 + h);
    // bottom-right
    ctx.moveTo(x1 + w - arm, y1 + h);
    ctx.lineTo(x1 + w, y1 + h);
    ctx.lineTo(x1 + w, y1 + h - arm);
    ctx.stroke();
  }

  // Inverted ISBN-style harvest/type badge chip beside or above the word
  if (token.tagLabel && (token.harvested || isActive)) {
    const chipFill = token.harvested
      ? palette.coral
      : token.accent === 'violet'
        ? palette.violet
        : palette.coral;
    const chipInk = chipFill === palette.violet ? '#ffffff' : '#060609';
    ctx.globalAlpha = isActive ? 0.96 : 0.85;
    if (x1 > 56) {
      drawBadge(ctx, x1, y1 + Math.max(0, (h - 13) * 0.5), token.tagLabel, chipFill, chipInk, true);
    } else {
      drawBadge(ctx, x1, Math.max(2, y1 - 15), token.tagLabel, chipFill, chipInk, false);
    }
  }

  // Micro-telemetry top-right of active box
  if (isActive && token.telemetry) {
    ctx.font = '600 8.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const tw = ctx.measureText(token.telemetry).width;
    const tx = x1 + w - tw;
    const ty = y1 - 4;
    if (lightSurface) {
      ctx.fillStyle = 'rgba(7, 7, 11, 0.78)';
      ctx.fillRect(tx - 3, ty - 9, tw + 6, 11);
      ctx.fillStyle = palette.cyan;
    } else {
      ctx.fillStyle = palette.meta;
    }
    ctx.globalAlpha = 0.9;
    ctx.fillText(token.telemetry, tx, ty);
  }
  ctx.restore();
}

export function drawCrawler(
  ctx: CanvasRenderingContext2D,
  spider: Spider,
  palette: CrawlerPalette,
  scene: CrawlerScene,
): void {
  const { width, height, scroll, dpr, lightSurface = false } = scene;
  const s = spider.scale;
  const pose = spiderPose(spider);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(0, -scroll);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';

  // 1. Trail micro-glyphs along sweeping tarsus tips
  if (spider.trails.length > 0) {
    ctx.save();
    ctx.font = '500 7.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    for (const crumb of spider.trails) {
      if (crumb.y < scroll - 20 || crumb.y > scroll + height + 20) continue;
      const alpha = clamp(1 - crumb.age / crumb.duration, 0, 1);
      ctx.globalAlpha = alpha * (lightSurface ? 0.65 : 0.55);
      ctx.strokeStyle = lightSurface ? 'rgba(18, 22, 36, 0.85)' : palette.meta;
      ctx.fillStyle = lightSurface ? 'rgba(18, 22, 36, 0.85)' : palette.meta;
      ctx.lineWidth = 0.85;
      const cx = Math.round(crumb.x) + 0.5;
      const cy = Math.round(crumb.y) + 0.5;
      if (crumb.kind === 0) {
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy);
        ctx.lineTo(cx + 2, cy);
        ctx.moveTo(cx, cy - 2);
        ctx.lineTo(cx, cy + 2);
        ctx.stroke();
      } else if (crumb.kind === 1) {
        ctx.strokeRect(cx - 1.5, cy - 1.5, 3, 3);
      } else {
        ctx.fillRect(cx - 0.75, cy - 0.75, 1.5, 1.5);
      }
      if (crumb.showCoords) {
        ctx.globalAlpha = alpha * (lightSurface ? 0.52 : 0.38);
        ctx.fillText(`x${Math.round(crumb.x)} y${Math.round(crumb.y)}`, cx + 4, cy - 2);
      }
    }
    ctx.restore();
  }

  // 2. Foot-contact radar rings (expanding touchdown waves + resident token reticles)
  ctx.save();
  for (const ring of spider.rings) {
    if (ring.y < scroll - 30 || ring.y > scroll + height + 30) continue;
    const progress = clamp(ring.age / ring.duration, 0, 1);
    const radius = (5 + 13 * easeOutCubic(progress)) * s;
    const alpha = (1 - progress) * (lightSurface ? 0.72 : 0.58);
    if (lightSurface) {
      ctx.globalAlpha = alpha * 0.55;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = palette.halo;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = ring.onToken ? palette.mint : palette.cyan;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Resident circular reticle around feet planted directly on DOM words/links (img0.jpg motif)
  for (const leg of pose) {
    if (!leg.onToken) continue;
    const fx = leg.foot.x;
    const fy = leg.foot.y;
    const r = 13 * s;
    if (lightSurface) {
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = palette.halo;
      ctx.beginPath();
      ctx.arc(fx, fy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = lightSurface ? 0.55 : 0.28;
    ctx.strokeStyle = palette.cyan;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(fx, fy, r, 0, Math.PI * 2);
    // 2px center cross
    ctx.moveTo(fx - 2.5, fy);
    ctx.lineTo(fx + 2.5, fy);
    ctx.moveTo(fx, fy - 2.5);
    ctx.lineTo(fx, fy + 2.5);
    // 45° handle tick
    const diag = r * Math.SQRT1_2;
    ctx.moveTo(fx + diag, fy + diag);
    ctx.lineTo(fx + diag + 4 * s, fy + diag + 4 * s);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Inline DOM word/link wireframe boxes & harvest badges
  if (scene.harvestedTokens) {
    for (const token of scene.harvestedTokens) {
      if (token.id === scene.activeToken?.id) continue;
      if (token.box.y + token.box.height < scroll - 24 || token.box.y > scroll + height + 24) {
        continue;
      }
      drawTokenBox(ctx, { ...token, harvested: true }, palette, dpr, lightSurface, false);
    }
  }
  if (scene.activeToken) {
    drawTokenBox(ctx, scene.activeToken, palette, dpr, lightSurface, true);
  }

  // 4. 8 Spindly 4-segment wireframe legs (batched by segment rank: 4 passes)
  const legColors = [palette.legStart, palette.legMid1, palette.legMid2, palette.legEnd] as const;
  const legWidths = [1.25, 1.15, 1.05, 0.95] as const;

  ctx.save();
  ctx.lineCap = 'round';
  for (let seg = 0; seg < 4; seg++) {
    const baseW = (legWidths[seg] ?? 1.0) * Math.max(0.85, s);
    ctx.beginPath();
    for (const leg of pose) {
      const a = leg.joints[seg];
      const b = leg.joints[seg + 1];
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    // Contrast under-stroke ensures crisp readability even over bright white websites
    ctx.strokeStyle = lightSurface ? 'rgba(7, 7, 11, 0.78)' : 'rgba(7, 7, 11, 0.55)';
    ctx.lineWidth = baseW + (lightSurface ? 2.0 : 1.1);
    ctx.stroke();

    ctx.strokeStyle = legColors[seg] ?? palette.cyan;
    ctx.lineWidth = baseW;
    ctx.stroke();
  }
  ctx.restore();

  // 5. Articulated 2-box rectangular chassis (rear abdomen with 2x3 grid + spine + front ceph)
  const cephW = CRAWLER_CFG.ceph.len * s;
  const cephH = CRAWLER_CFG.ceph.wid * s;
  const abdW = CRAWLER_CFG.abd.len * s;
  const abdH = CRAWLER_CFG.abd.wid * s;

  // 5a. Rear abdomen rectangular block with 2×3 orthogonal technical grid
  ctx.save();
  ctx.translate(spider.abdCenter.x, spider.abdCenter.y);
  ctx.rotate(spider.abdHeadingNod);
  ctx.fillStyle = 'rgba(7, 7, 11, 0.90)';
  ctx.fillRect(-abdW / 2, -abdH / 2, abdW, abdH);

  // 2×3 internal technical grid (1 longitudinal line + 2 transverse lines)
  ctx.beginPath();
  ctx.moveTo(-abdW / 2, 0);
  ctx.lineTo(abdW / 2, 0);
  ctx.moveTo(-abdW / 6, -abdH / 2);
  ctx.lineTo(-abdW / 6, abdH / 2);
  ctx.moveTo(abdW / 6, -abdH / 2);
  ctx.lineTo(abdW / 6, abdH / 2);
  ctx.strokeStyle = palette.cyan;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 0.75;
  ctx.stroke();

  ctx.globalAlpha = 1;
  if (lightSurface) {
    ctx.strokeStyle = 'rgba(7, 7, 11, 0.85)';
    ctx.lineWidth = 3.0;
    ctx.strokeRect(-abdW / 2, -abdH / 2, abdW, abdH);
  }
  ctx.strokeStyle = palette.cyan;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(-abdW / 2, -abdH / 2, abdW, abdH);
  ctx.restore();

  // 5b. Spine connector across the 3px gap between ceph and abdomen
  ctx.save();
  ctx.translate(spider.spine.x, spider.spine.y);
  ctx.rotate(spider.abdHeadingNod);
  const gap = CRAWLER_CFG.abd.gap * s;
  ctx.strokeStyle = palette.chassis;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(0, -2.5 * s);
  ctx.lineTo(-gap, -2.5 * s);
  ctx.moveTo(0, 2.5 * s);
  ctx.lineTo(-gap, 2.5 * s);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-gap * 0.5, 0, 1.6 * s, 0, Math.PI * 2);
  ctx.fillStyle = palette.coral;
  ctx.fill();
  ctx.restore();

  // 5c. Front cephalothorax rectangular chamber + suspension root micro-ticks
  ctx.save();
  ctx.translate(spider.body.x, spider.body.y);
  ctx.rotate(spider.heading);
  ctx.fillStyle = 'rgba(7, 7, 11, 0.92)';
  ctx.fillRect(-cephW / 2, -cephH / 2, cephW, cephH);

  // Subtle internal vertical divider separating optical chamber (img0.jpg detail)
  ctx.beginPath();
  ctx.moveTo(-cephW * 0.15, -cephH / 2);
  ctx.lineTo(-cephW * 0.15, cephH / 2);
  ctx.strokeStyle = palette.coral;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.globalAlpha = 1;
  if (lightSurface) {
    ctx.strokeStyle = 'rgba(7, 7, 11, 0.85)';
    ctx.lineWidth = 3.0;
    ctx.strokeRect(-cephW / 2, -cephH / 2, cephW, cephH);
  }
  ctx.strokeStyle = palette.chassis;
  ctx.lineWidth = 1.3;
  ctx.strokeRect(-cephW / 2, -cephH / 2, cephW, cephH);

  // Suspension micro-ticks along top & bottom edges at the 8 leg roots
  ctx.beginPath();
  for (const side of [-1, 1] as const) {
    const edgeY = side * (cephH / 2);
    for (const rx of CRAWLER_CFG.rootX) {
      const lx = rx * s;
      ctx.moveTo(lx, edgeY);
      ctx.lineTo(lx, edgeY + side * 3 * s);
      ctx.moveTo(lx - 1.5 * s, edgeY + side * 1.5 * s);
      ctx.lineTo(lx + 1.5 * s, edgeY + side * 1.5 * s);
    }
  }
  ctx.strokeStyle = palette.chassis;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();

  // 6. All joint vertices (batched dark halo pass, then coral-rose pivot dots + root/tip dots)
  const jointR = 1.9 * Math.max(0.85, s);
  const rootR = 1.35 * Math.max(0.85, s);

  ctx.save();
  // Dark halo pass behind v1, v2, v3, v4
  ctx.beginPath();
  for (const leg of pose) {
    for (let k = 1; k <= 4; k++) {
      const pt = leg.joints[k];
      if (!pt) continue;
      const r = k === 4 ? (leg.stepping ? 2.5 : 2.1) * Math.max(0.85, s) : jointR;
      ctx.moveTo(pt.x + r + 1.1, pt.y);
      ctx.arc(pt.x, pt.y, r + 1.1, 0, Math.PI * 2);
    }
  }
  ctx.fillStyle = palette.halo;
  ctx.fill();

  // Root dots (v0)
  ctx.beginPath();
  for (const leg of pose) {
    const v0 = leg.joints[0];
    ctx.moveTo(v0.x + rootR, v0.y);
    ctx.arc(v0.x, v0.y, rootR, 0, Math.PI * 2);
  }
  ctx.fillStyle = palette.chassis;
  ctx.fill();

  // Coral-rose articulation pivot dots (v1, v2, v3)
  ctx.beginPath();
  for (const leg of pose) {
    for (let k = 1; k <= 3; k++) {
      const pt = leg.joints[k];
      if (!pt) continue;
      ctx.moveTo(pt.x + jointR, pt.y);
      ctx.arc(pt.x, pt.y, jointR, 0, Math.PI * 2);
    }
  }
  ctx.fillStyle = palette.coral;
  ctx.fill();

  // Foot tip dots (v4): mint on DOM token, cyan when planted, coral when airborne
  for (const leg of pose) {
    const tip = leg.joints[4];
    const r = (leg.stepping ? 2.4 : 2.0) * Math.max(0.85, s);
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, r, 0, Math.PI * 2);
    ctx.globalAlpha = leg.stepping ? 0.85 : 1;
    ctx.fillStyle = leg.stepping ? palette.coral : leg.onToken ? palette.mint : palette.cyan;
    ctx.fill();
  }
  ctx.restore();

  // 7. Optical eye & sensor ray extending directly to active inline word/link box
  ctx.save();
  const beamPoint = scene.activeToken
    ? (scene.activeToken.beamTarget ?? nearestEdge(spider.eye, scene.activeToken.box))
    : scene.idleLookAt;

  if (beamPoint) {
    const locked = Boolean(scene.activeToken?.locked);
    const beamColor = scene.activeToken?.harvested ? palette.coral : palette.cyan;
    ctx.beginPath();
    ctx.moveTo(spider.eye.x, spider.eye.y);
    ctx.lineTo(beamPoint.x, beamPoint.y);

    if (lightSurface) {
      ctx.save();
      ctx.strokeStyle = 'rgba(7, 7, 11, 0.65)';
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = locked ? 0.8 : 0.45;
      ctx.stroke();
      ctx.restore();
    }

    if (!locked) {
      ctx.setLineDash([2.5, 3.5]);
      ctx.lineDashOffset = -spider.elapsed * 42;
      ctx.globalAlpha = scene.activeToken ? 0.72 : 0.35;
      ctx.lineWidth = 0.95;
    } else {
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 1.05;
    }
    ctx.strokeStyle = beamColor;
    ctx.stroke();

    if (locked) {
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(beamPoint.x, beamPoint.y, 2.0, 0, Math.PI * 2);
      ctx.fillStyle = palette.coral;
      ctx.fill();
    }
  }

  // Optical eye dot & outer reticle ring
  const pulse = 0.5 + 0.5 * Math.sin(spider.elapsed * 5.2);
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(spider.eye.x, spider.eye.y, (5.2 + pulse * 0.9) * s, 0, Math.PI * 2);
  ctx.strokeStyle = palette.cyan;
  ctx.globalAlpha = 0.48 + pulse * 0.18;
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(spider.eye.x, spider.eye.y, 2.8 * s, 0, Math.PI * 2);
  ctx.fillStyle = palette.coral;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(spider.eye.x + 0.6 * s, spider.eye.y - 0.6 * s, 1.0 * s, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe5ea';
  ctx.fill();
  ctx.restore();

  ctx.restore();
}
