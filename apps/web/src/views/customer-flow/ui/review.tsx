// @role заказчик

import { UpdateCustomerCompanySchema } from '@app/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useContext, useState } from 'react';
import {
  CustomerApiError,
  customerApi,
  customerErrorMessage,
  syncCustomerBusiness,
  syncDiagnosticSession,
  useDemo,
} from '@/entities/session';
import { NavigationMode, useNavigate } from '@/shared/routing/navigation';
import { Action } from '@/shared/ui/flow';
import { Form, field, strings } from '@/shared/ui/form';
import { ArrowRight, Building2, Pencil, ScanSearch } from '@/shared/ui/icons';
import { Illustration } from '@/shared/ui/illustration';
import { PendingLabel } from '@/shared/ui/kit/base';
import { industries } from '../model/diagnosis';
import { isBriefCompleted } from '../model/onboarding';
import {
  approved,
  assess,
  type Customer,
  documentFields,
  estimate,
  pairs,
  savePairs,
  scales,
  sections,
  specificationSection,
  text,
} from '../model/specification';
import { Deadline, Terms } from './conditions';
import { DocumentReveal } from './document-reveal';
import { OnboardingGate } from './onboarding-gate';
import s from './review.module.css';
import { SolutionChat } from './solution-chat';

const profile = [
  field('company', 'Компания'),
  field('industry', 'Отрасль', { type: 'select', options: industries }),
  field('business', 'Деятельность', { type: 'textarea' }),
  field('scale', 'Масштаб', { type: 'select', options: scales }),
  field('software', 'Используемые системы'),
];
const details = [
  ['problem', 'Проблема'],
  ['cause', 'Возможная причина'],
  ['target', 'Желаемый результат'],
  ['solution', 'Решение'],
  ['reason', 'Почему это подходит'],
  ['ai', 'Нужен ли ИИ'],
] as const;

function useProject() {
  const { state, update, customerHydrating } = useDemo();
  const c = state.customer;
  const real = useContext(NavigationMode) === 'product';
  const sessionId = text(c, 'sessionId');
  const navigate = useNavigate();
  const save = (patch: Customer) =>
    update((draft) => {
      Object.assign(draft.customer, patch);
    });
  return { c, save, navigate, range: estimate(c), real, sessionId, update, customerHydrating };
}

