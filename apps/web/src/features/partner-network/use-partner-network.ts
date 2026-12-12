import type {
  AlignPartnerCaseTermsInput,
  ApiError,
  ConnectPartnerToCaseInput,
  CreatePartnerCaseInput,
  CreatePartnerInput,
  CustomerProjectPartnerCaseResponse,
  DecidePartnerCustomerConsentInput,
  ListEligiblePartnerProjectsResponse,
  ListPartnerCasesQuery,
  ListPartnerCasesResponse,
  ListPartnersQuery,
  ListPartnersResponse,
  MatchPartnerToCaseInput,
  PartnerCaseDetailResponse,
  PartnerDetailResponse,
  PartnerNetworkOverviewResponse,
  PartnerProfile,
  RecordPartnerCaseOutcomeInput,
  SendAnonymizedLeadInput,
  SubmitPartnerApplicationInput,
  SubmitPartnerApplicationResponse,
  TransitionPartnerCaseInput,
  UpdatePartnerInput,
  UpdatePartnerLeadBriefInput,
  VerifyPartnerInput,
} from '@app/shared';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';

const partnerApi = apiClient.api.v1['partner-network'];
const partnerByIdApi = partnerApi.partners[':partnerId'];
const caseByIdApi = partnerApi.cases[':caseId'];

export const partnerNetworkKeys = {
  all: ['partner-network'] as const,
  overview: (token: string | null) => ['partner-network', 'overview', token] as const,
  partners: (token: string | null, filters?: ListPartnersQuery) =>
    ['partner-network', 'partners', token, filters ?? {}] as const,
  partnerDetail: (token: string | null, partnerId: string | null) =>
    ['partner-network', 'partner', token, partnerId] as const,
  eligibleProjects: (token: string | null) =>
    ['partner-network', 'eligible-projects', token] as const,
  cases: (token: string | null, filters?: ListPartnerCasesQuery) =>
    ['partner-network', 'cases', token, filters ?? {}] as const,
  caseDetail: (token: string | null, caseId: string | null) =>
    ['partner-network', 'case', token, caseId] as const,
  customerProjectCase: (token: string | null, sessionId: string | null) =>
    ['partner-network', 'customer-project-case', token, sessionId] as const,
};

function getAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
  };
}

function requireToken(token: string | null): string {
  if (!token) {
    throw new Error('Требуется авторизация');
  }
  return token;
}

function requireId(id: string | null, message: string): string {
  if (!id) {
    throw new Error(message);
  }
  return id;
}

async function extractApiErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as Partial<ApiError> | null;
    const message = body?.error?.message;
    if (typeof message === 'string' && message.trim().length > 0) {
      return message;
    }
  } catch {
    // Non-JSON response fallback
  }
  return 'Ошибка запроса партнёрской сети';
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response));
  }
  return (await response.json()) as T;
}

function invalidatePartnerQueries(queryClient: QueryClient, partnerId?: string | null) {
  void queryClient.invalidateQueries({ queryKey: ['partner-network', 'overview'] });
  void queryClient.invalidateQueries({ queryKey: ['partner-network', 'partners'] });
  if (partnerId) {
    void queryClient.invalidateQueries({ queryKey: ['partner-network', 'partner'] });
  }
}

function invalidateCaseQueries(
  queryClient: QueryClient,
  options?: { includePartners?: boolean; includeDiagnostic?: boolean },
) {
  void queryClient.invalidateQueries({ queryKey: ['partner-network', 'overview'] });
  void queryClient.invalidateQueries({ queryKey: ['partner-network', 'cases'] });
  void queryClient.invalidateQueries({ queryKey: ['partner-network', 'case'] });
  void queryClient.invalidateQueries({ queryKey: ['partner-network', 'eligible-projects'] });
  void queryClient.invalidateQueries({ queryKey: ['partner-network', 'customer-project-case'] });
  if (options?.includePartners) {
    void queryClient.invalidateQueries({ queryKey: ['partner-network', 'partners'] });
    void queryClient.invalidateQueries({ queryKey: ['partner-network', 'partner'] });
  }
  if (options?.includeDiagnostic) {
    void queryClient.invalidateQueries({ queryKey: ['diagnostic', 'session'] });
    void queryClient.invalidateQueries({ queryKey: ['diagnostic', 'sessions'] });
  }
}

