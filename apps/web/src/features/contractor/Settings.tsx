import {
  CONTRACTOR_LEGAL_STATUS_LABELS,
  CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS,
  type ContractorFullProfile,
  type ExecutorUser,
  ORGANIZATION_MEMBER_ROLE_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { useMyOrganizations } from '@/features/auth';
import { Area, button, Check, Field, Form, grid, panel, Select } from './controls';
import {
  contactEmail,
  useInnLookup,
  useLegalProfile,
  useSettings,
  useVerification,
} from './use-contractor';

type Props = { token: string; profile: ContractorFullProfile };
export function Settings({ token, profile, user }: Props & { user: ExecutorUser }) {
  const settings = useSettings(token, user.email);
  const prefs = profile.settings;
  return (
    <>
      <section className={panel}>
        <h2>Личные данные, уведомления и приватность</h2>
        <Form label="Личные данные" action={settings}>
          <div className={grid}>
            <Field
              label="ФИО"
              name="fullName"
              required
              minLength={2}
              defaultValue={user.fullName}
            />
            <Field
              label="Электронная почта"
              name="email"
              type="email"
              defaultValue={contactEmail(user.email)}
              readOnly={user.isDemo}
              required={!user.phone}
            />
          </div>
          <Check
            label="Уведомления по почте"
            name="emailNotifications"
            defaultChecked={prefs.emailNotifications}
          />
          <Check
            label="Новые приглашения"
            name="inviteNotifications"
            defaultChecked={prefs.inviteNotifications}
          />
          <Check
            label="Напоминания о сроках"
            name="deadlineReminders"
            defaultChecked={prefs.deadlineReminders}
          />
          <Check
            label="Скрывать точный размер команды"
            name="hideExactTeamSizePublicly"
            defaultChecked={prefs.hideExactTeamSizePublicly}
          />
          <button type="submit" className={button}>
            Сохранить настройки
          </button>
        </Form>
      </section>
      <ContractorOrganizationCard token={token} profile={profile} />
      <Legal token={token} profile={profile} />
      <Verification token={token} profile={profile} />
    </>
  );
}

function ContractorOrganizationCard({ token, profile }: Props) {
  const organizations = useMyOrganizations(token);
  const items = organizations.data?.items ?? [];
  const matchedOrganization =
    items.find(
      (item) =>
        (profile.organizationId && item.organization.id === profile.organizationId) ||
        item.organization.contractorProfileId === profile.id,
    ) ??
    items.find((item) => item.organization.id === organizations.data?.activeOrganizationId) ??
    null;

  const organizationLabel = matchedOrganization
    ? matchedOrganization.organization.displayName
    : profile.organizationId
      ? `Организация ${profile.organizationId}`
      : profile.displayName;

  return (
    <section className={panel} aria-label="Организация профиля исполнителя">
      <h2>Организация профиля исполнителя</h2>
      <p>
        Организация: <strong>{organizationLabel}</strong>
        {matchedOrganization && (
          <> · роль: {ORGANIZATION_MEMBER_ROLE_LABELS[matchedOrganization.membership.role]}</>
        )}
      </p>
      {matchedOrganization?.organization.legalName && (
        <p className="text-xs text-slate-400">
          Юридическое наименование: {matchedOrganization.organization.legalName}
        </p>
      )}
      {matchedOrganization?.organization.inn && (
        <p className="text-xs text-slate-400">ИНН: {matchedOrganization.organization.inn}</p>
      )}
      <p className="text-xs text-slate-400">
        Портфолио, верификация и репутация принадлежат профилю организации исполнителя и не
        переносятся в профиль заказчика.
      </p>
    </section>
  );
}
function Legal({ token, profile }: Props) {
  const legal = profile.legalProfile;
  const lookup = useInnLookup(token);
  const save = useLegalProfile(token);
  const [inn, setInn] = useState(legal.inn ?? '');
  const [status, setStatus] = useState<string>(legal.legalStatus);
  const sameIdentity = inn === (legal.inn ?? '') && status === legal.legalStatus;
  const registry = lookup.data ?? (sameIdentity ? legal : null);
  const financial = registry?.financialSummary;
  const alert = profile.financialDiscrepancyAlert;
  const payout = sameIdentity ? legal.payoutRequisites : null;
  return (
    <section className={panel}>
      <h2>Юридический профиль</h2>
      <Form label="Юридический профиль" action={save} disabled={lookup.isPending}>
        <div className={grid}>
          <Select
            label="Юридический статус"
            name="legalStatus"
            value={status}
            options={CONTRACTOR_LEGAL_STATUS_LABELS}
            onChange={(e) => {
              lookup.reset();
              setStatus(e.target.value);
            }}
          />
          <Field
            label="ИНН"
            name="inn"
            inputMode="numeric"
            maxLength={12}
            value={inn}
            onChange={(e) => {
              lookup.reset();
              setInn(e.target.value);
            }}
          />
        </div>
        <button
          type="button"
          className={button}
          disabled={!inn}
          onClick={(event) => {
            const form = event.currentTarget.form;
            if (form)
              lookup.mutate(new FormData(form), {
                onSuccess: (result) => {
                  setInn(result.normalizedInn);
                  if (result.detectedLegalStatus) setStatus(result.detectedLegalStatus);
                },
              });
          }}
        >
          Автозаполнить по ИНН
        </button>
        {lookup.error && <p role="alert">{lookup.error.message}</p>}
        {lookup.data && <p>Данные демонстрационного реестра · {registry?.regionName}</p>}
        <div key={`${lookup.submittedAt}-${sameIdentity}`} className={grid}>
          <Field
            label="Юридическое наименование"
            name="legalName"
            defaultValue={registry?.legalName ?? ''}
          />
          <Field
            label="ОГРН / ОГРНИП"
            name="ogrnOrOgrnip"
            defaultValue={registry?.ogrnOrOgrnip ?? ''}
          />
          <Field
            label="Статус организации"
            name="entityStatus"
            defaultValue={registry?.entityStatus ?? ''}
          />
          <Field
            label="Дата регистрации"
            name="registrationDate"
            defaultValue={registry?.registrationDate ?? ''}
          />
        </div>
        <div className={grid}>
          <Field
            label="ФИО представителя"
            name="representativeFullName"
            defaultValue={legal.representativeFullName ?? ''}
          />
          <Field
            label="Должность представителя"
            name="representativePosition"
            defaultValue={legal.representativePosition ?? ''}
          />
        </div>
        {financial && (
          <div>
            <h3>Финансы за {financial.reportingYear} год</h3>
            <p>
              Выручка — {financial.revenueRub} ₽ · Чистая прибыль — {financial.netProfitRub} ₽ ·
              Сотрудников — {financial.headcount ?? 'нет данных'}
            </p>
            <p>
              {financial.revenueTrendLabel} {financial.riskNotes.join('. ')}
            </p>
          </div>
        )}
        {sameIdentity && alert.hasDiscrepancy && (
          <aside>
            Сумма кейсов — {alert.claimedPortfolioCostRub} ₽. {alert.explanationHint} Добавьте
            пояснение в закрытом поле для менеджера.
          </aside>
        )}
        <fieldset key={String(sameIdentity)} className="space-y-2">
          <Check
            label="Подтверждаю полномочия"
            name="authorityConfirmed"
            defaultChecked={sameIdentity && legal.authorityConfirmed}
          />
          <Check
            label="Подтверждаю статус самозанятого"
            name="selfEmployedStatusConfirmed"
            defaultChecked={sameIdentity && legal.selfEmployedStatusConfirmed}
          />
          <h3>Реквизиты для безопасных сделок</h3>
          <div className={grid}>
            <Field label="Банк" name="bankName" defaultValue={payout?.bankName ?? ''} />
            <Field
              label="БИК"
              inputMode="numeric"
              pattern="[0-9]{9}"
              name="bik"
              defaultValue={payout?.bik ?? ''}
            />
            <Field
              label="Расчётный счёт"
              inputMode="numeric"
              pattern="[0-9]{20}"
              name="settlementAccount"
              defaultValue={payout?.settlementAccount ?? ''}
            />
            <Field
              label="Корреспондентский счёт"
              inputMode="numeric"
              pattern="[0-9]{20}"
              name="correspondentAccount"
              defaultValue={payout?.correspondentAccount ?? ''}
            />
          </div>
        </fieldset>
        <button className={button} type="submit">
          Сохранить юридический профиль
        </button>
      </Form>
    </section>
  );
}

function Verification({ token, profile }: Props) {
  const action = useVerification(token);
  return (
    <section className={panel}>
      <h2>Верификация</h2>
      <p>{CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS[profile.verificationStatus]}</p>
      <Form label="Верификация" action={action} success="Профиль отправлен менеджеру">
        <p>Комментарий доступен только менеджеру проверки.</p>
        <Area
          label="Укажите дополнительную информацию, которую необходимо учитывать при проверке вашего профиля"
          name="additionalInfoForManager"
          maxLength={3000}
          defaultValue={profile.additionalInfoForManager ?? ''}
        />
        <button
          type="submit"
          className={button}
          disabled={profile.verificationStatus === 'pending_review'}
        >
          Отправить профиль на верификацию
        </button>
      </Form>
      <h3>История решений</h3>
      {profile.verificationDecisionHistory.length === 0 && <p>Решений пока нет.</p>}
      {profile.verificationDecisionHistory.map((item) => (
        <p key={item.id}>
          {new Date(item.decidedAt).toLocaleDateString('ru-RU')} · {item.decidedByName} ·{' '}
          {CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS[item.decision]} · {item.comment}
        </p>
      ))}
    </section>
  );
}
