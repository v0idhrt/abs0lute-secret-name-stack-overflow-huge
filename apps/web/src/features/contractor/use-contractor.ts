import {
  type ContractorFullProfile,
  type ContractorSummary,
  InnLookupRequestSchema,
  type InnLookupResponse,
  type OwnReputationDetailResponse,
  ProposeDictionaryValueRequestSchema,
  SubmitContractorVerificationRequestSchema,
  UpdateContractorAvailabilityRequestSchema,
  UpdateContractorBasicProfileRequestSchema,
  UpdateContractorLegalProfileRequestSchema,
  UpdateContractorSettingsRequestSchema,
  UpsertAchievementRequestSchema,
} from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';
import { amount, auth, read, useAction, value, workspaceKey } from './rpc';

const me = apiClient.api.v1.contractor.me;
export function useProfile(token: string) {
  return useQuery({
    queryKey: workspaceKey(token, 'profile'),
    queryFn: () => read<ContractorFullProfile>(me.$get({}, auth(token))),
  });
}
export function usePublicPreview(token: string) {
  return useQuery({
    queryKey: workspaceKey(token, 'preview'),
    queryFn: () => read<ContractorSummary>(me['public-preview'].$get({}, auth(token))),
  });
}

export function useUpdateAvailability(token: string) {
  return useAction(
    token,
    async (data) => {
      const status = value(data, 'status');
      const availableFromDate =
        status === 'available_from_date' ? value(data, 'availableFromDate') || null : null;
      const json = UpdateContractorAvailabilityRequestSchema.parse({
        status,
        availableFromDate,
      });
      return read<ContractorFullProfile>(me.availability.$patch({ json }, auth(token)));
    },
    'profile',
    'preview',
    'reputation',
  );
}

export function useOwnReputation(token: string, enabled = true) {
  return useQuery({
    queryKey: workspaceKey(token, 'reputation'),
    queryFn: () => read<OwnReputationDetailResponse>(me.reputation.$get({}, auth(token))),
    enabled,
    retry: false,
  });
}

export function useBasicProfile(token: string) {
  return useAction(
    token,
    async (data) => {
      if (
        ['services', 'technologies', 'solutionTypes', 'industries'].some((name) => !data.has(name))
      )
        throw new Error('Выберите услуги, типы решений, технологии и отрасли.');
      const json = UpdateContractorBasicProfileRequestSchema.parse({
        ...Object.fromEntries(data),
        headline: value(data, 'headline') || undefined,
        services: data.getAll('services'),
        solutionTypes: data.getAll('solutionTypes'),
        technologies: data.getAll('technologies'),
        industries: data.getAll('industries'),
        businessProcesses: data.getAll('businessProcesses').map(String),
        teamSize: amount(data, 'teamSize'),
        minBudgetRub: amount(data, 'minBudgetRub'),
        mentorReady: data.has('mentorReady'),
        website: value(data, 'website') || null,
        githubUrl: value(data, 'githubUrl') || null,
      });
      return read(me.basic.$put({ json }, auth(token)));
    },
    'profile',
    'preview',
  );
}

export function useProposeValue(token: string) {
  return useAction(
    token,
    async (data) => {
      const json = ProposeDictionaryValueRequestSchema.parse(Object.fromEntries(data));
      return read(me['dictionary-proposals'].$post({ json }, auth(token)));
    },
    'profile',
  );
}

export function useAchievement(token: string) {
  return useAction(
    token,
    async (data) => {
      const json = UpsertAchievementRequestSchema.parse({
        ...Object.fromEntries(data),
        year: amount(data, 'year'),
        proofUrl: value(data, 'proofUrl') || null,
      });
      return read(me.achievements.$post({ json }, auth(token)));
    },
    'profile',
    'preview',
  );
}

export function contactEmail(email: string) {
  return /^phone-\d+-.+@executor\.local$/.test(email) ? '' : email;
}

export function useSettings(token: string, currentEmail: string) {
  return useAction(
    token,
    async (data) => {
      const email = value(data, 'email');
      const json = UpdateContractorSettingsRequestSchema.parse({
        fullName: value(data, 'fullName'),
        email: email === contactEmail(currentEmail) ? undefined : email || null,
        emailNotifications: data.has('emailNotifications'),
        inviteNotifications: data.has('inviteNotifications'),
        deadlineReminders: data.has('deadlineReminders'),
        hideExactTeamSizePublicly: data.has('hideExactTeamSizePublicly'),
      });
      return read(me.settings.$patch({ json }, auth(token)));
    },
    'profile',
    'preview',
    'auth',
  );
}

export function useInnLookup(token: string) {
  return useAction(token, async (data) => {
    const inn = value(data, 'inn');
    if (!/^([0-9]{10}|[0-9]{12})$/.test(inn)) throw new Error('Введите ИНН из 10 или 12 цифр');
    const status = value(data, 'legalStatus');
    const json = InnLookupRequestSchema.parse({
      inn,
      legalStatus: inn.length === 12 && status !== 'legal_entity' ? status : undefined,
    });
    const result = await read<InnLookupResponse>(
      me.legal['inn-lookup'].$post({ json }, auth(token)),
    );
    if (!result.valid) throw new Error(result.errorMessage || 'Проверьте ИНН');
    return result;
  });
}

export function useLegalProfile(token: string) {
  return useAction(
    token,
    async (data) => {
      const payout = {
        bankName: value(data, 'bankName'),
        bik: value(data, 'bik'),
        settlementAccount: value(data, 'settlementAccount'),
        correspondentAccount: value(data, 'correspondentAccount'),
      };
      const json = UpdateContractorLegalProfileRequestSchema.parse({
        ...Object.fromEntries(data),
        inn: value(data, 'inn') || null,
        authorityConfirmed: data.has('authorityConfirmed'),
        selfEmployedStatusConfirmed: data.has('selfEmployedStatusConfirmed'),
        payoutRequisites: Object.values(payout).some(Boolean) ? payout : null,
      });
      return read(me.legal.$put({ json }, auth(token)));
    },
    'profile',
  );
}

export function useVerification(token: string) {
  return useAction(
    token,
    async (data) => {
      const json = SubmitContractorVerificationRequestSchema.parse({
        additionalInfoForManager: value(data, 'additionalInfoForManager') || null,
      });
      return read(me.verification.submit.$post({ json }, auth(token)));
    },
    'profile',
    'preview',
    'orders',
  );
}
