// @role исполнитель

import { type Account, useDemo, visibleCase } from '@/entities/session';
import { useNavigate } from '@/shared/routing/navigation';
import { CaseGallery } from '@/shared/ui/case-gallery';
import { ChevronDown } from '@/shared/ui/icons';
import { EmptyState } from '@/shared/ui/illustration';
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
      <EmptyState
        subject="briefcase"
        title={publicMode ? 'Нет опубликованных кейсов' : 'Добавьте первую работу'}
      >
        {!publicMode && (
          <p>
            Начните с учебного или личного проекта. Для него не нужны коммерческий опыт и договор.
          </p>
        )}
      </EmptyState>
    );
  const lead = items.find((item) => visibleCase(item) && item.fields.result);
  return kinds.map((kind, i) => {
    const cases = items.filter((c) => (c.fields.type || kinds[0]) === kind);
    const ordered =
      lead && cases.includes(lead) ? [lead, ...cases.filter((item) => item !== lead)] : cases;
    return (
      cases.length > 0 && (
        <section key={kind} className={s.works}>
          <h2 className={s.heading}>
            {i ? 'Некоммерческие работы' : 'Коммерческие работы'} · {cases.length}
          </h2>
          {ordered.map((item) => (
            <Card key={item.id} title={item.fields.title || 'Без названия'}>
              <div className={ui.tags}>
                {item.status}
                {item.fields.nda === 'yes' && ' · NDA · скрыт от заказчика'}
              </div>
              <CaseGallery
                title={item.fields.title}
                photos={(item.photos ?? []).map((id) => ({ id }))}
              />
              {item === lead ? (
                <div className={s.lead}>
                  <div>
                    <small>
                      {[item.fields.industry, item.fields.period, item.fields.role]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                    {item.fields.task !== item.fields.title && <p>{item.fields.task}</p>}
                    <p>{item.fields.solution || item.fields.summary}</p>
                    {item.fields.stack && <small>{item.fields.stack}</small>}
                  </div>
                  <div>
                    <strong>Результат</strong>
                    <p>{item.fields.result}</p>
                  </div>
                </div>
              ) : (
                <details className={s.description}>
                  <summary>
                    <ChevronDown size={16} />О проекте
                  </summary>
                  <p>{item.fields.summary}</p>
                </details>
              )}
              {item !== lead &&
                item.fields.result &&
                item.fields.result !== item.fields.summary && (
                  <div className={s.outcome}>
                    <strong>Результат</strong>
                    {item.fields.result}
                  </div>
                )}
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
