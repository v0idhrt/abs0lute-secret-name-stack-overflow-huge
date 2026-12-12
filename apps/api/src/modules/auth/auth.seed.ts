import type { CustomerProfile, DemoAccountPreview, ExecutorProfile, UserRole } from '@app/shared';
import { eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { hashPassword } from './auth.crypto';
import { type NewUserRow, users } from './auth.schema';

export interface DemoUserSeed {
  id: string;
  role: UserRole;
  email: string;
  demoPassword: string;
  fullName: string;
  headline: string;
  organizationOrTrack: string;
  customerProfile?: CustomerProfile;
  executorProfile?: ExecutorProfile;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Public hackathon demo fixtures. They are intentionally hardcoded so the
 * showcase works offline through the in-memory repository.
 */
export const demoUserSeeds: DemoUserSeed[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    role: 'customer',
    email: 'customer@demo.platform.ru',
    demoPassword: 'CustomerDemo2026!',
    fullName: 'Алексей Смирнов',
    headline:
      'Операционный директор логистической компании, запускает ИИ-пилот с контролем KPI и эскроу',
    organizationOrTrack: 'АО «ЛогистикПром» · Логистика и цепочки поставок',
    customerProfile: {
      companyName: 'АО «ЛогистикПром»',
      companyWebsite: 'https://logisticprom.demo.ru',
      businessDescription:
        'Федеральный 3PL-оператор складской и магистральной логистики для B2B-ритейла.',
      position: 'Операционный директор (COO)',
      industry: 'Логистика и цепочки поставок',
      businessGoal:
        'Снизить время обработки транспортных накладных и претензий на 40% через ИИ-пилот с защитой бюджета (эскроу) и прозрачными KPI.',
    },
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    role: 'executor',
    email: 'executor@demo.platform.ru',
    demoPassword: 'ExecutorDemo2026!',
    fullName: 'Мария Ковалёва',
    headline: 'ML / LLM-инженер для автоматизации документооборота и логистики',
    organizationOrTrack: 'NLP и RAG-решения · Уровень middle · Готова к наставничеству',
    executorProfile: {
      specialization: 'ML / LLM-инженер (NLP и автоматизация документооборота)',
      experienceLevel: 'middle',
      skills: ['Python', 'LLM / RAG', 'OCR', 'FastAPI', 'GigaChat / YandexGPT'],
      mentorReady: true,
      bio: 'Разрабатываю прикладные ИИ-решения для автоматизации бэк-офиса и логистики. Готова запустить демо-пилот в песочнице с фиксацией результата по KPI.',
      verifiedCasesCount: 3,
    },
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    role: 'manager',
    email: 'manager@demo.platform.ru',
    demoPassword: 'ManagerDemo2026!',
    fullName: 'Елена Соколова',
    headline: 'Менеджер верификации исполнителей и коммерческого портфолио',
    organizationOrTrack: 'Юридическая, финансовая и документальная проверка подрядчиков',
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    role: 'curator',
    email: 'curator@demo.platform.ru',
    demoPassword: 'CuratorDemo2026!',
    fullName: 'Дмитрий Волков',
    headline: 'Куратор безопасных сделок и валидации метрик KPI',
    organizationOrTrack: 'Сопровождение безопасных сделок, контроль сроков и эффективности',
  },
  {
    id: '00000000-0000-4000-8000-000000000005',
    role: 'expert',
    email: 'expert@demo.platform.ru',
    demoPassword: 'ExpertDemo2026!',
    fullName: 'Игорь Белов',
    headline: 'Профильный эксперт Ассоциации: архитектура интеграций 1С/CRM и прикладного ИИ',
    organizationOrTrack: 'Экспертный совет Ассоциации · ИТ-интеграции, документооборот, LLM/OCR',
  },
  {
    id: '00000000-0000-4000-8000-000000000006',
    role: 'expert',
    email: 'expert2@demo.platform.ru',
    demoPassword: 'Expert2Demo2026!',
    fullName: 'Наталья Громова',
    headline:
      'Профильный эксперт Ассоциации: оптимизация бизнес-процессов, ERP и экономика внедрений',
    organizationOrTrack:
      'Экспертный совет Ассоциации · Операции, логистика, экономическая целесообразность',
  },
];

export function getDemoAccountsPreview(): DemoAccountPreview[] {
  return demoUserSeeds.map((seed) => ({
    role: seed.role,
    email: seed.email,
    demoPassword: seed.demoPassword,
    fullName: seed.fullName,
    headline: seed.headline,
    organizationOrTrack: seed.organizationOrTrack,
  }));
}

export function buildDemoUserInsert(seed: DemoUserSeed): NewUserRow {
  return {
    id: seed.id,
    email: normalizeEmail(seed.email),
    passwordHash: hashPassword(seed.demoPassword),
    role: seed.role,
    fullName: seed.fullName,
    isDemo: true,
    customerProfile: seed.customerProfile ?? null,
    executorProfile: seed.executorProfile ?? null,
  };
}

export async function seedDemoUsers(db: PostgresJsDatabase): Promise<void> {
  for (const seed of demoUserSeeds) {
    const email = normalizeEmail(seed.email);
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing.length > 0) {
      continue;
    }

    await db
      .insert(users)
      .values(buildDemoUserInsert(seed))
      .onConflictDoNothing({ target: users.email });
    console.info(`[db:seed] Inserted demo ${seed.role} account ${email}.`);
  }
}
