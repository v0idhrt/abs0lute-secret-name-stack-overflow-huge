// @role менеджер

import { useState } from 'react';
import { type Account, type PortfolioCase, useDemo } from '@/entities/session';
import { CaseGallery } from '@/shared/ui/case-gallery';
import { Button } from '@/shared/ui/kit';
import { documents, history, labels, problem, readDocument } from '../model/cases';
import { Card } from './cabinet';
import ui from './cabinet.module.css';
import { CaseHistory, DocumentLink } from './case-details';
import s from './verification.module.css';

export function CaseReview({
  account,
  item,
  remoteDecide,
}: {
  account: Account;
  item: PortfolioCase;
  remoteDecide?: (
    status: 'Подтверждён' | 'Нужны уточнения' | 'Отклонён',
    comment: string,
  ) => Promise<string>;
}) {
  const { update } = useDemo();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { fields, documents: files = {} } = item;
  async function decide(status: 'Подтверждён' | 'Нужны уточнения' | 'Отклонён') {
    if (busy) return;
    if (status !== 'Подтверждён' && note.trim().length < 2) {
      setError('Объясните решение исполнителю (минимум 2 символа)');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (remoteDecide) {
        const comment = note.trim() || 'Кейс проверен и подтверждён';
        const issue = await remoteDecide(status, comment);
        if (issue) setError(issue);
        return;
      }
      if (status === 'Подтверждён') {
        const issue = problem(fields, files);
        if (issue) {
          setError(issue + '. Верните кейс на уточнение.');
          return;
        }
        for (const slot of documents) {
          const file = files[slot];
          if (file && !(await readDocument(file.id))) {
            setError('Документ недоступен. Запросите повторную загрузку.');
            return;
          }
        }
      }
      update((draft) => {
        const team = Object.values(draft.accounts).find((a) => a.identity === account.identity);
        const target = team?.cases.find((c) => c.id === item.id);
        if (target?.status !== 'На проверке' || target.history?.length !== item.history?.length)
          return;
        target.history = history(target, status, note.trim());
        target.status = status;
      });
    } catch {
      setError('Не удалось проверить документы. Повторите попытку.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title={fields.title || 'Кейс без названия'}>
      <p>
        {account.company || account.name} · {fields.type} · {item.status}
      </p>
      {fields.nda === 'yes' && <strong>Под NDA · полностью скрыт от заказчика</strong>}
      <dl className={s.facts}>
        {Object.entries(labels).map(([key, label]) =>
          key !== 'title' && fields[key] ? (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{fields[key]}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {!fields.task && <p>{fields.summary}</p>}
      {documents.map(
        (slot) =>
          files[slot] && (
            <div key={slot} className={ui.actions}>
              <strong>{labels[slot]}</strong>
              {remoteDecide ? <span>{files[slot].name}</span> : <DocumentLink file={files[slot]} />}
            </div>
          ),
      )}
      <CaseGallery title={fields.title} photos={(item.photos ?? []).map((id) => ({ id }))} />
      <CaseHistory item={item} />
      {item.status === 'На проверке' && (
        <>
          <label className="field">
            <span>Комментарий по кейсу</span>
            <textarea
              placeholder="Что следует исправить в кейсе?"
              rows={3}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setError('');
              }}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className={ui.actions}>
            <Button disabled={busy} onClick={() => decide('Подтверждён')}>
              Подтвердить кейс
            </Button>
            <Button disabled={busy} variant="outline" onClick={() => decide('Нужны уточнения')}>
              Запросить уточнение
            </Button>
            <Button disabled={busy} variant="outline" onClick={() => decide('Отклонён')}>
              Отклонить кейс
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
