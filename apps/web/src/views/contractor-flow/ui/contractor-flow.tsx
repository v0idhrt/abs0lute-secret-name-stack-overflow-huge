// @role исполнитель

import { Suspense } from 'react';
import { providerMarketOrders } from '@/entities/order';
import { publication, useDemo } from '@/entities/session';
import { PhoneAuth } from '@/features/phone-auth';
import { useSearchParams } from '@/shared/routing/next-compat';
import { Action, Frame } from './cabinet';
import styles from './cabinet.module.css';
import { Curator } from './curator';
import { ContractorHome } from './home';
import { ManagerReview } from './manager-review';
import { OrderFlow } from './order-flow';
import { Portfolio } from './portfolio';

const profileScreens = [
  'provider-profile',
  'provider-settings',
  'provider-verification',
  'provider-portfolio',
  'provider-public',
  'provider-case',
];

export function ContractorFlow({ screen }: { screen: string }) {
  if (screen === 'home-provider') return <ContractorHome />;
  if (['provider-login', 'provider-code', 'provider-register'].includes(screen)) {
    return (
      <Suspense>
        <ContractorAuth screen={screen} />
      </Suspense>
    );
  }
  return (
    <div className={styles.cabinet} data-pd-theme="light" data-screen={screen}>
      <CabinetScreen screen={screen} />
    </div>
  );
}

function ContractorAuth({ screen }: { screen: string }) {
  const params = useSearchParams();
  const { state } = useDemo();
  const orderId = params.get('respond');
  const published = publication(state);
  const order =
    published?.id === orderId
      ? published
      : providerMarketOrders.find((item) => item.id === orderId);
  const stage =
    screen === 'provider-login' ? 'phone' : screen === 'provider-code' ? 'code' : 'register';
  return <PhoneAuth role="provider" stage={stage} responseOrder={order} />;
}

function CabinetScreen({ screen }: { screen: string }) {
  const { account } = useDemo();
  if (screen === 'provider-curator') return <Curator />;
  if (screen === 'provider-review') return <ManagerReview />;
  if (profileScreens.includes(screen)) {
    if (!account)
      return (
        <Frame title="Профиль исполнителя">
          <Action primary to="provider-login">
            Войти по телефону
          </Action>
        </Frame>
      );
    return <Portfolio key={account.identity + screen} screen={screen} account={account} />;
  }
  return <OrderFlow screen={screen} />;
}
