import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { objectStorage } from '@api/core/storage';
import type {
  CaseSupportingDocument,
  DocumentAccessLogEntry,
  ExecutorUser,
  ManagerUser,
  UploadCaseSupportingDocumentRequest,
} from '@app/shared';

export function storageKey(contractorId: string, doc: CaseSupportingDocument) {
  return `contractor-verification/${contractorId}/${doc.caseId}/${doc.id}`;
}

export function prepareDocument(
  caseId: string,
  input: UploadCaseSupportingDocumentRequest,
  id: string = randomUUID(),
  uploadedAt = new Date().toISOString(),
) {
  const { contentBase64OrText: content, contractNumberHint, ...fields } = input;
  const dataUrl = /^data:[^,]*;base64,/i.exec(content);
  const encoded = dataUrl ? content.slice(dataUrl[0].length) : content;
  const base64 = /^[A-Za-z0-9+/]+={0,2}$/.test(encoded) && encoded.length % 4 === 0;
  const bytes = base64 ? Buffer.from(encoded, 'base64') : Buffer.from(content, 'utf8');
  if (!bytes.length || (dataUrl && !base64))
    throw new AppError('INVALID_DOCUMENT', 'Некорректное содержимое документа', 400);
  const document: CaseSupportingDocument = {
    ...fields,
    id,
    caseId,
    contractNumberHint: contractNumberHint || null,
    sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    uploadedAt,
    duplicateOfDocumentIds: [],
  };
  return { document, bytes };
}

export async function storeDocument(
  contractorId: string,
  { document, bytes }: ReturnType<typeof prepareDocument>,
) {
  await objectStorage.putObject({
    key: storageKey(contractorId, document),
    body: bytes,
    contentType: document.mimeType,
  });
}

export function accessEntry(
  contractorId: string,
  doc: CaseSupportingDocument,
  user: Pick<ManagerUser | ExecutorUser, 'id' | 'role' | 'fullName'>,
  action: DocumentAccessLogEntry['action'],
): DocumentAccessLogEntry {
  return {
    id: randomUUID(),
    contractorId,
    documentId: doc.id,
    caseId: doc.caseId,
    accessedByUserId: user.id,
    accessedByRole: user.role,
    accessedByName: user.fullName,
    action,
    accessedAt: new Date().toISOString(),
  };
}
