import { type ComponentProps, useState } from 'react';
import { Paperclip } from './icons';
import s from './upload.module.css';

export function Upload({ onChange, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  const [filename, setFilename] = useState('');
  return (
    <span className={s.upload}>
      <Paperclip size={17} />
      <span aria-hidden="true">{filename || 'Выбрать файл'}</span>
      <input
        {...props}
        type="file"
        onChange={(event) => {
          onChange?.(event);
          setFilename(event.currentTarget.files?.[0]?.name || '');
        }}
      />
    </span>
  );
}
