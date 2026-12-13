// @role заказчик, исполнитель

import { MotionConfig, motion, useReducedMotion } from 'motion/react';
import { type ReactNode, useState } from 'react';
import { Link as NextLink } from '@/shared/routing/next-compat';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Bookmark,
  Check,
  Copy,
  FileText,
  Info,
  Moon,
  ScanSearch,
  Sun,
  Users,
} from '@/shared/ui/icons';
import {
  Accordion,
  Alert,
  Avatar,
  AvatarGroup,
  Badge,
  BentoCard,
  Button,
  Card,
  Chip,
  Divider,
  Drawer,
  Icon,
  IconButton,
  Link,
  Logo,
  Modal,
  Popover,
  Skeleton,
  Spinner,
  Tabs,
  Tag,
  Toast,
  Tooltip,
  Typography,
} from '@/shared/ui/kit';
import s from './catalog.module.css';

const palette = [
  ['ink', 'Текст'],
  ['muted', 'Вторичный'],
  ['soft', 'Подложка'],
  ['paper', 'Фон'],
  ['brand', 'Действие'],
  ['lavender', 'Лаванда'],
  ['success', 'Успех'],
  ['warning', 'Внимание'],
  ['danger', 'Ошибка'],
  ['info', 'Информация'],
];
const items = [
  {
    value: 'goal',
    title: 'Задача',
    content: 'Объединить заявки из почты и мессенджеров в единую очередь.',
  },
  {
    value: 'time',
    title: 'Сроки',
    content: 'Пилот за две недели, запуск через шесть недель.',
  },
  {
    value: 'result',
    title: 'Приёмка',
    content: 'Все тестовые обращения закреплены за менеджерами.',
  },
];
const names = ['Анна Соколова', 'Михаил Орлов', 'Ирина Котова'];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className={s.section}>
      <Typography variant="heading">{title}</Typography>
      {children}
    </section>
  );
}

