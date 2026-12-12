import {
  type CaseSupportingDocument,
  UploadCaseSupportingDocumentRequestSchema,
  UpsertPortfolioCaseRequestSchema,
} from '@app/shared';
import { apiClient } from '@/core/api-client';
import { amount, auth, list, read, useAction, value } from './rpc';

const cases = apiClient.api.v1.contractor.me.cases;
export function useSaveCase(token: string, caseId?: string) {
  return useAction(
    token,
    async (data) => {
      const commercial = value(data, 'projectKind') === 'commercial';
      const isNda = data.has('isNda');
      const completionStatus = value(data, 'completionStatus');
      const json = UpsertPortfolioCaseRequestSchema.parse({
        ...Object.fromEntries(data),
        nonCommercialSubtype: commercial ? null : value(data, 'nonCommercialSubtype'),
        approach: value(data, 'approach') || undefined,
        usedAi: data.has('usedAi'),
        costRub: amount(data, 'costRub'),
        mediaLinks: list(data, 'mediaLinks'),
        servicesProvided: list(data, 'servicesProvided'),
        technologies: list(data, 'technologies'),
        isNda,
        completionStatus: completionStatus || undefined,
        publicDisclosureScope: {
          hideClientName: isNda || data.has('hideClientName'),
          hideProjectCost: data.has('hideProjectCost'),
          hideArchitectureDetails: data.has('hideArchitectureDetails'),
          allowedResultSummary: value(data, 'allowedResultSummary') || null,
        },
        submitForVerification: commercial && data.has('submitForVerification'),
      });
      return read(
        caseId
          ? cases[':caseId'].$put({ param: { caseId }, json }, auth(token))
          : cases.$post({ json }, auth(token)),
      );
    },
    'profile',
    'preview',
  );
}

function fileContent(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

export function useDocument(token: string, caseId: string, file: File | null) {
  return useAction(
    token,
    async (data) => {
      if (!(file instanceof File) || !file.size) throw new Error('Выберите непустой файл');
      if (file.size > 1500000) throw new Error('Размер файла превышает 1,5 МБ');
      const json = UploadCaseSupportingDocumentRequestSchema.parse({
        kind: value(data, 'kind'),
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64OrText: await fileContent(file),
        contractNumberHint: value(data, 'contractNumberHint') || null,
        redactedByContractor: data.has('redactedByContractor'),
      });
      return read<CaseSupportingDocument>(
        cases[':caseId'].documents.$post({ param: { caseId }, json }, auth(token)),
      );
    },
    'profile',
  );
}
