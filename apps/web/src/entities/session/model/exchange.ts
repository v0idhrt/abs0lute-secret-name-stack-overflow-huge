import type { Account, DemoState, Project } from './store';

export function publication(state: DemoState) {
  const { customer: c, publication: p } = state;
  return p &&
    (!p.version || p.version === c.version) &&
    p.id === c.draftId &&
    c.publishedAt &&
    !c.chosenTeam &&
    (!('approval' in c) || (!!c.approval && c.approval === c.version))
    ? p
    : undefined;
}

export function mayDiscuss(state: DemoState, team: Account, id: string) {
  if (team.verification !== 'approved') return false;
  const selected = state.selections?.[id];
  if (selected) return selected === team.identity;
  const invite = state.invites.find((i) => i.id === id && i.recipient === team.identity);
  if (invite) return invite.status !== 'Отклонено';
  return publication(state)?.id === id;
}

export function chooseTeam(state: DemoState, identity: string) {
  const c = state.customer;
  const id = c.draftId;
  const team = Object.values(state.accounts).find((a) => a.identity === identity);
  if (!team || typeof id !== 'string' || state.selections?.[id] || !mayDiscuss(state, team, id))
    return;
  const version = team.orders?.[id]?.version;
  if (version && version !== (c.version || '1')) return;
  const reply = team.responses[id];
  if (
    !reply ||
    !['Отправлен', 'В обсуждении', 'На рассмотрении'].includes(reply.status) ||
    !reply.fields.amount ||
    !reply.fields.weeks
  )
    return;
  state.selections ??= {};
  state.selections[id] = identity;
  c.chosenTeam = identity;
  c.chosenName = team.company;
  c.picked = [];
  c.failed = [];
  team.threads[id] ??= [];
  for (const a of Object.values(state.accounts)) {
    const other = a.responses[id];
    if (other && other.status !== 'Отозван')
      other.status = a === team ? 'Исполнитель выбран' : 'Отклонён';
  }
  for (const invite of state.invites) {
    if (invite.id === id && invite.status !== 'Отклонено')
      invite.status =
        invite.recipient === identity ? 'Исполнитель выбран' : 'Выбран другой исполнитель';
  }
}

export function publicResult(project: Project) {
  const { terms, metrics } = project;
  if (
    project.kind !== 'safe' ||
    project.status !== 'Принят' ||
    !project.published ||
    (project.assessment && !project.assessment.consent) ||
    project.metricsStatus !== 'Проверено' ||
    terms.nda === 'yes' ||
    metrics?.nda === 'yes' ||
    !terms.metric ||
    !terms.unit ||
    !metrics?.measured?.trim() ||
    !Number.isFinite(Number(metrics.measured))
  )
    return;
  const baseline = terms.baseline?.trim();
  const direction = terms.direction === 'Снижение' ? -1 : terms.direction === 'Рост' ? 1 : 0;
  const impact =
    baseline && Number.isFinite(Number(baseline))
      ? Math.sign((Number(metrics.measured) - Number(baseline)) * direction)
      : 0;
  return {
    title: terms.metric,
    summary: baseline
      ? 'Исходное значение — ' + baseline + ' ' + terms.unit
      : 'Исходное значение не указано',
    outcome: 'Итоговый замер — ' + metrics.measured + ' ' + terms.unit,
    delivery: 'Принятая безопасная сделка',
    impact,
  };
}
