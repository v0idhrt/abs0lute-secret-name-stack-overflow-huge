import {
  METRIC_EVIDENCE_KIND_LABELS,
  METRIC_VALIDATION_STATUS_LABELS,
  type ProjectDeal,
} from '@app/shared';
import { Area, button, Field, Form, grid, Select } from './controls';
import { availableActions, useConfirmMetrics, useMeasurements } from './use-contractor-deals';

export function ProjectMetrics({ project, token }: { project: ProjectDeal; token: string }) {
  const actions = availableActions(project);
  const submit = useMeasurements(token, project);
  const confirm = useConfirmMetrics(token, project.id);
  const financial = project.financialEvaluation;
  return (
    <section className="space-y-3 border-t border-slate-700 pt-3">
      <h3>Эффективность после запуска</h3>
      {project.launchedInProductionAt && (
        <p>Запуск — {new Date(project.launchedInProductionAt).toLocaleDateString('ru-RU')}</p>
      )}
      {project.scheduledEfficiencyEvaluationAt && (
        <p>
          Плановый замер —{' '}
          {new Date(project.scheduledEfficiencyEvaluationAt).toLocaleDateString('ru-RU')}
        </p>
      )}
      {project.metrics.map((m) => (
        <div key={m.id}>
          <strong>
            {m.name} ({m.unit})
          </strong>{' '}
          · {METRIC_VALIDATION_STATUS_LABELS[m.validationStatus]}
          <p>
            До — {m.baselineValue ?? m.baselineUnknownNote ?? 'нет данных'} · Цель —{' '}
            {m.targetValue ?? 'не задана'} · После — {m.measuredAfterValue ?? 'нет данных'}{' '}
            {m.measuredAfterPeriodLabel}
          </p>
          <p>
            {m.dataSource} · {m.calculationMethod} · {m.observationWindowDays} дн.
          </p>
          {m.evidence.map((item) => (
            <p key={item.id}>
              {METRIC_EVIDENCE_KIND_LABELS[item.kind]} · {item.title} · {item.referenceOrSummary}
            </p>
          ))}
          <p>
            {m.comparableConditionsNote} {m.counterpartyDisputeNote} {m.curatorComment}
          </p>
        </div>
      ))}
      {financial && (
        <p>
          Чистый ежемесячный эффект —{' '}
          {financial.netMonthlyEffectRub === null
            ? 'нет данных'
            : `${financial.netMonthlyEffectRub} ₽`}{' '}
          · Окупаемость —{' '}
          {financial.estimatedPaybackMonths === null
            ? 'нет данных'
            : `${financial.estimatedPaybackMonths} мес.`}
        </p>
      )}
      {actions.submit && (
        <Form label="Замеры эффективности" action={submit} success="Замеры отправлены">
          <p>
            Заполните замеры для доступных метрик. Если значение неизвестно, оставьте его пустым и
            укажите период и причину.
          </p>
          {project.metrics.map((m) => (
            <fieldset key={m.id} className="space-y-2">
              <legend>{m.name}</legend>
              <div className={grid}>
                <Field
                  name={`value-${m.id}`}
                  label="Значение после запуска"
                  type="number"
                  step="any"
                />
                <Field name={`period-${m.id}`} label="Период замера" minLength={2} />
                <Field name={`note-${m.id}`} label="Сопоставимость условий" />
                <Select
                  name={`kind-${m.id}`}
                  label="Вид доказательства"
                  options={{ '': 'Без доказательства', ...METRIC_EVIDENCE_KIND_LABELS }}
                />
                <Field name={`title-${m.id}`} label="Название доказательства" minLength={2} />
                <Field
                  name={`summary-${m.id}`}
                  label="Ссылка или описание доказательства"
                  minLength={2}
                />
              </div>
            </fieldset>
          ))}
          <div className={grid}>
            <Field
              name="monthlyOperatingCostRub"
              label="Ежемесячные расходы, ₽"
              type="number"
              min={0}
            />
            <Field
              name="confirmedMonthlyMonetaryBenefitRub"
              label="Подтверждённая выгода в месяц, ₽"
              type="number"
            />
          </div>
          <button type="submit" className={button}>
            Отправить замеры эффективности
          </button>
        </Form>
      )}
      {actions.confirm && (
        <Form label="Проверка замеров" action={confirm}>
          <Area label="Комментарий к замерам" name="comment" />
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="decision" value="confirm" className={button}>
              Подтвердить замеры
            </button>
            <button type="submit" name="decision" value="dispute" className={button}>
              Оспорить замеры
            </button>
          </div>
        </Form>
      )}
    </section>
  );
}
