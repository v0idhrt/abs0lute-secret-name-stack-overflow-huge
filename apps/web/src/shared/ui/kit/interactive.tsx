import clsx from 'clsx';
import {
  Accordion as A,
  Dialog,
  Toast as Notice,
  Popover as P,
  Tabs as T,
  Tooltip as Tip,
} from 'radix-ui';
import { type ReactElement, type ReactNode, useState } from 'react';
import { ChevronDown, X } from '../icons';
import { IconButton } from './base';
import s from './kit.module.css';

type TriggerProps = { trigger: ReactElement; children: ReactNode };

export function Tooltip({ trigger, children }: TriggerProps) {
  return (
    <Tip.Provider delayDuration={250}>
      <Tip.Root>
        <Tip.Trigger asChild>{trigger}</Tip.Trigger>
        <Tip.Content sideOffset={8} className={s.tip}>
          {children}
        </Tip.Content>
      </Tip.Root>
    </Tip.Provider>
  );
}

export function Popover({ trigger, children }: TriggerProps) {
  return (
    <P.Root>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Content sideOffset={10} collisionPadding={16} className={s.popover}>
        {children}
      </P.Content>
    </P.Root>
  );
}

type PanelProps = TriggerProps & { title: string; description: string };
function Panel({
  title,
  description,
  trigger,
  children,
  drawer,
}: PanelProps & { drawer?: boolean }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Overlay className={s.overlay} />
      <Dialog.Content className={clsx(s.panel, drawer && s.drawer)}>
        <Dialog.Close asChild>
          <IconButton label="Закрыть" icon={X} variant="ghost" size="sm" />
        </Dialog.Close>
        <Dialog.Title className={s.title}>{title}</Dialog.Title>
        <Dialog.Description className={s.body}>{description}</Dialog.Description>
        {children}
      </Dialog.Content>
    </Dialog.Root>
  );
}
export function Modal(props: PanelProps) {
  return <Panel {...props} />;
}
export function Drawer(props: PanelProps) {
  return <Panel {...props} drawer />;
}

export function Toast({ trigger, children }: TriggerProps) {
  const [open, setOpen] = useState(false);
  return (
    <Notice.Provider duration={4000}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the trigger is rendered by the caller and keeps its own semantics */}
      <span onClick={() => setOpen(true)}>{trigger}</span>
      <Notice.Root open={open} onOpenChange={setOpen} className={s.notice}>
        <Notice.Title>{children}</Notice.Title>
        <Notice.Close asChild>
          <IconButton icon={X} label="Закрыть уведомление" variant="ghost" size="sm" />
        </Notice.Close>
      </Notice.Root>
      <Notice.Viewport className={s.viewport} />
    </Notice.Provider>
  );
}

type Item = { value: string; title: string; content: ReactNode };
export function Tabs({ items, label }: { items: Item[]; label: string }) {
  return (
    <T.Root defaultValue={items[0]?.value}>
      <T.List className={s.tabList} aria-label={label}>
        {items.map((item) => (
          <T.Trigger key={item.value} value={item.value}>
            {item.title}
          </T.Trigger>
        ))}
      </T.List>
      {items.map((item) => (
        <T.Content className={s.content} key={item.value} value={item.value}>
          {item.content}
        </T.Content>
      ))}
    </T.Root>
  );
}

export function Accordion({ items }: { items: Item[] }) {
  return (
    <A.Root type="single" collapsible>
      {items.map((item) => (
        <A.Item key={item.value} value={item.value} className={s.item}>
          <A.Header>
            <A.Trigger>
              {item.title}
              <ChevronDown aria-hidden="true" />
            </A.Trigger>
          </A.Header>
          <A.Content className={s.answer}>{item.content}</A.Content>
        </A.Item>
      ))}
    </A.Root>
  );
}
