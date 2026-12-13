// @role заказчик

import { Action } from '@/shared/ui/flow';
import {
  getCustomerOnboardingStage,
  getOnboardingGateInfo,
  type OnboardingGateInfo,
} from '../model/onboarding';
import type { Customer } from '../model/specification';

export function OnboardingGate({
  c,
  real,
  override,
  compact = false,
  panelClass,
  actionsClass,
  boxClass,
}: {
  c: Customer;
  real: boolean;
  override?: Partial<OnboardingGateInfo>;
  compact?: boolean;
  panelClass?: string;
  actionsClass?: string;
  boxClass?: string;
}) {
  const stage = getCustomerOnboardingStage(c, real);
  if (stage === 'ready' && !override) return null;
  const base = getOnboardingGateInfo(stage === 'ready' ? 'spec' : stage);
  const info: OnboardingGateInfo = override ? { ...base, ...override } : base;

  if (compact) {
    return (
      <div className={boxClass}>
        <strong>{info.title}</strong>
        <p>{info.description}</p>
        <Action primary to={info.primaryTo}>
          {info.primaryLabel}
        </Action>
        {info.secondaryTo && info.secondaryLabel && (
          <Action to={info.secondaryTo}>{info.secondaryLabel}</Action>
        )}
      </div>
    );
  }

  return (
    <section className={panelClass}>
      <h2>{info.title}</h2>
      <p>{info.description}</p>
      <div className={actionsClass}>
        <Action primary to={info.primaryTo}>
          {info.primaryLabel}
        </Action>
        {info.secondaryTo && info.secondaryLabel && (
          <Action to={info.secondaryTo}>{info.secondaryLabel}</Action>
        )}
      </div>
    </section>
  );
}
