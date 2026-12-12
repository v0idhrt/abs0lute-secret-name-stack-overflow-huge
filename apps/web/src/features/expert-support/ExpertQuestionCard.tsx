import {
  type BusinessDocument,
  type DiagnosticAnswerFormat,
  EXPERT_SECTION_REVIEW_TARGET_LABELS,
  type ExpertMaterialRef,
  type ExpertQuestion,
  SUPPORTED_DOCUMENT_ACCEPT,
  type YesNoUnknownValue,
} from '@app/shared';
import { type ChangeEvent, type FormEvent, useId, useRef, useState } from 'react';
import {
  formatFileSize,
  useUploadBusinessDocument,
  validateBusinessDocumentFile,
} from '@/features/customer-onboarding';
import { useAnswerExpertQuestion } from './use-expert-support';

const INPUT_CLASS =
  'mt-1 block w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';
const LABEL_CLASS = 'block text-xs font-medium text-slate-300';
const BUTTON_PRIMARY =
  'rounded border border-slate-500 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50';
const BUTTON_SECONDARY =
  'rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50';

const ANSWER_FORMAT_LABELS: Record<DiagnosticAnswerFormat, string> = {
  free_text: 'Свободный ответ',
  single_choice: 'Выбор одного варианта',
  multi_choice: 'Множественный выбор',
  number_or_range: 'Число или диапазон',
  yes_no_unknown: 'Да / Нет / Не знаю',
  file_upload: 'Загрузка файла в S3',
};

const YES_NO_OPTIONS: ReadonlyArray<{ value: YesNoUnknownValue; label: string }> = [
  { value: 'yes', label: 'Да' },
  { value: 'no', label: 'Нет' },
  { value: 'unknown', label: 'Не знаю' },
];

export interface ExpertQuestionCardProps {
  token: string;
  sessionId: string;
  requestId: string;
  businessRequestId: string;
  question: ExpertQuestion;
  documents: BusinessDocument[];
}

