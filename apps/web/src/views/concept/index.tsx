// @role заказчик

import { useContext, useRef, useState } from 'react';
import {
  caseExamples,
  publicProfile,
  useDemo,
  useHasCustomerSessionTokens,
} from '@/entities/session';
import { useRequest } from '@/features/request';
import { NavigationMode, useScreenPath } from '@/shared/routing/navigation';
import { Image, Link } from '@/shared/routing/next-compat';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  CircleHelp,
  Lightbulb,
  Plus,
  TrendingUp,
  X,
} from '@/shared/ui/icons';
import { PendingLabel } from '@/shared/ui/kit/base';
import { ProcessSteps } from '@/shared/ui/process-steps';
import s from './concept.module.css';

const choices = [
  { title: 'Ищу решение', icon: CircleHelp },
  { title: 'Знаю, что нужно', icon: Lightbulb },
  { title: 'Ищу точки роста', icon: TrendingUp },
];
const prompts = [
  {
    label: 'Заявки клиентов',
    text: 'Заявки приходят из разных каналов и теряются. Как сократить время ответа клиенту?',
    segment: 0,
  },
  {
    label: 'Отчёты о продажах',
    text: 'Нужен дашборд выручки по магазинам, чтобы не собирать отчёты вручную из 1С и касс.',
    segment: 1,
  },
  {
    label: 'Работа с поставщиками',
    text: 'Хочу найти, как тратить меньше времени на вопросы поставщиков о статусе заказов.',
    segment: 2,
  },
];

