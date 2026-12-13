// @role исполнитель

import { useContext, useState } from 'react';
import { providerMarketOrders } from '@/entities/order';
import { useGetOrdersQuery } from '@/entities/order/client';
import { useDemo, useHasContractorSessionTokens } from '@/entities/session';
import { NavigationMode, useNavigate, useScreenPath } from '@/shared/routing/navigation';
import { Image, Link } from '@/shared/routing/next-compat';
import {
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  FileText,
  Plus,
  ScanSearch,
  Users,
} from '@/shared/ui/icons';
import s from './home.module.css';

const steps = [
  [
    Users,
    'Заполните профиль',
    'Укажите специализацию, технологии и минимальный бюджет. Добавьте примеры работ.',
  ],
  [
    FileText,
    'Пройдите проверку',
    'Заполните юридическую анкету в настройках. После проверки можно откликаться на заказы.',
  ],
  [
    ScanSearch,
    'Выберите проект',
    'Изучите задачу, уточните детали в переписке и согласуйте с заказчиком условия работы.',
  ],
] as const;

const questions = [
  [
    'Можно посмотреть заказы без регистрации?',
    'Да. На бирже открыты описания задач, бюджеты и сроки. Для отклика понадобится подтверждённый профиль.',
  ],
  [
    'Можно работать самостоятельно?',
    'Да. В профиле выберите индивидуальный формат, а в настройках отдельно укажите юридический статус.',
  ],
  [
    'Как получить приглашение?',
    'Заполните профиль и добавьте кейсы. Заказчики смогут найти вашу команду по услугам и технологиям и предложить проект.',
  ],
];

function OpenOrders() {
  const { update } = useDemo();
  const navigate = useNavigate();
  const path = useScreenPath();
  const { data } = useGetOrdersQuery();
  const orders = (data ?? providerMarketOrders).slice(0, 3);
  return (
    <section className={s.orders} id="orders">
      <div>
        <h2>Открытые заказы</h2>
        <Link href={path('provider-market')}>
          Все заказы <ArrowUpRight />
        </Link>
      </div>
      <ul>
        {orders.map((order) => (
          <li key={order.id}>
            <button
              type="button"
              onClick={() => {
                update((draft) => {
                  draft.orderId = order.id;
                });
                navigate('provider-order');
              }}
            >
              <span>
                {order.solution} · {order.technology}
              </span>
              <strong>{order.title}</strong>
              <span>
                {order.budget?.toLocaleString('ru-RU') ?? 'по договорённости'} ₽ ·{' '}
                {order.weeks ?? '—'} нед. <ArrowUpRight />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ContractorHome() {
  const path = useScreenPath();
  const mode = useContext(NavigationMode);
  const { account, state } = useDemo();
  const hasContractorSession = useHasContractorSessionTokens();
  const activeAccount =
    account && (mode !== 'product' || Boolean(state.showcaseProjects) || hasContractorSession)
      ? account
      : undefined;
  const other = path('home-client');
  const entry = path(
    !activeAccount
      ? 'provider-login'
      : activeAccount.company
        ? 'provider-market'
        : 'provider-profile',
  );
  const [menu, setMenu] = useState(false);
  return (
    <div className={s.page} id="top">
      <div className={s.wrap}>
        <header className={s.header}>
          <a href="#top" className={s.brand}>
            <Image src="/podelu.svg" alt="ПоДелу" width={190} height={62} unoptimized />
          </a>
          <nav>
            <a href="#how">Как это работает</a>
            <a href="#orders">Заказы</a>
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
              Исполнителю <Plus />
            </button>
            {menu && (
              <div>
                <button type="button" onClick={() => setMenu(false)}>
                  Исполнителю <Check />
                </button>
                <Link href={other}>
                  Заказчику <ArrowUpRight />
                </Link>
              </div>
            )}
          </div>
          <Link className={s.login} href={entry}>
            {activeAccount ? 'Кабинет' : 'Войти'} <ArrowUpRight />
          </Link>
        </header>
        <div className={s.grid}>
          <section className={s.hero}>
            <div className={s.heroArt}>
              <Image src="/coil.webp" width={1250} height={1250} alt="" unoptimized preload />
            </div>
            <h1>
              ИТ-проекты
              <br />
              для вашей
              <br />
              команды
            </h1>
            <p>
              Выбирайте заказы по стеку,
              <br />
              бюджету и срокам. Обсуждайте
              <br />
              задачи напрямую с бизнесом.
            </p>
            <div className={s.cut}>
              <Link
                href={activeAccount ? entry : path('provider-market')}
                aria-label={
                  activeAccount && !activeAccount.company
                    ? 'Продолжить заполнение профиля'
                    : undefined
                }
              >
                {!activeAccount
                  ? 'Получать заказы'
                  : activeAccount.company
                    ? 'Перейти к заказам'
                    : 'Продолжить профиль'}{' '}
                <ArrowUpRight />
              </Link>
            </div>
          </section>
          <Link className={s.sample} href={path('provider-market')}>
            <Image src="/layers.webp" alt="" width={800} height={800} unoptimized />
            <span>
              Биржа
              <br />
              заказов
            </span>
            <i>
              <ArrowUpRight />
            </i>
          </Link>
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
        <OpenOrders />
        <section id="how" className={s.details}>
          <h2>Как работает ПоДелу</h2>
          <ol className={s.route}>
            {steps.map(([Icon, title, text], index) => (
              <li key={title}>
                {index < steps.length - 1 && (
                  <svg
                    className={s.road}
                    viewBox="0 0 400 92"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path d="M0 20 H110 C200 20 200 72 290 72 H400" />
                    <path d="M0 20 H110 C200 20 200 72 290 72 H400" />
                  </svg>
                )}
                <span className={s.marker}>
                  <Icon aria-hidden="true" />
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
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
          <Link href={other}>
            Стать заказчиком <ArrowUpRight size={18} />
          </Link>
        </footer>
      </div>
    </div>
  );
}
