// @role исполнитель

import { useContext, useState } from 'react';
import {
  type Account,
  contractorApi,
  contractorErrorMessage,
  contractorLegalStatus,
  useContractorConnection,
  useDemo,
} from '@/entities/session';
import { NavigationMode } from '@/shared/routing/navigation';
import { Badge, Button } from '@/shared/ui/kit';
import { SelectField } from '@/shared/ui/select-field';
import {
  example,
  fieldsFor,
  type Legal,
  record,
  statuses,
  types,
  validate,
} from '../model/verification';
import { Action, Card, Frame } from './cabinet';
import ui from './cabinet.module.css';
import s from './verification.module.css';
import { History } from './verification-history';

export function Verification({ account, order }: { account: Account; order?: string }) {
  const { state, update, refreshContractor } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const backend = useContractorConnection();
  const [data, setData] = useState<Legal>(account.legalDraft ?? account.legal);
  const [editing, setEditing] = useState(!!account.legalDraft);
  const [error, setError] = useState<ReturnType<typeof validate>>();
  const [saved, setSaved] = useState(false);
  const [personalNotice, setPersonalNotice] = useState(false);
  const status = account.verification;
  const approved = status === 'approved';
  const personal = data.type === types[3];
  const locked = status === 'pending' || status === 'suspended';
  const receipt = locked || (!editing && (approved || status === 'unresolved'));
  const latest = account.verificationHistory?.at(-1);
  function change(next: Legal) {
    setData(next);
    setSaved(false);
    setPersonalNotice(false);
    setError(undefined);
  }
  function composeManagerNote(values: Legal) {
    const lines: string[] = [];
    if (values.comment) lines.push(values.comment);
    if (values.turnover) {
      lines.push(
        `Сумма коммерческих кейсов за 2025 год: ${Number(values.turnover).toLocaleString('ru-RU')} ₽`,
      );
    }
    if (values.other) {
      lines.push(
        `Работы через другое юрлицо: ИНН ${values.otherInn || 'не указан'}${values.relation ? ` — ${values.relation}` : ''}`,
      );
    }
    return lines.length ? lines.join('\n') : null;
  }
  function persist(draftOnly: boolean) {
    if (!data.type || locked) return;
    const values = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.trim()]));
    const problem = validate(values);
    if (!draftOnly && problem) {
      setError(problem);
      document.getElementById('legal-' + problem.key)?.focus();
      return;
    }
    if (!draftOnly && backend) {
      void (async () => {
        try {
          await contractorApi.updateLegalProfile({
            legalStatus: contractorLegalStatus(values.type),
            inn: values.inn || null,
            legalName: values.legalName || null,
            ogrnOrOgrnip: values.registrationId || null,
            representativeFullName: values.representative || null,
            representativePosition: values.role || null,
            authorityConfirmed: !!values.authority,
            selfEmployedStatusConfirmed: !!values.selfStatus,
          });
          if (!personal) {
            await contractorApi.submitVerification({
              additionalInfoForManager: composeManagerNote(values),
            });
          }
          await refreshContractor();
          setError(undefined);
          setSaved(false);
          setPersonalNotice(personal);
          setEditing(false);
        } catch (issue) {
          setError({ key: '', message: contractorErrorMessage(issue) });
        }
      })();
      return;
    }
    update((draft) => {
      const target = draft.active && draft.accounts[draft.active];
      if (!target || target.identity !== account.identity || target.verification !== status) return;
      if (draftOnly) {
        target.legalDraft = values;
        if (status === 'none') target.verification = 'draft';
        return;
      }
      target.legal = values;
      delete target.legalDraft;
      record(target, 'contractor', personal ? 'unresolved' : 'pending', values.comment || '');
    });
    setError(undefined);
    setSaved(draftOnly);
    setEditing(draftOnly);
  }
  const examples: Record<string, string> = {
    inn: data.type === types[0] ? '10 цифр' : '12 цифр',
    otherInn: '10 цифр',
    registrationId: data.type === types[0] ? '13 цифр' : '15 цифр',
    legalName: data.type === types[0] ? 'ООО «Маяк»' : 'Иванов Александр Сергеевич',
    representative: 'Иванов Александр Сергеевич',
    role: 'Генеральный директор',
    authority: 'Устав или реквизиты доверенности',
    turnover: '1500000',
    relation: 'Например, работали по договору субподряда',
    comment: 'Что учесть при проверке документов?',
  };
  function input(key: string, label: string) {
    const check = key === 'selfStatus' || key === 'other';
    const numeric = ['inn', 'registrationId', 'otherInn'].includes(key);
    const props = {
      id: 'legal-' + key,
      name: key,
      'aria-invalid': error?.key === key,
      'aria-describedby': error?.key === key ? 'legal-error' : undefined,
    };
    if (check)
      return (
        <label className={s.check} key={key}>
          <input
            {...props}
            type="checkbox"
            checked={!!data[key]}
            onChange={(e) => {
              const next = { ...data, [key]: e.target.checked ? 'yes' : '' };
              if (!next.other) {
                delete next.otherInn;
                delete next.relation;
              }
              change(next);
            }}
          />
          {label}
        </label>
      );
    return (
      // biome-ignore lint/a11y/noLabelWithoutControl: the label wraps a control rendered below
      <label className="field" key={key}>
        <span>{label}</span>
        {key === 'comment' || key === 'relation' ? (
          <textarea
            {...props}
            placeholder={examples[key]}
            rows={3}
            value={data[key] ?? ''}
            onChange={(e) => change({ ...data, [key]: e.target.value })}
          />
        ) : (
          <input
            {...props}
            inputMode={numeric ? 'numeric' : 'text'}
            value={data[key] ?? ''}
            placeholder={examples[key]}
            onChange={(e) => change({ ...data, [key]: e.target.value })}
          />
        )}
      </label>
    );
  }
  return (
    <Frame title="Юридические данные">
      <section className={ui.receipt}>
        <div role="status">
          <Badge tone={approved ? 'success' : status === 'pending' ? 'info' : 'warning'}>
            {statuses[status]}
          </Badge>
          <h2>
            {status === 'pending'
              ? 'Анкета отправлена на проверку'
              : status === 'suspended'
                ? 'Отклики временно недоступны'
                : receipt
                  ? approved
                    ? 'Проверка пройдена'
                    : 'Данные сохранены'
                  : 'Подтвердите данные для откликов'}
          </h2>
          {latest?.actor === 'manager' && latest.note && (
            <p>
              <strong>Менеджер</strong> · {latest.note}
            </p>
          )}
          <p>
            {locked
              ? 'Следите за решением в истории проверки.'
              : status === 'unresolved' || personal || personalNotice
                ? 'Для допуска к коммерческим заказам требуется статус самозанятого, ИП или ООО. Анкета сохранена; вы можете выбрать подходящий статус и отправить заявку на проверку.'
                : approved && !editing
                  ? 'Можно откликаться на заказы и обсуждать проекты.'
                  : isDemoUi
                    ? 'Реквизиты видны только вам и менеджеру. Используйте тестовые данные.'
                    : 'Реквизиты видны только вам и менеджеру.'}
          </p>
        </div>
        {order && (
          <div className={ui.orderNote}>
            <strong>{order}</strong>
            {approved ? (
              <Action primary to="provider-response">
                Перейти к отклику
              </Action>
            ) : (
              <p>Отклик можно отправить после допуска.</p>
            )}
          </div>
        )}
        {receipt && (
          <div className={ui.actions}>
            <Action to="provider-market">К заказам</Action>
            {!locked && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                {status === 'unresolved' ? 'Выбрать статус для заказов' : 'Изменить данные'}
              </Button>
            )}
          </div>
        )}
      </section>
      {!receipt && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            persist(false);
          }}
        >
          {/* biome-ignore lint/a11y/noLabelWithoutControl: the label wraps the SelectField rendered below */}
          <label className="field">
            <span>Юридический статус</span>
            <SelectField
              value={data.type ?? ''}
              onChange={(e) => change({ type: e.target.value, comment: data.comment ?? '' })}
            >
              <option value="">Выберите вариант</option>
              {types.map((type) => (
                <option key={type}>{type}</option>
              ))}
            </SelectField>
          </label>
          {data.type && (
            <>
              {personal && (
                <div role="status" className={ui.orderNote}>
                  <strong>Требуется статус для коммерческих заказов</strong>
                  <p>
                    Для допуска к коммерческим заказам нужен статус самозанятого, ИП или ООО. Вы
                    можете сохранить анкету сейчас или сразу выбрать один из этих статусов:
                  </p>
                  <div className={ui.actions}>
                    {types.slice(0, 3).map((commercialType) => (
                      <Button
                        key={commercialType}
                        type="button"
                        variant="outline"
                        onClick={() =>
                          change({ type: commercialType, comment: data.comment ?? '' })
                        }
                      >
                        {commercialType}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              {!personal && isDemoUi && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => change({ ...data, ...example(data.type, account.name) })}
                >
                  Подставить пример по ИНН
                </Button>
              )}
              {Object.entries(fieldsFor(data))
                .filter(([k]) => !['otherInn', 'relation'].includes(k))
                .map(([k, label]) => input(k, label))}
              {data.type === types[0] &&
                input('turnover', 'Сумма коммерческих кейсов за 2025 год, ₽ (необязательно)')}
              {!personal && input('other', 'Выполняли работы через другое юрлицо')}
              {data.other && (
                <>
                  {input('otherInn', 'ИНН другого юрлица')}
                  {input('relation', 'Связь с другим юрлицом и ваша роль')}
                </>
              )}
              {input('comment', 'Комментарий менеджеру (необязательно)')}
              {approved && (
                <p>
                  После отправки новой анкеты доступ к откликам приостановится до решения менеджера.
                </p>
              )}
              {error && (
                <p role="alert" id="legal-error">
                  {error.message}
                </p>
              )}
              {saved && <p role="status">Черновик сохранён</p>}
              <div className={ui.actions}>
                <Button type="submit">
                  {personal ? 'Сохранить анкету' : 'Отправить на проверку'}
                </Button>
                <Button type="button" variant="outline" onClick={() => persist(true)}>
                  Сохранить черновик
                </Button>
              </div>
            </>
          )}
          {editing && (approved || status === 'unresolved') && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                change(account.legal);
                setEditing(false);
                update((draft) => {
                  if (draft.active) delete draft.accounts[draft.active].legalDraft;
                });
              }}
            >
              Отменить изменения
            </Button>
          )}
        </form>
      )}
      {receipt && account.legal.type && (
        <Card title={account.legal.type}>
          <p>
            {account.legal.legalName} {account.legal.inn}
          </p>
        </Card>
      )}
      <History account={account} />
    </Frame>
  );
}
