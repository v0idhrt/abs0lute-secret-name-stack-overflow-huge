import {
  CASE_COMPLETION_STATUS_LABELS,
  CASE_VERIFICATION_STATUS_LABELS,
  type ContractorFullProfile,
  type ContractorPortfolioCase,
  NON_COMMERCIAL_SUBTYPE_LABELS,
  SOLUTION_APPROACH_LABELS,
  SUPPORTING_DOCUMENT_KIND_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { Area, button, Check, Field, Form, grid, panel, Select } from './controls';
import { useDocument, useSaveCase } from './use-portfolio';

const groups = {
  commercial: 'Коммерческие кейсы',
  non_commercial: 'Некоммерческие кейсы',
  platform_safe_deal: 'Кейсы безопасных сделок',
};
export function Portfolio({ profile, token }: { profile: ContractorFullProfile; token: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <section className={panel} id="portfolio">
      <h2>Портфолио</h2>
      {Object.entries(groups).map(([key, title]) => {
        const items = profile.cases.filter(
          (item) => (item.origin === 'platform_safe_deal' ? item.origin : item.projectKind) === key,
        );
        return (
          <section key={key} className="space-y-2">
            <h3>{title}</h3>
            {!items.length && <p>Кейсов пока нет.</p>}
            {items.map((item) => (
              <CaseCard key={item.id} token={token} item={item} />
            ))}
          </section>
        );
      })}
      <button
        type="button"
        className={button}
        aria-expanded={adding}
        onClick={() => setAdding(!adding)}
      >
        {adding ? 'Отменить добавление' : 'Добавить кейс'}
      </button>
      {adding && <CaseEditor token={token} close={() => setAdding(false)} />}
    </section>
  );
}
function CaseCard({ item, token }: { item: ContractorPortfolioCase; token: string }) {
  const [editing, setEditing] = useState(false);
  return (
    <article className={panel} id={`portfolio-case-${item.id}`} aria-label={`Кейс «${item.title}»`}>
      <h4 className="font-medium">
        {item.title} {item.isNda && '· NDA'}
      </h4>
      <p>
        {CASE_VERIFICATION_STATUS_LABELS[item.verificationStatus]}
        {item.completionStatus === 'in_progress_confirmed_participation' &&
          ` · ${CASE_COMPLETION_STATUS_LABELS[item.completionStatus]}`}{' '}
        · {item.clientIndustry} · {item.periodLabel}
      </p>
      {item.verifiedFacts && item.verifiedFacts.length > 0 && (
        <section aria-label="Подтверждённые факты кейса">
          <p>Подтверждённые менеджером факты:</p>
          <ul className="list-disc pl-5">
            {item.verifiedFacts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </section>
      )}
      <p>
        {item.businessProblem} · {item.solutionDescription}
      </p>
      <p>
        {item.contractorRole} · {item.contractorContribution}
      </p>
      <p>{item.resultDescription}</p>
      {item.managerReviewComment && <p>Комментарий менеджера — {item.managerReviewComment}</p>}
      {item.safeDealBadge?.verifiedMetricsSummary.map((m) => (
        <p key={m.metricName}>
          {m.metricName} · {m.beforeValueLabel} → {m.afterValueLabel} {m.unit} · {m.effectSummary}
        </p>
      ))}
      {item.origin === 'external' && (
        <>
          <button type="button" className={button} onClick={() => setEditing(!editing)}>
            {editing ? 'Отменить изменения' : 'Редактировать кейс'}
          </button>
          {editing && <CaseEditor token={token} item={item} close={() => setEditing(false)} />}
          {item.projectKind === 'commercial' && <Documents token={token} item={item} />}
        </>
      )}
    </article>
  );
}
function Documents({ token, item }: { token: string; item: ContractorPortfolioCase }) {
  const [file, setFile] = useState<File | null>(null);
  const action = useDocument(token, item.id, file);
  return (
    <details className="space-y-3">
      <summary>Конфиденциальные документы ({item.supportingDocuments.length})</summary>
      <p>
        Подтвердите договор и выполнение или оплату. Файлы хранятся в закрытом S3 и доступны только
        вам и менеджеру проверки.
      </p>
      {item.supportingDocuments.map((doc) => (
        <div key={doc.id} className="break-all">
          <p>
            {SUPPORTING_DOCUMENT_KIND_LABELS[doc.kind]} · {doc.fileName}
          </p>
          <p>SHA-256 · {doc.sha256}</p>
          {doc.duplicateOfDocumentIds.length > 0 && (
            <p role="alert">
              Возможный дубликат — SHA-256 или реквизиты совпадают с другим документом.
            </p>
          )}
        </div>
      ))}
      <Form
        label="Конфиденциальный документ"
        action={action}
        reset
        onSaved={() => setFile(null)}
        success="Документ прикреплён"
      >
        <Select label="Вид документа" name="kind" options={SUPPORTING_DOCUMENT_KIND_LABELS} />
        <Field
          label="Файл документа (до 1,5 МБ)"
          type="file"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
        <Field label="Номер договора или акта" name="contractNumberHint" maxLength={120} />
        <Check label="Конфиденциальные данные в файле скрыты" name="redactedByContractor" />
        <button type="submit" className={button}>
          Прикрепить документ
        </button>
      </Form>
    </details>
  );
}
function CaseEditor({
  token,
  item,
  close,
}: {
  token: string;
  item?: ContractorPortfolioCase;
  close: () => void;
}) {
  const save = useSaveCase(token, item?.id);
  const [commercial, setCommercial] = useState(item?.projectKind !== 'non_commercial');
  const [nda, setNda] = useState(item?.isNda ?? false);
  const scope = item?.publicDisclosureScope;
  return (
    <Form label="Карточка кейса" action={save} onSaved={close}>
      <div className={grid}>
        <Field
          label="Название кейса"
          name="title"
          required
          minLength={2}
          defaultValue={item?.title}
        />
        <Select
          label="Тип проекта"
          name="projectKind"
          options={{ commercial: 'Коммерческий', non_commercial: 'Некоммерческий' }}
          defaultValue={item?.projectKind}
          onChange={(e) => setCommercial(e.target.value === 'commercial')}
        />
        {!commercial && (
          <Select
            label="Подтип проекта"
            name="nonCommercialSubtype"
            options={NON_COMMERCIAL_SUBTYPE_LABELS}
            defaultValue={item?.nonCommercialSubtype ?? 'pet_project'}
          />
        )}
        <Select
          label="Статус завершённости проекта"
          name="completionStatus"
          options={CASE_COMPLETION_STATUS_LABELS}
          defaultValue={item?.completionStatus ?? 'completed'}
        />
        <Field label="Название заказчика" name="clientName" defaultValue={item?.clientName ?? ''} />
        <Field
          label="Отрасль заказчика"
          name="clientIndustry"
          required
          minLength={2}
          defaultValue={item?.clientIndustry}
        />
        <Field
          label="Бизнес-процесс"
          name="businessFunction"
          defaultValue={item?.businessFunction ?? ''}
        />
        <Field
          label="Тип решения"
          name="solutionType"
          required
          minLength={2}
          defaultValue={item?.solutionType}
        />
        <Select
          label="Подход"
          name="approach"
          defaultValue={item?.approach}
          options={{ '': 'Определить по услугам', ...SOLUTION_APPROACH_LABELS }}
        />
        <Check label="Использовался ИИ" name="usedAi" defaultChecked={item?.usedAi} />
        <Area
          label="Бизнес-проблема"
          name="businessProblem"
          required
          minLength={4}
          defaultValue={item?.businessProblem}
        />
        <Area
          label="Описание решения"
          name="solutionDescription"
          required
          minLength={4}
          defaultValue={item?.solutionDescription}
        />
        <Field
          label="Основная функциональность"
          name="coreFunctionality"
          defaultValue={item?.coreFunctionality ?? ''}
        />
        <Field
          label="Оказанные услуги (через запятую)"
          name="servicesProvided"
          required
          defaultValue={item?.servicesProvided.join(', ')}
        />
        <Field
          label="Технологии (через запятую)"
          name="technologies"
          required
          defaultValue={item?.technologies.join(', ')}
        />
        <Field
          label="Ваша роль"
          name="contractorRole"
          required
          minLength={2}
          defaultValue={item?.contractorRole}
        />
        <Area
          label="Ваш вклад"
          name="contractorContribution"
          required
          minLength={4}
          defaultValue={item?.contractorContribution}
        />
        <Area
          label="Результат проекта"
          name="resultDescription"
          required
          minLength={4}
          defaultValue={item?.resultDescription}
        />
        <Field
          label="Период проекта"
          name="periodLabel"
          required
          minLength={2}
          defaultValue={item?.periodLabel}
        />
        <Field label="Длительность" name="durationLabel" defaultValue={item?.durationLabel ?? ''} />
        <Field
          label="Стоимость работ, ₽"
          type="number"
          min={0}
          name="costRub"
          defaultValue={item?.costRub ?? ''}
        />
        <Field
          label="Ссылки на проект (через запятую)"
          name="mediaLinks"
          defaultValue={item?.mediaLinks.join(', ')}
        />
        <Field
          label="Другое юрлицо или ИП"
          name="executionLegalEntityName"
          defaultValue={item?.executionLegalEntityName ?? ''}
        />
        <Field
          label="ИНН другого юрлица или ИП"
          name="executionLegalEntityInn"
          defaultValue={item?.executionLegalEntityInn ?? ''}
        />
        <Area
          label="Связь с другим юрлицом или ИП"
          name="executionLegalEntityRelationNote"
          defaultValue={item?.executionLegalEntityRelationNote ?? ''}
        />
      </div>
      <Check
        name="isNda"
        label="Кейс под NDA"
        checked={nda}
        onChange={(e) => setNda(e.target.checked)}
      />
      <fieldset key={String(nda)} className="space-y-2">
        <legend>Публичное раскрытие</legend>
        <Check
          name="hideClientName"
          label="Скрыть заказчика"
          disabled={nda}
          defaultChecked={nda || scope?.hideClientName}
        />
        <Check
          name="hideProjectCost"
          label="Скрыть стоимость"
          defaultChecked={nda !== item?.isNda ? nda : scope?.hideProjectCost}
        />
        <Check
          name="hideArchitectureDetails"
          label="Скрыть архитектуру"
          defaultChecked={nda !== item?.isNda ? nda : scope?.hideArchitectureDetails}
        />
      </fieldset>
      <Area
        name="allowedResultSummary"
        label="Разрешённое описание результата"
        defaultValue={scope?.allowedResultSummary ?? ''}
      />
      {commercial && (
        <Check
          name="submitForVerification"
          label="Передать кейс на проверку"
          defaultChecked={item?.verificationStatus === 'pending_review'}
        />
      )}
      <button type="submit" className={button}>
        Сохранить кейс
      </button>
    </Form>
  );
}