function Facts({ items }: { items: [string, string][] }) {
  return (
    <dl>
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || 'Не указано'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Review() {
  const { c, save, navigate, range, real, sessionId, update, customerHydrating } = useProject();
  const queryClient = useQueryClient();
  const [index, select] = useState(0);
  const [edit, setEdit] = useState<'profile' | 'chat' | 'deadline' | null>(null);
  const [message, notify] = useState('');
  const [generationError, setGenerationError] = useState('');
  const { mutateAsync: editProfile, isPending: savingProfile } = useMutation({
    mutationFn: async (values: Record<string, string>) => {
      const policy = UpdateCustomerCompanySchema.parse(values);
      const workspace = await customerApi.updateBusinessProfile(policy);
      update((state) => syncCustomerBusiness(state, workspace));
      const session = await customerApi.updateReview(sessionId, policy);
      update((state) => syncDiagnosticSession(state, session, workspace.documents));
    },
  });
  const { mutateAsync: saveDeadline, isPending: savingDeadline } = useMutation({
    mutationFn: async (values: Customer) => {
      const session = await customerApi.updateReview(sessionId, {
        weeksMin: Number(values.weeksMin),
        weeksMax: Number(values.weeksMax),
      });
      update((state) => syncDiagnosticSession(state, session));
    },
  });
  const { mutateAsync: generate, isPending: generating } = useMutation({
    mutationFn: async () => {
      const session = await customerApi.generateTz(sessionId).catch(async (issue) => {
        const conflict =
          issue instanceof CustomerApiError && issue.code === 'DIAGNOSTIC_SESSION_CHANGED';
        const interrupted =
          issue instanceof TypeError || (issue instanceof CustomerApiError && issue.status >= 500);
        if (!conflict && !interrupted) throw issue;
        // Generation may have committed after the browser lost the response.
        const latest = await customerApi.getSession(sessionId).catch(() => undefined);
        if (latest?.tzDocument?.confirmed && latest.result?.technicalSpec) return latest;
        if (conflict)
          throw new Error(
            'Бриф изменился. Обновите страницу и проверьте данные перед формированием ТЗ.',
          );
        throw issue;
      });
      update((state) => syncDiagnosticSession(state, session));
      void queryClient.invalidateQueries({ queryKey: ['customer-flow'] });
    },
  });
  if (real && !customerHydrating && !sessionId) {
    return (
      <div className={s.root}>
        <OnboardingGate c={c} real={real} panelClass={s.panel} actionsClass={s.buttons} />
      </div>
    );
  }
  if (real && !customerHydrating && sessionId && !isBriefCompleted(c, true)) {
    return (
      <div className={s.root}>
        <OnboardingGate
          c={c}
          real={real}
          override={{
            title: 'Бриф ещё не заполнен',
            description:
              'Ответьте на вопросы брифа, чтобы система сформировала диагностику, оценку бюджета и черновик ТЗ.',
            primaryLabel: 'Пройти бриф',
            primaryTo: 'client-brief',
          }}
          panelClass={s.panel}
          actionsClass={s.buttons}
        />
      </div>
    );
  }
  const list = pairs(c);
  const activeIndex = index < list.length ? index : 0;
  const pair = list[activeIndex] ?? {
    problem: '',
    cause: '',
    solution: '',
    target: '',
    reason: '',
    ai: '',
  };
  const ready =
    (!real || !!sessionId) &&
    list.length > 0 &&
    list.every((p) => p.problem && p.solution && p.target);
  const busy = customerHydrating || savingProfile || savingDeadline || generating;
  function revised() {
    setGenerationError('');
    setEdit(null);
    notify('Данные обновлены. Проверьте решение и оценку перед подтверждением.');
  }
  function revise(patch: Customer) {
    save({ ...patch, approval: '', confirmed: '', picked: [] });
    revised();
  }
  const cancel = (
    <button className="secondary" type="button" disabled={busy} onClick={() => setEdit(null)}>
      Отмена
    </button>
  );
  return (
    <div className={s.root}>
      <div className={s.columns}>
        <section className={s.panel}>
          <h2>
            <Building2 />
            Профиль бизнеса
          </h2>
          {edit === 'profile' ? (
            <Form
              fields={profile.map((input) => {
                const industry = text(c, 'industry');
                return input.name === 'industry' && industry && !industries.includes(industry)
                  ? { ...input, options: [...industries, industry] }
                  : input;
              })}
              defaults={c}
              label="Сохранить профиль"
              submit={async (v) => {
                const patch = strings(v);
                if (real) {
                  try {
                    await editProfile(patch);
                    revised();
                  } catch (issue) {
                    return customerErrorMessage(issue);
                  }
                  return;
                }
                const updatedPairs = pairs(c);
                if (patch.software !== text(c, 'software')) {
                  for (const entry of updatedPairs) {
                    const before = assess(entry.problem, c);
                    if (entry.solution === before.solution)
                      entry.solution = assess(entry.problem, {
                        ...c,
                        ...patch,
                      }).solution;
                  }
                }
                revise({ ...patch, ...savePairs(updatedPairs) });
              }}
            >
              {cancel}
            </Form>
          ) : (
            <>
              <Facts items={profile.map((f) => [f.label, text(c, f.name)])} />
              {c.website && <Facts items={[['Сайт', text(c, 'website')]]} />}
              {Array.isArray(c.areas) && c.areas.length > 0 && (
                <Facts items={[['Области работы', c.areas.join(', ')]]} />
              )}
              <button
                type="button"
                disabled={!!edit || busy || (real && !sessionId)}
                onClick={() => setEdit('profile')}
              >
                <Pencil />
                Изменить профиль
              </button>
            </>
          )}
        </section>
        <section className={s.panel}>
          <h2>
            <ScanSearch />
            Результат диагностики
          </h2>
          {list.length > 1 && (
            <div className={s.buttons}>
              {list.map((item, i) => (
                <button
                  type="button"
                  key={Array.isArray(c.pairIds) ? c.pairIds[i] : item.problem}
                  disabled={!!edit || busy || (real && !sessionId)}
                  aria-pressed={activeIndex === i}
                  onClick={() => select(i)}
                >
                  Проблема {i + 1}
                </button>
              ))}
            </div>
          )}
          <Facts items={details.map(([key, label]) => [label, pair[key]])} />
          {edit === 'chat' ? (
            <SolutionChat
              c={c}
              index={activeIndex}
              apply={revise}
              onApplied={revised}
              onError={notify}
              close={() => setEdit(null)}
            />
          ) : (
            <button
              type="button"
              className={s.discuss}
              disabled={!!edit || busy || (real && !sessionId)}
              onClick={() => setEdit('chat')}
            >
              Уточнить в чате
              <ArrowRight />
            </button>
          )}
        </section>
      </div>
      {message && <p role="status">{message}</p>}
      <div className={s.confirmBar} data-edit={edit || undefined}>
        {generationError && !edit && <span role="alert">{generationError}</span>}
        {edit === 'deadline' && (
          <div className={s.deadline}>
            <Deadline
              c={c}
              busy={savingDeadline}
              save={async (values) => {
                if (!real) return revise(values);
                try {
                  await saveDeadline(values);
                  revised();
                } catch (issue) {
                  notify(customerErrorMessage(issue));
                }
              }}
              cancel={() => setEdit(null)}
            />
          </div>
        )}
        <div className={s.estimateLine}>
          <div>
            <small>{real ? 'Оценка проекта' : 'Оценка проекта · демо'}</small>
            <strong>{range.price}</strong>
          </div>
          <div>
            <small>Срок разработки</small>
            <strong>{range.time}</strong>
          </div>
          <div>
            <small>Желаемый срок</small>
            <button
              type="button"
              className={s.changeDate}
              aria-label={c.weeksMax ? 'Изменить срок' : undefined}
              disabled={!!edit || busy || (real && !sessionId)}
              onClick={() => setEdit('deadline')}
            >
              {c.weeksMax ? (
                <>
                  {c.weeksMin ? c.weeksMin + '–' : 'До '}
                  {c.weeksMax} нед. <Pencil />
                </>
              ) : (
                'Указать срок'
              )}
            </button>
          </div>
        </div>
        {(edit || !ready) && (
          <span id="confirm-hint" role="status">
            {edit === 'chat'
              ? 'Примените изменения или закройте чат, чтобы перейти к ТЗ.'
              : edit
                ? 'Сохраните изменения или отмените редактирование.'
                : 'Для каждой задачи укажите проблему и желаемый результат.'}
          </span>
        )}
        <div className={s.confirmActions}>
          {!edit &&
            (generating ? (
              <button type="button" disabled>
                Назад
              </button>
            ) : (
              <Action to="client-brief">Назад</Action>
            ))}
          <button
            type="button"
            className={s.primary}
            disabled={!ready || !!edit || busy}
            aria-busy={generating || customerHydrating}
            aria-describedby={edit || !ready ? 'confirm-hint' : undefined}
            onClick={async () => {
              if (real) {
                notify('');
                setGenerationError('');
                try {
                  if (!c.confirmed) await generate();
                  navigate('client-spec');
                } catch (issue) {
                  setGenerationError(
                    customerErrorMessage(
                      issue,
                      'Не удалось получить ТЗ. Проверьте соединение и повторите формирование. Ответы брифа сохранены.',
                    ),
                  );
                }
                return;
              }
              if (!c.confirmed)
                save({
                  ...documentFields(c),
                  confirmed: 'yes',
                  version: String(Number(c.version || 0) + 1),
                  approval: '',
                });
              navigate('client-spec');
            }}
          >
            {generating || customerHydrating ? (
              <PendingLabel>{generating ? 'Формируем ТЗ…' : 'Загружаем данные…'}</PendingLabel>
            ) : (
              <>
                {c.confirmed ? 'Открыть ТЗ' : 'Подтвердить и сформировать ТЗ'} <ArrowRight />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Specification() {
  const { c, save, navigate, range, real } = useProject();
  if (!c.confirmed || !c.version)
    return (
      <div className={s.root}>
        <OnboardingGate c={c} real={real} panelClass={s.panel} actionsClass={s.buttons} />
      </div>
    );
  const locked = approved(c);
  return (
    <div className={s.root}>
      <div className={s.document}>
        <DocumentReveal>
          <h2>
            <Illustration subject="document" size={48} />
            Версия {c.version}
          </h2>
          {Object.entries(sections).map(([key, title]) => (
            <section key={key} id={'spec-' + key} tabIndex={-1}>
              <h3>{title}</h3>
              <p>{specificationSection(c, key)}</p>
            </section>
          ))}
          {locked ? (
            <button
              type="button"
              onClick={() => {
                if (
                  typeof window === 'undefined' ||
                  typeof window.confirm !== 'function' ||
                  window.confirm(
                    'Редактирование диагностики снимет утверждение текущей версии ТЗ. Перейти к диагностике?',
                  )
                ) {
                  navigate('client-review');
                }
              }}
            >
              Вернуться к диагностике
            </button>
          ) : (
            <Action to="client-review">Вернуться к диагностике</Action>
          )}
        </DocumentReveal>
        <aside className={s.panel}>
          <h2>Условия проекта</h2>
          <p className={s.estimate}>
            {real ? 'Оценка проекта' : 'Ориентир в демо'}
            <br />
            <b>
              {range.price} · {range.time}
            </b>
          </p>
          <p>
            Бюджет и сроки отражают ваши пожелания. Итоговые условия вы согласуете с исполнителем.
          </p>
          {locked ? (
            <>
              <Facts
                items={[
                  ['Примечания', text(c, 'notes')],
                  ['Бюджет, ₽', [c.priceMin, c.priceMax].filter(Boolean).join('–')],
                  ['Срок, недель', [c.weeksMin, c.weeksMax].filter(Boolean).join('–')],
                ]}
              />
              <Action to="client-match" primary>
                Подобрать подрядчиков
              </Action>
            </>
          ) : (
            <>
              {Number(c.version) > 1 && (
                <p role="status">
                  ТЗ пересобрано. Проверьте примечания и условия предыдущей версии.
                </p>
              )}
              <Terms c={c} save={save} key={String(c.draftId) + ':' + c.version} />
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
