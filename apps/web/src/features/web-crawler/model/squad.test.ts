import { expect, it } from 'vitest';
import { distance } from './spider';
import {
  computeZones,
  ownerOf,
  pageDwellTarget,
  repel,
  repelRadius,
  roleOf,
  squadSize,
  squadSpider,
} from './squad';

it('routes structural tokens, fields, hints and link hops in priority order', () => {
  const zones = computeZones([], 1500, 640, 320);
  const t = { kind: 'word' as const, box: { x: 60, y: 600, width: 30, height: 20 } };
  expect(ownerOf(t, zones)).toBe('02');
  expect(ownerOf({ ...t, primary: true }, zones, 'scale')).toBe('01');
  expect(ownerOf({ ...t, region: 'nav' }, zones)).toBe('01');
  expect(ownerOf({ ...t, region: 'footer' }, zones, 'industry')).toBe('03');
  expect(ownerOf({ ...t, kind: 'inn' }, zones)).toBe('03');
  expect(ownerOf({ ...t, kind: 'contact' }, zones)).toBe('03');
  for (const field of ['company', 'industry', 'software', 'services', 'scale', 'contacts'] as const)
    expect(ownerOf(t, zones, field)).toBe(
      {
        company: '01',
        industry: '01',
        software: '02',
        services: '02',
        scale: '03',
        contacts: '03',
      }[field],
    );
  const section = document.createElement('section');
  section.dataset.zone = '03';
  const element = section.appendChild(document.createElement('p'));
  expect(ownerOf({ ...t, element }, zones, 'company')).toBe('03');
  expect(ownerOf({ ...t, element }, zones, 'company', true)).toBe('01');
  const short = computeZones([], 400, 640, 400);
  expect(ownerOf({ ...t, box: { ...t.box, x: 510, y: 200 } }, short)).toBe('03');
});
it.each([320, 375, 390, 430, 479])('uses a compact two-spider squad at %i px', (width) => {
  expect(squadSize(width, 'live_dom')).toBe(2);
  expect(roleOf('02', 2)).toBe('Услуги и реквизиты');
  expect(squadSpider('02', { x: 0, y: 0 }, width).scale).toBe(0.6);
});

it('resolves even coincident targets at the adaptive radius', () => {
  for (const w of [300, 440, 520, 640, 1440]) {
    const r = repelRadius(w);
    expect(r).toBeGreaterThanOrEqual(77);
    expect(r).toBeLessThanOrEqual(110);
    const other = { x: 200, y: 120 };
    for (const x of [200, 201, 260, 500])
      expect(distance(repel({ x, y: 120 }, other, r), other)).toBeGreaterThanOrEqual(r - 1e-8);
  }
});
it('adapts deployment and page dwell to the actual scene', () => {
  expect(squadSize(640, 'live_dom', true)).toBe(1);
  expect(squadSize(439)).toBe(2);
  expect(squadSize(640, 'brief_dom')).toBe(2);
  expect(squadSize(480)).toBe(3);
  expect(squadSpider('01', { x: 0, y: 0 }, 480).scale).toBe(0.76);
  expect([1, 2, 3].map(pageDwellTarget)).toEqual([6.5, 3.2, 2]);
});