// ---------------------------------------------------------------------------
// Curator / Manager Queries & Mutations
// ---------------------------------------------------------------------------

export function usePartnerNetworkOverview(token: string | null) {
  return useQuery({
    queryKey: partnerNetworkKeys.overview(token),
    queryFn: async (): Promise<PartnerNetworkOverviewResponse> => {
      const response = await partnerApi.overview.$get(undefined, {
        headers: getAuthHeaders(requireToken(token)),
      });
      return readJson<PartnerNetworkOverviewResponse>(response);
    },
    enabled: Boolean(token),
    retry: false,
  });
}

export function usePartnerRegistry(token: string | null, filters: ListPartnersQuery = {}) {
  return useQuery({
    queryKey: partnerNetworkKeys.partners(token, filters),
    queryFn: async (): Promise<ListPartnersResponse> => {
      const query: Record<string, string> = {};
      if (filters.search?.trim()) query.search = filters.search.trim();
      if (filters.partnerType) query.partnerType = filters.partnerType;
      if (filters.verificationStatus) query.verificationStatus = filters.verificationStatus;
      if (filters.availability) query.availability = filters.availability;
      if (filters.acquisitionMechanism) query.acquisitionMechanism = filters.acquisitionMechanism;
      if (filters.industry?.trim()) query.industry = filters.industry.trim();

      const response = await partnerApi.partners.$get(
        { query },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<ListPartnersResponse>(response);
    },
    enabled: Boolean(token),
    retry: false,
  });
}

export function usePartnerDetail(token: string | null, partnerId: string | null) {
  return useQuery({
    queryKey: partnerNetworkKeys.partnerDetail(token, partnerId),
    queryFn: async (): Promise<PartnerDetailResponse> => {
      const resolvedId = requireId(partnerId, 'Партнёр не выбран');
      const response = await partnerByIdApi.$get(
        { param: { partnerId: resolvedId } },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerDetailResponse>(response);
    },
    enabled: Boolean(token && partnerId),
    retry: false,
  });
}

export type CreatePartnerVariables = Omit<
  CreatePartnerInput,
  'acquisitionMechanism' | 'confirmedCompetencies' | 'portfolioHighlights' | 'availability'
> & {
  acquisitionMechanism?: CreatePartnerInput['acquisitionMechanism'];
  confirmedCompetencies?: CreatePartnerInput['confirmedCompetencies'];
  portfolioHighlights?: CreatePartnerInput['portfolioHighlights'];
  availability?: CreatePartnerInput['availability'];
};

export function useCreatePartner(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreatePartnerVariables): Promise<PartnerProfile> => {
      const response = await partnerApi.partners.$post(
        {
          json: {
            displayName: input.displayName,
            ...(input.organizationName !== undefined
              ? { organizationName: input.organizationName }
              : {}),
            partnerTypes: input.partnerTypes,
            acquisitionMechanism: input.acquisitionMechanism ?? 'proactive_search',
            ...(input.sourceCaseId !== undefined ? { sourceCaseId: input.sourceCaseId } : {}),
            contacts: input.contacts,
            industries: input.industries,
            specializations: input.specializations,
            ...(input.region !== undefined ? { region: input.region } : {}),
            experienceSummary: input.experienceSummary,
            confirmedCompetencies: input.confirmedCompetencies ?? [],
            portfolioHighlights: input.portfolioHighlights ?? [],
            ...(input.yearsOfExperience !== undefined
              ? { yearsOfExperience: input.yearsOfExperience }
              : {}),
            ...(input.cooperationTerms !== undefined
              ? { cooperationTerms: input.cooperationTerms }
              : {}),
            availability: input.availability ?? 'available',
            ...(input.availabilityNote !== undefined
              ? { availabilityNote: input.availabilityNote }
              : {}),
            ...(input.curatorNotes !== undefined ? { curatorNotes: input.curatorNotes } : {}),
          },
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerProfile>(response);
    },
    onSuccess: (partner) => {
      invalidatePartnerQueries(queryClient, partner.id);
    },
  });
}

export function useUpdatePartner(token: string | null, partnerId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpdatePartnerInput): Promise<PartnerProfile> => {
      const resolvedId = requireId(partnerId, 'Партнёр не выбран');
      const response = await partnerByIdApi.$patch(
        {
          param: { partnerId: resolvedId },
          json: input,
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerProfile>(response);
    },
    onSuccess: (partner) => {
      invalidatePartnerQueries(queryClient, partner.id);
    },
  });
}

