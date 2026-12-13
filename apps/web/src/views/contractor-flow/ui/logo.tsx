// @role исполнитель

import { useState } from 'react';
import { useDemo } from '@/entities/session';

import { Image } from '@/shared/routing/next-compat';
import { Button } from '@/shared/ui/kit';
import { Upload } from '@/shared/ui/upload';
import ui from './cabinet.module.css';

export function Logo({ value }: { value?: string | string[] }) {
  if (typeof value !== 'string' || !value.startsWith('data:image/webp;base64,')) return null;
  return (
    <Image
      alt="Фото или логотип"
      src={value}
      width={96}
      height={96}
      unoptimized
      style={{ objectFit: 'contain', borderRadius: 16 }}
    />
  );
}

export function LogoEditor() {
  const { account, update } = useDemo();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!account) return null;
  const { identity, profile } = account;
  const save = (logo: string) =>
    update((draft) => {
      if (draft.active && draft.accounts[draft.active].identity === identity)
        draft.accounts[draft.active].profile.logo = logo;
    });
  async function upload(file: File) {
    setError('');
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 5 * 1024 ** 2
    ) {
      return setError('Выберите PNG, JPEG или WebP до 5 МБ.');
    }
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error();
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        save(canvas.toDataURL('image/webp', 0.85));
      } finally {
        bitmap.close();
      }
    } catch {
      setError('Не удалось прочитать изображение. Выберите другой файл.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p>Фото или логотип сохраняется сразу. PNG, JPEG или WebP до 5 МБ.</p>
      <div className={ui.actions}>
        <Logo value={profile.logo} />
        <Upload
          aria-label="Фото или логотип"
          style={{ maxWidth: '100%' }}
          disabled={busy}
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void upload(file);
          }}
        />
        {profile.logo && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              save('');
              setError('');
            }}
          >
            Удалить изображение
          </Button>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