function Colors() {
  const [message, setMessage] = useState('Нажмите на цвет, чтобы скопировать HEX');
  return (
    <div>
      <p role="status" className={s.hint}>
        {message}
      </p>
      <div className={s.palette}>
        {palette.map(([token, name]) => (
          <button
            type="button"
            key={token}
            onClick={async (event) => {
              const hex = getComputedStyle(event.currentTarget)
                .getPropertyValue('--pd-' + token)
                .trim()
                .toUpperCase();
              try {
                await navigator.clipboard.writeText(hex);
                setMessage(name + ' · ' + hex + ' скопирован');
              } catch {
                setMessage(name + ' · ' + hex);
              }
            }}
          >
            <span style={{ background: 'var(--pd-' + token + ')' }}>
              <Copy aria-hidden="true" />
            </span>
            <strong>{name}</strong>
            <small>--pd-{token}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function Geometry() {
  const [end, setEnd] = useState(false);
  const reduced = useReducedMotion();
  return (
    <Section id="geometry" title="Сетка и движение">
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: decorative grid caption for screen readers */}
      <div className={s.columns} aria-label="Сетка из 12 колонок">
        {Array.from({ length: 12 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the column number is the identity
          <span key={i}>{i + 1}</span>
        ))}
      </div>
      <div className={s.grid}>
        <Card>
          <Typography variant="title">Радиусы и отступы</Typography>
          <div className={s.row}>
            {['sm', 'md', 'lg', 'xl', 'pill'].map((token) => (
              <span
                key={token}
                className={s.radius}
                style={{
                  borderRadius:
                    token === 'pill' ? 'var(--pd-pill)' : 'var(--pd-radius-' + token + ')',
                }}
              >
                {token}
              </span>
            ))}
          </div>
          <div className={s.row}>
            {[1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32].map((step) => (
              <span className={s.space} key={step}>
                <i style={{ width: 'var(--pd-space-' + step + ')' }} />
                {step * 4} px
              </span>
            ))}
          </div>
        </Card>
        <Card>
          <Typography variant="title">Скорость переходов</Typography>
          {(['fast', 'normal', 'slow'] as const).map((speed, index) => (
            <div className={s.track} key={speed}>
              <span>{[150, 200, 350][index]} мс</span>
              <div>
                <i
                  style={{
                    left: end ? '100%' : '0%',
                    transitionDuration: 'var(--pd-' + speed + ')',
                  }}
                />
              </div>
            </div>
          ))}
          <Button variant="outline" onClick={() => setEnd(!end)}>
            Повторить движение
          </Button>
          {reduced && <p>В системе включено уменьшение движения.</p>}
        </Card>
      </div>
    </Section>
  );
}

function Examples() {
  const [selected, setSelected] = useState(['CRM']);
  const [saved, setSaved] = useState(false);
  const [size, setSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [action, setAction] = useState('Выберите размер и попробуйте кнопки');
  return (
    <>
      <Section id="buttons" title="Кнопки и выбор">
        <Card>
          <div className={s.row}>
            {(['sm', 'md', 'lg'] as const).map((value) => (
              <Chip key={value} selected={size === value} onClick={() => setSize(value)}>
                {value.toUpperCase()}
              </Chip>
            ))}
          </div>
          <Divider />
          <div className={s.row}>
            <Button size={size} onClick={() => setAction('Предложение отправлено')}>
              Отправить <ArrowRight />
            </Button>
            <Button size={size} variant="contrast" onClick={() => setAction('Черновик сохранён')}>
              Сохранить
            </Button>
            <Button size={size} variant="outline" onClick={() => setAction('Действие отменено')}>
              Отменить
            </Button>
            <Button size={size} variant="ghost" onClick={() => setAction('Шаг пропущен')}>
              Пропустить
            </Button>
            <Button size={size} variant="danger" onClick={() => setAction('Пример удаления')}>
              Удалить
            </Button>
            <IconButton
              icon={saved ? Check : Bookmark}
              size={size}
              aria-pressed={saved}
              label="В избранное"
              onClick={() => setSaved(!saved)}
            />
          </div>
          <p role="status" className={s.hint}>
            {action}
          </p>
          <div className={s.row}>
            <Button disabled>Недоступно</Button>
            <Button loading>Отправляем</Button>
            <Link href="/customer">
              Открыть продукт <ArrowUpRight />
            </Link>
          </div>
          <Divider />
          <div className={s.row}>
            {['CRM', 'Аналитика', 'Интеграция'].map((value) => (
              <Chip
                key={value}
                selected={selected.includes(value)}
                onClick={() =>
                  setSelected((current) =>
                    current.includes(value)
                      ? current.filter((x) => x !== value)
                      : [...current, value],
                  )
                }
              >
                {value}
              </Chip>
            ))}
          </div>
        </Card>
      </Section>
      <Section id="components" title="Компоненты">
        <div className={s.grid}>
          <Card>
            <Typography variant="title">Профиль команды</Typography>
            <div className={s.row}>
              <Avatar name="Елена Ветрова" />
              Куратор · Елена Ветрова
            </div>
            <div className={s.row}>
              <AvatarGroup names={names} />
              <Tag>Python</Tag>
              <Tag>PostgreSQL</Tag>
            </div>
            <Divider />
            <div className={s.row}>
              <Badge tone="success">Проверено</Badge>
              <Badge tone="info">В работе</Badge>
              <Badge tone="warning">На проверке</Badge>
              <Badge tone="error">Отклонено</Badge>
            </div>
          </Card>
          <Card>
            <Typography variant="title">Вкладки и разделы</Typography>
            <Divider />
            <Tabs label="Параметры проекта" items={items} />
            <Accordion items={items} />
          </Card>
          <Card>
            <Typography variant="title">Окна и подсказки</Typography>
            <div className={s.row}>
              <Modal
                title="Пригласить команду?"
                description="Команда получит утверждённое техническое задание."
                trigger={<Button>Открыть окно</Button>}
              >
                <Tag>Интеграция CRM</Tag>
              </Modal>
              <Drawer
                title="Детали проекта"
                description="Единая очередь заявок"
                trigger={<Button variant="outline">Боковая панель</Button>}
              >
                <Accordion items={items} />
              </Drawer>
            </div>
            <div className={s.row}>
              <Tooltip trigger={<IconButton icon={Info} label="Подсказка" variant="outline" />}>
                Срок можно уточнить
              </Tooltip>
              <Popover
                trigger={
                  <Button variant="outline">
                    Команда <Users />
                  </Button>
                }
              >
                <AvatarGroup names={names} />
                <p>{names.join(', ')}</p>
              </Popover>
              <Toast
                trigger={
                  <Button variant="contrast">
                    <Bell /> Уведомление
                  </Button>
                }
              >
                Изменения сохранены
              </Toast>
            </div>
            <Divider />
            <Alert tone="success">Заявка принята</Alert>
            <br />
            <Alert tone="error">Заполните описание проекта</Alert>
          </Card>
          <Card>
            <Typography variant="title">Загрузка и иконки</Typography>
            <div className={s.row}>
              <Spinner />
              Идёт подбор исполнителей
            </div>
            <Skeleton />
            <br />
            <Skeleton width="65%" />
            <Divider />
            <div className={s.row}>
              {[ScanSearch, FileText, Users, Bell, Bookmark, Check].map((Glyph, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static icon showcase without stable ids
                <Icon key={index} icon={Glyph} size={26} />
              ))}
            </div>
          </Card>
        </div>
      </Section>
    </>
  );
}

export function UiKit() {
  const [dark, setDark] = useState(false);
  return (
    <MotionConfig reducedMotion="user">
      <main data-pd-theme={dark ? 'dark' : 'light'} className={s.page}>
        <div className={s.wrap}>
          <header className={s.header}>
            <NextLink href="/customer" aria-label="Главная ПоДелу">
              <Logo />
            </NextLink>
            <nav>
              <a href="#colors">Палитра</a>
              <a href="#type">Типографика</a>
              <a href="#buttons">Кнопки</a>
              <a href="#components">Компоненты</a>
            </nav>
            <IconButton
              icon={dark ? Sun : Moon}
              variant="outline"
              label={dark ? 'Светлая тема' : 'Тёмная тема'}
              onClick={() => setDark(!dark)}
            />
          </header>
          <div className={s.hero}>
            <BentoCard
              action={
                <a className={s.jump} href="#components">
                  К компонентам <ArrowDownRight />
                </a>
              }
            >
              <Typography variant="display">
                Дизайн-система
                <br />
                ПоДелу
              </Typography>
            </BentoCard>
            <a href="#type" className={s.sample}>
              <span>
                Onest Variable <ArrowUpRight />
              </span>
              <motion.strong whileHover={{ scale: 1.06 }} transition={{ duration: 0.2 }}>
                Аа
              </motion.strong>
              <span>Кириллица · Латиница</span>
            </a>
          </div>
          <Section title="Палитра" id="colors">
            <Colors />
          </Section>
          <Section title="Типографика" id="type">
            <Card>
              <Typography variant="heading">От задачи бизнеса к ИТ-решению</Typography>
              <Divider />
              <Typography variant="title">Техническое задание</Typography>
              <Divider />
              <Typography variant="body">
                Расскажите о процессе, который хотите улучшить.
              </Typography>
              <Typography variant="caption">Начните без регистрации</Typography>
            </Card>
          </Section>
          <Geometry />
          <Examples />
        </div>
      </main>
    </MotionConfig>
  );
}
