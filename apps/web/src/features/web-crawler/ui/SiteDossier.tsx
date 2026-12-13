import { type CSSProperties, useId, useState } from 'react';
import { ArrowRight, Check, ChevronDown, LoaderCircle } from '@/shared/ui/icons';
import { DOSSIER_SLOTS, type SiteDossierSnapshot } from '../model/site-dossier';
import { formatCount } from '../model/telemetry';
import styles from './SiteDossier.module.css';

interface SiteDossierProps {
  snapshot?: SiteDossierSnapshot;
  ready: boolean;
  interactiveHold: boolean;
  autoAdvance?: { seconds: number; durationMs: number };
  highlightedPin?: { text: string; revision: number };
  onContinue: () => void;
  onRemovePin: (index: number) => void;
  onInteract: () => void;
}

function footerText({ snapshot, ready, interactiveHold, autoAdvance }: SiteDossierProps) {
  if (autoAdvance) return `Автопереход к брифу через ${autoAdvance.seconds} с.`;
  if (ready && interactiveHold) return 'Автопереход отключён — продолжите, когда будете готовы.';
  switch (snapshot?.state) {
    case 'done':
      return ready ? 'Бриф готов.' : 'Факты собраны. Сохраняем проект…';
    case 'fallback':
      return 'Паук прочитал вашу заявку. Детали уточним в брифе.';
    case 'blocked':
      return 'Сайт закрыт от автоматического чтения. Используем данные заявки.';
    case 'error':
      return 'Автосбор прервался. Детали можно уточнить в брифе.';
    default:
      return snapshot?.sections.length ? 'Пауки собирают и сверяют факты…' : 'Открываем страницу…';
  }
}

function FactValues({
  slot,
  limit,
}: {
  slot: SiteDossierSnapshot['slots'][number];
  limit?: number;
}) {
  return (
    <>
      {slot.values.slice(0, limit).map((value, i) => (
        <span key={value}>
          {i > 0 ? ' · ' : ''}
          {slot.sources?.[i] === 'synth' ? (
            <>
              <span className={styles.synth}>{value}</span>{' '}
              <small className={styles.provenance}>по открытым источникам</small>
            </>
          ) : (
            value
          )}
        </span>
      ))}
    </>
  );
}

