import {
  type ActivateCustomerRoleRequest,
  ActivateCustomerRoleRequestSchema,
  type ActivateExecutorRoleRequest,
  ActivateExecutorRoleRequestSchema,
  type CustomerUser,
  type ExecutorUser,
  type ExperienceLevel,
  type MyOrganizationContextItem,
  type SwitchableAccountRole,
} from '@app/shared';
import { type FormEvent, useMemo, useState } from 'react';
import {
  isRoleOnboardingRequiredError,
  useActivateCustomerRole,
  useActivateExecutorRole,
  useMyOrganizations,
  useSwitchAccountRole,
} from './use-auth';

export type SwitchableAccountUser = CustomerUser | ExecutorUser;

export interface ExecutorOnboardingDraft {
  specialization: string;
  experienceLevel: ExperienceLevel;
  skillsRaw: string;
  displayName: string;
  city: string;
  inn: string;
  bio: string;
}

export interface CustomerOnboardingDraft {
  companyName: string;
  companyWebsite: string;
  inn: string;
  industry: string;
  position: string;
  businessDescription: string;
}

const INITIAL_EXECUTOR_DRAFT: ExecutorOnboardingDraft = {
  specialization: '',
  experienceLevel: 'middle',
  skillsRaw: '',
  displayName: '',
  city: '',
  inn: '',
  bio: '',
};

const INITIAL_CUSTOMER_DRAFT: CustomerOnboardingDraft = {
  companyName: '',
  companyWebsite: '',
  inn: '',
  industry: '',
  position: '',
  businessDescription: '',
};

