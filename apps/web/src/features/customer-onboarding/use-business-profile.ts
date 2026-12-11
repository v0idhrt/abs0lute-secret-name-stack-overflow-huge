import {
  type ApiError,
  type BusinessDocument,
  type BusinessDocumentKind,
  type BusinessRequest,
  type BusinessWorkspaceResponse,
  type CompleteCustomerOnboardingRequest,
  type CreateBusinessRequestInput,
  type DeleteBusinessDocumentResponse,
  type EnrichBusinessProfileRequest,
  MAX_BUSINESS_DOCUMENT_BYTES,
  SUPPORTED_DOCUMENT_EXTENSIONS,
  type UpsertAdaptiveContextRequest,
  type VerifyBusinessProfileFieldsRequest,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';
import { clearOnboardingDraft } from './onboarding-draft-storage';

export interface UploadBusinessDocumentInput {
  file: File;
  kind?: BusinessDocumentKind;
  businessRequestId?: string;
}

export interface DownloadedBusinessDocument {
  blob: Blob;
  filename: string;
}

export function validateBusinessDocumentFile(file: File): string | null {
  if (file.size <= 0) {
    return 'Файл пуст — выберите документ с содержимым';
  }

  if (file.size > MAX_BUSINESS_DOCUMENT_BYTES) {
    return 'Размер файла превышает лимит 10 МБ';
  }

  const lowerName = file.name.toLowerCase();
  const isSupportedExtension = SUPPORTED_DOCUMENT_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  if (!isSupportedExtension) {
    return `Неподдерживаемый формат файла. Допустимы: ${SUPPORTED_DOCUMENT_EXTENSIONS.join(', ')}`;
  }

  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} Б`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} КБ`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

function parseContentDispositionFilename(header: string | null, fallbackName: string): string {
  if (!header) {
    return fallbackName;
  }

  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }

  const asciiMatch = /filename="?([^";]+)"?/i.exec(header);
  if (asciiMatch?.[1]) {
    return asciiMatch[1].trim();
  }

  return fallbackName;
}

function getBusinessWorkspaceQueryKey(token: string | null) {
  return ['business-profile', 'me', token] as const;
}

function getAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
  };
}

async function extractApiErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as Partial<ApiError> | null;
    const message = body?.error?.message;
    if (typeof message === 'string' && message.trim().length > 0) {
      return message;
    }
  } catch {
    // Fallback to default message when response body is not JSON
  }

  return 'Ошибка запроса';
}

function requireToken(token: string | null): string {
  if (!token) {
    throw new Error('Требуется авторизация');
  }
  return token;
}

async function fetchMyBusinessWorkspace(token: string): Promise<BusinessWorkspaceResponse> {
  const response = await apiClient.api.v1['business-profile'].me.$get(
    {},
    {
      headers: getAuthHeaders(token),
    },
  );

  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response));
  }

  return (await response.json()) as BusinessWorkspaceResponse;
}

export function useMyBusinessWorkspace(token: string | null) {
  return useQuery({
    queryKey: getBusinessWorkspaceQueryKey(token),
    queryFn: () => fetchMyBusinessWorkspace(requireToken(token)),
    enabled: token !== null,
    retry: false,
  });
}

export function useCompleteCustomerOnboarding(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: CompleteCustomerOnboardingRequest,
    ): Promise<BusinessWorkspaceResponse> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].onboarding.complete.$post(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessWorkspaceResponse;
    },
    onSuccess: (workspace) => {
      clearOnboardingDraft();
      queryClient.setQueryData(getBusinessWorkspaceQueryKey(token), workspace);
    },
  });
}

export function useEnrichBusinessProfile(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: EnrichBusinessProfileRequest): Promise<BusinessWorkspaceResponse> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].me.enrich.$post(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessWorkspaceResponse;
    },
    onSuccess: (workspace) => {
      queryClient.setQueryData(getBusinessWorkspaceQueryKey(token), workspace);
    },
  });
}

export function useVerifyBusinessProfile(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: VerifyBusinessProfileFieldsRequest,
    ): Promise<BusinessWorkspaceResponse> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].me.verify.$patch(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessWorkspaceResponse;
    },
    onSuccess: (workspace) => {
      queryClient.setQueryData(getBusinessWorkspaceQueryKey(token), workspace);
    },
  });
}

export function useUpdateAdaptiveContext(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpsertAdaptiveContextRequest): Promise<BusinessWorkspaceResponse> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].me['adaptive-context'].$patch(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessWorkspaceResponse;
    },
    onSuccess: (workspace) => {
      queryClient.setQueryData(getBusinessWorkspaceQueryKey(token), workspace);
    },
  });
}

export function useCreateBusinessRequest(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateBusinessRequestInput): Promise<BusinessRequest> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].requests.$post(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessRequest;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: getBusinessWorkspaceQueryKey(token) });
    },
  });
}

export function useUploadBusinessDocument(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UploadBusinessDocumentInput): Promise<BusinessDocument> => {
      const authToken = requireToken(token);
      const formData = new FormData();
      formData.append('file', input.file);
      if (input.kind) {
        formData.append('kind', input.kind);
      }
      if (input.businessRequestId) {
        formData.append('businessRequestId', input.businessRequestId);
      }

      const response = await fetch('/api/v1/business-profile/documents', {
        method: 'POST',
        headers: getAuthHeaders(authToken),
        body: formData,
      });

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessDocument;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: getBusinessWorkspaceQueryKey(token) });
    },
  });
}

export function useDeleteBusinessDocument(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (documentId: string): Promise<DeleteBusinessDocumentResponse> => {
      const authToken = requireToken(token);
      const response = await fetch(
        `/api/v1/business-profile/documents/${encodeURIComponent(documentId)}`,
        {
          method: 'DELETE',
          headers: getAuthHeaders(authToken),
        },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as DeleteBusinessDocumentResponse;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: getBusinessWorkspaceQueryKey(token) });
    },
  });
}

export async function downloadBusinessDocument(
  token: string,
  documentId: string,
  fallbackName: string,
): Promise<DownloadedBusinessDocument> {
  const authToken = requireToken(token);
  const response = await fetch(
    `/api/v1/business-profile/documents/${encodeURIComponent(documentId)}/download`,
    {
      method: 'GET',
      headers: getAuthHeaders(authToken),
    },
  );

  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response));
  }

  const blob = await response.blob();
  const filename = parseContentDispositionFilename(
    response.headers.get('content-disposition'),
    fallbackName,
  );

  if (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } finally {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    }
  }

  return { blob, filename };
}