export function useVerifyPartner(token: string | null, partnerId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: VerifyPartnerInput): Promise<PartnerProfile> => {
      const resolvedId = requireId(partnerId, 'Партнёр не выбран');
      const response = await partnerByIdApi.verify.$post(
        {
          param: { partnerId: resolvedId },
          json: input,
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerProfile>(response);
    },
    onSuccess: (partner) => {
      invalidatePartnerQueries(queryClient, partner.id);
    },
  });
}

export function useEligiblePartnerProjects(token: string | null) {
  return useQuery({
    queryKey: partnerNetworkKeys.eligibleProjects(token),
    queryFn: async (): Promise<ListEligiblePartnerProjectsResponse> => {
      const response = await partnerApi['eligible-projects'].$get(undefined, {
        headers: getAuthHeaders(requireToken(token)),
      });
      return readJson<ListEligiblePartnerProjectsResponse>(response);
    },
    enabled: Boolean(token),
    retry: false,
  });
}

export function usePartnerCases(token: string | null, filters: ListPartnerCasesQuery = {}) {
  return useQuery({
    queryKey: partnerNetworkKeys.cases(token, filters),
    queryFn: async (): Promise<ListPartnerCasesResponse> => {
      const query: Record<string, string> = {};
      if (filters.stage) query.stage = filters.stage;
      if (filters.interactionModel) query.interactionModel = filters.interactionModel;
      if (filters.partnerId) query.partnerId = filters.partnerId;
      if (filters.consentStatus) query.consentStatus = filters.consentStatus;

      const response = await partnerApi.cases.$get(
        { query },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<ListPartnerCasesResponse>(response);
    },
    enabled: Boolean(token),
    retry: false,
  });
}

export function usePartnerCaseDetail(token: string | null, caseId: string | null) {
  return useQuery({
    queryKey: partnerNetworkKeys.caseDetail(token, caseId),
    queryFn: async (): Promise<PartnerCaseDetailResponse> => {
      const resolvedId = requireId(caseId, 'Партнёрский кейс не выбран');
      const response = await caseByIdApi.$get(
        { param: { caseId: resolvedId } },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerCaseDetailResponse>(response);
    },
    enabled: Boolean(token && caseId),
    retry: false,
  });
}

export type CreatePartnerCaseVariables = Omit<CreatePartnerCaseInput, 'expertiseTrigger'> & {
  expertiseTrigger?: CreatePartnerCaseInput['expertiseTrigger'];
};

export function useCreatePartnerCase(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreatePartnerCaseVariables): Promise<PartnerCaseDetailResponse> => {
      const response = await partnerApi.cases.$post(
        {
          json: {
            ...(input.diagnosticSessionId !== undefined
              ? { diagnosticSessionId: input.diagnosticSessionId }
              : {}),
            ...(input.projectTitle !== undefined ? { projectTitle: input.projectTitle } : {}),
            expertiseTrigger: input.expertiseTrigger ?? 'narrow_industry_specificity',
            expertiseReason: input.expertiseReason,
            ...(input.leadBriefOverrides !== undefined
              ? { leadBriefOverrides: input.leadBriefOverrides }
              : {}),
          },
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerCaseDetailResponse>(response);
    },
    onSuccess: () => {
      invalidateCaseQueries(queryClient);
    },
  });
}

export function useUpdatePartnerLeadBrief(token: string | null, caseId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpdatePartnerLeadBriefInput): Promise<PartnerCaseDetailResponse> => {
      const resolvedId = requireId(caseId, 'Партнёрский кейс не выбран');
      const response = await caseByIdApi.brief.$patch(
        {
          param: { caseId: resolvedId },
          json: input,
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerCaseDetailResponse>(response);
    },
    onSuccess: () => {
      invalidateCaseQueries(queryClient);
    },
  });
}

