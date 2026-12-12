import type { ExpertProfile } from '@app/shared';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { expertProfiles } from './expert.schema';

export const DEMO_EXPERT_IGOR_USER_ID = '00000000-0000-4000-8000-000000000005';
export const DEMO_EXPERT_NATALIA_USER_ID = '00000000-0000-4000-8000-000000000006';

const SEED_TIMESTAMP = '2026-01-01T00:00:00.000Z';

/**
 * Demo expert profiles tied to the `expert` demo accounts from `auth.seed.ts`.
 * Admission and availability are managed by Association staff (07.06), while
 * `activeRequestsCount` is always recomputed from live requests.
 */
export const EXPERT_PROFILE_SEEDS: ExpertProfile[] = [
  {
    userId: DEMO_EXPERT_IGOR_USER_ID,
    fullName: 'Игорь Белов',
    email: 'expert@demo.platform.ru',
    phone: null,
    headline: 'Эксперт по интеграциям и ИИ-решениям в документообороте',
    experienceDescription:
      'Более 15 лет проектирую интеграции учётных систем и ИИ-сервисы для документооборота: 1С, ЭДО, OCR первичных документов, RAG-поддержка и автоматизация первичной бухгалтерии. Провожу независимую проверку ТЗ и технико-экономическую оценку внедрений.',
    competencies: [
      'Интеграция информационных систем',
      'Разработка ИИ-решений',
      'Документооборот и первичная бухгалтерия',
    ],
    industryExperience: ['Логистика, склад и транспорт', 'ИТ, SaaS и цифровые сервисы'],
    technologyExperience: ['1С', 'Python', 'LLM / RAG', 'OCR / Компьютерное зрение'],
    supportingMaterials: [],
    availability: 'available',
    admissionStatus: 'admitted',
    activeRequestsCount: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    userId: DEMO_EXPERT_NATALIA_USER_ID,
    fullName: 'Наталья Громова',
    email: 'expert2@demo.platform.ru',
    phone: null,
    headline: 'Эксперт по автоматизации торговли, склада и операционных процессов',
    experienceDescription:
      'Специализируюсь на аудите и автоматизации бизнес-процессов торговых и производственных компаний: 1С, Битрикс24, МойСклад, складской учёт и управленческая отчётность. Помогаю проверить экономическую целесообразность решений и корректность требований к внедрению.',
    competencies: [
      'Аудит и консалтинг',
      'Автоматизация бизнес-процессов',
      'Склад, операции и логистика',
    ],
    industryExperience: [
      'Оптовая и розничная торговля / E-commerce',
      'Логистика, склад и транспорт',
    ],
    technologyExperience: ['1С', 'Битрикс24', 'МойСклад', 'BI / DataLens / Power BI'],
    supportingMaterials: [],
    availability: 'available',
    admissionStatus: 'admitted',
    activeRequestsCount: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
];

function toProfileRow(profile: ExpertProfile) {
  return {
    userId: profile.userId,
    admissionStatus: profile.admissionStatus,
    availability: profile.availability,
    details: profile,
    createdAt: new Date(profile.createdAt),
    updatedAt: new Date(profile.updatedAt),
  };
}

/**
 * Idempotent bootstrap seed: inserts demo expert profiles without overwriting
 * admission statuses or profile edits made through the product.
 */
export async function seedExpertSupport(db: PostgresJsDatabase): Promise<void> {
  await db
    .insert(expertProfiles)
    .values(EXPERT_PROFILE_SEEDS.map(toProfileRow))
    .onConflictDoNothing();
}
