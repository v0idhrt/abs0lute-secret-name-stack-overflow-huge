// @role исполнитель, заказчик, куратор

import { del, get, set } from 'idb-keyval';
import { useState } from 'react';
import type { Material } from '@/entities/session';

export async function withMaterial(
  file: File | null,
  save: (material?: Material) => Promise<string>,
) {
  if (!file?.name) return save();
  if (
    !file.size ||
    file.size > 10 * 1024 * 1024 ||
    !/\.(pdf|docx|xlsx|png|jpe?g|txt|zip)$/i.test(file.name)
  )
    return 'Выберите непустой PDF, DOCX, XLSX, PNG, JPEG, TXT или ZIP до 10 МБ';
  const key = 'podelu-material:' + crypto.randomUUID();
  await set(key, file);
  try {
    const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const digest = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join(
      '',
    );
    const error = await save({ key, name: file.name, digest });
    if (error) await del(key);
    return error;
  } catch (error) {
    await del(key);
    throw error;
  }
}

export function MaterialLink({
  file,
  download,
}: {
  file: Material;
  download?: (file: Material) => Promise<Blob>;
}) {
  const [failed, setFailed] = useState(false);
  async function open() {
    try {
      const data = download ? await download(file) : await get<File>(file.key);
      if (!data) throw new Error();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(data);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      setFailed(true);
    }
  }
  return failed ? (
    <span role="alert">
      {download
        ? 'Не удалось скачать файл. Попробуйте ещё раз.'
        : 'Файл недоступен в этом браузере'}
    </span>
  ) : (
    <button type="button" onClick={open}>
      Скачать · {file.name}
    </button>
  );
}
