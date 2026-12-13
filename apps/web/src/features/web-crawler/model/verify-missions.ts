import type { BusinessWorkspaceResponse, CrawlEvidenceItem, CrawlFieldKey } from '@app/shared';
import type { DomToken } from './dom-scanner';
import { type DossierFact, type SlotId, slotFor } from './site-dossier';
import { type AgentId, fieldOwner } from './squad';

export interface SynthValue {
  slot: SlotId;
  fieldKey: CrawlFieldKey;
  owner: AgentId;
  value: string;
  label: string;
}
export const normalizeFact = (value: string) =>
  value
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[«»"“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
export function synthFromWorkspace(
  ws: BusinessWorkspaceResponse,
  facts: readonly CrawlEvidenceItem[] = [],
  size = 3,
): SynthValue[] {
  const p = ws.profile;
  if (!p) return [];
  const seen = new Set(facts.map((item) => normalizeFact(item.value)));
  const filled = new Set(facts.map((item) => slotFor(item.fieldKey)));
  const missing: SynthValue[] = [],
    extra: SynthValue[] = [];
  function list(slot: SlotId, fieldKey: CrawlFieldKey, label: string, values: (string | null)[]) {
    const role = fieldOwner(fieldKey);
    const owner = size === 2 && role === '03' ? '02' : role;
    let first = true;
    for (const raw of values) {
      const value = raw?.trim();
      if (!value || seen.has(normalizeFact(value))) continue;
      (first && !filled.has(slot) ? missing : extra).push({ slot, fieldKey, label, value, owner });
      first = false;
    }
  }
  list('company', 'company', 'Компания', [p.companyName]);
  list('industry', 'industry', 'Сфера', [p.industry.value]);
  list('offer', 'services', 'Услуги', [...p.productsAndServices.value, ...p.activities.value]);
  list(
    'stack',
    'software',
    'ИТ-стек',
    ws.systems.map((s) => s.name),
  );
  list('reach', 'scale', 'География', [p.geography.value]);
  const selected: SynthValue[] = [];
  for (const item of [...missing, ...extra]) {
    const key = normalizeFact(item.value);
    if (!key || seen.has(key) || selected.filter((v) => v.owner === item.owner).length >= 2)
      continue;
    seen.add(key);
    selected.push(item);
    if (selected.length === 6) break;
  }
  return selected;
}
export function synthItems(values: SynthValue[], pagePath: string): CrawlEvidenceItem[] {
  return values.map(({ slot, value, label, fieldKey }, i) => ({
    id: `synth:${slot}:${i}`,
    value,
    label,
    fieldKey,
    pagePath,
    blockId: 'synth',
    confidence: 0.6,
  }));
}
export function withSource(item: CrawlEvidenceItem, match?: DomToken): DossierFact {
  return { ...item, source: match ? 'site' : 'synth' };
}
