// @role исполнитель, менеджер

import { useContext, useState } from 'react';
import { type PortfolioCase, useDemo } from '@/entities/session';
import { NavigationMode } from '@/shared/routing/navigation';
import { ChevronDown } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/kit';
import { type Files, readDocument, type Slot } from '../model/cases';
import s from './verification.module.css';

export function DocumentLink({ file }: { file: NonNullable<Files[Slot]> }) {
  const { state } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const [failed, setFailed] = useState(false);
  async function download() {
    setFailed(false);
    try {
      const blob = await readDocument(file.id);
      if (!blob) throw new Error();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <Button variant="outline" onClick={download}>
        Скачать · {file.name}
      </Button>
      {failed && (
        <p role="alert">
          {isDemoUi
            ? 'Файл недоступен в этом браузере. Загрузите его повторно.'
            : 'Не удалось открыть файл. Попробуйте загрузить его повторно.'}
        </p>
      )}
    </>
  );
}

export function CaseHistory({ item }: { item: PortfolioCase }) {
  if (!item.history?.length) return null;
  return (
    <details>
      <summary>
        <ChevronDown size={16} />
        История кейса · {item.history.length}
      </summary>
      <ol className={s.history}>
        {item.history
          .slice()
          .reverse()
          .map((row, i) => (
            <li key={row.at + row.status}>
              <strong>{row.status}</strong>
              <small>{new Date(row.at).toLocaleString('ru-RU')}</small>
              {row.note && <p>{row.note}</p>}
            </li>
          ))}
      </ol>
    </details>
  );
}
