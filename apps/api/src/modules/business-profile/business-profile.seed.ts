import { DEMO_CUSTOMER_ORGANIZATION_ID } from '@api/modules/organizations';
import { and, eq, isNull } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import {
  businessInteractions,
  businessMembers,
  businessProfiles,
  businessRequests,
  businessSystems,
  type NewBusinessInteractionRow,
  type NewBusinessMemberRow,
  type NewBusinessProfileRow,
  type NewBusinessRequestRow,
  type NewBusinessSystemRow,
} from './business-profile.schema';

export const DEMO_CUSTOMER_USER_ID = '00000000-0000-4000-8000-000000000001';
export const DEMO_BUSINESS_PROFILE_ID = '00000000-0000-4000-8100-000000000001';
export const DEMO_BUSINESS_MEMBER_ID = '00000000-0000-4000-8100-000000000002';
export const DEMO_BUSINESS_SYSTEM_ERP_ID = '00000000-0000-4000-8100-000000000011';
export const DEMO_BUSINESS_SYSTEM_EDO_ID = '00000000-0000-4000-8100-000000000012';
export const DEMO_BUSINESS_REQUEST_ID = '00000000-0000-4000-8100-000000000021';
export const DEMO_BUSINESS_INTERACTION_1_ID = '00000000-0000-4000-8100-000000000031';
export const DEMO_BUSINESS_INTERACTION_2_ID = '00000000-0000-4000-8100-000000000032';

export interface DemoBusinessProfileSeedBundle {
  profile: NewBusinessProfileRow & { id: string; createdAt: Date; updatedAt: Date };
  member: NewBusinessMemberRow & { id: string; createdAt: Date };
  systems: Array<NewBusinessSystemRow & { id: string; updatedAt: Date }>;
  requests: Array<NewBusinessRequestRow & { id: string; createdAt: Date; updatedAt: Date }>;
  interactions: Array<NewBusinessInteractionRow & { id: string; createdAt: Date }>;
}