export function SiteDossier(props: SiteDossierProps) {
  const { snapshot, ready, autoAdvance, highlightedPin, onContinue, onRemovePin, onInteract } =
    props;
  const titleId = useId();
  const pins = snapshot?.pins ?? [];
  const found = snapshot?.slots.filter((slot) => slot.values.length) ?? [];
  const state = snapshot?.state ?? 'collecting';

  return (
    <section
      className={styles.card}
      aria-labelledby={titleId}
      data-state={state}
      data-ready={ready || undefined}
      onFocus={onInteract}
      onPointerDown={onInteract}
    >
      <header className={styles.head}>
        <h2 id={titleId}>
          {state === 'fallback' ? 'Что мы поняли из заявки' : 'Что паук собрал о бизнесе'}
        </h2>
        <span className={styles.count} aria-live="polite">
          {found.length} из {DOSSIER_SLOTS.length}
        </span>
      </header>
      {snapshot?.host && (
        <p className={styles.source}>
          <span>{snapshot.host}</span>
          {snapshot.sections.length > 0 && (
            <span>· {formatCount(snapshot.sections.length, 'раздел', 'раздела', 'разделов')}</span>
          )}
        </p>
      )}
      <ul className={styles.list}>
        {DOSSIER_SLOTS.map((slot) => {
          const fact = found.find(({ id }) => id === slot.id);
          const status = fact
            ? 'found'
            : snapshot?.readingSlot === slot.id
              ? 'reading'
              : state === 'collecting'
                ? 'pending'
                : 'missing';
          return (
            <li key={slot.id} className={styles.row} data-state={status}>
              <span className={styles.mark} aria-hidden="true">
                {fact && <Check size={11} />}
              </span>
              <div className={styles.body}>
                <span className={styles.label}>{slot.title}</span>
                {fact ? (
                  <span className={styles.value} title={fact.values.join(' · ')}>
                    <FactValues slot={fact} limit={3} />
                    {fact.values.length > 3 && (
                      <em className={styles.more}>+{fact.values.length - 3}</em>
                    )}
                  </span>
                ) : status === 'missing' ? (
                  <span className={styles.missing}>
                    {state === 'done' ? 'Не нашли на сайте — уточним в брифе' : 'Уточним в брифе'}
                  </span>
                ) : (
                  <span
                    className={styles.skeleton}
                    style={{ '--w': slot.skeleton } as CSSProperties}
                    aria-hidden="true"
                  />
                )}
              </div>
              {status === 'reading' && <span className={styles.where}>читаю…</span>}
              {fact?.path && (
                <span className={styles.where} title={fact.path}>
                  {fact.path}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div className={styles.pins}>
        <h3>Выделено вами</h3>
        {pins.length ? (
          <ul>
            {pins.map((pin, index) => {
              const highlighted = highlightedPin?.text === pin.text ? highlightedPin : undefined;
              return (
                <li key={pin.text}>
                  <q
                    key={highlighted?.revision}
                    data-fresh={Boolean(highlighted) || undefined}
                    title={pin.text}
                  >
                    {pin.text}
                  </q>
                  <span className={styles.where} title={pin.path}>
                    {pin.path}
                  </span>
                  <button
                    type="button"
                    aria-label={`Убрать фрагмент «${pin.text.slice(0, 30)}»`}
                    onClick={() => onRemovePin(index)}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.hint}>Нажмите на фразу — паук прочтёт её и добавит в бриф.</p>
        )}
      </div>
      <footer className={styles.foot}>
        <p className={styles.status} aria-live={autoAdvance ? 'off' : 'polite'}>
          {footerText(props)}
        </p>
        <button
          type="button"
          className={styles.cta}
          disabled={!ready}
          onClick={onContinue}
          style={
            autoAdvance ? ({ '--auto': `${autoAdvance.durationMs}ms` } as CSSProperties) : undefined
          }
          data-auto={autoAdvance ? '' : undefined}
        >
          {ready ? (
            <>
              Перейти к брифу <ArrowRight size={18} />
            </>
          ) : (
            <>
              <LoaderCircle className={styles.spin} size={18} /> Готовлю бриф…
            </>
          )}
        </button>
      </footer>
    </section>
  );
}

export function SiteDossierStrip({ snapshot }: { snapshot: SiteDossierSnapshot }) {
  const [open, setOpen] = useState(false);
  const chipsId = useId();
  const found = snapshot.slots.filter((slot) => slot.values.length);
  if (!found.length && !snapshot.pins.length) return null;
  const count = found.reduce((total, slot) => total + slot.values.length, 0);
  return (
    <section className={styles.strip} aria-label="Собрано с сайта" data-open={open || undefined}>
      <div className={styles.stripHead}>
        <span className={styles.stripBadge}>
          <Check size={13} /> Собрано с сайта
        </span>
        <span className={styles.stripMeta}>
          {snapshot.host && `${snapshot.host} · `}
          {formatCount(count, 'факт', 'факта', 'фактов')}
          {snapshot.pins.length > 0 && ` · ${snapshot.pins.length} ваших`}
        </span>
        <button
          type="button"
          className={styles.stripToggle}
          aria-controls={chipsId}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Свернуть' : 'Подробнее'} <ChevronDown size={14} />
        </button>
      </div>
      <ul className={styles.stripChips} id={chipsId}>
        {DOSSIER_SLOTS.map(({ id, title }) => {
          const slot = found.find((item) => item.id === id);
          return (
            slot && (
              <li key={id}>
                <b>{title}</b> <FactValues slot={slot} />
              </li>
            )
          );
        })}
        {snapshot.pins.map((pin) => (
          <li key={pin.text} data-pin="">
            <b>Вы выделили</b> «{pin.text}»
          </li>
        ))}
      </ul>
    </section>
  );
}
