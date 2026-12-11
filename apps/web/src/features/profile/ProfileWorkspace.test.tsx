import type { CustomerUser, ExecutorUser } from '@app/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileWorkspace } from './ProfileWorkspace';

const customerDemoUser: CustomerUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'customer.demo@example.com',
  fullName: 'Анна Смирнова',
  isDemo: true,
  createdAt: '2026-01-10T10:00:00.000Z',
  role: 'customer',
  customerProfile: {
    companyName: 'ООО «Вектор»',
    companyWebsite: 'https://vector.demo.ru',
    businessDescription: 'Складская и распределительная логистика для B2B.',
    position: 'Директор по цифровизации',
    industry: 'Логистика и складской учёт',
    businessGoal: 'Автоматизировать обработку заявок поставщиков за 6 недель',
  },
};

const executorUser: ExecutorUser = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'executor@example.com',
  fullName: 'Дмитрий Ковалёв',
  isDemo: false,
  createdAt: '2026-01-12T12:00:00.000Z',
  role: 'executor',
  executorProfile: {
    specialization: 'Fullstack-разработка и интеграции',
    experienceLevel: 'junior',
    skills: ['TypeScript', 'React', 'PostgreSQL'],
    mentorReady: true,
    bio: 'Делаю пилоты для малого бизнеса и открыт к работе с куратором.',
    verifiedCasesCount: 3,
  },
};

describe('ProfileWorkspace', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders customer profile details, demo badge, and triggers logout', () => {
    const onLogout = vi.fn();

    render(<ProfileWorkspace user={customerDemoUser} onLogout={onLogout} />);

    expect(screen.getByRole('heading', { name: 'Профиль заказчика' })).toBeInTheDocument();
    expect(screen.getByText('ДЕМО-ПРОФИЛЬ')).toBeInTheDocument();
    expect(screen.getByText('Анна Смирнова')).toBeInTheDocument();
    expect(screen.getByText('customer.demo@example.com')).toBeInTheDocument();
    expect(screen.getByText('ООО «Вектор»')).toBeInTheDocument();
    expect(screen.getByText('Директор по цифровизации')).toBeInTheDocument();
    expect(screen.getByText('Логистика и складской учёт')).toBeInTheDocument();
    expect(
      screen.getByText('Автоматизировать обработку заявок поставщиков за 6 недель'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('renders fallback text when customer businessGoal is null', () => {
    const userWithoutGoal: CustomerUser = {
      ...customerDemoUser,
      isDemo: false,
      customerProfile: {
        ...customerDemoUser.customerProfile,
        businessGoal: null,
      },
    };

    render(<ProfileWorkspace user={userWithoutGoal} onLogout={vi.fn()} />);

    expect(screen.queryByText('ДЕМО-ПРОФИЛЬ')).not.toBeInTheDocument();
    expect(screen.getByText('Не указана')).toBeInTheDocument();
  });

  it('renders executor profile details, experience level label, skills, and metrics', () => {
    render(<ProfileWorkspace user={executorUser} onLogout={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Профиль исполнителя' })).toBeInTheDocument();
    expect(screen.queryByText('ДЕМО-ПРОФИЛЬ')).not.toBeInTheDocument();
    expect(screen.getByText('Дмитрий Ковалёв')).toBeInTheDocument();
    expect(screen.getByText('executor@example.com')).toBeInTheDocument();
    expect(screen.getByText('Fullstack-разработка и интеграции')).toBeInTheDocument();
    expect(screen.getByText('Junior (молодой специалист)')).toBeInTheDocument();
    expect(screen.getByText('TypeScript')).toBeInTheDocument();
    expect(screen.getByText('React')).toBeInTheDocument();
    expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
    expect(screen.getByText('Да')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(
      screen.getByText('Делаю пилоты для малого бизнеса и открыт к работе с куратором.'),
    ).toBeInTheDocument();
  });

  it('renders studio experience label, mentorReady=false, and bio fallback for executor', () => {
    const studioExecutor: ExecutorUser = {
      ...executorUser,
      executorProfile: {
        ...executorUser.executorProfile,
        experienceLevel: 'studio',
        mentorReady: false,
        bio: null,
        verifiedCasesCount: 0,
      },
    };

    render(<ProfileWorkspace user={studioExecutor} onLogout={vi.fn()} />);

    expect(screen.getByText('ИТ-студия / команда')).toBeInTheDocument();
    expect(screen.getByText('Нет')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('Не указано')).toBeInTheDocument();
  });

  it('disables logout button while logging out', () => {
    const onLogout = vi.fn();

    render(<ProfileWorkspace user={customerDemoUser} onLogout={onLogout} isLoggingOut />);

    const logoutButton = screen.getByRole('button', { name: 'Выход...' });
    expect(logoutButton).toBeDisabled();

    fireEvent.click(logoutButton);
    expect(onLogout).not.toHaveBeenCalled();
  });
});