export function useMatchPartnerToCase(token: string | null, caseId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: MatchPartnerToCaseInput): Promise<PartnerCaseDetailResponse> => {
      const resolvedId = requireId(caseId, 'Партнёрский кейс не выбран');
      const response = await caseByIdApi['match-partner'].$post(
        {
          param: { caseId: resolvedId },
          json: input,
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerCaseDetailResponse>(response);
    },
    onSuccess: () => {
      invalidateCaseQueries(queryClient, { includePartners: true });
    },
  });
}

export function useSendAnonymizedLead(token: string | null, caseId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: SendAnonymizedLeadInput = {}): Promise<PartnerCaseDetailResponse> => {
      const resolvedId = requireId(caseId, 'Партнёрский кейс не выбран');
      const response = await caseByIdApi['send-anonymized-lead'].$post(
        {
          param: { caseId: resolvedId },
          json: input,
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerCaseDetailResponse>(response);
    },
    onSuccess: () => {
      invalidateCaseQueries(queryClient, { includePartners: true });
    },
  });
}

export type AlignPartnerCaseTermsVariables = Omit<
  AlignPartnerCaseTermsInput,
  'monetizationModel' | 'commissionPolicyStatus' | 'requestCustomerConsent'
> & {
  monetizationModel?: AlignPartnerCaseTermsInput['monetizationModel'];
  commissionPolicyStatus?: AlignPartnerCaseTermsInput['commissionPolicyStatus'];
  requestCustomerConsent?: AlignPartnerCaseTermsInput['requestCustomerConsent'];
};

export function useAlignPartnerCaseTerms(token: string | null, caseId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: AlignPartnerCaseTermsVariables,
    ): Promise<PartnerCaseDetailResponse> => {
      const resolvedId = requireId(caseId, 'Партнёрский кейс не выбран');
      const response = await caseByIdApi['align-terms'].$post(
        {
          param: { caseId: resolvedId },
          json: {
            interactionModel: input.interactionModel,
            ...(input.ecosystemExitReason !== undefined
              ? { ecosystemExitReason: input.ecosystemExitReason }
              : {}),
            monetizationModel: input.monetizationModel ?? 'open_to_agree',
            commissionPolicyStatus: input.commissionPolicyStatus ?? 'open_mvp_individual',
            ...(input.agreedTermsNote !== undefined
              ? { agreedTermsNote: input.agreedTermsNote }
              : {}),
            ...(input.estimatedDealValueRub !== undefined
              ? { estimatedDealValueRub: input.estimatedDealValueRub }
              : {}),
            ...(input.expectedRevenueNote !== undefined
              ? { expectedRevenueNote: input.expectedRevenueNote }
              : {}),
            requestCustomerConsent: input.requestCustomerConsent ?? true,
            ...(input.curatorNote !== undefined ? { curatorNote: input.curatorNote } : {}),
          },
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerCaseDetailResponse>(response);
    },
    onSuccess: () => {
      invalidateCaseQueries(queryClient);
    },
  });
}

export type ConnectPartnerToCaseVariables = Omit<
  ConnectPartnerToCaseInput,
  'startDiagnosticsImmediately'
> & {
  startDiagnosticsImmediately?: boolean;
};

export function useConnectPartnerToCase(token: string | null, caseId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: ConnectPartnerToCaseVariables = {},
    ): Promise<PartnerCaseDetailResponse> => {
      const resolvedId = requireId(caseId, 'Партнёрский кейс не выбран');
      const response = await caseByIdApi['connect-partner'].$post(
        {
          param: { caseId: resolvedId },
          json: {
            startDiagnosticsImmediately: input.startDiagnosticsImmediately ?? false,
            ...(input.curatorNote !== undefined ? { curatorNote: input.curatorNote } : {}),
          },
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerCaseDetailResponse>(response);
    },
    onSuccess: () => {
      invalidateCaseQueries(queryClient);
    },
  });
}

export function useTransitionPartnerCase(token: string | null, caseId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: TransitionPartnerCaseInput): Promise<PartnerCaseDetailResponse> => {
      const resolvedId = requireId(caseId, 'Партнёрский кейс не выбран');
      const response = await caseByIdApi.transition.$post(
        {
          param: { caseId: resolvedId },
          json: input,
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerCaseDetailResponse>(response);
    },
    onSuccess: (_data, variables) => {
      invalidateCaseQueries(queryClient, {
        includePartners: true,
        includeDiagnostic: variables.targetStage === 'returned_to_platform',
      });
    },
  });
}

