// @role заказчик
// biome-ignore-all lint/a11y/noAutofocus: the chat composer is focused as the primary action

import { useMutation } from '@tanstack/react-query';
import { useContext, useLayoutEffect, useRef, useState } from 'react';
import {
  customerApi,
  customerErrorMessage,
  syncDiagnosticSession,
  useDemo,
} from '@/entities/session';
import { NavigationMode } from '@/shared/routing/navigation';
import { ArrowUp, ChevronDown, MessageCircle } from '@/shared/ui/icons';
import { PendingLabel } from '@/shared/ui/kit/base';
import { list } from '../model/project';
import { assess, type Customer, displayPair, pairs, savePairs, text } from '../model/specification';
import s from './solution-chat.module.css';

type Pair = ReturnType<typeof pairs>[number];
type Mode = 'solution' | 'problem' | 'target';
const fields = ['problem', 'cause', 'target', 'solution', 'reason', 'ai'] as const;
const labels = ['Проблема', 'Причина', 'Цель', 'Решение', 'Обоснование', 'ИИ'];
const prompts = [
  'Начать с минимальной версии',
  'Предложить вариант без ИИ',
  'Добавить интеграцию с 1С',
];

function suggest(c: Customer, pair: Pair, mode: Mode, prompt: string): Pair {
  if (mode === 'problem' || !pair.problem)
    return { ...pair, problem: prompt, ...assess(prompt, c) };
  if (mode === 'target' || !pair.target)
    return {
      ...pair,
      target: prompt,
      reason:
        'Проверим эффект на пилоте по указанному результату и сравним его с исходными данными.',
    };
  if (/без ии|убрать ии|исключить ии/i.test(prompt))
    return {
      ...pair,
      ai: 'Не требуется',
      solution:
        'Настроить обработку по заданным правилам, с ручной проверкой исключений. Начать с процесса «' +
        pair.problem +
        '».',
      reason: 'Правила можно проверить на контрольной выборке без обучения модели.',
    };
  if (/минимальн|пилот|mvp/i.test(prompt))
    return {
      ...pair,
      solution:
        'Запустить пилот для одной команды. Проверить сценарий «' +
        pair.problem +
        '» на реальных примерах, затем расширить охват.',
      reason: 'Малый объём первой версии позволит проверить результат до масштабирования.',
    };
  if (/1с|1c/i.test(prompt))
    return pair.solution.includes('Настроить обмен с 1С')
      ? pair
      : {
          ...pair,
          solution: pair.solution + ' Настроить обмен с 1С и журнал ошибок синхронизации.',
          reason: 'Синхронизация с учётной системой позволит избежать повторного ввода данных.',
        };
  return {
    ...pair,
    solution: pair.solution + ' На этапе проектирования учесть пожелание «' + prompt + '».',
    reason: 'Проверить дополнительное условие на пилоте вместе с основным сценарием.',
  };
}

