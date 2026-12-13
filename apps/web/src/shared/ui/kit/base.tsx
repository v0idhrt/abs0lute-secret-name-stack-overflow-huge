import { cva, type VariantProps } from 'class-variance-authority';
import clsx from 'clsx';
import type { ComponentProps, ReactNode } from 'react';
import { type InterfaceIcon, LoaderCircle } from '../icons';
import s from './kit.module.css';

const button = cva(s.button, {
  variants: {
    variant: {
      primary: s.primary,
      contrast: s.contrast,
      outline: s.outline,
      ghost: s.ghost,
      danger: s.danger,
    },
    size: { sm: s.sm, md: s.md, lg: s.lg },
  },
  defaultVariants: { variant: 'primary', size: 'md' },
});
type ButtonProps = ComponentProps<'button'> & VariantProps<typeof button> & { loading?: boolean };

export function Button({
  variant,
  size,
  loading,
  disabled,
  children,
  className,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={loading || disabled}
      aria-busy={loading}
      className={button({ variant, size, className })}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  icon,
  className,
  ...props
}: Omit<ButtonProps, 'children'> & { label: string; icon: InterfaceIcon }) {
  return (
    <Button aria-label={label} className={clsx(s.iconButton, className)} {...props}>
      <Icon icon={icon} />
    </Button>
  );
}

export function Icon({ icon: Glyph, size = 20 }: { icon: InterfaceIcon; size?: number }) {
  return <Glyph aria-hidden="true" style={{ width: size, height: size }} strokeWidth={1.75} />;
}

export function Logo() {
  return <span role="img" aria-label="ПоДелу" className={s.logo} />;
}

export function Typography({
  variant,
  children,
}: {
  variant: 'display' | 'heading' | 'title' | 'body' | 'caption';
  children: ReactNode;
}) {
  const Element = (
    {
      display: 'h1',
      heading: 'h2',
      title: 'h3',
      body: 'p',
      caption: 'small',
    } as const
  )[variant];
  return <Element className={s[variant]}>{children}</Element>;
}

export function Link({ className, ...props }: ComponentProps<'a'>) {
  return <a {...props} className={clsx(s.link, className)} />;
}

export const tones = ['success', 'info', 'warning', 'error'] as const;
export type Tone = (typeof tones)[number];

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={clsx(s.badge, s[tone])}>{children}</span>;
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className={s.tag}>{children}</span>;
}

export function Chip({ selected, ...props }: ButtonProps & { selected: boolean }) {
  return (
    <Button
      size="sm"
      variant={selected ? 'contrast' : 'outline'}
      aria-pressed={selected}
      {...props}
    />
  );
}

export function Avatar({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
  return (
    <span role="img" aria-label={name} title={name} className={s.avatar}>
      {initials}
    </span>
  );
}

export function AvatarGroup({ names }: { names: string[] }) {
  return (
    <div className={s.group}>
      {names.map((name, i) => (
        <Avatar key={name} name={name} />
      ))}
    </div>
  );
}

export function Card({ className, ...props }: ComponentProps<'article'>) {
  return <article className={clsx(s.card, className)} {...props} />;
}

export function BentoCard({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <article className={clsx(s.bento, action && s.withAction)}>
      {children}
      {action && <div className={s.cut}>{action}</div>}
    </article>
  );
}

export function Divider() {
  return <hr className={s.divider} />;
}
export function Spinner() {
  return <LoaderCircle className={s.spinner} />;
}
export function PendingLabel({ children }: { children: ReactNode }) {
  return (
    <span className={s.pendingLabel} role="status">
      <Spinner />
      {children}
    </span>
  );
}
export function Skeleton({ width = '100%' }: { width?: string }) {
  return <span aria-hidden="true" className={s.skeleton} style={{ width }} />;
}

export function Alert({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={clsx(s.alert, s[tone])}>
      {children}
    </div>
  );
}
