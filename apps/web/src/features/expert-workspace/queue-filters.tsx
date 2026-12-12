import {
  EXPERT_INSPECTION_SUBJECT_LABELS,
  EXPERT_REQUEST_STATUS_LABELS,
  type ExpertInspectionSubject,
  type ExpertQueueDueFilter,
  type ExpertRequestStatus,
  type ListExpertQueueQuery,
} from '@app/shared';
import { Select } from './ui';

export type QueueFilterState = {
  status: ExpertRequestStatus | '';
  subject: ExpertInspectionSubject | '';
  dueFilter: ExpertQueueDueFilter | '';
  expertUserId: string;
};

export const EMPTY_QUEUE_FILTERS: QueueFilterState = {
  status: '',
  subject: '',
  dueFilter: '',
  expertUserId: '',
};

export const QUEUE_DUE_FILTER_LABELS: Record<ExpertQueueDueFilter, string> = {
  all: 'Все сроки',
  overdue: 'Просроченные',
  due_48h: 'Ближайшие 48 часов',
  no_due_date: 'Без срока',
};

export function toQueueQuery(filters: QueueFilterState): ListExpertQueueQuery {
  return {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.subject ? { subject: filters.subject } : {}),
    ...(filters.dueFilter ? { dueFilter: filters.dueFilter } : {}),
    ...(filters.expertUserId ? { expertUserId: filters.expertUserId } : {}),
  };
}

export function QueueFilterFields({
  filters,
  onChange,
  expertOptions,
}: {
  filters: QueueFilterState;
  onChange: (filters: QueueFilterState) => void;
  expertOptions?: Record<string, string>;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Select
        label="Статус заявки"
        value={filters.status}
        onChange={(value) => onChange({ ...filters, status: value as ExpertRequestStatus | '' })}
        options={{ '': 'Все статусы', ...EXPERT_REQUEST_STATUS_LABELS }}
      />
      <Select
        label="Предмет проверки"
        value={filters.subject}
        onChange={(value) =>
          onChange({ ...filters, subject: value as ExpertInspectionSubject | '' })
        }
        options={{ '': 'Все предметы', ...EXPERT_INSPECTION_SUBJECT_LABELS }}
      />
      <Select
        label="Срок выполнения"
        value={filters.dueFilter}
        onChange={(value) =>
          onChange({ ...filters, dueFilter: value as ExpertQueueDueFilter | '' })
        }
        options={{ '': 'Все сроки', ...QUEUE_DUE_FILTER_LABELS }}
      />
      {expertOptions && (
        <Select
          label="Эксперт"
          value={filters.expertUserId}
          onChange={(value) => onChange({ ...filters, expertUserId: value })}
          options={expertOptions}
        />
      )}
    </div>
  );
}
