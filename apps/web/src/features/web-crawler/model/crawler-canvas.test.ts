import { describe, expect, it } from 'vitest';
import { createCamera } from './camera-rig';
import {
  type Box,
  type CanvasTokenBox,
  type DrawAgent,
  drawOverlay,
  drawScene,
} from './crawler-canvas';
import { squadSpider } from './squad';

type Text = { text: string; x: number; y: number };

function context() {
  const texts: Text[] = [];
  const target = {
    fillText: (text: string, x: number, y: number) => texts.push({ text, x, y }),
    measureText: (text: string) => ({ width: text.length * 5 }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
  const ctx = new Proxy(target, {
    get: (object, key) => (Reflect.has(object, key) ? Reflect.get(object, key) : () => undefined),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

const scene = { width: 640, height: 400, scroll: 0, dpr: 1, lightSurface: true };

function agent(
  id: '01' | '02' | '03',
  body: { x: number; y: number },
  token?: CanvasTokenBox,
): DrawAgent {
  return {
    id,
    role: id === '01' ? 'Разведка' : id === '03' ? 'Реквизиты' : 'Услуги и стек',
    spider: squadSpider(id, body, 640),
    activeToken: token,
  };
}

const target = (box: Box, tagLabel: string): CanvasTokenBox => ({
  id: `target-${tagLabel}`,
  box,
  tagLabel,
  telemetry: 'читаю…',
  locked: true,
  owner: '02',
  mode: 'read',
});

const labels = (texts: Text[], text: string) => texts.filter((entry) => entry.text === text);

describe('spider scene labels', () => {
  it('names every spider exactly once and keeps field labels away from unfocused spiders', () => {
    const { ctx, texts } = context();
    const agents = [
      agent('01', { x: 520, y: 320 }),
      agent('02', { x: 140, y: 120 }, target({ x: 100, y: 150, width: 80, height: 14 }, 'Контакт')),
      agent('03', { x: 400, y: 80 }, target({ x: 380, y: 60, width: 80, height: 14 }, 'Сфера')),
    ];
    drawScene(ctx, agents, scene, '01');

    // Callsigns: the focused spider with role and action, the others as compact numbers.
    expect(texts.map(({ text }) => text)).toContain('01 · Разведка · осмотр');
    expect(texts.map(({ text }) => text)).toEqual(expect.arrayContaining(['02', '03']));
    expect(labels(texts, '01 · Разведка · осмотр')).toHaveLength(1);
    // No floating field or action labels around the unfocused spiders and their targets.
    expect(labels(texts, 'Контакт')).toHaveLength(0);
    expect(labels(texts, 'Сфера')).toHaveLength(0);
    expect(labels(texts, 'читаю…')).toHaveLength(0);
  });

  it('moves or hides a focused label that would print over a spider, and drops the repeated action', () => {
    const { ctx, texts } = context();
    // The focused spider reads a block it is standing right next to.
    const near = agent(
      '01',
      { x: 210, y: 176 },
      target({ x: 120, y: 172, width: 80, height: 14 }, 'Сфера'),
    );
    const other = agent('02', { x: 210, y: 120 });
    drawScene(ctx, [near, other], scene, '01');

    // The callsign chip already says "читаю…": the frame must not repeat it.
    expect(labels(texts, 'читаю…')).toHaveLength(0);
    expect(labels(texts, 'Сфера')).toHaveLength(1);
    const [label] = labels(texts, 'Сфера');
    const center = { x: label.x + 32, y: label.y + 7.5 };
    for (const body of [near.spider.body, other.spider.body])
      expect(Math.abs(center.x - body.x) < 140 && Math.abs(center.y - body.y) < 56).toBe(false);
  });

  it('draws only the short aiming reticle in the overlay, never a second callsign chip', () => {
    const cam = createCamera();
    const focused = agent('03', { x: 320, y: 200 });
    for (const elapsed of [120, 300]) {
      const { ctx, texts } = context();
      drawOverlay(ctx, [focused], scene, cam, '03', 1000 + elapsed, 1000);
      expect(texts).toEqual([]);
    }
  });
});