function RelatedCases({ problem }: { problem: string }) {
  const { state } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const published = Object.values(state.accounts).flatMap(
    (account) => publicProfile(account)?.results || [],
  );
  const tokens = problem
    .toLowerCase()
    .split(/[^а-яёa-z0-9]+/)
    .filter((w) => w.length >= 4);
  const ranked = [
    ...published.map((item) => ({
      ...item,
      cover: undefined,
      score: 1 + tokens.filter((w) => item.title.toLowerCase().includes(w.slice(0, 5))).length * 3,
      source: 'Проверенный кейс',
    })),
    ...Object.entries(caseExamples).map(([id, item]) => ({
      ...item,
      cover: `/cases/${id}.webp?v=pd3`,
      score: item.keywords.filter((re) => re.test(problem)).length * 2,
      source: isDemoUi ? 'Демокейс' : 'Пример кейса',
    })),
  ]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const hasMatch = ranked.some((item) => item.score >= 2);
  return (
    <section className={s.showcase} id="cases">
      <h2>{hasMatch ? 'Похожие проекты и их результаты' : 'Примеры проектов'}</h2>
      <div className={s.cases}>
        {ranked.map((item) => (
          <article key={item.source + item.title}>
            {item.cover ? (
              <Image
                className={s.caseCover}
                src={item.cover}
                width={1200}
                height={750}
                unoptimized
                alt={`Интерфейс · ${item.title}`}
              />
            ) : (
              <div className={s.measurement}>
                <span>{item.title}</span>
                <b>{item.outcome.replace('Итоговый замер — ', '')}</b>
                <span>{item.summary}</span>
              </div>
            )}
            <small>
              {item.source}
              {item.score >= 2 && ' · По вашему запросу'}
            </small>
            <h3>{item.title}</h3>
            {item.cover ? (
              <>
                <p>{item.summary}</p>
                <strong>{item.outcome}</strong>
              </>
            ) : (
              <p>Результат внедрения после приёмки проекта.</p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function RequestForm() {
  const {
    register,
    submit,
    errors,
    selected,
    placeholder,
    disabled,
    submitting,
    attachmentField,
    segments,
    problem,
    insertExample,
  } = useRequest();
  return (
    <>
      <form
        id="request"
        className={s.request}
        method="post"
        aria-busy={submitting}
        onSubmit={submit}
      >
        <h2>С чего начнём?</h2>
        <fieldset
          aria-label="Выберите вашу ситуацию"
          disabled={submitting}
          aria-invalid={!!errors.segment}
          aria-describedby={errors.segment ? 'segment-error' : undefined}
        >
          {choices.map(({ title, icon: Icon }, i) => (
            <label key={title}>
              <input
                type="radio"
                {...register('segment')}
                value={segments[i]}
                checked={selected === i}
              />
              <Icon />
              {title}
            </label>
          ))}
        </fieldset>
        {errors.segment && (
          <p id="segment-error" className={s.error} role="alert">
            {errors.segment.message}
          </p>
        )}
        <div className={s.editor}>
          <textarea
            {...register('problem')}
            aria-label="Опишите задачу"
            placeholder={placeholder}
            readOnly={submitting}
            rows={2}
            maxLength={3000}
            aria-invalid={Boolean(errors.problem)}
            aria-describedby={errors.problem ? 'form-note' : undefined}
          />
          {errors.problem && (
            <p id="form-note" className={s.error} role="alert">
              {errors.problem.message}
            </p>
          )}
          <div className={s.actions}>
            {attachmentField}
            <button type="submit" disabled={disabled} aria-busy={submitting}>
              {submitting ? (
                <PendingLabel>Отправляем…</PendingLabel>
              ) : (
                <>
                  Отправить <ArrowUp />
                </>
              )}
            </button>
          </div>
        </div>
        <div className={s.prompts}>
          <span>Примеры запросов</span>
          {prompts.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={
                submitting ||
                problem.includes(item.text) ||
                problem.length + item.text.length + 1 > 3000
              }
              onClick={() => insertExample(item.text, item.segment)}
            >
              {item.label}
              <Plus size={15} />
            </button>
          ))}
        </div>
      </form>
      <RelatedCases problem={problem} />
    </>
  );
}

const steps = [
  ['Уточняем задачу', 'Вы описываете ситуацию и отвечаете на несколько вопросов о бизнесе.'],
  [
    'Готовим ТЗ',
    'Вы уточняете решение в чате, проверяете ТЗ и указываете желаемый бюджет и сроки.',
  ],
  [
    'Подбираем команду',
    'Вы сравниваете опыт подрядчиков и приглашаете одного или нескольких обсудить проект.',
  ],
] as const;

const questions = [
  [
    'Можно начать без готового ТЗ?',
    'Да. Опишите, что мешает работе или какой результат хотите получить. Техническое задание подготовим по вашим ответам.',
  ],
  [
    'Как выбирают исполнителей?',
    'ПоДелу сопоставляет задачу со специализацией команд. У каждой рекомендации есть пояснение. Вы сами выбираете, кому отправить предложение.',
  ],
  [
    'Когда нужно указать бюджет?',
    'Указать желаемый диапазон можно при проверке ТЗ. Итоговую цену и сроки вы согласуете с исполнителем.',
  ],
];

export function Concept() {
  const path = useScreenPath();
  const mode = useContext(NavigationMode);
  const { state } = useDemo();
  const hasCustomerSession = useHasCustomerSessionTokens();
  const customerAuthenticated =
    Boolean(state.phone.client) &&
    (mode !== 'product' || Boolean(state.showcaseProjects) || hasCustomerSession);
  const example = useRef<HTMLDialogElement>(null);
  const [menu, setMenu] = useState(false);
  return (
    <main className={s.page} id="top">
      <div className={s.wrap}>
        <header className={s.header}>
          <a href="#top" className={s.brand}>
            <Image src="/podelu.svg" alt="ПоДелу" width={190} height={62} unoptimized />
          </a>
          <nav>
            <a href="#how">Как это работает</a>
            {/* biome-ignore lint/a11y/useValidAnchor: the link opens the inline example dialog instead of navigating */}
            <a
              href="#example"
              onClick={(event) => {
                event.preventDefault();
                example.current?.showModal();
              }}
            >
              Пример ТЗ
            </a>
            <a href="#cases">Кейсы</a>
            <a href="#faq">Вопросы</a>
          </nav>
          <div className={s.roles}>
            <button
              type="button"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setMenu(false);
              }}
            >
              Заказчику <Plus />
            </button>
            {menu && (
              <div>
                <button type="button" onClick={() => setMenu(false)}>
                  Заказчику <Check />
                </button>
                <Link href={path('home-provider')}>
                  Исполнителю <ArrowUpRight />
                </Link>
              </div>
            )}
          </div>
          <Link
            className={s.login}
            href={path(customerAuthenticated ? 'client-dashboard' : 'client-login')}
          >
            {customerAuthenticated ? 'Кабинет' : 'Войти'} <ArrowUpRight />
          </Link>
        </header>
        <div className={s.grid}>
          <section className={s.hero}>
            <div className={s.heroArt}>
              <Image src="/coil.webp" width={1250} height={1250} alt="" unoptimized preload />
            </div>
            <h1>
              От задачи
              <br />
              бизнеса
              <br />к ИТ-решению
            </h1>
            <p>
              Поможем разобраться в задаче,
              <br />
              подготовить ТЗ и найти команду
              <br />
              для реализации проекта.
            </p>
            <div className={s.cut}>
              <a href="#request">
                Описать задачу <ArrowDownRight />
              </a>
            </div>
          </section>
          <button type="button" className={s.sample} onClick={() => example.current?.showModal()}>
            <Image src="/layers.webp" alt="" width={800} height={800} unoptimized />
            <span>
              Пример
              <br />
              технического
              <br />
              задания
            </span>
            <i>
              <ArrowUpRight />
            </i>
          </button>
          <a className={s.how} href="#how">
            <span>
              Как работает
              <br />
              ПоДелу
            </span>
            <i>
              <ArrowDownRight />
            </i>
          </a>
        </div>
        <RequestForm />
        <section id="how" className={s.details}>
          <h2>Как работает ПоДелу</h2>
          <ProcessSteps steps={steps} />
        </section>
        <section id="faq" className={s.faq}>
          <h2>Частые вопросы</h2>
          {questions.map(([title, text]) => (
            <details key={title}>
              <summary>
                {title}
                <Plus />
              </summary>
              <p>{text}</p>
            </details>
          ))}
        </section>
        <footer>
          <a href="#top">
            Наверх <ArrowUp size={18} />
          </a>
          <Link href={path('home-provider')}>
            Стать исполнителем <ArrowUpRight size={18} />
          </Link>
        </footer>
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes the native dialog; the handler only reacts to backdrop clicks */}
        <dialog
          ref={example}
          id="example"
          aria-labelledby="example-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) example.current?.close();
          }}
        >
          <article>
            <button type="button" aria-label="Закрыть" onClick={() => example.current?.close()}>
              <X />
            </button>
            <small>Пример ТЗ · Интеграция CRM</small>
            <h2 id="example-title">Единая очередь заявок</h2>
            <h3>Цель</h3>
            <p>Собирать обращения из почты и мессенджера в CRM и сократить время первого ответа.</p>
            <h3>Объём работ</h3>
            <p>
              Подключить два канала, настроить поиск дублей, назначение менеджеров и отчёт по
              времени ответа.
            </p>
            <h3>Критерии приёмки</h3>
            <p>
              Все 20 тестовых обращений попадают в очередь. Каждое закреплено за менеджером.
              Повторное сообщение дополняет существующую карточку.
            </p>
            {/* biome-ignore lint/a11y/useValidAnchor: closes the dialog and jumps to the request form */}
            <a href="#request" onClick={() => example.current?.close()}>
              Описать свою задачу <ArrowRight />
            </a>
          </article>
        </dialog>
      </div>
    </main>
  );
}
