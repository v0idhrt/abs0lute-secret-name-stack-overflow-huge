// @role исполнитель

import { type Account, useDemo, visibleCase } from '@/entities/session';
import { useNavigate } from '@/shared/routing/navigation';
import { Button } from '@/shared/ui/kit';
import { kinds } from '../model/cases';
import { Card } from './cabinet';
import ui from './cabinet.module.css';
import { CaseHistory } from './case-details';
import s from './cases.module.css';

export function CaseList({ account, publicMode }: { account: Account; publicMode: boolean }) {
  const { update } = useDemo();
  const go = useNavigate();
  const items = account.cases.filter((c) => !publicMode || visibleCase(c));
  if (!items.length)
    return (
      <Card title={publicMode ? 'Нет опубликованных кейсов' : 'Добавьте первую работу'}>
        {!publicMode && (
          <p>
            Начните с учебного или личного проекта. Для него не нужны коммерческий опыт и договор.
          </p>
        )}
      </Card>
    );
  return kinds.map((kind, i) => {
    const cases = items.filter((c) => (c.fields.type || kinds[0]) === kind);
    return (
      cases.length > 0 && (
        <section key={kind} className={ui.stack}>
          <h2 className={s.heading}>
            {i ? 'Некоммерческие работы' : 'Коммерческие работы'} · {cases.length}
          </h2>
          {cases.map((item) => (
            <Card key={item.id} title={item.fields.title || 'Без названия'}>
              <div className={ui.tags}>
                {item.status}
                {item.fields.nda === 'yes' && ' · NDA · скрыт от заказчика'}
              </div>
              <p>{item.fields.summary}</p>
              {!publicMode && (
                <>
                  {item.history?.at(-1)?.note && (
                    <div className={ui.orderNote}>{item.history.at(-1)?.note}</div>
                  )}
                  <CaseHistory item={item} />
                  {item.status !== 'На проверке' && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        update((draft) => {
                          draft.editCase = item.id;
                        });
                        go('provider-case');
                      }}
                    >
                      Редактировать кейс
                    </Button>
                  )}
                </>
              )}
            </Card>
          ))}
        </section>
      )
    );
  });
}
