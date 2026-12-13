// @role заказчик, исполнитель

import { useQueryClient } from '@tanstack/react-query';
import { del, get, set } from 'idb-keyval';
import { type FormEvent, useContext, useEffect, useRef, useState } from 'react';
import { providerMarketOrders } from '@/entities/order';
import {
  type Account,
  contractorApi,
  customerApi,
  customerErrorMessage,
  type DemoState,
  type Message,
  mayDiscuss,
  projectState,
  type Reply,
  useContractorConnection,
  useCustomerConnection,
  useDemo,
} from '@/entities/session';
import { NavigationMode } from '@/shared/routing/navigation';
import { ArrowUp, ChevronDown, Paperclip, X } from '@/shared/ui/icons';
import s from './negotiation.module.css';

type Side = 'customer' | 'contractor';
type Attachment = NonNullable<Exclude<Message, string>['file']>;

function allowed(state: DemoState, team: Account, id: string, side: Side) {
  if (team.verification !== 'approved' || !team.threads[id]) return false;
  if (side === 'customer') {
    const context = projectState(state, id);
    return !!context && mayDiscuss(context, team, id);
  }
  return (
    !!state.active &&
    state.accounts[state.active]?.identity === team.identity &&
    (providerMarketOrders.some((order) => order.id === id) || mayDiscuss(state, team, id))
  );
}

