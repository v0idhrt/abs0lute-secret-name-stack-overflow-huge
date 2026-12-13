import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { MAX_BUSINESS_DOCUMENT_BYTES } from '@app/shared';
import { objectStorage } from './index';

const WORK_FILE_TYPES = /\.(pdf|docx|xlsx|png|jpe?g|txt|zip)$/i;

export async function putCustomerAttachment(scope: string, raw: unknown, allowZip: boolean) {
  if (!(raw instanceof File)) throw new AppError('FILE_REQUIRED', 'Выберите файл', 400);
  const filename = raw.name.split(/[/\\]/).at(-1) ?? '';
  const name = Array.from(filename)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .slice(-200)
    .join('');
  if (!WORK_FILE_TYPES.test(name) || (!allowZip && /\.zip$/i.test(name))) {
    throw new AppError('UNSUPPORTED_DOCUMENT_TYPE', 'Формат файла не поддерживается', 400);
  }
  if (!raw.size || raw.size > MAX_BUSINESS_DOCUMENT_BYTES) {
    throw new AppError('INVALID_FILE_SIZE', 'Допустимый размер файла — от 1 байта до 10 МБ', 400);
  }
  const id = randomUUID();
  const key = `${scope}/${id}`;
  await objectStorage.putObject({
    key,
    body: new Uint8Array(await raw.arrayBuffer()),
    contentType: 'application/octet-stream',
  });
  return { attachment: { id, name, size: raw.size }, key };
}

export async function downloadCustomerAttachment(
  scope: string,
  attachment: { id: string; name: string },
) {
  const result = await objectStorage.getObject(`${scope}/${attachment.id}`);
  if (!result) throw new AppError('ATTACHMENT_NOT_FOUND', 'Файл не найден', 404);
  const encoded = encodeURIComponent(attachment.name).replace(
    /[\x27\x28\x29\x2a]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return new Response(new Uint8Array(result.body), {
    headers: {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename*=UTF-8${String.fromCharCode(39, 39)}${encoded}`,
      'content-length': String(result.sizeBytes),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