export function SolutionChat({
  c,
  index,
  apply,
  onApplied,
  onError,
  close,
}: {
  c: Customer;
  index: number;
  apply: (patch: Customer) => void;
  onApplied: () => void;
  onError: (message: string) => void;
  close: () => void;
}) {
  const { update } = useDemo();
  const real = useContext(NavigationMode) === 'product';
  const { mutateAsync: refine, isPending } = useMutation({
    mutationFn: (data: Parameters<typeof customerApi.refine>[1]) =>
      customerApi.refine(text(c, 'sessionId'), data),
  });
  const pair = pairs(c)[index];
  const key = 'chat:' + index;
  const history = list(c, key);
  const [mode, choose] = useState<Mode>(
    !pair.problem ? 'problem' : !pair.target ? 'target' : 'solution',
  );
  const [input, type] = useState('');
  const [proposal, preview] = useState<{
    request: string;
    next: Pair;
    mode: Mode;
    changes?: string[];
    previewToken?: string;
  }>();
  const chat = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    void proposal;
    chat.current?.scrollIntoView?.({ block: 'end', behavior: 'instant' });
  }, [proposal]);
  const changes = proposal
    ? (proposal.changes ??
      fields.flatMap((field, i) =>
        proposal.next[field] === pair[field] ? [] : [labels[i] + ' · ' + proposal.next[field]],
      ))
    : [];
  const label =
    mode === 'problem'
      ? 'В чём на самом деле проблема?'
      : mode === 'target'
        ? 'Какой результат нужен?'
        : 'Что изменить в решении?';
  async function request(value: string) {
    const prompt = value.trim();
    if (!prompt || isPending) return;
    onError('');
    if (real) {
      try {
        const result = await refine({ pairIndex: index, mode, prompt, apply: false });
        preview({
          request: prompt,
          next: displayPair(result.proposedPair),
          mode,
          changes: result.changes,
          previewToken: result.previewToken,
        });
      } catch (issue) {
        onError(customerErrorMessage(issue));
        return;
      }
    } else preview({ request: prompt, next: suggest(c, pair, mode, prompt), mode });
    type('');
  }
  return (
    <section ref={chat} className={s.chat} aria-label="Чат по диагностике">
      <strong>
        <MessageCircle size={18} />
        Уточнение диагностики
      </strong>
      <small>
        {!real && 'Демочат. Ответы формируются по шаблонам. '}
        Изменения применятся после проверки.
      </small>
      {isPending && (
        <PendingLabel>{proposal ? 'Применяем изменения…' : 'Уточняем решение…'}</PendingLabel>
      )}
      {history.length > 0 && (
        <details>
          <summary>
            <ChevronDown size={16} />
            История уточнений
          </summary>
          {history.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </details>
      )}
      {!proposal ? (
        <>
          <div className={s.modes}>
            {(['solution', 'problem', 'target'] as const).map((id, i) => (
              <button
                type="button"
                key={id}
                aria-pressed={mode === id}
                disabled={isPending}
                onClick={() => {
                  choose(id);
                  type('');
                }}
              >
                {['Решение', 'Проблема', 'Цель'][i]}
              </button>
            ))}
          </div>
          {mode === 'solution' && (
            <div className={s.prompts}>
              {prompts.map((prompt) => (
                <button
                  type="button"
                  key={prompt}
                  disabled={isPending}
                  onClick={() => void request(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void request(input);
            }}
          >
            {/* biome-ignore lint/a11y/noAutofocus: the chat composer is the primary action when it opens */}
            <textarea
              autoFocus
              aria-label={label}
              placeholder={label}
              maxLength={1000}
              disabled={isPending}
              value={input}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void request(input);
                }
              }}
            />
            <button
              type="submit"
              aria-label="Отправить уточнение"
              disabled={!input.trim() || isPending}
            >
              <ArrowUp size={19} />
            </button>
          </form>
        </>
      ) : (
        <div className={s.preview} aria-live="polite">
          <p>{proposal.request}</p>
          <strong>
            {changes.length ? 'Предлагаю обновить диагностику' : 'Это уже учтено. Уточните запрос.'}
          </strong>
          {changes.map((change) => (
            <p key={change}>{change}</p>
          ))}
          <div className={s.modes}>
            <button
              type="button"
              disabled={!changes.length || isPending || (real && !proposal.previewToken)}
              onClick={async () => {
                if (real) {
                  onError('');
                  try {
                    const result = await refine({
                      pairIndex: index,
                      mode: proposal.mode,
                      prompt: proposal.request,
                      apply: true,
                      previewToken: proposal.previewToken,
                    });
                    if (!result.session) throw new Error('Не удалось сохранить уточнение');
                    const session = result.session;
                    update((state) => syncDiagnosticSession(state, session));
                    onApplied();
                  } catch (issue) {
                    onError(customerErrorMessage(issue));
                  }
                  return;
                }
                const next = pairs(c);
                next[index] = proposal.next;
                apply({
                  ...savePairs(next),
                  [key]: [
                    ...history,
                    'Вы · ' + proposal.request,
                    'ПоДелу · ' + changes.join(' · '),
                  ],
                });
              }}
            >
              Применить изменения
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                onError('');
                type(proposal.request);
                preview(undefined);
              }}
            >
              Уточнить
            </button>
          </div>
        </div>
      )}
      <button type="button" className={s.cancel} disabled={isPending} onClick={close}>
        Отмена
      </button>
    </section>
  );
}