export function ExpertQuestionCard({
  token,
  sessionId,
  requestId,
  businessRequestId,
  question,
  documents,
}: ExpertQuestionCardProps) {
  const idPrefix = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const answerMutation = useAnswerExpertQuestion(token, sessionId);
  const uploadMutation = useUploadBusinessDocument(token);

  const [answerText, setAnswerText] = useState('');
  const [selectedOptionId, setSelectedOptionId] = useState('');
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [numberMode, setNumberMode] = useState<'exact' | 'range'>('exact');
  const [numberInput, setNumberInput] = useState('');
  const [rangeMinInput, setRangeMinInput] = useState('');
  const [rangeMaxInput, setRangeMaxInput] = useState('');
  const [yesNoValue, setYesNoValue] = useState<YesNoUnknownValue | null>(null);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  if (question.status !== 'open') {
    return (
      <article className="space-y-1.5 rounded border border-slate-800 bg-slate-950/50 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300">
            {EXPERT_SECTION_REVIEW_TARGET_LABELS[question.targetSection]}
          </span>
          <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200">
            {question.status === 'answered' ? 'Ответ отправлен' : 'Отменён'}
          </span>
        </div>
        <p className="font-medium text-slate-100">{question.questionText}</p>
        <p className="text-slate-300">
          <span className="text-slate-400">Ответ заказчика:</span>{' '}
          {question.answerDisplay ?? 'Не указан'}
        </p>
        {question.isUnknownAnswer && (
          <span className="inline-block rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300">
            Зафиксировано: заказчик не знает ответа
          </span>
        )}
        {question.attachments.length > 0 && (
          <p className="text-[11px] text-slate-400">
            Файлы: {question.attachments.map((item) => item.label).join(', ')}
          </p>
        )}
      </article>
    );
  }

  const busy = answerMutation.isPending || uploadMutation.isPending;

  const toggleMultiOption = (optionId: string) => {
    setSelectedOptionIds((prev) =>
      prev.includes(optionId) ? prev.filter((item) => item !== optionId) : [...prev, optionId],
    );
  };

  const toggleDoc = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((item) => item !== docId) : [...prev, docId],
    );
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const validationError = validateBusinessDocumentFile(file);
    if (validationError) {
      setLocalError(validationError);
      setSelectedFile(null);
      event.target.value = '';
      return;
    }
    setLocalError(null);
    setSelectedFile(file);
  };

  const handleUnknownAnswer = async () => {
    setLocalError(null);
    try {
      await answerMutation.mutateAsync({
        requestId,
        questionId: question.id,
        input: {
          isUnknownAnswer: true,
          attachments: [],
        },
      });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Не удалось отправить ответ');
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLocalError(null);

    const trimmedText = answerText.trim();

    try {
      switch (question.answerFormat) {
        case 'free_text': {
          if (trimmedText.length === 0) {
            setLocalError('Введите ответ или нажмите «Не знаю ответа»');
            return;
          }
          await answerMutation.mutateAsync({
            requestId,
            questionId: question.id,
            input: {
              answerText: trimmedText,
              isUnknownAnswer: false,
            },
          });
          return;
        }

        case 'single_choice': {
          if (!selectedOptionId) {
            setLocalError('Выберите вариант ответа или нажмите «Не знаю ответа»');
            return;
          }
          await answerMutation.mutateAsync({
            requestId,
            questionId: question.id,
            input: {
              selectedOptionIds: [selectedOptionId],
              ...(trimmedText.length > 0 ? { answerText: trimmedText } : {}),
              isUnknownAnswer: false,
            },
          });
          return;
        }

        case 'multi_choice': {
          if (selectedOptionIds.length === 0) {
            setLocalError('Выберите хотя бы один вариант или нажмите «Не знаю ответа»');
            return;
          }
          await answerMutation.mutateAsync({
            requestId,
            questionId: question.id,
            input: {
              selectedOptionIds,
              ...(trimmedText.length > 0 ? { answerText: trimmedText } : {}),
              isUnknownAnswer: false,
            },
          });
          return;
        }

        case 'number_or_range': {
          if (numberMode === 'range') {
            const parsedMin = Number(rangeMinInput.trim().replace(',', '.'));
            const parsedMax = Number(rangeMaxInput.trim().replace(',', '.'));
            if (
              rangeMinInput.trim().length === 0 ||
              rangeMaxInput.trim().length === 0 ||
              Number.isNaN(parsedMin) ||
              Number.isNaN(parsedMax)
            ) {
              setLocalError('Укажите числовые границы диапазона «От» и «До»');
              return;
            }
            if (parsedMin > parsedMax) {
              setLocalError('Значение «От» не может превышать значение «До»');
              return;
            }
            await answerMutation.mutateAsync({
              requestId,
              questionId: question.id,
              input: {
                rangeMin: parsedMin,
                rangeMax: parsedMax,
                ...(trimmedText.length > 0 ? { answerText: trimmedText } : {}),
                isUnknownAnswer: false,
              },
            });
            return;
          }

          const parsedValue = Number(numberInput.trim().replace(',', '.'));
          if (numberInput.trim().length === 0 || Number.isNaN(parsedValue)) {
            setLocalError('Введите корректное число или нажмите «Не знаю ответа»');
            return;
          }
          await answerMutation.mutateAsync({
            requestId,
            questionId: question.id,
            input: {
              numberValue: parsedValue,
              ...(trimmedText.length > 0 ? { answerText: trimmedText } : {}),
              isUnknownAnswer: false,
            },
          });
          return;
        }

        case 'yes_no_unknown': {
          if (!yesNoValue) {
            setLocalError('Выберите: Да, Нет или Не знаю');
            return;
          }
          await answerMutation.mutateAsync({
            requestId,
            questionId: question.id,
            input: {
              yesNoValue,
              ...(trimmedText.length > 0 ? { answerText: trimmedText } : {}),
              isUnknownAnswer: yesNoValue === 'unknown',
            },
          });
          return;
        }

        case 'file_upload': {
          const attachments: ExpertMaterialRef[] = documents
            .filter((doc) => selectedDocIds.includes(doc.id))
            .map((doc) => ({
              id: doc.id,
              label: doc.originalName,
              documentId: doc.id,
              fileName: doc.originalName,
              url: null,
            }));

          if (selectedFile) {
            const uploaded = await uploadMutation.mutateAsync({
              file: selectedFile,
              kind: 'process_doc',
              businessRequestId,
            });
            attachments.unshift({
              id: uploaded.id,
              label: uploaded.originalName,
              documentId: uploaded.id,
              fileName: uploaded.originalName,
              url: null,
            });
          }

          if (attachments.length === 0 && trimmedText.length === 0) {
            setLocalError('Загрузите файл, выберите существующий документ или введите комментарий');
            return;
          }

          await answerMutation.mutateAsync({
            requestId,
            questionId: question.id,
            input: {
              attachments,
              ...(trimmedText.length > 0 ? { answerText: trimmedText } : {}),
              isUnknownAnswer: false,
            },
          });
          return;
        }
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Не удалось отправить ответ');
    }
  };

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      aria-label={`Уточняющий вопрос: ${question.questionText}`}
      className="space-y-3 rounded border border-slate-600 bg-slate-950/70 p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200">
            {EXPERT_SECTION_REVIEW_TARGET_LABELS[question.targetSection]}
          </span>
          <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300">
            {ANSWER_FORMAT_LABELS[question.answerFormat]}
          </span>
        </div>
        <span className="text-[11px] text-slate-400">От эксперта: {question.expertName}</span>
      </div>

      <p className="text-sm font-medium text-slate-100">{question.questionText}</p>

      {localError && (
        <p
          role="alert"
          className="rounded border border-rose-700/70 bg-rose-950/40 px-2.5 py-1.5 text-rose-100"
        >
          {localError}
        </p>
      )}

      <fieldset disabled={busy} className="space-y-2.5">
        {question.answerFormat === 'free_text' && (
          <div>
            <label htmlFor={`${idPrefix}-free`} className={LABEL_CLASS}>
              Ответ эксперту
            </label>
            <textarea
              id={`${idPrefix}-free`}
              rows={3}
              maxLength={2000}
              value={answerText}
              onChange={(event) => setAnswerText(event.target.value)}
              placeholder="Введите уточняющий ответ"
              className={INPUT_CLASS}
            />
          </div>
        )}

        {question.answerFormat === 'single_choice' && (
          <div className="space-y-2">
            <fieldset className="space-y-1.5">
              <legend className={LABEL_CLASS}>Выберите один вариант</legend>
              {question.options.map((option) => {
                const optId = `${idPrefix}-single-${option.id}`;
                return (
                  <label
                    key={option.id}
                    htmlFor={optId}
                    className="flex cursor-pointer items-start gap-2 rounded border border-slate-800 bg-slate-900/50 p-2 text-slate-200"
                  >
                    <input
                      id={optId}
                      type="radio"
                      name={`${idPrefix}-single`}
                      value={option.id}
                      checked={selectedOptionId === option.id}
                      onChange={() => setSelectedOptionId(option.id)}
                      className="mt-0.5 accent-slate-300"
                    />
                    <span>
                      <span className="font-medium">{option.label}</span>
                      {option.description && (
                        <span className="block text-[11px] text-slate-400">
                          {option.description}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <label className={LABEL_CLASS}>
              Комментарий (необязательно)
              <input
                type="text"
                value={answerText}
                onChange={(event) => setAnswerText(event.target.value)}
                className={INPUT_CLASS}
              />
            </label>
          </div>
        )}

        {question.answerFormat === 'multi_choice' && (
          <div className="space-y-2">
            <fieldset className="space-y-1.5">
              <legend className={LABEL_CLASS}>Выберите один или несколько вариантов</legend>
              {question.options.map((option) => {
                const optId = `${idPrefix}-multi-${option.id}`;
                return (
                  <label
                    key={option.id}
                    htmlFor={optId}
                    className="flex cursor-pointer items-start gap-2 rounded border border-slate-800 bg-slate-900/50 p-2 text-slate-200"
                  >
                    <input
                      id={optId}
                      type="checkbox"
                      checked={selectedOptionIds.includes(option.id)}
                      onChange={() => toggleMultiOption(option.id)}
                      className="mt-0.5 accent-slate-300"
                    />
                    <span>
                      <span className="font-medium">{option.label}</span>
                      {option.description && (
                        <span className="block text-[11px] text-slate-400">
                          {option.description}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <label className={LABEL_CLASS}>
              Комментарий (необязательно)
              <input
                type="text"
                value={answerText}
                onChange={(event) => setAnswerText(event.target.value)}
                className={INPUT_CLASS}
              />
            </label>
          </div>
        )}

        {question.answerFormat === 'number_or_range' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={numberMode === 'exact'}
                onClick={() => setNumberMode('exact')}
                className={numberMode === 'exact' ? BUTTON_PRIMARY : BUTTON_SECONDARY}
              >
                Точное число
              </button>
              <button
                type="button"
                aria-pressed={numberMode === 'range'}
                onClick={() => setNumberMode('range')}
                className={numberMode === 'range' ? BUTTON_PRIMARY : BUTTON_SECONDARY}
              >
                Диапазон (От — До)
              </button>
            </div>
            {numberMode === 'range' ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className={LABEL_CLASS}>
                  От
                  <input
                    type="number"
                    step="any"
                    value={rangeMinInput}
                    onChange={(event) => setRangeMinInput(event.target.value)}
                    className={INPUT_CLASS}
                  />
                </label>
                <label className={LABEL_CLASS}>
                  До
                  <input
                    type="number"
                    step="any"
                    value={rangeMaxInput}
                    onChange={(event) => setRangeMaxInput(event.target.value)}
                    className={INPUT_CLASS}
                  />
                </label>
              </div>
            ) : (
              <label className={LABEL_CLASS}>
                Числовое значение
                <input
                  type="number"
                  step="any"
                  value={numberInput}
                  onChange={(event) => setNumberInput(event.target.value)}
                  className={INPUT_CLASS}
                />
              </label>
            )}
          </div>
        )}

        {question.answerFormat === 'yes_no_unknown' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {YES_NO_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={yesNoValue === option.value}
                  onClick={() => setYesNoValue(option.value)}
                  className={yesNoValue === option.value ? BUTTON_PRIMARY : BUTTON_SECONDARY}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <label className={LABEL_CLASS}>
              Комментарий (необязательно)
              <input
                type="text"
                value={answerText}
                onChange={(event) => setAnswerText(event.target.value)}
                className={INPUT_CLASS}
              />
            </label>
          </div>
        )}

        {question.answerFormat === 'file_upload' && (
          <div className="space-y-2">
            <div>
              <label htmlFor={`${idPrefix}-file`} className={LABEL_CLASS}>
                Загрузить файл в S3
              </label>
              <input
                ref={fileInputRef}
                id={`${idPrefix}-file`}
                type="file"
                accept={SUPPORTED_DOCUMENT_ACCEPT}
                onChange={handleFileChange}
                className="mt-1 block w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
              />
              {selectedFile && (
                <p className="mt-1 text-[11px] text-slate-300">
                  Выбран файл: {selectedFile.name} ({formatFileSize(selectedFile.size)})
                </p>
              )}
            </div>
            {documents.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] text-slate-400">Или выберите документ из S3:</p>
                {documents.map((doc) => {
                  const docId = `${idPrefix}-qdoc-${doc.id}`;
                  return (
                    <label
                      key={doc.id}
                      htmlFor={docId}
                      className="flex cursor-pointer items-center gap-2 rounded border border-slate-800 bg-slate-900/50 px-2 py-1 text-slate-200"
                    >
                      <input
                        id={docId}
                        type="checkbox"
                        checked={selectedDocIds.includes(doc.id)}
                        onChange={() => toggleDoc(doc.id)}
                        className="accent-slate-300"
                      />
                      <span>
                        {doc.originalName} ({formatFileSize(doc.sizeBytes)})
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            <label className={LABEL_CLASS}>
              Комментарий к файлам (необязательно)
              <textarea
                rows={2}
                value={answerText}
                onChange={(event) => setAnswerText(event.target.value)}
                className={INPUT_CLASS}
              />
            </label>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button type="submit" className={BUTTON_PRIMARY}>
            {busy ? 'Отправка ответа...' : 'Отправить ответ'}
          </button>
          <button
            type="button"
            onClick={() => void handleUnknownAnswer()}
            className={BUTTON_SECONDARY}
          >
            Не знаю ответа
          </button>
        </div>
      </fieldset>
    </form>
  );
}
