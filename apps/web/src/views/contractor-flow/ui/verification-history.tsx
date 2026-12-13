// @role исполнитель, менеджер
import type { Account } from '@/entities/session';
import { statuses } from '../model/verification';
import { Card } from './cabinet';
import s from './verification.module.css';

export function History({ account }: { account: Account }) {
  if (!account.verificationHistory?.length) return null;
  return (
    <Card title="История проверки">
      <ol className={s.history}>
        {account.verificationHistory
          .slice()
          .reverse()
          .map((event, i) => (
            <li key={event.at + event.status}>
              <strong>{statuses[event.status]}</strong>
              <small>
                {event.actor === 'manager' ? 'Менеджер' : 'Исполнитель'} ·{' '}
                <time dateTime={event.at}>{new Date(event.at).toLocaleString('ru-RU')}</time>
              </small>
              {event.note && <p>{event.note}</p>}
            </li>
          ))}
      </ol>
    </Card>
  );
}
