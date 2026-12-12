import {
  type BusinessDocument,
  DIAGNOSTIC_QUESTION_PHASE_LABELS,
  type DiagnosticAnswerFormat,
  type DiagnosticQuestion,
  SUPPORTED_DOCUMENT_ACCEPT,
  type SubmitDiagnosticAnswerRequest,
  type YesNoUnknownValue,
} from '@app/shared';
import { type ChangeEvent, type FormEvent, useEffect, useId, useRef, useState } from 'react';
import {
  formatFileSize,
  useUploadBusinessDocument,
  validateBusinessDocumentFile,
} from '@/features/customer-onboarding';

export interface DiagnosticQuestionInputProps {
  token: string;
  businessRequestId: string;
  question: DiagnosticQuestion;
  stepNumber: number;
  documents: BusinessDocument[];
  isSubmitting: boolean;
  onSubmitAnswer: (input: SubmitDiagnosticAnswerRequest) => Promise<void>;
}

const INPUT_CLASS =
  'mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';

const LABEL_CLASS = 'block text-xs font-medium text-slate-300';

const ANSWER_FORMAT_LABELS: Record<DiagnosticAnswerFormat, string> = {
  free_text: 'Свободный ответ',
  single_choice: 'Выбор одного варианта',
  multi_choice: 'Множественный выбор',
  number_or_range: 'Число или диапазон',
  yes_no_unknown: 'Да / Нет / Не знаю',
  file_upload: 'Загрузка документа в S3',
};

const YES_NO_OPTIONS: ReadonlyArray<{ value: YesNoUnknownValue; label: string }> = [
  { value: 'yes', label: 'Да' },
  { value: 'no', label: 'Нет' },
  { value: 'unknown', label: 'Не знаю' },
];

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Не удалось обработать ответ';
}

