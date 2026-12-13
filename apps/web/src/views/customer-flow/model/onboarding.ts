import type { DiagnosticSessionSummary } from '@app/shared';
import type { ScreenId } from '@/shared/routing/routes';
import { approved, type Customer, text } from './specification';

export type CustomerOnboardingStage = 'empty' | 'company' | 'brief' | 'review' | 'spec' | 'ready';

export type OnboardingGateInfo = {
  stage: Exclude<CustomerOnboardingStage, 'ready'>;
  title: string;
  description: string;
  primaryLabel: string;
  primaryTo: ScreenId;
  secondaryLabel?: string;
  secondaryTo?: ScreenId;
};

export function isBriefCompleted(c: Customer, real: boolean): boolean {
  if (!real) {
    return Boolean(
      text(c, 'briefDone') === 'yes' ||
        text(c, 'expected') ||
        text(c, 'confirmed') ||
        (Array.isArray(c.solutions) && c.solutions.length > 0),
    );
  }
  if (text(c, 'briefDone') === 'yes') return true;
  const status = text(c, 'sessionStatus');
  if (status === 'questioning') return false;
  if (status === 'awaiting_confirmation' || status === 'completed') return true;
  return Boolean(
    c.confirmed ||
      (Array.isArray(c.solutions) && c.solutions.length > 0) ||
      (Array.isArray(c.targets) && c.targets.length > 0),
  );
}

export function getCustomerOnboardingStage(c: Customer, real: boolean): CustomerOnboardingStage {
  if (approved(c)) return 'ready';
  if (c.confirmed && c.version) return 'spec';

  const sessionId = text(c, 'sessionId');
  const draftId = text(c, 'draftId');

  if (real) {
    if (!sessionId && !draftId) return 'empty';
    if (!sessionId && draftId) return 'company';
    if (!isBriefCompleted(c, true)) return 'brief';
    return 'review';
  }

  if (!draftId) return 'empty';
  if (!isBriefCompleted(c, false)) return 'brief';
  return 'review';
}

export function getOnboardingGateInfo(
  stage: Exclude<CustomerOnboardingStage, 'ready'>,
): OnboardingGateInfo {
  switch (stage) {
    case 'empty':
      return {
        stage,
        title: 'Проект ещё не создан',
        description:
          'Опишите задачу или прикрепите готовое ТЗ, чтобы начать диагностику и подбор подрядчиков.',
        primaryLabel: 'Описать задачу',
        primaryTo: 'home-client',
      };
    case 'company':
      return {
        stage,
        title: 'Анализ заявки ещё не завершён',
        description:
          'Запустите анализ заявки, чтобы подготовить вопросы брифа, диагностику и черновик ТЗ.',
        primaryLabel: 'Запустить анализ',
        primaryTo: 'client-done',
        secondaryLabel: 'Проверить данные компании',
        secondaryTo: 'client-company',
      };
    case 'brief':
      return {
        stage,
        title: 'Заполните короткий бриф',
        description:
          'Ответьте на вопросы брифа, чтобы система сформировала диагностику, оценку бюджета и черновик ТЗ.',
        primaryLabel: 'Пройти бриф',
        primaryTo: 'client-brief',
      };
    case 'review':
      return {
        stage,
        title: 'Подтвердите результаты диагностики',
        description:
          'Проверьте профиль бизнеса, предложенное решение и оценку проекта перед формированием ТЗ.',
        primaryLabel: 'К результатам диагностики',
        primaryTo: 'client-review',
      };
    case 'spec':
      return {
        stage,
        title: 'Утвердите техническое задание',
        description:
          'Проверьте разделы ТЗ, укажите желаемые условия и утвердите документ для подбора подрядчиков.',
        primaryLabel: 'Проверить ТЗ',
        primaryTo: 'client-spec',
      };
  }
}

export function sessionStageStatusLabel(session: DiagnosticSessionSummary): string {
  if (session.projectStatus && session.projectStatus !== 'Черновик') {
    return session.projectStatus;
  }
  if (session.tzApproved) return 'Подбор исполнителя';
  if (session.status === 'questioning') return 'Ожидает брифа';
  if (session.tzVersion) return 'ТЗ на утверждении';
  return 'Ожидает подтверждения диагностики';
}