function Download({
  file,
  prefix,
  remote,
}: {
  file: Attachment;
  prefix: string;
  remote?: (attachmentId: string) => Promise<Blob>;
}) {
  const [failed, setFailed] = useState(false);
  async function download() {
    try {
      const data = remote ? await remote(file.id) : await get<File>(prefix + file.id);
      if (!data) throw new Error();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(data);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <button className={s.download} type="button" onClick={download}>
        Скачать {file.name} · {Math.ceil(file.size / 1024)} КБ
      </button>
      {failed && (
        <span role="alert">
          {remote
            ? 'Не удалось скачать файл. Попробуйте ещё раз.'
            : 'Файл недоступен в этом браузере.'}
        </span>
      )}
    </>
  );
}

export function Chat({
  team,
  id,
  side,
  peerName,
  remoteThreadId,
}: {
  team: Account;
  id: string;
  side: Side;
  peerName?: string;
  remoteThreadId?: string;
}) {
  const { state, update } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const backend = useCustomerConnection();
  const contractor = useContractorConnection();
  const query = useQueryClient();
  const prefix = JSON.stringify(['podelu-chat', mode, team.identity, id]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filename, setFilename] = useState('');
  const attachmentInput = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const messages = team.threads[id];
  const customer = side === 'customer';
  const peer = peerName || (customer ? team.company : 'Заказчик');
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to the newest message whenever the log grows
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages?.length]);
  const writable = remoteThreadId ? true : allowed(state, team, id, side);
  const ownArchive =
    !customer &&
    state.active &&
    state.accounts[state.active]?.identity === team.identity &&
    !!messages;
  if (!writable && !ownArchive) return null;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const text = String(values.get('message') ?? '').trim();
    const upload = values.get('attachment');
    const file = upload instanceof File && upload.name ? upload : null;
    if (!file && !text) return setError('Напишите сообщение или выберите файл');
    if (
      file &&
      (!file.size ||
        file.size > 10 * 1024 * 1024 ||
        !/\.(pdf|docx|xlsx|png|jpe?g|txt)$/i.test(file.name))
    )
      return setError('Выберите непустой PDF, DOCX, XLSX, PNG, JPEG или TXT до 10 МБ');
    setBusy(true);
    setError('');
    try {
      if (remoteThreadId) {
        const api = contractor ? contractorApi : customerApi;
        if (file) await api.sendAttachment(remoteThreadId, file, text);
        else await api.sendMessage(remoteThreadId, text);
        if (contractor)
          await query.invalidateQueries({ queryKey: ['contractor-flow', contractor] });
        else if (backend)
          await Promise.all(
            ['threads', 'project'].map((key) =>
              query.invalidateQueries({ queryKey: ['customer-flow', backend, key] }),
            ),
          );
        form.reset();
        setFilename('');
        return;
      }
      const attachment = file
        ? { id: crypto.randomUUID(), name: file.name, size: file.size }
        : undefined;
      if (attachment) await set(prefix + attachment.id, file);
      let sent = false;
      update((draft) => {
        const target = Object.values(draft.accounts).find((a) => a.identity === team.identity);
        if (!target || !allowed(draft, target, id, side)) return;
        target.threads[id].push({
          author: side,
          text,
          file: attachment,
          at: new Date().toISOString(),
        });
        const reply = target.responses[id];
        if (reply && ['Отправлен', 'На рассмотрении'].includes(reply.status))
          reply.status = 'В обсуждении';
        sent = true;
      });
      if (!sent) {
        if (attachment) await del(prefix + attachment.id);
        setError('Переписка больше недоступна');
        return;
      }
      form.reset();
      setFilename('');
    } catch (error) {
      setError(
        remoteThreadId
          ? customerErrorMessage(error)
          : 'Не удалось сохранить сообщение. Проверьте хранилище браузера.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={s.chat}>
      <div ref={log} className={s.log} role="log" aria-label={'Переписка · ' + peer}>
        {!messages.length && <span>Начните обсуждение проекта.</span>}
        {messages.map((entry, i) => {
          const message: Exclude<Message, string> =
            typeof entry === 'string' ? { author: 'contractor', text: entry } : entry;
          const mine = message.author === side;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the demo chat log is append-only
            <div key={i} className={s.bubble} data-mine={mine}>
              {message.at && (
                <time dateTime={message.at}>
                  {new Date(message.at).toLocaleString('ru-RU', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </time>
              )}
              {message.text && <span>{message.text}</span>}
              {message.file && (
                <Download
                  file={message.file}
                  prefix={prefix}
                  remote={
                    remoteThreadId
                      ? (attachmentId) =>
                          contractor
                            ? contractorApi.downloadAttachment(remoteThreadId, attachmentId)
                            : customerApi.downloadAttachment(remoteThreadId, attachmentId)
                      : undefined
                  }
                />
              )}
            </div>
          );
        })}
      </div>
      {writable && (
        <form onSubmit={send}>
          {filename && (
            <div className={s.file}>
              <Paperclip size={16} />
              <span>{filename}</span>
              <button
                type="button"
                aria-label="Убрать файл"
                disabled={busy}
                onClick={() => {
                  if (attachmentInput.current) attachmentInput.current.value = '';
                  setFilename('');
                  setError('');
                }}
              >
                <X />
              </button>
            </div>
          )}
          <div className={s.composer}>
            <input
              ref={attachmentInput}
              hidden
              disabled={busy}
              aria-label="Прикрепить файл"
              type="file"
              name="attachment"
              accept=".pdf,.docx,.xlsx,.png,.jpeg,.jpg,.txt"
              onChange={(event) => {
                setFilename(event.target.files?.[0]?.name || '');
                setError('');
              }}
            />
            <button
              type="button"
              disabled={busy}
              aria-label="Добавить вложение"
              title={
                remoteThreadId || !isDemoUi
                  ? 'Файл до 10 МБ · хранится на сервере проекта'
                  : 'Файл до 10 МБ · хранится в этом браузере'
              }
              onClick={() => attachmentInput.current?.click()}
            >
              <Paperclip size={21} />
            </button>
            <textarea
              disabled={busy}
              name="message"
              rows={1}
              maxLength={3000}
              aria-label={customer ? 'Сообщение для ' + peer : 'Сообщение'}
              placeholder="Напишите сообщение"
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button
              disabled={busy}
              type="submit"
              aria-label={customer ? 'Отправить сообщение' : 'Отправить'}
              title="Отправить"
            >
              <ArrowUp size={22} />
            </button>
          </div>
          {error && <span role="alert">{error}</span>}
        </form>
      )}
    </div>
  );
}

export function ReplyHistory({ reply }: { reply: Reply }) {
  const [expanded, setExpanded] = useState(false);
  const entries = reply.history;
  if (!entries?.length) return null;
  return (
    <details className={s.history} onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>
        <ChevronDown size={16} />
        История условий · {entries.length}
      </summary>
      {expanded && (
        <ol>
          {entries
            .slice()
            .reverse()
            .map(({ at, status, fields, version }) => (
              <li key={at + status}>
                <strong>
                  Статус · {status}
                  {version && ' · ТЗ №' + version}
                </strong>
                {at && <small>{new Date(at).toLocaleString('ru-RU')}</small>}
                <span>
                  {Number(fields.amount).toLocaleString('ru-RU')} ₽ · {fields.weeks} нед. ·{' '}
                  {fields.pricing}
                </span>
                {fields.letter && <span>{fields.letter}</span>}
                {fields.cases && <span>Кейсы · {fields.cases}</span>}
              </li>
            ))}
        </ol>
      )}
    </details>
  );
}
