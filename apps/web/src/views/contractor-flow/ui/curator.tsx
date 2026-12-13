// @role куратор

import { useState } from 'react';
import { due, negotiating, threadOrder, useDemo } from '@/entities/session';
import { Frame } from '@/shared/ui/flow';
import { ChevronDown } from '@/shared/ui/icons';
import { Results, Work } from '@/widgets/agreement';
import { Card } from './cabinet';
import s from './verification.module.css';

export function Curator() {
  const { state } = useDemo();
  const [key, select] = useState('');
  const entries = Object.values(state.accounts)
    .flatMap((team) =>
      Object.entries(team.projects).flatMap(([id, p]) => {
        if (p.kind !== 'safe' || negotiating.includes(p.status)) return [];
        const order = threadOrder(state, team, id);
        const status = p.metricsStatus || (due(p) ? 'Пора измерить результат' : p.status);
        const priority =
          p.work?.request?.kind === 'dispute' ? 3 : status === 'На проверке' ? 2 : due(p) ? 1 : 0;
        return [
          {
            team,
            id,
            p,
            status,
            priority,
            key: JSON.stringify([team.identity, id]),
            title: order?.title || p.terms.scope,
            dispute: p.work?.request?.kind === 'dispute',
          },
        ];
      }),
    )
    .sort((a, b) => b.priority - a.priority);
  const active = entries.find((e) => e.key === key) || entries[0];
  // Keep the inspected project selected when a decision changes its queue priority.
  if (active && active.key !== key) select(active.key);
  return (
    <Frame
      role="provider"
      title="Куратор · безопасные сделки"
      navigation={
        <div className={s.queue}>
          <strong>Споры · {entries.filter((e) => e.dispute).length}</strong>
          {entries.map((entry) => (
            <button
              type="button"
              className={s.team}
              key={entry.key}
              aria-pressed={active === entry}
              onClick={() => select(entry.key)}
            >
              {entry.title}
              <small>
                {entry.team.company} · {entry.dispute ? 'Спор' : entry.status}
              </small>
            </button>
          ))}
        </div>
      }
    >
      {active ? (
        <>
          <Card title={active.title}>
            <p>
              {active.team.company} · ТЗ №{active.p.terms.version}
            </p>
            <details>
              <summary>
                <ChevronDown size={16} />
                Договорённости сторон
              </summary>
              <p>{active.p.terms.scope}</p>
              <p>Изменения · {active.p.terms.changes}</p>
              <p>Отмена · {active.p.terms.cancel}</p>
            </details>
          </Card>
          <Results team={active.team} id={active.id} role="curator" />
          <Work team={active.team} id={active.id} role="curator" />
        </>
      ) : (
        <Card title="Нет безопасных сделок" />
      )}
    </Frame>
  );
}
