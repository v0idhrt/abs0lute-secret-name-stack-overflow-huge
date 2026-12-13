// @role заказчик

import { useContext } from 'react';
import { useDemo } from '@/entities/session';
import { PhoneAuth } from '@/features/phone-auth';
import { NavigationMode } from '@/shared/routing/navigation';
import { CustomerAccount } from './account';
import { Analysis, Brief, CompanyContext } from './diagnosis';
import { CustomerProject } from './project';
import { Review, Specification } from './review';
import { Workspace } from './workspace';

export function CustomerFlow({ screen }: { screen: string }) {
  const { state } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const c = state.customer;
  const value = (key: string) => (typeof c[key] === 'string' ? c[key] : '');
  if (screen === 'client-login') return <PhoneAuth role="client" stage="phone" />;
  if (screen === 'client-code') return <PhoneAuth role="client" stage="code" />;
  if (screen === 'client-name') return <PhoneAuth role="client" stage="register" />;
  const frame = (title: string, children: React.ReactNode, intro?: string) => (
    <Workspace screen={screen} title={title} intro={intro}>
      {children}
    </Workspace>
  );
  switch (screen) {
    case 'client-profile':
      return frame('Профиль заказчика', <CustomerAccount key={state.phone.client} />);
    case 'client-settings':
      return frame('Настройки', <CustomerAccount settings key={state.phone.client} />);
    case 'client-projects':
      return frame('Мои проекты', null);
    case 'client-chat':
      return frame('Сообщения', null);
    case 'client-favorites':
      return frame('Избранное', null);
    case 'client-notifications':
      return frame('Уведомления', null);
    case 'client-company':
      return frame(
        'Расскажите о бизнесе',
        <CompanyContext key={value('draftId')} />,
        'Оба поля можно пропустить.',
      );
    case 'client-done':
      return frame('Заявка отправлена', <Analysis />);
    case 'client-brief':
      return frame('Вопросы о бизнесе', <Brief key={value('draftId')} />);
    case 'client-review':
      return frame(
        'Профиль бизнеса и решения',
        <Review key={value('draftId')} />,
        isDemoUi
          ? 'Сверьте данные перед формированием ТЗ. Рекомендации и оценка рассчитаны по демоправилам.'
          : 'Сверьте данные перед формированием ТЗ. Рекомендации и оценка сформированы по результатам диагностики.',
      );
    case 'client-spec':
      return frame(
        'Техническое задание',
        <Specification />,
        'Чтобы изменить требования, вернитесь к диагностике. Примечания хранятся отдельно.',
      );
    default: {
      const title =
        screen === 'client-match'
          ? 'Рекомендованные подрядчики'
          : screen === 'client-exchange'
            ? 'Биржа подрядчиков'
            : 'Кабинет заказчика';
      return frame(title, <CustomerProject key={screen} screen={screen} />);
    }
  }
}
