import { publicResult } from './exchange';
import { completed, reputation } from './reputation';
import type { Account, DemoState, PortfolioCase } from './store';

type Invite = DemoState['invites'][number];

export function invitationHistory(state: DemoState, invite: Invite) {
  const legacy =
    state.customer.draftId === invite.id && state.customer['updates:' + invite.recipient];
  const history = invite.history ?? (Array.isArray(legacy) ? legacy : []);
  return history.at(-1) === invite.status ? history : [...history, invite.status];
}

export function recordInvitationHistory(state: DemoState) {
  for (const invite of state.invites) invite.history = invitationHistory(state, invite);
}

export function visibleCase(item: PortfolioCase) {
  return item.status === 'Подтверждён' && item.fields.nda !== 'yes';
}

// Only fields approved for customer-facing profiles leave the session model.
export function publicProfile(account: Account) {
  if (account.verification !== 'approved' || !account.company) return;
  const { profile } = account;
  const list = (key: string) => [profile[key] || []].flat();
  const skills = ['services', 'technologies', 'solutions'].flatMap(list);
  const cases = account.cases.filter(visibleCase).map(({ id, fields, photos }) => ({
    id,
    title: fields.title,
    summary: fields.summary,
    photos,
  }));
  const projects = completed(account);
  const results = projects.flatMap((p) => {
    const result = publicResult(p);
    return result ? [result] : [];
  });
  return {
    identity: account.identity,
    company: account.company,
    about: String(profile.about || ''),
    format: profile.format,
    region: profile.hideRegion === 'yes' ? '' : profile.region,
    workMode: profile.workMode,
    industries: profile.industries,
    directions: [...new Set([...list('services'), ...list('solutions')])],
    technologies: list('technologies'),
    skills,
    cases,
    results,
    level: reputation(account, true).level,
    useExamples: !projects.length,
  };
}
