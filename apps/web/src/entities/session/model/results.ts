import type { DemoState, Project } from './store';
import { authorizedProject, type Material, type WorkRole, workVersion } from './work';

export const decisions = {
  submit: 'Отправить на проверку',
  clarify: 'Запросить уточнение',
  verify: 'Подтвердить замер',
  allow: 'Разрешить публикацию',
  revoke: 'Отозвать разрешение',
  publish: 'Опубликовать замеры',
  hide: 'Снять замеры с публикации',
};
type Decision = keyof typeof decisions;
type Values = Record<string, string>;
export type Assessment = {
  file?: Material;
  consent?: boolean;
  history: { at: string; role: WorkRole; action: Decision; note: string }[];
};
export const indicators = (p: Project) => ['', '2', '3'].filter((k) => p.terms['metric' + k]);
export const resultVersion = (p: Project) =>
  [workVersion(p), p.metricsStatus, p.assessment?.history.length, p.published].join('/');
export function due(p: Project) {
  if (p.kind !== 'safe' || p.status !== 'Принят' || p.metricsStatus) return;
  const today = new Date().toLocaleDateString('sv-SE', {
    timeZone: 'Europe/Moscow',
  });
  return indicators(p)
    .map((k) => p.terms['date' + k])
    .filter((date) => date && date <= today)
    .sort()
    .at(-1);
}
export function resultActions(p: Project, role: WorkRole): Decision[] {
  if (p.status !== 'Принят' || p.kind !== 'safe') return [];
  if (p.metricsStatus === 'На проверке') return role === 'curator' ? ['verify', 'clarify'] : [];
  if (p.metricsStatus !== 'Проверено') return role === 'curator' ? [] : ['submit'];
  if (p.terms.nda === 'yes' || p.metrics?.nda === 'yes') return [];
  const consent = p.assessment?.consent ?? !!p.published;
  if (role === 'customer') return consent ? ['revoke'] : ['allow'];
  if (role === 'contractor' && consent) return p.published ? ['hide'] : ['publish'];
  return [];
}
function complete(p: Project, v: Values) {
  const valid = (key: string) =>
    v[key]?.trim() && Number.isFinite(Number(v[key])) && Number(v[key]) >= 0;
  return (
    p.terms.metric &&
    indicators(p).every((k) => valid('measured' + k)) &&
    valid('cost') &&
    v.period?.trim() &&
    v.evidence?.trim() &&
    v.effect?.trim()
  );
}
export function duplicateEvidence(state: DemoState, p: Project) {
  const digest = p.assessment?.file?.digest;
  return (
    !!digest &&
    Object.values(state.accounts).some((team) =>
      Object.values(team.projects).some(
        (other) => other !== p && other.assessment?.file?.digest === digest,
      ),
    )
  );
}

export function applyResult(
  state: DemoState,
  identity: string,
  id: string,
  role: WorkRole,
  expected: string,
  action: Decision,
  values: Values,
  file?: Material,
) {
  const p = authorizedProject(state, identity, id, role);
  if (!p || resultVersion(p) !== expected || !resultActions(p, role).includes(action))
    return 'Решение уже изменилось. Обновите страницу.';
  const note = values.note?.trim() || '';
  if (action === 'clarify' && !note) return 'Опишите, что нужно уточнить.';
  if (action === 'submit' && !complete(p, values))
    return 'Заполните все показатели, период, затраты, эффект и источник.';
  if (action === 'verify' && !complete(p, p.metrics || {}))
    return 'Данные неполные. Запросите уточнение.';
  if (action === 'verify' && duplicateEvidence(state, p) && !note)
    return 'Укажите, почему повторное использование документа допустимо.';
  p.assessment ??= { history: [], consent: !!p.published };
  const review: Assessment = p.assessment;
  if (action === 'submit') {
    p.metrics = { ...values, nda: p.metrics?.nda || values.nda };
    review.file = file;
    review.consent = false;
    p.published = false;
    p.metricsStatus = 'На проверке';
  }
  if (action === 'clarify') p.metricsStatus = 'Нужны уточнения';
  if (action === 'verify') p.metricsStatus = 'Проверено';
  if (action === 'allow' || action === 'revoke') review.consent = action === 'allow';
  if (action === 'publish') p.published = true;
  if (action === 'hide' || action === 'revoke') p.published = false;
  review.history.push({ at: new Date().toISOString(), role, action, note });
  return '';
}
