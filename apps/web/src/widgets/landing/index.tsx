// @role заказчик, исполнитель

import { type ReactNode, useContext } from 'react';
import { useDemo, useHasCustomerSessionTokens } from '@/entities/session';
import { NavigationMode, useScreenPath } from '@/shared/routing/navigation';
import { Image, Link } from '@/shared/routing/next-compat';
import { ChevronDown } from '@/shared/ui/icons';
import { landing } from './model/content';

function Highlights({ items }: { items: readonly (readonly [string, string, string])[] }) {
  return (
    <div className="benefits">
      {items.map(([, title, description]) => (
        <article className="benefit" key={title}>
          <h3>{title}</h3>
          <p>{description}</p>
        </article>
      ))}
    </div>
  );
}

export function Landing({ role, children }: { role: keyof typeof landing; children: ReactNode }) {
  const path = useScreenPath();
  const mode = useContext(NavigationMode);
  const { state } = useDemo();
  const hasCustomerSession = useHasCustomerSessionTokens();
  const customerAuthenticated =
    role === 'client' &&
    Boolean(state.phone.client) &&
    (mode !== 'product' || Boolean(state.showcaseProjects) || hasCustomerSession);
  const content = landing[role];
  return (
    <>
      <header className="product-header">
        <a href="#start" className="product-brand" aria-label="ПоДелу, начало страницы">
          <Image src="/podelu.svg" width={146} height={48} unoptimized alt="ПоДелу" />
        </a>
        <nav className="page-nav" aria-label="Навигация по странице">
          <a href="#advantages">О платформе</a>
          <a href="#steps">Как это работает</a>
          <a href="#faq">Вопросы</a>
        </nav>
        <div className="header-controls">
          <nav className="role-switch" aria-label="Роль на платформе">
            <Link href={path('home-client')} aria-current={role === 'client' ? 'page' : undefined}>
              Я заказчик
            </Link>
            <Link
              href={path('home-provider')}
              aria-current={role === 'provider' ? 'page' : undefined}
            >
              Я исполнитель
            </Link>
          </nav>
          {role === 'client' && (
            <Link
              className="header-entry"
              href={path(customerAuthenticated ? 'client-dashboard' : 'client-login')}
            >
              {customerAuthenticated ? 'Кабинет' : 'Войти'}
            </Link>
          )}
        </div>
      </header>
      <div className="product-inner landing" id="start">
        <section className="hero">
          <div className="hero-art" aria-hidden="true">
            <i />
            <i />
          </div>
          <p className="eyebrow">{content.eyebrow}</p>
          <h1>
            {content.title} <span>{content.accent}</span>
          </h1>
          <p className="hero-copy">{content.copy}</p>
          <div className={'hero-cta ' + (role === 'client' ? 'native-hero-form' : 'hero-join')}>
            {children}
          </div>
        </section>
        <section className="section overview" id="advantages">
          <h2>{role === 'client' ? 'Что даёт «ПоДелу» бизнесу' : 'Что даёт «ПоДелу» командам'}</h2>
          <Highlights items={content.benefits} />
        </section>
        <section className="section" id="steps">
          <h2>Как это работает</h2>
          <Highlights items={content.steps} />
        </section>
        <section className="section" id="faq">
          <h2>Частые вопросы</h2>
          <div className="faq">
            {content.questions.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  <ChevronDown size={16} />
                  {question}
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
      <footer className="product-footer">
        <span>ИТ-платформа для бизнеса и команд</span>
        <a href="#start">Наверх</a>
      </footer>
    </>
  );
}