function parseSkills(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function optionalTrimmed(raw: string): string | undefined {
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Не удалось выполнить переключение роли';
}

export function useRoleSwitcher(user: SwitchableAccountUser, token: string) {
  const organizationsQuery = useMyOrganizations(token);
  const switchRoleMutation = useSwitchAccountRole(token);
  const activateCustomerMutation = useActivateCustomerRole(token);
  const activateExecutorMutation = useActivateExecutorRole(token);

  const accountKey = `${user.id}:${user.role}`;
  const [onboardingState, setOnboardingState] = useState<{
    accountKey: string;
    role: SwitchableAccountRole | null;
  }>({ accountKey, role: null });
  const [errorState, setErrorState] = useState<{
    accountKey: string;
    message: string | null;
  }>({ accountKey, message: null });
  const [executorDraft, setExecutorDraft] =
    useState<ExecutorOnboardingDraft>(INITIAL_EXECUTOR_DRAFT);
  const [customerDraft, setCustomerDraft] =
    useState<CustomerOnboardingDraft>(INITIAL_CUSTOMER_DRAFT);

  const onboardingRole = onboardingState.accountKey === accountKey ? onboardingState.role : null;
  const errorMessage = errorState.accountKey === accountKey ? errorState.message : null;

  const setOnboardingRole = (role: SwitchableAccountRole | null) => {
    setOnboardingState({ accountKey, role });
  };
  const setErrorMessage = (message: string | null) => {
    setErrorState({ accountKey, message });
  };

  const activeOrganizationId =
    organizationsQuery.data?.activeOrganizationId ?? user.activeOrganizationId ?? null;

  const activeOrganization: MyOrganizationContextItem | null = useMemo(() => {
    const items = organizationsQuery.data?.items ?? [];
    if (items.length === 0) return null;
    if (activeOrganizationId) {
      const matched = items.find((item) => item.organization.id === activeOrganizationId);
      if (matched) return matched;
    }
    return items[0] ?? null;
  }, [activeOrganizationId, organizationsQuery.data?.items]);

  const isBusy =
    switchRoleMutation.isPending ||
    activateCustomerMutation.isPending ||
    activateExecutorMutation.isPending;

  const handleSelectRole = async (targetRole: SwitchableAccountRole) => {
    setErrorMessage(null);

    if (targetRole === user.role) {
      setOnboardingRole(null);
      return;
    }

    const isProfileExplicitlyMissing =
      (targetRole === 'executor' && user.hasExecutorProfile === false) ||
      (targetRole === 'customer' && user.hasCustomerProfile === false);

    if (isProfileExplicitlyMissing) {
      setOnboardingRole(targetRole);
      return;
    }

    try {
      await switchRoleMutation.mutateAsync({ targetRole });
      setOnboardingRole(null);
    } catch (error) {
      if (isRoleOnboardingRequiredError(error)) {
        setOnboardingRole(targetRole);
        return;
      }
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleActivateExecutor = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    const specialization = executorDraft.specialization.trim();
    const skills = parseSkills(executorDraft.skillsRaw);

    if (specialization.length < 2) {
      setErrorMessage('Укажите специализацию (не менее 2 символов)');
      return;
    }
    if (skills.length === 0) {
      setErrorMessage('Укажите хотя бы один ключевой навык через запятую');
      return;
    }

    const rawPayload: ActivateExecutorRoleRequest = {
      specialization,
      experienceLevel: executorDraft.experienceLevel,
      skills,
      ...(optionalTrimmed(executorDraft.displayName)
        ? { displayName: optionalTrimmed(executorDraft.displayName) }
        : {}),
      ...(optionalTrimmed(executorDraft.city) ? { city: optionalTrimmed(executorDraft.city) } : {}),
      ...(optionalTrimmed(executorDraft.inn) ? { inn: optionalTrimmed(executorDraft.inn) } : {}),
      ...(optionalTrimmed(executorDraft.bio) ? { bio: optionalTrimmed(executorDraft.bio) } : {}),
    };

    const parsed = ActivateExecutorRoleRequestSchema.safeParse(rawPayload);
    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ?? 'Проверьте корректность заполнения профиля исполнителя',
      );
      return;
    }

    try {
      await activateExecutorMutation.mutateAsync(parsed.data);
      setExecutorDraft(INITIAL_EXECUTOR_DRAFT);
      setOnboardingRole(null);
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const handleActivateCustomer = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    const companyName = customerDraft.companyName.trim();
    if (companyName.length < 2) {
      setErrorMessage('Укажите название компании (не менее 2 символов)');
      return;
    }

    const rawPayload: ActivateCustomerRoleRequest = {
      companyName,
      ...(optionalTrimmed(customerDraft.companyWebsite)
        ? { companyWebsite: optionalTrimmed(customerDraft.companyWebsite) }
        : {}),
      ...(optionalTrimmed(customerDraft.inn) ? { inn: optionalTrimmed(customerDraft.inn) } : {}),
      ...(optionalTrimmed(customerDraft.industry)
        ? { industry: optionalTrimmed(customerDraft.industry) }
        : {}),
      ...(optionalTrimmed(customerDraft.position)
        ? { position: optionalTrimmed(customerDraft.position) }
        : {}),
      ...(optionalTrimmed(customerDraft.businessDescription)
        ? { businessDescription: optionalTrimmed(customerDraft.businessDescription) }
        : {}),
    };

    const parsed = ActivateCustomerRoleRequestSchema.safeParse(rawPayload);
    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ?? 'Проверьте корректность заполнения профиля заказчика',
      );
      return;
    }

    try {
      await activateCustomerMutation.mutateAsync(parsed.data);
      setCustomerDraft(INITIAL_CUSTOMER_DRAFT);
      setOnboardingRole(null);
    } catch (error) {
      setErrorMessage(toErrorMessage(error));
    }
  };

  const cancelOnboarding = () => {
    setOnboardingRole(null);
    setErrorMessage(null);
  };

  return {
    activeOrganization,
    activeOrganizationId,
    onboardingRole,
    errorMessage,
    isBusy,
    executorDraft,
    setExecutorDraft,
    customerDraft,
    setCustomerDraft,
    handleSelectRole,
    handleActivateExecutor,
    handleActivateCustomer,
    cancelOnboarding,
  };
}
