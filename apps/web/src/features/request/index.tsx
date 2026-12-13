// @role заказчик

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { del, get, set } from 'idb-keyval';
import { useContext, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import {
  customerApi,
  customerRequestType,
  hasCustomerSessionTokens,
  customerRequestSegments as segments,
  startCustomerProjectDraft,
  useDemo,
} from '@/entities/session';
import { NavigationMode, useNavigate } from '@/shared/routing/navigation';
import { Paperclip, X } from '@/shared/ui/icons';
import { PendingLabel } from '@/shared/ui/kit/base';
import { useDraft } from '@/shared/ui/use-draft';
import s from './request.module.css';

const hints = [
  'Например, заявки теряются между почтой и мессенджерами…',
  'Какое решение хотите внедрить и какую задачу оно закроет?',
  'Расскажите о компании и о том, что хотелось бы улучшить…',
];

type FileIssue = { message: string; retry?: () => void; missing?: boolean };

const requestSchema = z
  .object({
    segment: z.string().refine((v) => segments.includes(v), 'Выберите вашу ситуацию'),
    problem: z.string().trim().max(3000, 'Максимум 3000 символов'),
    attachment: z.string(),
    fileName: z.string(),
  })
  .refine((v) => v.problem.length >= 5 || v.attachment, {
    path: ['problem'],
    message: 'Заполните поле или прикрепите ТЗ',
  });

export function useRequest() {
  const navigate = useNavigate();
  const mode = useContext(NavigationMode);
  const { state, update } = useDemo();
  const form = useForm<z.infer<typeof requestSchema>>({
    resolver: zodResolver(requestSchema),
    defaultValues: { segment: '', problem: '', attachment: '', fileName: '' },
  });
  const draft = useDraft('request', form);
  const fileInput = useRef<HTMLInputElement>(null);
  const [operation, setOperation] = useState('');
  const [issue, setIssue] = useState<FileIssue>();
  const [redirecting, setRedirecting] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    formState: { errors, isReady, isSubmitting },
  } = form;
  const [segment, attachment, fileName] = useWatch({
    control,
    name: ['segment', 'attachment', 'fileName'],
  });
  const submitting = isSubmitting || redirecting;
  const disabled = !isReady || !!operation || submitting;
  const selected = segments.indexOf(segment);
  const placeholder = hints[selected] ?? 'Опишите задачу своими словами или прикрепите готовое ТЗ';
  async function replace(file?: File) {
    clearErrors('root');
    setIssue(undefined);
    if (file && !/\.(pdf|docx?|txt)$/i.test(file.name))
      return setIssue({ message: 'Выберите PDF, DOC, DOCX или TXT' });
    if (file && !file.size) return setIssue({ message: 'Файл пуст' });
    if (file && file.size > 10 * 1024 * 1024)
      return setIssue({ message: 'Размер файла превышает 10 МБ' });
    setOperation(file ? 'Сохраняем…' : 'Удаляем…');
    try {
      const key = attachment || mode + ':' + crypto.randomUUID();
      if (file) await set(key, file);
      else await del(key);
      if (file) clearErrors('problem');
      setValue('fileName', file?.name ?? '');
      setValue('attachment', file ? key : '');
    } catch {
      setIssue({
        message: 'Не удалось обновить вложение в браузере.',
        retry: () => void replace(file),
      });
    } finally {
      setOperation('');
    }
  }
  const submit = handleSubmit(async (values) => {
    if (disabled || issue) return;
    try {
      if (values.attachment && !(await get(values.attachment)))
        return setIssue({
          message: 'Файл недоступен. Замените или удалите его.',
          missing: true,
        });
      const nextRequest = {
        ...values,
        draftId: crypto.randomUUID(),
        requestType: customerRequestType(values.segment),
      };
      const authenticated =
        mode === 'product' && Boolean(state.phone.client && hasCustomerSessionTokens());
      if (authenticated) {
        update((draftState) => {
          startCustomerProjectDraft(draftState, nextRequest);
        });
        draft.clear();
        navigate('client-company');
        setRedirecting(true);
        return;
      }
      update((draftState) => {
        draftState.pendingRequest = nextRequest;
        delete draftState.customerVerificationToken;
        delete draftState.challenges?.client;
        delete draftState.confirmed.client;
      });
      navigate('client-login');
      setRedirecting(true);
    } catch {
      setError('root', {
        message: 'Не удалось сохранить заявку. Повторите отправку.',
      });
    }
  });
  const attachmentField = (
    <section className={s.files} aria-label="Техническое задание" aria-busy={!!operation}>
      <input
        hidden
        type="file"
        ref={fileInput}
        disabled={disabled}
        accept=".pdf,.doc,.docx,.txt"
        aria-label="Прикрепить ТЗ"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void replace(file);
        }}
      />
      <button type="button" disabled={disabled} onClick={() => fileInput.current?.click()}>
        {operation ? (
          <PendingLabel>{operation}</PendingLabel>
        ) : (
          <>
            <Paperclip size={17} />
            {fileName ? 'Заменить ТЗ' : 'Прикрепить ТЗ'}
          </>
        )}
      </button>
      {fileName ? (
        <>
          <strong role="status" title={fileName}>
            {fileName}
          </strong>
          <button
            type="button"
            aria-label="Удалить ТЗ"
            disabled={disabled}
            onClick={() => void replace()}
          >
            <X size={16} />
          </button>
        </>
      ) : (
        <small>PDF, DOC, DOCX, TXT до 10 МБ</small>
      )}
      {draft.warning && <small role="status">{draft.warning}</small>}
      {issue && (
        <div className={s.issue}>
          <small role="alert">{issue.message}</small>
          {issue.retry && (
            <button type="button" onClick={issue.retry}>
              Повторить
            </button>
          )}
          {!issue.missing && (
            <button type="button" onClick={() => setIssue(undefined)}>
              {fileName ? 'Оставить прежний файл' : 'Продолжить без файла'}
            </button>
          )}
        </div>
      )}
      {errors.root && <small role="alert">{errors.root.message}</small>}
    </section>
  );
  const problem = useWatch({ control, name: 'problem' });
  function insertExample(text: string, index: number) {
    if (submitting) return;
    if (!segment) setValue('segment', segments[index], { shouldValidate: true });
    setValue('problem', problem.trim() ? problem.trimEnd() + '\n' + text : text, {
      shouldValidate: true,
      shouldDirty: true,
    });
    form.setFocus('problem');
  }
  return {
    register,
    submit,
    errors,
    problem,
    insertExample,
    selected,
    placeholder,
    disabled: disabled || !!issue,
    submitting,
    attachmentField,
    segments,
  };
}

export function AttachedBrief({ storageKey, name }: { storageKey: string; name: string }) {
  const [error, setError] = useState(false);
  const { state } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const { mutateAsync: downloadDocument, isPending } = useMutation({
    mutationFn: customerApi.downloadDocument,
  });
  async function download() {
    try {
      const documentId =
        mode === 'product'
          ? storageKey.startsWith('doc:')
            ? storageKey.slice(4)
            : storageKey === state.customer.documentId
              ? storageKey
              : ''
          : '';
      const file = documentId ? await downloadDocument(documentId) : await get<File>(storageKey);
      if (!file) return setError(true);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setError(false);
    } catch {
      setError(true);
    }
  }
  return (
    <section className={s.files}>
      <button type="button" onClick={download} disabled={isPending} aria-busy={isPending}>
        {isPending ? (
          <PendingLabel>Скачиваем ТЗ…</PendingLabel>
        ) : (
          <>
            <Paperclip size={17} /> Скачать ТЗ
          </>
        )}
      </button>
      <strong title={name}>{name}</strong>
      {error && (
        <small role="alert">
          {isDemoUi ? 'Файл недоступен в этом браузере' : 'Файл недоступен'}
        </small>
      )}
    </section>
  );
}
