import { clamp, type Spider, spiderPose, type Vec2 } from './spider';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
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

export function readCrawlerPalette(element: HTMLElement) {
  const styles = getComputedStyle(element);
  return {
    obsidian: styles.getPropertyValue('--crawler-obsidian').trim(),
    surface: styles.getPropertyValue('--crawler-chrome').trim(),
    lavender: styles.getPropertyValue('--crawler-brand-light').trim(),
    pale: styles.getPropertyValue('--pd-lavender').trim(),
    focus: styles.getPropertyValue('--crawler-focus').trim(),
    brand: styles.getPropertyValue('--crawler-brand').trim(),
    success: styles.getPropertyValue('--pd-success').trim(),
  };
}

type Palette = ReturnType<typeof readCrawlerPalette>;

function line(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2, color: string, width: number) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function dot(ctx: CanvasRenderingContext2D, point: Vec2, radius: number, color: string) {
  ctx.beginPath();
  ctx.arc(point.x, point.y, radius, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawReticle(
  ctx: CanvasRenderingContext2D,
  spider: Spider,
  box: Box,
  color: string,
  locked: number,
  verified: boolean,
) {
  const focus = 1 - (1 - clamp(locked / 0.35, 0, 1)) ** 2;
  const insetX = 4 + box.width * 0.02 * focus;
  const insetY = 4 + box.height * 0.02 * focus;
  const x1 = box.x - insetX;
  const x2 = box.x + box.width + insetX;
  const y1 = box.y - insetY;
  const y2 = box.y + box.height + insetY;
  const arm = Math.min(11, box.width / 4, box.height / 4);

  ctx.save();
  ctx.globalAlpha = locked > 0 ? 0.9 : 0.45;
  ctx.setLineDash(locked > 0 ? [] : [2, 4]);
  line(ctx, spider.body, nearestEdge(spider.body, box), color, 1.25);
  for (const [x, y, dx, dy] of [
    [x1, y1, arm, arm],
    [x2, y1, -arm, arm],
    [x1, y2, arm, -arm],
    [x2, y2, -arm, -arm],
  ]) {
    line(ctx, { x: x + dx, y }, { x, y }, color, 1.8);
    line(ctx, { x, y }, { x, y: y + dy }, color, 1.8);
  }
  if (locked > 0 && locked < 0.43) {
    const y = y1 + (y2 - y1) * (locked / 0.43);
    ctx.globalAlpha = 0.55;
    line(ctx, { x: x1, y }, { x: x2, y }, color, 1.4);
  }
  if (verified && locked < 0.77) {
    const t = clamp((locked - 0.43) / 0.34, 0, 1);
    const origin = { x: x2, y: y2 };
    dot(
      ctx,
      { x: origin.x + Math.sin(t * Math.PI) * 17, y: origin.y + t * t * 58 },
      3 * (1 - t) + 1,
      color,
    );
  }
  ctx.restore();
}

export function drawCrawler(
  ctx: CanvasRenderingContext2D,
  spider: Spider,
  palette: Palette,
  viewport: { width: number; height: number; scroll: number; dpr: number },
  inspection?: { box: Box; locked: number; verified: boolean },
) {
  const { width, height, scroll, dpr } = viewport;
  const scale = spider.scale;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(0, -scroll);
  ctx.lineCap = 'round';
  if (inspection) {
    drawReticle(
      ctx,
      spider,
      inspection.box,
      inspection.verified ? palette.success : palette.focus,
      inspection.locked,
      inspection.verified,
    );
  }

  for (const leg of spiderPose(spider)) {
    ctx.globalAlpha = 0.2;
    line(ctx, leg.hip, leg.knee, palette.lavender, 6 * scale);
    line(ctx, leg.knee, leg.toe, palette.lavender, 5 * scale);
    ctx.globalAlpha = 1;
    line(ctx, leg.hip, leg.knee, palette.obsidian, 4.2 * scale);
    line(ctx, leg.knee, leg.toe, palette.obsidian, 3.5 * scale);
    line(ctx, leg.hip, leg.knee, palette.lavender, 2.1 * scale);
    line(ctx, leg.knee, leg.toe, palette.pale, 1.5 * scale);
    dot(ctx, leg.knee, 2.1 * scale, palette.focus);
    dot(ctx, leg.toe, 1.5 * scale, leg.planted ? palette.success : palette.lavender);
    if (leg.planted && leg.plantedFor < 0.38) {
      const age = leg.plantedFor / 0.38;
      ctx.globalAlpha = (1 - age) * 0.62;
      ctx.beginPath();
      ctx.arc(leg.toe.x, leg.toe.y, (2 + 10 * age) * scale, 0, 2 * Math.PI);
      ctx.strokeStyle = palette.success;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  ctx.translate(spider.body.x, spider.body.y);
  ctx.rotate(spider.heading);
  ctx.scale(scale, scale);
  for (const [x, rx, ry] of [
    [-8, 14, 10],
    [7, 10, 8],
  ]) {
    ctx.beginPath();
    ctx.ellipse(x, 0, rx, ry, 0, 0, 2 * Math.PI);
    const shell = ctx.createLinearGradient(0, -ry, 0, ry);
    shell.addColorStop(0, palette.surface);
    shell.addColorStop(1, palette.obsidian);
    ctx.fillStyle = shell;
    ctx.fill();
    ctx.strokeStyle = palette.lavender;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  const pulse = (1 + Math.sin(spider.elapsed * 5)) / 2;
  ctx.globalAlpha = 0.2 + pulse * 0.25;
  dot(ctx, { x: 7, y: 0 }, 4.5 + pulse * 2, palette.focus);
  ctx.globalAlpha = 1;
  dot(ctx, { x: 7, y: 0 }, 3, palette.brand);
  dot(ctx, { x: 8, y: -1 }, 1.25, palette.pale);
  ctx.restore();
}