function useQuestionInput({
  token,
  businessRequestId,
  question,
  isSubmitting,
  onSubmitAnswer,
}: DiagnosticQuestionInputProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadDocumentMutation = useUploadBusinessDocument(token);

  const [textValue, setTextValue] = useState('');
  const [selectedOptionId, setSelectedOptionId] = useState('');
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [numberMode, setNumberMode] = useState<'exact' | 'range'>('exact');
  const [numberInput, setNumberInput] = useState('');
  const [rangeMinInput, setRangeMinInput] = useState('');
  const [rangeMaxInput, setRangeMaxInput] = useState('');
  const [yesNoValue, setYesNoValue] = useState<YesNoUnknownValue | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);

  const prevQuestionIdRef = useRef(question.id);

  useEffect(() => {
    if (prevQuestionIdRef.current === question.id) {
      return;
    }
    prevQuestionIdRef.current = question.id;
    setTextValue('');
    setSelectedOptionId('');
    setSelectedOptionIds([]);
    setNumberMode('exact');
    setNumberInput('');
    setRangeMinInput('');
    setRangeMaxInput('');
    setYesNoValue(null);
    setSelectedFile(null);
    setSelectedDocIds([]);
    setLocalError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [question.id]);

  const busy = isSubmitting || uploadDocumentMutation.isPending;

  const toggleMultiOption = (optionId: string) => {
    setSelectedOptionIds((prev) =>
      prev.includes(optionId) ? prev.filter((item) => item !== optionId) : [...prev, optionId],
    );
  };

  const toggleExistingDoc = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((item) => item !== docId) : [...prev, docId],
    );
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      setLocalError(null);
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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLocalError(null);

    const trimmedText = textValue.trim();

    switch (question.answerFormat) {
      case 'free_text': {
        if (trimmedText.length === 0) {
          setLocalError('Введите текстовый ответ перед отправкой');
          return;
        }
        await onSubmitAnswer({
          questionId: question.id,
          answerFormat: 'free_text',
          textValue: trimmedText,
        });
        return;
      }

      case 'single_choice': {
        if (!selectedOptionId) {
          setLocalError('Выберите один из вариантов ответа');
          return;
        }
        await onSubmitAnswer({
          questionId: question.id,
          answerFormat: 'single_choice',
          selectedOptionIds: [selectedOptionId],
          ...(trimmedText.length > 0 ? { textValue: trimmedText } : {}),
        });
        return;
      }

      case 'multi_choice': {
        if (selectedOptionIds.length === 0) {
          setLocalError('Выберите хотя бы один вариант ответа');
          return;
        }
        await onSubmitAnswer({
          questionId: question.id,
          answerFormat: 'multi_choice',
          selectedOptionIds,
          ...(trimmedText.length > 0 ? { textValue: trimmedText } : {}),
        });
        return;
      }

      case 'number_or_range': {
        const allowRange = question.numberConfig?.allowRange ?? false;
        const minLimit = question.numberConfig?.min;
        const maxLimit = question.numberConfig?.max;

        if (allowRange && numberMode === 'range') {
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
            setLocalError('Значение «От» не может быть больше значения «До»');
            return;
          }
          if (minLimit !== undefined && parsedMin < minLimit) {
            setLocalError(`Минимальное допустимое значение: ${minLimit}`);
            return;
          }
          if (maxLimit !== undefined && parsedMax > maxLimit) {
            setLocalError(`Максимальное допустимое значение: ${maxLimit}`);
            return;
          }

          await onSubmitAnswer({
            questionId: question.id,
            answerFormat: 'number_or_range',
            rangeMin: parsedMin,
            rangeMax: parsedMax,
          });
          return;
        }

        const parsedValue = Number(numberInput.trim().replace(',', '.'));
        if (numberInput.trim().length === 0 || Number.isNaN(parsedValue)) {
          setLocalError('Укажите корректное числовое значение');
          return;
        }
        if (minLimit !== undefined && parsedValue < minLimit) {
          setLocalError(`Минимальное допустимое значение: ${minLimit}`);
          return;
        }
        if (maxLimit !== undefined && parsedValue > maxLimit) {
          setLocalError(`Максимальное допустимое значение: ${maxLimit}`);
          return;
        }

        await onSubmitAnswer({
          questionId: question.id,
          answerFormat: 'number_or_range',
          numberValue: parsedValue,
        });
        return;
      }

      case 'yes_no_unknown': {
        if (!yesNoValue) {
          setLocalError('Выберите один из вариантов: Да, Нет или Не знаю');
          return;
        }
        await onSubmitAnswer({
          questionId: question.id,
          answerFormat: 'yes_no_unknown',
          yesNoValue,
          ...(trimmedText.length > 0 ? { textValue: trimmedText } : {}),
        });
        return;
      }

      case 'file_upload': {
        const finalDocIds = [...selectedDocIds];

        if (selectedFile) {
          const validationError = validateBusinessDocumentFile(selectedFile);
          if (validationError) {
            setLocalError(validationError);
            return;
          }

          try {
            const uploadedDoc = await uploadDocumentMutation.mutateAsync({
              file: selectedFile,
              kind: 'process_doc',
              businessRequestId,
            });
            if (!finalDocIds.includes(uploadedDoc.id)) {
              finalDocIds.unshift(uploadedDoc.id);
            }
          } catch (error) {
            setLocalError(toErrorMessage(error));
            return;
          }
        }

        if (finalDocIds.length === 0 && trimmedText.length === 0) {
          setLocalError(
            'Загрузите файл в S3, выберите существующий документ или введите комментарий',
          );
          return;
        }

        await onSubmitAnswer({
          questionId: question.id,
          answerFormat: 'file_upload',
          ...(finalDocIds.length > 0 ? { documentIds: finalDocIds } : {}),
          ...(trimmedText.length > 0 ? { textValue: trimmedText } : {}),
        });
        return;
      }
    }
  };

  const handleSkip = async () => {
    setLocalError(null);
    await onSubmitAnswer({
      questionId: question.id,
      answerFormat: question.answerFormat,
      skipped: true,
    });
  };

  return {
    fileInputRef,
    uploadDocumentMutation,
    textValue,
    setTextValue,
    selectedOptionId,
    setSelectedOptionId,
    selectedOptionIds,
    numberMode,
    setNumberMode,
    numberInput,
    setNumberInput,
    rangeMinInput,
    setRangeMinInput,
    rangeMaxInput,
    setRangeMaxInput,
    yesNoValue,
    setYesNoValue,
    selectedFile,
    selectedDocIds,
    localError,
    busy,
    toggleMultiOption,
    toggleExistingDoc,
    handleFileChange,
    handleSubmit,
    handleSkip,
  };
}

