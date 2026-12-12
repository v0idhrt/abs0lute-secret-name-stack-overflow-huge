import {
  type BusinessProfile,
  type BusinessSystem,
  type DesiredTimeline,
  type DiagnosticSession,
  INDUSTRY_DICTIONARY_OPTIONS,
  type ProblemConfirmationProposal,
  type SystemCategory,
  type UpdateDiagnosticConfirmationDraftRequest,
  UpdateDiagnosticConfirmationDraftRequestSchema,
} from '@app/shared';
import { useState } from 'react';
import {
  useConfirmDiagnosticProblem,
  type useDiagnosticApproval,
  useUpdateDiagnosticConfirmationDraft,
} from './use-diagnostic';

export interface ConfirmationProps {
  token: string;
  session: DiagnosticSession;
  proposal: ProblemConfirmationProposal;
  profile: BusinessProfile;
  systems?: BusinessSystem[];
  approval: ReturnType<typeof useDiagnosticApproval>;
}

export const OTHER_INDUSTRY = 'Другая отрасль';
type SystemRow = Pick<BusinessSystem, 'id' | 'name' | 'category' | 'usageStatus'>;
type Edits = Omit<
  UpdateDiagnosticConfirmationDraftRequest,
  'systems' | 'activities' | 'primaryCauses'
> & {
  systems?: SystemRow[];
  activities?: string;
  primaryCauses?: string;
  customIndustry?: string;
};

const FIELD_HINTS: Partial<Record<keyof UpdateDiagnosticConfirmationDraftRequest, string>> = {
  companyName: 'Название компании должно содержать от 2 до 120 символов.',
  problemStatement: 'Опишите проблему в 5–2000 символах.',
  expectedOutcome: 'Опишите желаемый результат в 5–1000 символах.',
  primaryCauses: 'Укажите от 1 до 10 причин по 3–500 символов, каждую на отдельной строке.',
  activities: 'Укажите до 20 видов деятельности по 1–160 символов.',
  systems: 'Укажите название каждой системы (до 120 символов).',
  definedBudgetRub: 'Укажите бюджет в целых рублях.',
};

function lines(value: string, separator: string) {
  return value
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function useConfirmationDraft({
  token,
  session,
  proposal,
  profile,
  systems,
  approval,
}: ConfirmationProps) {
  const confirm = useConfirmDiagnosticProblem(token, session.id);
  const update = useUpdateDiagnosticConfirmationDraft(token, session.id);
  const [mode, setMode] = useState<'view' | 'edit' | 'correct'>('view');
  const [edits, setEdits] = useState<Edits>({});
  const [correctionNote, setCorrection] = useState('');
  const [error, setError] = useState('');
  const [desiredTimeline, setTimeline] = useState<DesiredTimeline>(
    proposal.desiredTimeline ?? 'not_defined',
  );
  const [budget, setBudget] = useState(proposal.definedBudgetRub?.toString() ?? '');
  const terms = { desiredTimeline, definedBudgetRub: budget === '' ? null : Number(budget) };
  const industry = profile.industry.value ?? '';
  const custom =
    industry === OTHER_INDUSTRY || (industry && !INDUSTRY_DICTIONARY_OPTIONS.includes(industry));
  const draft = {
    companyName: profile.companyName,
    website: profile.website ?? '',
    industry: custom ? OTHER_INDUSTRY : industry,
    customIndustry: custom ? industry : '',
    employeeRange: profile.employeeRange,
    businessDescription: profile.businessDescription.value ?? '',
    activities: profile.activities.value.join(', '),
    systems: systems ?? [],
    problemStatement: proposal.problemStatement,
    primaryCauses: proposal.primaryCauses.map((c) => c.title).join('\n'),
    expectedOutcome: proposal.expectedOutcome,
    ...edits,
  };
  const change = (patch: Edits) => setEdits((prev) => ({ ...prev, ...patch }));
  const changeSystem = (id: string, patch: { name?: string; category?: SystemCategory }) =>
    change({
      systems: draft.systems.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    });
  const reset = () => {
    setMode('view');
    setCorrection('');
    setError('');
    setEdits({});
    update.reset();
    confirm.reset();
  };
  function save() {
    // Не подтверждаем автоматически извлечённые поля, которых заказчик не касался.
    const { industry, customIndustry, activities, primaryCauses, systems, ...rest } = edits;
    const input = UpdateDiagnosticConfirmationDraftRequestSchema.safeParse({
      ...rest,
      ...terms,
      ...(industry !== undefined || customIndustry !== undefined
        ? {
            industry:
              (draft.industry === OTHER_INDUSTRY ? draft.customIndustry : draft.industry) || null,
          }
        : {}),
      ...(activities !== undefined ? { activities: lines(activities, ',') } : {}),
      ...(primaryCauses !== undefined ? { primaryCauses: lines(primaryCauses, '\n') } : {}),
      ...(systems
        ? {
            systems: systems.map(({ category, name, usageStatus }) => ({
              category,
              name,
              usageStatus,
            })),
          }
        : {}),
    });
    if (!input.success) {
      const field = input.error.issues[0]
        ?.path[0] as keyof UpdateDiagnosticConfirmationDraftRequest;
      setError(FIELD_HINTS[field] ?? 'Проверьте заполнение полей.');
      return;
    }
    setError('');
    update.mutate(input.data, { onSuccess: reset });
  }
  function submit() {
    if (mode === 'edit') return save();
    if (mode === 'correct') {
      if (!correctionNote.trim()) {
        setError('Укажите, что нужно исправить');
        return;
      }
      setError('');
      confirm.mutate(
        { decision: 'correct', correctionNote: correctionNote.trim() },
        { onSuccess: reset },
      );
      return;
    }
    confirm.mutate({ ...approval.confirmInput, ...terms });
  }
  return {
    draft,
    change,
    changeSystem,
    addSystem: () =>
      change({
        systems: [
          ...draft.systems,
          { id: crypto.randomUUID(), name: '', category: 'CRM', usageStatus: 'active' },
        ],
      }),
    removeSystem: (id: string) => change({ systems: draft.systems.filter((row) => row.id !== id) }),
    mode,
    setMode,
    reset,
    submit,
    correctionNote,
    setCorrection,
    desiredTimeline,
    setTimeline,
    budget,
    setBudget,
    pending: confirm.isPending || update.isPending || approval.isPending,
    error: error || confirm.error?.message || update.error?.message,
  };
}
