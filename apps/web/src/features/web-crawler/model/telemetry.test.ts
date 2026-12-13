import { CrawlFieldKeySchema } from '@app/shared';
import { describe, expect, it } from 'vitest';
import type { DomToken } from './dom-scanner';
import {
  buildCanvasChipText,
  buildHudStatus,
  buildLoupeReadout,
  classifyDomToken,
  FIELD_TELEMETRY,
  formatCount,
  formatTrailCrumb,
} from './telemetry';

const cryptic = /0x|TKN|\b[LC]\d+\b|×2\.3|x\d+\s+y\d+|\b(?:LINK|NUM|TXT|H1|КОМП|МАСШТ)\b/u;
const webToken = { kind: 'evidence', text: 'Факт о компании' } as const;

describe('телеметрия паука', () => {
  it.each(CrawlFieldKeySchema.options)('describes the read and harvest stages for %s', (field) => {
    const target = { token: webToken, field };
    expect(buildCanvasChipText(target)).toEqual({
      label: FIELD_TELEMETRY[field].chip,
      status: 'иду к факту',
    });
    const reading = { ...target, locked: true };
    expect(buildCanvasChipText(reading).status).toBe('читаю…');
    expect(buildLoupeReadout(reading, 0.417)).toEqual({
      text: FIELD_TELEMETRY[field].reading,
      percent: '42%',
      tone: undefined,
    });
    expect(buildHudStatus({ phase: 'extracting', facts: 2, scan: reading })).toBe(
      `Читаю: ${FIELD_TELEMETRY[field].label.toLowerCase()} · 2 факта`,
    );
    const harvested = { ...reading, harvested: true };
    expect(buildCanvasChipText(harvested).status).toBe('✓ в досье');
    expect(buildLoupeReadout(harvested, 0.52)).toEqual({
      text: `✓ Добавлено: ${FIELD_TELEMETRY[field].label}`,
      percent: '52%',
      tone: 'ok',
    });
    expect(
      JSON.stringify([buildCanvasChipText(reading), buildLoupeReadout(harvested, 1)]),
    ).not.toMatch(cryptic);
  });

  const tokens: [Pick<DomToken, 'kind' | 'text' | 'region' | 'href' | 'primary'>, string][] = [
    [{ kind: 'heading', text: 'Главная', primary: true }, 'Заголовок'],
    [{ kind: 'heading', text: 'Направления' }, 'Подзаголовок'],
    [{ kind: 'link', text: 'Услуги', region: 'nav' }, 'Меню'],
    [{ kind: 'link', text: 'Перейти' }, 'Ссылка'],
    [{ kind: 'link', text: 'Написать', href: 'mailto:info@example.org' }, 'Почта'],
    [{ kind: 'link', text: 'Позвонить', href: 'tel:+78120000000' }, 'Телефон'],
    [{ kind: 'contact', text: 'info@example.org' }, 'Почта'],
    [{ kind: 'contact', text: '+7 812 000-00-00' }, 'Телефон'],
    [{ kind: 'contact', text: '+7 812 000-00-00', region: 'footer' }, 'Реквизиты'],
    [{ kind: 'inn', text: '7707083893' }, 'ИНН'],
    [{ kind: 'tech', text: '1С:ERP' }, 'ИТ-система'],
    [{ kind: 'number', text: '1200 заявок' }, 'Показатель'],
    [{ kind: 'word', text: 'Текст абзаца' }, 'Текст'],
    [webToken, 'Текст'],
  ];

  it.each(tokens)('uses a human-readable chip for %j', (token, label) => {
    expect(classifyDomToken(token)).toBe(label);
    const scan = { token, locked: true };
    expect(buildCanvasChipText(scan)).toMatchObject({ label, status: expect.any(String) });
    expect(buildLoupeReadout(scan, 1).text).toBeTruthy();
    expect(JSON.stringify([buildCanvasChipText(scan), buildLoupeReadout(scan, 1)])).not.toMatch(
      cryptic,
    );
  });

  it('reports traversal, pinning and fact counts in Russian', () => {
    const user = { token: webToken, user: true };
    expect(buildCanvasChipText(user)).toEqual({ label: 'Вы выбрали', status: 'иду к фрагменту' });
    expect(buildLoupeReadout(user, -0.5)).toEqual({
      text: 'Ваш фрагмент · читаю',
      percent: '0%',
      tone: 'user',
    });
    expect(buildLoupeReadout({ ...user, harvested: true }, 2)).toEqual({
      text: '✓ Выделено вами',
      percent: '100%',
      tone: 'user',
    });
    expect(buildHudStatus({ phase: 'scanning', facts: 0, section: 'Услуги' })).toBe(
      'Перехожу в «Услуги»',
    );
    expect(buildHudStatus({ phase: 'scanning', facts: 0, section: 'Услуги', arrived: true })).toBe(
      'Раздел «Услуги»',
    );
    expect(buildHudStatus({ phase: 'done', facts: 5 })).toBe('Готово · собрано 5 фактов');
    expect(formatCount(21, 'факт', 'факта', 'фактов')).toBe('21 факт');
    expect(formatCount(14, 'факт', 'факта', 'фактов')).toBe('14 фактов');
    expect(formatTrailCrumb(['Главная', 'О компании', 'Услуги'])).toBe(
      'Главная → О компании → Услуги',
    );
  });
});
