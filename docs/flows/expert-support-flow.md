# FLOW 07 — ЭКСПЕРТНОЕ СОПРОВОЖДЕНИЕ

**Статус:** утверждено к реализации MVP и интегрировано в сквозной контур платформы (`@app/shared`, `@app/api`, `@app/web`).

Настоящий документ фиксирует каноническую продуктовую и техническую спецификацию `FLOW 07` и матрицу переиспользования/слияния с уже существующими контурами платформы (`FLOW 01`, `FLOW 02`, `FLOW 04`, `FLOW 06`, `Diagnostic Engine`, `BusinessProfile`, `ObjectStorageGateway`).

---

## 1. Назначение и точки подключения

1. **Цель:** добровольное подключение профильного эксперта Ассоциации для разбора задач, с которыми не справилась автоматизированная диагностика (`out_of_rag`, высокая сложность, множественные итерации правок), либо для независимой проверки результатов по инициативе заказчика.
2. **Этапы подключения:**
   - выявление проблемы и её причин (`problem_and_causes`);
   - подбор решения и оценка технической осуществимости (`solution`, `technical_feasibility`);
   - оценка экономической целесообразности (`economic_feasibility`);
   - формирование и проверка ТЗ (`technical_spec`), а также нестандартные вопросы (`other`).
3. **Точки входа (`originStage`):**
   - экран диагностики и подтверждения проблемы (`diagnostic`);
   - экран формирования и утверждения ТЗ (`technical_spec`);
   - вкладка «Экспертное сопровождение» внутри страницы существующего проекта (`project_page`).

---

## 2. Матрица слияния (Merge) и переиспользования (Reuse) с существующей кодовой базой

| Подсистема / Сущность                                   | Что уже было в репозитории                                                                                                                                                                                        | Решение при интеграции FLOW 07                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Пользователи и роли (`auth`)                            | Роли `customer`, `executor`, `manager`, `curator` и демо-аккаунты в `auth.seed.ts`                                                                                                                                | Переиспользуется таблица `users` и стандартные контакты (`fullName`, `email`, `phone`). Добавлена роль `expert` (`POST /api/v1/auth/login/expert`, 2 демо-эксперта Ассоциации) **без открытой регистрации**. Полномочия сотрудника Ассоциации по очереди `07.03` и допуску `07.06` выполняют роли `manager` и `curator`.                                      |
| Справочники компетенций (`07.06`)                       | 5 версионируемых справочников `FLOW 06` (`CONTRACTOR_SERVICE_OPTIONS`, `CONTRACTOR_SOLUTION_TYPE_OPTIONS`, `CONTRACTOR_TECH_STACK_OPTIONS`, `INDUSTRY_DICTIONARY_OPTIONS`, `BUSINESS_PROCESS_DICTIONARY_OPTIONS`) | Прямое переиспользование канонических справочников для `competencies`, `industryExperience` и `technologyExperience` в `ExpertProfile` (без отдельного публичного каталога и числового рейтинга экспертов).                                                                                                                                                   |
| Профиль бизнеса, S3-файлы и проект                      | `BusinessProfile`, `BusinessSystem`, `BusinessDocument` (`ObjectStorageGateway` / SeaweedFS), `DiagnosticSession`                                                                                                 | Все данные бизнеса и проекта подтягиваются в `07.01` автоматически без повторных анкет; заказчик выбирает чеклист разрешённых материалов `sharedMaterialsChecklist` и при необходимости прикрепляет S3-документы / ссылки (`ExpertMaterialRef`).                                                                                                              |
| Форматы вопросов (`07.02`, `07.04`)                     | `DiagnosticAnswerFormatSchema` (`free_text`, `single_choice`, `multi_choice`, `number_or_range`, `yes_no_unknown`, `file_upload`)                                                                                 | `ExpertQuestion` напрямую использует `DiagnosticAnswerFormatSchema` и опции диагностики + явный флаг `isUnknownAnswer` («Заказчик не знает ответа» → фиксируется неизвестное значение).                                                                                                                                                                       |
| Прототип Шага 4.1 и RAG-flywheel (`diagnostic`)         | Схематичное поле `session.expertReview` (`POST /diagnostic/sessions/{id}/expert-review`, депозит 5 000 ₽ в зачёт эскроу) и автопополнение `diagnostic_rag_cases` (`vector(64)`) при `coverage === 'none'`         | Слито в единый контур: модуль `expert` синхронизирует сводный статус в `session.expertReview`, запускает каскадный пересчёт `DiagnosticSession` при принятии рекомендаций заказчиком и сохраняет пополнение `pgvector` RAG обезличенным прецедентом при проверке нетипового запроса (`out_of_rag`).                                                           |
| Инвалидация подбора (`FLOW 06`) и сделки (`FLOW 02–04`) | Шина `emitMatchingInvalidation` (`SpecificationVersionChanged`) и модуль `deals` (`project_deals`)                                                                                                                | При применении рекомендаций эксперта создаётся новая версия ТЗ и рассылается `SpecificationVersionChanged` (`MatchingRun` переходит в `OUTDATED`). Если по проекту уже заключена активная сделка (`findActiveConcludedDealForSession`), прямое изменение материалов через `FLOW 07` блокируется (`409 DEAL_ALREADY_CONCLUDED`) с направлением в `FLOW 02–04`. |

