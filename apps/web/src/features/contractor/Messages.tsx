import { DEAL_FORMAT_LABELS, type OrderChatThread } from '@app/shared';
import { Area, button, Field, Form, grid, panel, QueryState, Select } from './controls';
import { useCreateDeal, useDeals } from './use-contractor-deals';
import { useSendMessage, useThreads } from './use-contractor-orders';

const contexts = {
  marketplace_bid: 'Отклик',
  collaboration_proposal: 'Приглашение',
  deal: 'Проект',
};
export function Messages({ token }: { token: string }) {
  const threads = useThreads(token);
  const deals = useDeals(token);
  return (
    <>
      <QueryState query={threads} />
      <QueryState query={deals} />
      <button
        type="button"
        className={button}
        onClick={() => {
          void threads.refetch();
          void deals.refetch();
        }}
      >
        Обновить переписки
      </button>
      {threads.data?.threads.length === 0 && (
        <p>Переписки появятся после отклика или приглашения.</p>
      )}
      {threads.data?.threads.map((thread) => (
        <Conversation
          key={thread.id}
          token={token}
          thread={thread}
          canCreate={
            deals.data &&
            !thread.dealId &&
            !deals.data.deals.some(
              (d) =>
                d.threadId === thread.id &&
                d.externalStatus !== 'cancelled' &&
                d.safeDealStatus !== 'cancelled',
            )
          }
        />
      ))}
    </>
  );
}
function Conversation({
  token,
  thread,
  canCreate,
}: {
  token: string;
  thread: OrderChatThread;
  canCreate: boolean | undefined;
}) {
  const message = useSendMessage(token, thread.id);
  const create = useCreateDeal(token, thread);
  return (
    <article className={panel}>
      <h2>{thread.projectTitle}</h2>
      <p>
        {contexts[thread.contextKind]} · {thread.customerDisplayLabel}
      </p>
      <ol className="space-y-2">
        {thread.messages.map((m) => (
          <li key={m.id} className="rounded bg-slate-950 p-3">
            <strong>{m.senderName}</strong> ·{' '}
            <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString('ru-RU')}</time>
            <p className="whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ol>
      <Form label="Новое сообщение" action={message} reset success="Сообщение отправлено">
        <Area name="body" label="Сообщение" required maxLength={4000} />
        <button className={button} type="submit">
          Отправить сообщение
        </button>
      </Form>
      {canCreate === undefined ? null : canCreate && !create.isSuccess ? (
        <details>
          <summary>Оформить сотрудничество</summary>
          <Form label="Оформить сотрудничество" action={create}>
            <Select name="format" label="Формат сделки" options={DEAL_FORMAT_LABELS} />
            <div className={grid}>
              <Field
                name="agreedCostRub"
                label="Согласованная стоимость, ₽"
                type="number"
                required
                min={0}
              />
              <Field name="agreedTimelineDays" label="Срок в днях" type="number" required min={1} />
            </div>
            <Area
              name="expectedResultSummary"
              label="Ожидаемый результат"
              required
              minLength={4}
              maxLength={2000}
            />
            <button type="submit" className={button}>
              Создать сделку
            </button>
          </Form>
        </details>
      ) : (
        <p>Условия сделки доступны в разделе «Мои проекты».</p>
      )}
    </article>
  );
}
