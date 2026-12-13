import type { CrawlEvidenceItem, CrawlFieldKey } from '@app/shared';
import { z } from 'zod';

export const DOSSIER_SLOTS = [
  { id: 'company', title: 'Компания', keys: ['company'], skeleton: '62%' },
  { id: 'industry', title: 'Сфера', keys: ['industry'], skeleton: '44%' },
  { id: 'offer', title: 'Услуги и продукты', keys: ['services'], skeleton: '78%' },
  { id: 'stack', title: 'ИТ-стек', keys: ['software'], skeleton: '36%' },
  { id: 'reach', title: 'Контакты и масштаб', keys: ['contacts', 'scale'], skeleton: '54%' },
] as const satisfies readonly {
  keys: readonly CrawlFieldKey[];
  id: string;
  title: string;
  skeleton: string;
}[];

const slotId = z.enum(DOSSIER_SLOTS.map(({ id }) => id));
const pin = z.object({ text: z.string().min(12).max(140), path: z.string().max(2048) });
export type SlotId = (typeof DOSSIER_SLOTS)[number]['id'];
export type SiteDossierPin = z.infer<typeof pin>;

export const SiteDossierSnapshotSchema = z.object({
  v: z.literal(1),
  host: z.string(),
  sections: z.array(z.string()).max(3),
  slots: z
    .array(
      z
        .object({
          id: slotId,
          sources: z.array(z.enum(['site', 'synth'])).optional(),
          values: z.array(z.string().min(1)),
          path: z.string().optional(),
        })
        .refine((slot) => !slot.sources || slot.sources.length === slot.values.length),
    )
    .max(5),
  pins: z.array(pin).max(5),
  readingSlot: slotId.optional(),
  state: z.enum(['collecting', 'done', 'fallback', 'blocked', 'error']),
});

export type SiteDossierSnapshot = z.infer<typeof SiteDossierSnapshotSchema>;

export function parseSiteDossier(value: string): SiteDossierSnapshot | undefined {
  if (!value) return undefined;
  try {
    return SiteDossierSnapshotSchema.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
}

export function slotFor(field: CrawlFieldKey): SlotId | undefined {
  return DOSSIER_SLOTS.find(({ keys }) => keys.some((key) => key === field))?.id;
}

export type DossierFact = CrawlEvidenceItem & { source?: 'site' | 'synth' };
export function buildSiteDossier(
  facts: readonly DossierFact[],
  pins: SiteDossierPin[],
  meta: Pick<SiteDossierSnapshot, 'host' | 'sections' | 'state'> & { readingField?: CrawlFieldKey },
): SiteDossierSnapshot {
  const found = new Map<SlotId, SiteDossierSnapshot['slots'][number]>();
  for (const fact of facts) {
    const id = slotFor(fact.fieldKey);
    if (!id) continue;
    const slot: SiteDossierSnapshot['slots'][number] = found.get(id) ?? { id, values: [] };
    if (fact.source !== 'synth') slot.path ??= fact.pagePath;
    if (!slot.values.some((value) => value.toLowerCase() === fact.value.toLowerCase())) {
      if (fact.source) slot.sources ??= slot.values.map(() => 'site');
      slot.sources?.push(fact.source ?? 'site');
      slot.values.push(fact.value);
    }
    found.set(id, slot);
  }
  return {
    v: 1,
    host: meta.host,
    sections: meta.sections,
    state: meta.state,
    slots: [...found.values()],
    pins,
    readingSlot: meta.readingField && slotFor(meta.readingField),
  };
}
