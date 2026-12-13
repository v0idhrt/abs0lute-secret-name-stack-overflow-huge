// @role исполнитель

import { type ReactNode, useContext } from 'react';
import type { Order } from '@/entities/order';
import {
  type Account,
  type AgreementRemote,
  negotiating,
  type Project,
  type ResultsRemote,
  useDemo,
  type WorkRemote,
} from '@/entities/session';
import { NavigationMode, useNavigate } from '@/shared/routing/navigation';
import type { ContractorStep } from '@/shared/routing/routes';
import { Button } from '@/shared/ui/kit';
import { Agreement, Results, Work } from '@/widgets/agreement';
import { Action, Card, Frame } from './cabinet';
import ui from './cabinet.module.css';

export type ProjectRemote = {
  agreement: AgreementRemote;
  work: WorkRemote;
  results: ResultsRemote;
};

export function ProjectFlow({
  screen,
  order,
  project,
  team,
  remote,
  notice,
}: {
  screen: string;
  order: Order;
  project?: Project;
  team?: Account;
  remote?: ProjectRemote;
  notice?: ReactNode;
}) {
  const { state, update, account: demoAccount } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const account = team ?? demoAccount;
  const navigate = useNavigate();
  const go = (id: ContractorStep) => navigate(`provider-${id}`);
  const frame = (title: string, content: ReactNode) => (
    <Frame title={title} intro={order.title}>
      {notice}
      {content}
    </Frame>
  );
  const projectRoute =
    project?.kind === 'external'
      ? 'provider-external'
      : project && negotiating.includes(project.status)
        ? 'provider-offer'
        : 'provider-work';
  if (!account) return null;
  switch (screen) {
    case 'provider-deal':
      return frame(
        'Согласуйте формат сделки',
        project ? (
          <Card title="У заказа уже есть проект">
            <Action to={projectRoute}>Открыть проект</Action>
          </Card>
        ) : (
          <div className={ui.columns}>
            <Card title="Внешняя сделка">
              <p>
                Зафиксируйте условия. Договор, расчёт и приёмку стороны проводят самостоятельно.
              </p>
              <Action to="provider-external">Зафиксировать договорённость</Action>
            </Card>
            <Card title="Безопасная сделка">
              <p>
                {remote || !isDemoUi
                  ? 'Платформа фиксирует версии и этапы. Куратор поможет согласовать изменения. Оплата и резервирование проходят через безопасную сделку.'
                  : 'Платформа фиксирует версии и этапы. Куратор поможет согласовать изменения. Оплата и резервирование проходят в деморежиме.'}
              </p>
              <Action primary to="provider-offer">
                Подготовить оффер
              </Action>
            </Card>
          </div>
        ),
      );
    case 'provider-external':
    case 'provider-offer': {
      const external = screen === 'provider-external';
      const kind = external ? 'external' : 'safe';
      if (project && project.kind !== kind)
        return frame(
          external ? 'Выбрана безопасная сделка' : 'Выбрана внешняя сделка',
          <Action to={projectRoute}>Открыть проект</Action>,
        );
      return frame(
        external ? 'Внешняя сделка' : 'Оффер безопасной сделки',
        <>
          <Agreement
            team={account}
            order={account.orders?.[order.id] ?? order}
            kind={kind}
            side="contractor"
            remote={remote?.agreement}
          />
          <div className={ui.actions}>
            <Action to="provider-chat">К переписке</Action>
            {project && !external && !negotiating.includes(project.status) && (
              <Action primary to="provider-work">
                К этапам проекта
              </Action>
            )}
            {external && project?.status === 'Завершён' && (
              <Button
                onClick={() => {
                  if (remote) {
                    update((draft) => {
                      delete draft.editCase;
                    });
                    go('case');
                    return;
                  }
                  update((draft) => {
                    if (!draft.active) return;
                    const target = draft.accounts[draft.active];
                    const id = 'external-' + order.id;
                    if (!target.cases.some((item) => item.id === id))
                      target.cases.push({
                        id,
                        status: 'Черновик',
                        fields: {
                          title: order.title,
                          type: 'Коммерческий',
                          industry: order.industry,
                          price: project.terms.amount,
                          task: order.problem,
                          solution: project.terms.scope,
                        },
                      });
                    draft.editCase = id;
                  });
                  go('case');
                }}
              >
                Добавить коммерческий кейс
              </Button>
            )}
          </div>
        </>,
      );
    }
    case 'provider-work': {
      if (!project || project.kind !== 'safe' || negotiating.includes(project.status))
        return frame(
          'Безопасная сделка',
          <Action to={project?.kind === 'external' ? projectRoute : 'provider-offer'}>
            К условиям сделки
          </Action>,
        );
      return frame(
        'Безопасная сделка',
        <>
          <Work team={account} id={order.id} role="contractor" remote={remote?.work} />
          <div className={ui.actions}>
            {project.status === 'Принят' && (
              <Action primary to="provider-results">
                К оценке результата
              </Action>
            )}
            <Action to="provider-offer">Условия и история версий</Action>
            <Action to="provider-chat">К переписке</Action>
          </div>
        </>,
      );
    }
    default: {
      if (project?.kind !== 'safe' || project.status !== 'Принят')
        return frame(
          'Оценка эффективности',
          <Card title="Замеры доступны после приёмки">
            <Action to={projectRoute}>К проекту</Action>
          </Card>,
        );
      return frame(
        'Оценка эффективности',
        <>
          <Results team={account} id={order.id} role="contractor" remote={remote?.results} />
          <div className={ui.actions}>
            <Action to="provider-public">Посмотреть репутацию</Action>
            <Action to="provider-work">К проекту</Action>
          </div>
        </>,
      );
    }
  }
}
