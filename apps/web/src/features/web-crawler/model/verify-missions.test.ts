import type { BusinessWorkspaceResponse, CrawlEvidenceItem } from '@app/shared';
import { expect, it, vi } from 'vitest';
import { matchEvidenceRanges } from './dom-scanner';
import { buildSiteDossier, parseSiteDossier } from './site-dossier';
import { AGENT_IDS } from './squad';
import { synthFromWorkspace, synthItems, withSource } from './verify-missions';

const ws = {
  profile: {
    companyName: '«Ёлка»',
    industry: { value: 'Транспорт' },
    productsAndServices: { value: [' Хранение ', 'Хранение', 'Перевозки'] },
    activities: { value: ['Доставка'] },
    geography: { value: 'Москва' },
  },
  systems: [{ name: '1С' }, { name: 'CRM' }],
} as BusinessWorkspaceResponse;
const found: CrawlEvidenceItem = {
  id: 'name',
  fieldKey: 'company',
  value: ' "елка" ',
  label: 'Компания',
  confidence: 1,
  blockId: 'h1',
  pagePath: '/',
};
it('deduplicates normalized values and reserves missing slots before adding confirmations', () => {
  const values = synthFromWorkspace(ws, [
    found,
    { ...found, fieldKey: 'services', value: 'Вывоз' },
  ]);
  expect(values.map((v) => v.slot)).toEqual(['industry', 'stack', 'reach', 'offer']);
  expect(values.map((v) => v.value)).not.toContain('«Ёлка»');
  expect(values.filter((v) => v.value === 'Хранение')).toHaveLength(1);
  for (const size of [2, 3]) {
    const selected = synthFromWorkspace(ws, [], size);
    expect(selected.length).toBeLessThanOrEqual(6);
    for (const id of AGENT_IDS)
      expect(selected.filter((item) => item.owner === id).length).toBeLessThanOrEqual(2);
  }
});
it('requires an exact measured DOM range, rejecting prefix matches, and round-trips provenance', () => {
  const items = synthItems(synthFromWorkspace(ws), '/');
  const doc = new DOMParser().parseFromString(
    '<h1>«Ёлка»</h1><p>Очень длинное описание для проверки совпадения по первым буквам</p>',
    'text/html',
  );
  const create = doc.createRange.bind(doc);
  vi.spyOn(doc, 'createRange').mockImplementation(() => {
    const r = create();
    r.getClientRects = () => [new DOMRect(12, 54, 76, 18)] as unknown as DOMRectList;
    return r;
  });
  items.push({
    ...found,
    id: 'partial',
    value: 'Очень длинное описание для проверки совпадения по другим словам',
  });
  const matches = matchEvidenceRanges(doc, items);
  expect([...matches.keys()]).toEqual(['synth:company:0']);
  const facts = items.map((i) => withSource(i, matches.get(i.id)));
  const snapshot = buildSiteDossier(facts, [], {
    host: 'example.org',
    sections: [],
    state: 'done',
  });
  expect(snapshot.slots[0]?.sources).toEqual(['site', 'synth']);
  expect(snapshot.slots[1]?.sources).toEqual(['synth']);
  expect(snapshot.slots[1]?.path).toBeUndefined();
  expect(parseSiteDossier(JSON.stringify(snapshot))).toEqual(snapshot);
  expect(
    parseSiteDossier(JSON.stringify({ ...snapshot, slots: [{ id: 'company', values: ['Ёлка'] }] })),
  ).toBeDefined();
});
