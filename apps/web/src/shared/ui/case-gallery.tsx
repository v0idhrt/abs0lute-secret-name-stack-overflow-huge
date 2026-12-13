import { get } from 'idb-keyval';
import { useEffect, useRef, useState } from 'react';
import { Image } from '@/shared/routing/next-compat';
import s from './case-gallery.module.css';
import { X } from './icons';

const EXAMPLE_COVERS = ['contour', 'metric', 'studio'] as const;
const DIRECT_IMAGE_URL_RE = /^https?:\/\/.+\.(webp|png|jpe?g)(\?.*)?$/i;

export const photoKey = (id: string) =>
  `podelu-work-photo:${id.startsWith('photo:') ? id.slice(6) : id}`;

function isDirectImageUrl(value: string): boolean {
  return (
    value.startsWith('data:image/') || value.startsWith('/') || DIRECT_IMAGE_URL_RE.test(value)
  );
}

export const EXAMPLE_COVER_VERSION = 'pd3';

function Photo({ photo, alt }: { photo: string | Blob; alt: string }) {
  const [url, setUrl] = useState('');
  const [missing, setMissing] = useState(false);
  const example =
    typeof photo === 'string' && (EXAMPLE_COVERS as readonly string[]).includes(photo);
  const directUrl = typeof photo === 'string' && !example && isDirectImageUrl(photo);

  useEffect(() => {
    setMissing(false);
    setUrl('');
    if (example || directUrl) return;
    let disposed = false;
    let src = '';
    async function load() {
      const file = typeof photo === 'string' ? await get<Blob>(photoKey(photo)) : photo;
      if (disposed) return;
      if (!file) {
        setMissing(true);
        return;
      }
      src = URL.createObjectURL(file);
      setUrl(src);
    }
    load().catch(() => {
      if (!disposed) setMissing(true);
    });
    return () => {
      disposed = true;
      if (src) URL.revokeObjectURL(src);
    };
  }, [photo, example, directUrl]);

  if (example)
    return (
      <Image unoptimized fill src={`/cases/${photo}.webp?v=${EXAMPLE_COVER_VERSION}`} alt={alt} />
    );
  if (missing) return <small>Снимок недоступен</small>;
  if (directUrl)
    return <Image unoptimized fill src={photo} alt={alt} onError={() => setMissing(true)} />;
  return url ? (
    <Image unoptimized fill src={url} alt={alt} onError={() => setMissing(true)} />
  ) : null;
}

export type Shot = { id: string; file?: Blob };

export function CaseGallery({
  photos,
  title,
  remove,
}: {
  photos: Shot[];
  title: string;
  remove?: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState<Shot>();
  if (!photos.length) return null;
  return (
    <div className={s.gallery}>
      {photos.map((shot, i) => (
        <div key={shot.id}>
          <button
            type="button"
            className={s.preview}
            aria-label={`Увеличить фото ${i + 1} · ${title}`}
            onClick={() => {
              setActive(shot);
              dialog.current?.showModal();
            }}
          >
            <Photo photo={shot.file ?? shot.id} alt={`${title} · ${i + 1}`} />
          </button>
          {remove && (
            <button
              type="button"
              aria-label={`Удалить фото ${i + 1}`}
              className={s.remove}
              onClick={() => remove(shot.id)}
            >
              <X size={17} />
            </button>
          )}
        </div>
      ))}
      <dialog
        ref={dialog}
        aria-label={title}
        className={s.viewer}
        onCancel={(event) => event.stopPropagation()}
        onClose={() => setActive(undefined)}
      >
        {active && <Photo key={active.id} photo={active.file ?? active.id} alt={title} />}
        <button
          type="button"
          aria-label="Закрыть фото"
          className={s.remove}
          onClick={() => dialog.current?.close()}
        >
          <X size={20} />
        </button>
      </dialog>
    </div>
  );
}
