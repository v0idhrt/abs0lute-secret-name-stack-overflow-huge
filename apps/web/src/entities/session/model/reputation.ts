import { publicResult } from './exchange';
import type { Account, Project } from './store';
import { deadline, payment } from './work';

// One final state per agreement. Replays and repeated publication never add deals.
export function completed(account: Account) {
  const unique = new Map<string, Project>();
  for (const [id, p] of Object.entries(account.projects)) {
    if (p.kind !== 'safe' || !['Принят', 'Отменён'].includes(p.status)) continue;
    const key = p.agreement?.revision || id;
    if (!unique.has(key)) unique.set(key, p);
  }
  return [...unique.values()];
}

export function reputation(account: Account, publicMode: boolean) {
  const projects = completed(account).filter((p) => !publicMode || publicResult(p));
  const stamp = (p: Project) =>
    p.work?.acceptedAt || p.work?.records.at(-1)?.at || p.terms.sentAt || '';
  let reliable = 0,
    late = 0,
    disputes = 0,
    refunds = 0;
  let level = 'Нет истории безопасных сделок';
  const history = projects
    .sort((a, b) => stamp(a).localeCompare(stamp(b)))
    .map((p) => {
      const accepted = p.status === 'Принят';
      const submitted = p.work?.records.findLast((r) => r.action === 'deliver')?.at;
      const disputed = !!p.work?.records.some((r) => r.action === 'dispute');
      const date =
        submitted &&
        new Date(submitted).toLocaleDateString('sv-SE', {
          timeZone: 'Europe/Moscow',
        });
      const known = date && deadline(p);
      const delayed = !!known && date > deadline(p);
      if (disputed) disputes++;
      if (payment(p) === 'refunded') refunds++;
      if (delayed) late++;
      if (
        known &&
        accepted &&
        !delayed &&
        !disputed &&
        payment(p) === 'paid' &&
        p.metricsStatus === 'Проверено'
      )
        reliable++;
      level =
        late >= 2 && late > reliable
          ? 'Сниженная надёжность'
          : reliable >= 3 && !late && !disputes && !refunds
            ? 'Высокая надёжность'
            : reliable > late + refunds
              ? 'Подтверждённая надёжность'
              : 'Репутация формируется';
      return {
        level,
        at: stamp(p),
        title: p.terms.metric,
        status: p.status,
        timing: !known ? 'Нет данных о сроке' : delayed ? 'Сдано позже срока' : 'Сдано в срок',
        disputed,
      };
    });
  return { level, history, late, disputes, refunds };
}
