import type { PartnerProfile } from '@app/shared';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { partnerProfiles } from './partner-network.schema';

export const DEMO_PARTNER_AGRO_EXPERT_ID = '00000000-0000-4000-8000-000000000901';
export const DEMO_PARTNER_PHARMA_COMPANY_ID = '00000000-0000-4000-8000-000000000902';
export const DEMO_PARTNER_METAL_APPLICANT_ID = '00000000-0000-4000-8000-000000000903';

const SEED_TIMESTAMP = '2026-02-01T09:00:00.000Z';

/**
 * Demo partners for FLOW 09 covering all 3 partner types (including combined types),
 * all 3 acquisition mechanisms, 2 verified active partners and 1 incoming applicant
 * ready for curator verification.
 */
export const PARTNER_PROFILE_SEEDS: PartnerProfile[] = [
  {
    id: DEMO_PARTNER_AGRO_EXPERT_ID,
    displayName: 'Виктор Соловьёв — Отраслевой эксперт по АПК и пищевому производству',
    organizationName: 'ИП Соловьёв В.А. / Консалтинг АПК',
    partnerTypes: ['industry_expert', 'niche_consultant'],
    acquisitionMechanism: 'proactive_search',
    sourceCaseId: null,
    contacts: {
      contactPerson: 'Виктор Соловьёв',
      email: 'v.soloviev@agro-expert.demo.ru',
      phone: '+7 (916) 440-12-88',
      telegram: '@v_soloviev_agro',
      website: 'https://agro-expert.demo.ru',
    },
    industries: ['Агропромышленный сектор', 'Производство и промышленность'],
    specializations: [
      'MES и учёт сырья в пищевом производстве',
      'ФГИС Меркурий и прослеживаемость партий',
      'Снижение потерь на линиях розлива и фасовки',
    ],
    region: 'Москва и ЦФО (выезд по РФ)',
    experienceSummary:
      '14 лет в автоматизации пищевых и перерабатывающих предприятий: аудит производственного учёта, прослеживаемость сырья и интеграция с ФГИС Меркурий / Честный ЗНАК. Проводит глубокую отраслевую диагностику с последующим возвратом ТЗ в экосистему платформы.',
    confirmedCompetencies: [
      'Аудит пищевого производства и прослеживаемости партий',
      'Интеграция ФГИС Меркурий и 1С:ERP',
      'Снижение производственных потерь на линиях фасовки',
    ],
    portfolioHighlights: [
      'Молочный комбинат (450 чел.): снижение расхождений по сырью на 38% за 3 месяца',
      'Агрохолдинг (6 площадок): диагностика учёта кормов и регламент внедрения MES',
    ],
    yearsOfExperience: 14,
    entryFeeFree: true,
    verificationStatus: 'active',
    verificationChecklist: {
      competenciesChecked: true,
      experienceChecked: true,
      termsAgreed: true,
      verifiedByCuratorName: 'Дмитрий Волков',
      verifiedAt: SEED_TIMESTAMP,
      verificationNotes:
        'Подтверждены кейсы по пищевой промышленности и индивидуальные условия MVP.',
    },
    cooperationTerms: {
      supportedModels: ['expert_involvement', 'joint_delivery'],
      preferredMonetizationModel: 'expert_service_fee',
      commissionPolicyStatus: 'open_mvp_individual',
      commercialTermsNote:
        'Экспертная диагностика с приоритетным возвратом реализации на платформу; вознаграждение согласуется индивидуально под объём кейса.',
      ndaSigned: true,
    },
    availability: 'available',
    availabilityNote: 'Готов брать 1–2 отраслевых кейса в месяц',
    curatorNotes: 'Надёжный отраслевой эксперт для нетиповых задач АПК и пищепрома.',
    casesTransferredCount: 2,
    completedCasesCount: 2,
    returnedToPlatformCount: 2,
    latestFeedbackSummary: 'Заказчики отмечают глубину отраслевого разбора и чёткое ТЗ для пилота.',
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: DEMO_PARTNER_PHARMA_COMPANY_ID,
    displayName: 'МедТехИнтеграция — Интегратор фармацевтики и холодовой логистики',
    organizationName: 'ООО «МедТехИнтеграция»',
    partnerTypes: ['partner_company', 'industry_expert'],
    acquisitionMechanism: 'case_driven_search',
    sourceCaseId: null,
    contacts: {
      contactPerson: 'Ольга Романова',
      email: 'partners@medtech-integration.demo.ru',
      phone: '+7 (812) 602-31-90',
      telegram: '@medtech_integration',
      website: 'https://medtech-integration.demo.ru',
    },
    industries: ['Медицина и фармацевтика', 'Логистика, склад и транспорт'],
    specializations: [
      'МДЛП / Честный ЗНАК для фармдистрибуции',
      'Контроль холодовой цепи и валидация GDP-складов',
      'Интеграция МИС / ЛИС и валидируемых учётных контуров',
    ],
    region: 'Санкт-Петербург и вся РФ',
    experienceSummary:
      'Специализированная инжиниринговая компания (35 инженеров и методологов) для задач фармы, медтехники и GDP-логистики. Участвует как в совместной реализации с командами платформы, так и в комплексных регуляторных проектах.',
    confirmedCompetencies: [
      'Регуляторика МДЛП и валидация GDP-складов',
      'Телеметрия холодовой цепи и оповещения об отклонениях',
      'Комплексная реализация решений для фармдистрибьюторов',
    ],
    portfolioHighlights: [
      'Фармдистрибьютор (12 складов): мониторинг холодовой цепи и интеграция с WMS',
      'Сеть клинико-диагностических лабораторий: автоматизация маршрутизации биоматериала',
    ],
    yearsOfExperience: 9,
    entryFeeFree: true,
    verificationStatus: 'active',
    verificationChecklist: {
      competenciesChecked: true,
      experienceChecked: true,
      termsAgreed: true,
      verifiedByCuratorName: 'Елена Соколова',
      verifiedAt: SEED_TIMESTAMP,
      verificationNotes: 'Проверены портфолио, лицензии и готовность к совместной реализации.',
    },
    cooperationTerms: {
      supportedModels: ['expert_involvement', 'joint_delivery', 'referral_transfer'],
      preferredMonetizationModel: 'open_to_agree',
      commissionPolicyStatus: 'open_mvp_individual',
      commercialTermsNote:
        'Приоритет — экспертное подключение и совместная реализация; реферальная передача только для узкорегуляторных проектов по отдельному согласованию.',
      ndaSigned: true,
    },
    availability: 'limited',
    availabilityNote: 'Ограниченная загрузка до конца квартала, приоритет — экспертные диагностики',
    curatorNotes: 'Привлечены под кейс фармлогистики, проверены по компетенциям GDP/МДЛП.',
    casesTransferredCount: 1,
    completedCasesCount: 1,
    returnedToPlatformCount: 0,
    latestFeedbackSummary:
      'Сильная регуляторная команда, оперативно отвечают на обезличенные брифы.',
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: DEMO_PARTNER_METAL_APPLICANT_ID,
    displayName: 'Андрей Кузнецов — Профильный консультант по ЧПУ и термообработке',
    organizationName: 'Лаборатория промышленной диагностики «СтальПроф»',
    partnerTypes: ['niche_consultant'],
    acquisitionMechanism: 'self_application',
    sourceCaseId: null,
    contacts: {
      contactPerson: 'Андрей Кузнецов',
      email: 'a.kuznetsov@stalprof-lab.demo.ru',
      phone: '+7 (343) 290-55-14',
      telegram: '@kuznetsov_cnc',
      website: 'https://stalprof-lab.demo.ru',
    },
    industries: ['Производство и промышленность', 'Металлообработка и машиностроение'],
    specializations: [
      'Вибродиагностика шпинделей станков ЧПУ',
      'Контроль температурных режимов печей обжига и закалки',
      'Снижение производственного брака на серийных линиях',
    ],
    region: 'Екатеринбург и Уральский ФО',
    experienceSummary:
      'Узкопрофильный инженер-консультант по предиктивной диагностике станков с ЧПУ и термических печей. Подал самостоятельную заявку на вступление в партнёрскую сеть Ассоциации для участия в сложных промышленных кейсах.',
    confirmedCompetencies: [],
    portfolioHighlights: [
      'Завод прецизионного литья: снижение брака при термообработке с 6.4% до 1.9%',
      'Механообрабатывающий цех (42 станка ЧПУ): аудит вибродатчиков и регламент ТОиР',
    ],
    yearsOfExperience: 11,
    entryFeeFree: true,
    verificationStatus: 'applicant',
    verificationChecklist: {
      competenciesChecked: false,
      experienceChecked: false,
      termsAgreed: false,
      verifiedByCuratorName: null,
      verifiedAt: null,
      verificationNotes: null,
    },
    cooperationTerms: {
      supportedModels: ['expert_involvement', 'joint_delivery'],
      preferredMonetizationModel: 'open_to_agree',
      commissionPolicyStatus: 'open_mvp_individual',
      commercialTermsNote:
        'Готов обсуждать индивидуальные условия по конкретным кейсам, бесплатное вступление в MVP.',
      ndaSigned: false,
    },
    availability: 'available',
    availabilityNote: 'Ожидает первичной проверки компетенций и условий у куратора',
    curatorNotes: null,
    casesTransferredCount: 0,
    completedCasesCount: 0,
    returnedToPlatformCount: 0,
    latestFeedbackSummary: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
];

function toPartnerProfileRow(partner: PartnerProfile) {
  return {
    id: partner.id,
    displayName: partner.displayName,
    organizationName: partner.organizationName,
    acquisitionMechanism: partner.acquisitionMechanism,
    sourceCaseId: partner.sourceCaseId,
    verificationStatus: partner.verificationStatus,
    availability: partner.availability,
    entryFeeFree: partner.entryFeeFree,
    casesTransferredCount: partner.casesTransferredCount,
    completedCasesCount: partner.completedCasesCount,
    returnedToPlatformCount: partner.returnedToPlatformCount,
    details: partner,
    createdAt: new Date(partner.createdAt),
    updatedAt: new Date(partner.updatedAt),
  };
}

/**
 * Idempotent bootstrap seed: inserts 3 demo partners without overwriting
 * curator verifications or profile edits made through the product.
 */
export async function seedPartnerNetwork(db: PostgresJsDatabase): Promise<void> {
  await db
    .insert(partnerProfiles)
    .values(PARTNER_PROFILE_SEEDS.map(toPartnerProfileRow))
    .onConflictDoNothing();
}