export function useRecordPartnerCaseOutcome(token: string | null, caseId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: RecordPartnerCaseOutcomeInput,
    ): Promise<PartnerCaseDetailResponse> => {
      const resolvedId = requireId(caseId, 'Партнёрский кейс не выбран');
      const response = await caseByIdApi['record-outcome'].$post(
        {
          param: { caseId: resolvedId },
          json: input,
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<PartnerCaseDetailResponse>(response);
    },
    onSuccess: (_data, variables) => {
      invalidateCaseQueries(queryClient, {
        includePartners: true,
        includeDiagnostic: variables.returnedToPlatform,
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Customer Project Queries & Consent Gate Mutation
// ---------------------------------------------------------------------------

export function useCustomerProjectPartnerCase(token: string | null, sessionId: string | null) {
  return useQuery({
    queryKey: partnerNetworkKeys.customerProjectCase(token, sessionId),
    queryFn: async (): Promise<CustomerProjectPartnerCaseResponse> => {
      const resolvedSessionId = requireId(sessionId, 'Проект диагностики не выбран');
      try {
        const response = await partnerApi.projects[':sessionId'].case.$get(
          { param: { sessionId: resolvedSessionId } },
          { headers: getAuthHeaders(requireToken(token)) },
        );
        if (response.status === 404) {
          return { partnerCase: null };
        }
        if (!response.ok) {
          return { partnerCase: null };
        }
        const payload =
          (await response.json()) as Partial<CustomerProjectPartnerCaseResponse> | null;
        if (!payload || !('partnerCase' in payload)) {
          return { partnerCase: null };
        }
        return { partnerCase: payload.partnerCase ?? null };
      } catch {
        return { partnerCase: null };
      }
    },
    enabled: Boolean(token && sessionId),
    retry: false,
  });
}

export function useDecidePartnerCustomerConsent(
  token: string | null,
  caseId: string | null,
  sessionId: string | null,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: DecidePartnerCustomerConsentInput,
    ): Promise<CustomerProjectPartnerCaseResponse> => {
      const resolvedCaseId = requireId(caseId, 'Партнёрский кейс не найден');
      const response = await caseByIdApi['customer-consent'].$post(
        {
          param: { caseId: resolvedCaseId },
          json: input,
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<CustomerProjectPartnerCaseResponse>(response);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(partnerNetworkKeys.customerProjectCase(token, sessionId), data);
      invalidateCaseQueries(queryClient);
    },
  });
}

// ---------------------------------------------------------------------------
// Public Partnership Application Mutation (no token)
// ---------------------------------------------------------------------------

export type SubmitPartnerApplicationVariables = Omit<
  SubmitPartnerApplicationInput,
  'portfolioHighlights' | 'supportedModels' | 'availability'
> & {
  portfolioHighlights?: SubmitPartnerApplicationInput['portfolioHighlights'];
  supportedModels?: SubmitPartnerApplicationInput['supportedModels'];
  availability?: SubmitPartnerApplicationInput['availability'];
};

export function useSubmitPartnerApplication() {
  return useMutation({
    mutationFn: async (
      input: SubmitPartnerApplicationVariables,
    ): Promise<SubmitPartnerApplicationResponse> => {
      const response = await partnerApi.applications.$post({
        json: {
          displayName: input.displayName,
          ...(input.organizationName !== undefined
            ? { organizationName: input.organizationName }
            : {}),
          partnerTypes: input.partnerTypes,
          contacts: input.contacts,
          industries: input.industries,
          specializations: input.specializations,
          ...(input.region !== undefined ? { region: input.region } : {}),
          experienceSummary: input.experienceSummary,
          portfolioHighlights: input.portfolioHighlights ?? [],
          ...(input.yearsOfExperience !== undefined
            ? { yearsOfExperience: input.yearsOfExperience }
            : {}),
          supportedModels: input.supportedModels ?? ['expert_involvement', 'joint_delivery'],
          ...(input.commercialTermsNote !== undefined
            ? { commercialTermsNote: input.commercialTermsNote }
            : {}),
          availability: input.availability ?? 'available',
        },
      });
      return readJson<SubmitPartnerApplicationResponse>(response);
    },
  });
}