export function DiagnosticQuestionInput(props: DiagnosticQuestionInputProps) {
  const { question, stepNumber, documents, isSubmitting } = props;
  const {
    fileInputRef,
    uploadDocumentMutation,
    textValue,
    setTextValue,
    selectedOptionId,
    setSelectedOptionId,
    selectedOptionIds,
    numberMode,
    setNumberMode,
    numberInput,
    setNumberInput,
    rangeMinInput,
    setRangeMinInput,
    rangeMaxInput,
    setRangeMaxInput,
    yesNoValue,
    setYesNoValue,
    selectedFile,
    selectedDocIds,
    localError,
    busy,
    toggleMultiOption,
    toggleExistingDoc,
    handleFileChange,
    handleSubmit,
    handleSkip,
  } = useQuestionInput(props);
  const idPrefix = useId();
  const unitLabel = question.numberConfig?.unit ?? '';
  const allowRange = question.numberConfig?.allowRange ?? false;
  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      aria-label="Текущий уточняющий вопрос диагностики"
      className="space-y-4 rounded-md border border-slate-700 bg-slate-950/70 p-4"
    >
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="rounded border border-slate-600 bg-slate-800 px-2 py-0.5 font-mono text-slate-200">
            Вопрос #{stepNumber}
          </span>
          {question.phase && (
            <span className="rounded border border-slate-600 px-2 py-0.5 text-slate-200">
              {DIAGNOSTIC_QUESTION_PHASE_LABELS[question.phase]}
            </span>
          )}
          <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
            {ANSWER_FORMAT_LABELS[question.answerFormat]}
          </span>
        </div>
        <h4 className="text-sm font-medium text-slate-100">{question.title}</h4>
        <p className="text-xs text-slate-400">Зачем спрашиваем: {question.rationale}</p>
      </div>

      {localError && (
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-900 px-3 py-2 text-xs text-slate-100"
        >
          {localError}
        </p>
      )}

      {question.answerFormat === 'free_text' && (
        <div>
          <label htmlFor={`${idPrefix}-free-text`} className={LABEL_CLASS}>
            Ваш ответ
          </label>
          <textarea
            id={`${idPrefix}-free-text`}
            name="freeTextAnswer"
            rows={3}
            value={textValue}
            onChange={(event) => setTextValue(event.target.value)}
            placeholder="Опишите детали процесса или ситуацию"
            className={INPUT_CLASS}
          />
        </div>
      )}

      {question.answerFormat === 'single_choice' && (
        <div className="space-y-3">
          <fieldset className="space-y-2">
            <legend className={LABEL_CLASS}>Выберите один вариант</legend>
            <div className="space-y-2">
              {question.options.map((option) => {
                const optionInputId = `${idPrefix}-single-${option.id}`;
                const checked = selectedOptionId === option.id;
                return (
                  <label
                    key={option.id}
                    htmlFor={optionInputId}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 text-sm transition-colors ${
                      checked
                        ? 'border-slate-400 bg-slate-800 text-slate-100'
                        : 'border-slate-800 bg-slate-900/50 text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <input
                      id={optionInputId}
                      type="radio"
                      name={`${idPrefix}-single-choice`}
                      value={option.id}
                      checked={checked}
                      onChange={() => setSelectedOptionId(option.id)}
                      className="mt-0.5 accent-slate-300"
                    />
                    <span className="space-y-0.5">
                      <span className="block text-sm font-medium">{option.label}</span>
                      {option.description && (
                        <span className="block text-xs text-slate-400">{option.description}</span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label htmlFor={`${idPrefix}-single-note`} className={LABEL_CLASS}>
              Уточняющий комментарий (необязательно)
            </label>
            <input
              id={`${idPrefix}-single-note`}
              type="text"
              value={textValue}
              onChange={(event) => setTextValue(event.target.value)}
              placeholder="Добавьте детали при необходимости"
              className={INPUT_CLASS}
            />
          </div>
        </div>
      )}

      {question.answerFormat === 'multi_choice' && (
        <div className="space-y-3">
          <fieldset className="space-y-2">
            <legend className={LABEL_CLASS}>Выберите один или несколько вариантов</legend>
            <div className="space-y-2">
              {question.options.map((option) => {
                const optionInputId = `${idPrefix}-multi-${option.id}`;
                const checked = selectedOptionIds.includes(option.id);
                return (
                  <label
                    key={option.id}
                    htmlFor={optionInputId}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 text-sm transition-colors ${
                      checked
                        ? 'border-slate-400 bg-slate-800 text-slate-100'
                        : 'border-slate-800 bg-slate-900/50 text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <input
                      id={optionInputId}
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMultiOption(option.id)}
                      className="mt-0.5 accent-slate-300"
                    />
                    <span className="space-y-0.5">
                      <span className="block text-sm font-medium">{option.label}</span>
                      {option.description && (
                        <span className="block text-xs text-slate-400">{option.description}</span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label htmlFor={`${idPrefix}-multi-note`} className={LABEL_CLASS}>
              Уточняющий комментарий (необязательно)
            </label>
            <input
              id={`${idPrefix}-multi-note`}
              type="text"
              value={textValue}
              onChange={(event) => setTextValue(event.target.value)}
              placeholder="Добавьте детали при необходимости"
              className={INPUT_CLASS}
            />
          </div>
        </div>
      )}

      {question.answerFormat === 'number_or_range' && (
        <div className="space-y-3">
          {allowRange && (
            <fieldset className="flex flex-wrap gap-2" aria-label="Режим числового ввода">
              <button
                type="button"
                aria-pressed={numberMode === 'exact'}
                onClick={() => setNumberMode('exact')}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  numberMode === 'exact'
                    ? 'border-slate-400 bg-slate-800 text-slate-100'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                Точное число
              </button>
              <button
                type="button"
                aria-pressed={numberMode === 'range'}
                onClick={() => setNumberMode('range')}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  numberMode === 'range'
                    ? 'border-slate-400 bg-slate-800 text-slate-100'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                Диапазон (От — До)
              </button>
            </fieldset>
          )}

          {allowRange && numberMode === 'range' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${idPrefix}-range-min`} className={LABEL_CLASS}>
                  {unitLabel ? `От (${unitLabel})` : 'От'}
                </label>
                <input
                  id={`${idPrefix}-range-min`}
                  type="number"
                  step="any"
                  min={question.numberConfig?.min}
                  max={question.numberConfig?.max}
                  value={rangeMinInput}
                  onChange={(event) => setRangeMinInput(event.target.value)}
                  placeholder="Минимум"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-range-max`} className={LABEL_CLASS}>
                  {unitLabel ? `До (${unitLabel})` : 'До'}
                </label>
                <input
                  id={`${idPrefix}-range-max`}
                  type="number"
                  step="any"
                  min={question.numberConfig?.min}
                  max={question.numberConfig?.max}
                  value={rangeMaxInput}
                  onChange={(event) => setRangeMaxInput(event.target.value)}
                  placeholder="Максимум"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor={`${idPrefix}-number-exact`} className={LABEL_CLASS}>
                {unitLabel ? `Значение (${unitLabel})` : 'Числовое значение'}
              </label>
              <input
                id={`${idPrefix}-number-exact`}
                type="number"
                step="any"
                min={question.numberConfig?.min}
                max={question.numberConfig?.max}
                value={numberInput}
                onChange={(event) => setNumberInput(event.target.value)}
                placeholder={question.numberConfig?.placeholder ?? 'Введите число'}
                className={INPUT_CLASS}
              />
            </div>
          )}
        </div>
      )}

      {question.answerFormat === 'yes_no_unknown' && (
        <div className="space-y-3">
          <fieldset className="flex flex-wrap gap-2" aria-label="Выбор Да / Нет / Не знаю">
            {YES_NO_OPTIONS.map((option) => {
              const selected = yesNoValue === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setYesNoValue(option.value)}
                  className={`rounded-md border px-3.5 py-2 text-xs font-medium transition-colors ${
                    selected
                      ? 'border-slate-400 bg-slate-800 text-slate-100'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </fieldset>

          <div>
            <label htmlFor={`${idPrefix}-yn-note`} className={LABEL_CLASS}>
              Короткий комментарий (необязательно)
            </label>
            <input
              id={`${idPrefix}-yn-note`}
              type="text"
              value={textValue}
              onChange={(event) => setTextValue(event.target.value)}
              placeholder="Поясните ответ при необходимости"
              className={INPUT_CLASS}
            />
          </div>
        </div>
      )}

      {question.answerFormat === 'file_upload' && (
        <div className="space-y-3">
          <div>
            <label htmlFor={`${idPrefix}-file-upload`} className={LABEL_CLASS}>
              Загрузить файл в S3 (.txt, .md, .csv, .json, .pdf, .docx, до 10 МБ)
            </label>
            <input
              ref={fileInputRef}
              id={`${idPrefix}-file-upload`}
              type="file"
              accept={SUPPORTED_DOCUMENT_ACCEPT}
              onChange={handleFileChange}
              className="mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 file:mr-3 file:rounded file:border file:border-slate-600 file:bg-slate-800 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-100 hover:file:bg-slate-700"
            />
            {selectedFile && (
              <p className="mt-1 text-xs text-slate-300">
                Выбран файл: {selectedFile.name} ({formatFileSize(selectedFile.size)})
              </p>
            )}
          </div>

          {documents.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className={LABEL_CLASS}>Или выберите уже загруженный документ из S3</legend>
              <div className="space-y-1.5">
                {documents.map((doc) => {
                  const docCheckboxId = `${idPrefix}-existing-doc-${doc.id}`;
                  const checked = selectedDocIds.includes(doc.id);
                  return (
                    <label
                      key={doc.id}
                      htmlFor={docCheckboxId}
                      className="flex cursor-pointer items-center gap-2 rounded border border-slate-800 bg-slate-900/50 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800/60"
                    >
                      <input
                        id={docCheckboxId}
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleExistingDoc(doc.id)}
                        className="accent-slate-300"
                      />
                      <span>
                        {doc.originalName} ({formatFileSize(doc.sizeBytes)})
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}

          <div>
            <label htmlFor={`${idPrefix}-file-note`} className={LABEL_CLASS}>
              Текстовый комментарий к материалам (необязательно)
            </label>
            <textarea
              id={`${idPrefix}-file-note`}
              rows={2}
              value={textValue}
              onChange={(event) => setTextValue(event.target.value)}
              placeholder="На что обратить внимание в документе или что происходит на практике"
              className={INPUT_CLASS}
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="submit"
          disabled={busy}
          className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {uploadDocumentMutation.isPending
            ? 'Загрузка файла в S3...'
            : isSubmitting
              ? 'Отправка ответа...'
              : 'Отправить ответ'}
        </button>

        {question.allowSkip && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSkip()}
            className="rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Пропустить вопрос
          </button>
        )}
      </div>
    </form>
  );
}
