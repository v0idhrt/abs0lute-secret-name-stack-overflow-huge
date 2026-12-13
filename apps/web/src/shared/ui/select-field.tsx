import type { ComponentProps } from 'react';
import s from './fields.module.css';
import { ChevronDown } from './icons';

export function SelectField(props: ComponentProps<'select'>) {
  return (
    <span className={s.select}>
      <select {...props} />
      <ChevronDown aria-hidden="true" size={18} />
    </span>
  );
}
