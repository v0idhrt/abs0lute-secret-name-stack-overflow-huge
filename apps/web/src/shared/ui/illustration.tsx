import type { ReactNode } from 'react';
import { Image } from '@/shared/routing/next-compat';
import s from './illustration.module.css';

export type Subject =
  | 'links'
  | 'layers'
  | 'document'
  | 'puzzle'
  | 'folder'
  | 'chat'
  | 'bookmark'
  | 'bell'
  | 'envelope'
  | 'response'
  | 'briefcase'
  | 'search'
  | 'identity'
  | 'deal'
  | 'plane'
  | 'trophy';

export function Illustration({ subject, size = 56 }: { subject: Subject; size?: number }) {
  return (
    <Image
      className={s.object}
      data-object={subject}
      alt=""
      unoptimized
      src={`/objects/${subject}.webp`}
      width={size}
      height={size}
    />
  );
}

export function EmptyState({
  subject,
  title,
  children,
}: {
  subject: Subject;
  title: string;
  children?: ReactNode;
}) {
  return (
    <section className={s.empty}>
      <Illustration subject={subject} size={112} />
      <h2>{title}</h2>
      {children}
    </section>
  );
}