---

## 3. Четыре основные сущности Backend (`apps/api/src/modules/expert/`)

1. **`expert_profiles` (`ExpertProfile`, экран `07.06`):**
   - `userId` (PK / связь с `users`), `experienceDescription`, `competencies[]`, `industryExperience[]`, `technologyExperience[]`, `supportingMaterials[]`, `availability` (`available | limited | unavailable`), `admissionStatus` (`pending | admitted | suspended | revoked`, управляется только Ассоциацией), автоматически рассчитываемый `activeRequestsCount`.
2. **`expert_requests` (`ExpertRequest`, экраны `07.01`–`07.04`):**
   - привязка к проекту (`sessionId`, `businessProfileId`, `businessRequestId`, `customerUserId`), `requestNumber` (`EXP-YYYY-NNNN`), `originStage`, `aiTriggerReason`, `inspectionSubjects[]`, `reason`, `additionalQuestion`, `additionalMaterials[]`, `sharedMaterialsChecklist[]`, `dataTransferConsent`;
   - условия услуги (`serviceTerms` — контракт интеграции с `FLOW 09`: возвратный депозит в зачёт эскроу, лимит уточнений, SLA);
   - основной статус `status` (`DRAFT`, `SUBMITTED`, `ASSIGNED`, `IN_PROGRESS`, `WAITING_FOR_CUSTOMER`, `CONCLUSION_READY`, `REVISION_REQUESTED`, `COMPLETED`, `CANCELLED`);
   - **три отдельных независимых контура состояния:** `customerDecision` (`pending | accepted | rejected | clarification_requested | not_applicable`), `conclusionFreshness` (`not_published | actual | outdated_project_changed | superseded | withdrawn`), `paymentStatus` (`not_required_in_draft | deposit_reserved | paid | refunded`);
   - назначение и конфликт интересов: `assignedExpertUserId`, `previousExpertUserIds[]` (мгновенная потеря доступа при переназначении), `dueDate`, `conflictOfInterestConfirmed`, `unavailableNotice`, `shareConclusionWithContractors` (по умолчанию `false`), черновик проверки разделов `sectionReviewsDraft[]`, AI-резюме материалов `aiMaterialsSummary`, переписка `messages[]`.
3. **`expert_questions` (`ExpertQuestion`, экраны `07.02`, `07.04`):**
   - `requestId`, `expertUserId`, `targetSection`, `questionText`, `answerFormat` (`DiagnosticAnswerFormat`), `options[]`, структурированный ответ заказчика, флаг `isUnknownAnswer`, `attachments[]`, `status` (`open | answered | cancelled`).
4. **`expert_conclusions` (`ExpertConclusion`, экраны `07.02`, `07.04`, `07.05`):**
   - `requestId`, `expertUserId`, `expertName`, `version` (`1..N`), `publicationStatus` (`published | superseded | withdrawn`), `overallResult` (`materials_correct | changes_required | insufficient_data | implementation_not_recommended`), `shortSummary`, `reviewedSections[]`, `identifiedProblems[]`, `proposedChanges[]` (раздел, исходное значение, новое значение, обоснование, критичность + опциональный `structuredPatch`), `alternativeSolutions[]`, `risksAndConstraints[]`, `missingData[]`, `nextActions`, `additionalMaterials[]`, `reviewedSnapshotVersion`, `customerDecision`, `appliedAt` (защита от повторного применения), `appliedResultTzVersion`, `recalculatedDomains[]`.

---

## 4. Каскадный пересчёт проекта и отметка «Проверено экспертом»

1. **Инвариант неизменности до акцепта:** эксперт никогда не редактирует утверждённые материалы проекта напрямую и не утверждает ТЗ за заказчика.
2. **Матрица каскадного пересчёта при принятии рекомендаций заказчиком (единым набором в MVP):**
   - `problem_or_causes` (Проблема или причины) → пересматриваются **Решение, экономика, ТЗ**;
   - `solution` (Решение) → пересматриваются **Экономика, ТЗ**;
   - `economic_assumptions` (Экономические предположения) → пересматриваются **Расчёты и зависимые требования (ТЗ)**;
   - `technical_requirements` (Технические требования) → пересматривается **ТЗ**.
3. **Правило отметки «Проверено экспертом» (`isExpertVerificationBadgeActive`):**
   - отметка присваивается конкретной версии ТЗ (`technicalSpec.expertVerifiedTzVersion = technicalSpec.version`) **только** если проверена текущая версия материалов и либо `overallResult === 'materials_correct'`, либо заказчик применил рекомендации эксперта по устранению существенных замечаний;
   - оплата услуги или подача заявки **не** присваивает отметку автоматически;
   - любое последующее изменение проекта/ТЗ увеличивает `technicalSpec.version`, после чего `expertVerifiedTzVersion !== version` и отметка автоматически перестаёт действовать до повторной проверки.