export function buildDemoBusinessProfileSeed(
  referenceDate = new Date('2026-04-01T09:00:00.000Z'),
): DemoBusinessProfileSeedBundle {
  const iso = referenceDate.toISOString();

  return {
    profile: {
      id: DEMO_BUSINESS_PROFILE_ID,
      ownerUserId: DEMO_CUSTOMER_USER_ID,
      organizationId: DEMO_CUSTOMER_ORGANIZATION_ID,
      customerTrack: 'knows_problem',
      companyName: 'АО «ЛогистикПром»',
      inn: '7707083893',
      legalEntityType: 'legal_entity',
      website: 'https://logisticprom.demo.ru',
      industry: {
        value: 'Логистика и цепочки поставок',
        source: 'website',
        status: 'confirmed',
        updatedAt: iso,
      },
      businessDescription: {
        value:
          'Федеральный 3PL-оператор складской и магистральной логистики для B2B-ритейла и производителей.',
        source: 'website',
        status: 'confirmed',
        updatedAt: iso,
      },
      businessModel: {
        value: 'B2B',
        source: 'website',
        status: 'confirmed',
        updatedAt: iso,
      },
      activities: {
        value: [
          'Складская логистика (3PL)',
          'Магистральные грузоперевозки',
          'Кросс-докинг и комплектация заказов',
        ],
        source: 'website',
        status: 'unconfirmed',
        updatedAt: iso,
      },
      productsAndServices: {
        value: [
          'Ответственное хранение на распределительных центрах',
          'Доставка до сетей и маркетплейсов',
          'Обработка возвратов и претензий по перевозкам',
        ],
        source: 'website',
        status: 'unconfirmed',
        updatedAt: iso,
      },
      clientCategories: {
        value: ['Федеральные торговые сети', 'Производители FMCG', 'B2B-дистрибьюторы'],
        source: 'website',
        status: 'unconfirmed',
        updatedAt: iso,
      },
      geography: {
        value: 'Москва (6 распределительных узлов по РФ)',
        source: 'inn',
        status: 'unconfirmed',
        updatedAt: iso,
      },
      employeeRange: '201-500',
      locationsCount: 6,
      lastDeepSearch: {
        ranAt: iso,
        sourcesChecked: ['inn_decoder', 'website_crawl', 'llm_synthesis'],
        websitePagesRead: 3,
        searchSnippetsRead: 2,
        llmProvider: 'mock',
        notes: [
          'ИНН 7707083893: ООО / Юрлицо, регион — Москва',
          'Изучено страниц сайта: 3 (logisticprom.demo.ru)',
          'Часть полей уже подтверждена представителем, остальные ждут верификации на Шаге 3.',
        ],
      },
      createdAt: referenceDate,
      updatedAt: referenceDate,
    },
    member: {
      id: DEMO_BUSINESS_MEMBER_ID,
      businessProfileId: DEMO_BUSINESS_PROFILE_ID,
      userId: DEMO_CUSTOMER_USER_ID,
      memberRole: 'owner',
      position: 'Операционный директор (COO)',
      createdAt: referenceDate,
    },
    systems: [
      {
        id: DEMO_BUSINESS_SYSTEM_ERP_ID,
        businessProfileId: DEMO_BUSINESS_PROFILE_ID,
        name: '1С:Предприятие ERP',
        category: 'ERP',
        usageStatus: 'active',
        purpose: 'Учёт складских остатков, заказов и биллинга клиентов',
        updatedAt: referenceDate,
      },
      {
        id: DEMO_BUSINESS_SYSTEM_EDO_ID,
        businessProfileId: DEMO_BUSINESS_PROFILE_ID,
        name: 'Контур.Диадок',
        category: 'edo',
        usageStatus: 'active',
        purpose: 'Электронный документооборот с контрагентами и перевозчиками',
        updatedAt: referenceDate,
      },
    ],
    requests: [
      {
        id: DEMO_BUSINESS_REQUEST_ID,
        businessProfileId: DEMO_BUSINESS_PROFILE_ID,
        createdByUserId: DEMO_CUSTOMER_USER_ID,
        rawQuery:
          'Менеджеры вручную сверяют до 1500 транспортных накладных и актов расхождений в неделю, из-за чего задерживается закрытие рейсов.',
        requestType: 'knows_problem',
        identifiedProblem:
          'Высокая доля ручной сверки транспортных накладных и актов расхождений при закрытии рейсов',
        rootCauses:
          'Нестандартизированные сканы от перевозчиков и отсутствие автоматической валидации данных с 1С ERP',
        desiredOutcome:
          'Сократить время обработки накладных и претензий на 40% с контролем KPI в пилоте',
        diagnosticSummary:
          'Первичная диагностика подтверждает целесообразность ИИ-пилота на базе OCR и LLM-валидации с интеграцией в 1С.',
        recommendedSolution: null,
        selectedSolution: null,
        status: 'diagnosing',
        createdAt: referenceDate,
        updatedAt: referenceDate,
      },
    ],
    interactions: [
      {
        id: DEMO_BUSINESS_INTERACTION_1_ID,
        businessProfileId: DEMO_BUSINESS_PROFILE_ID,
        userId: DEMO_CUSTOMER_USER_ID,
        businessRequestId: null,
        actionType: 'deep_search_enriched',
        summary: 'Автосбор извлек профиль компании по ИНН 7707083893 и сайту logisticprom.demo.ru',
        payload: {
          inn: '7707083893',
          website: 'https://logisticprom.demo.ru',
          pagesRead: 3,
        },
        createdAt: new Date(referenceDate.getTime() - 60_000),
      },
      {
        id: DEMO_BUSINESS_INTERACTION_2_ID,
        businessProfileId: DEMO_BUSINESS_PROFILE_ID,
        userId: DEMO_CUSTOMER_USER_ID,
        businessRequestId: DEMO_BUSINESS_REQUEST_ID,
        actionType: 'field_confirmed',
        summary: 'Подтверждены отрасль, бизнес-модель (B2B) и описание деятельности компании',
        payload: {
          fields: ['industry', 'businessModel', 'businessDescription'],
        },
        createdAt: referenceDate,
      },
    ],
  };
}

export async function seedDemoBusinessProfile(db: PostgresJsDatabase): Promise<void> {
  const existing = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.ownerUserId, DEMO_CUSTOMER_USER_ID))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(businessProfiles)
      .set({ organizationId: DEMO_CUSTOMER_ORGANIZATION_ID })
      .where(
        and(
          eq(businessProfiles.id, DEMO_BUSINESS_PROFILE_ID),
          isNull(businessProfiles.organizationId),
        ),
      );
    return;
  }

  const bundle = buildDemoBusinessProfileSeed();

  await db
    .insert(businessProfiles)
    .values(bundle.profile)
    .onConflictDoNothing({ target: businessProfiles.id });

  await db
    .insert(businessMembers)
    .values(bundle.member)
    .onConflictDoNothing({ target: businessMembers.id });

  for (const system of bundle.systems) {
    await db
      .insert(businessSystems)
      .values(system)
      .onConflictDoNothing({ target: businessSystems.id });
  }

  for (const req of bundle.requests) {
    await db
      .insert(businessRequests)
      .values(req)
      .onConflictDoNothing({ target: businessRequests.id });
  }

  for (const interaction of bundle.interactions) {
    await db
      .insert(businessInteractions)
      .values(interaction)
      .onConflictDoNothing({ target: businessInteractions.id });
  }

  console.info('[db:seed] Inserted demo BusinessProfile for АО «ЛогистикПром».');
}
