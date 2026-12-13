import type {
  CrawlBrief,
  CrawlEvidenceItem,
  CrawlPreviewPage,
  CrawlStreamEvent,
} from '@app/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Box, drawCrawler, nearestEdge, readCrawlerPalette } from './crawler-canvas';
import {
  clamp,
  createSpider,
  distance,
  type FootAnchor,
  type Spider,
  updateSpider,
} from './spider';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const INITIAL_PAGE = 'brief';
const getPageKey = (page: CrawlPreviewPage) => page.url || INITIAL_PAGE;

function makeInitialPage(brief?: CrawlBrief): CrawlPreviewPage {
  const title = 'Ваш запрос';
  const blocks: CrawlPreviewPage['blocks'] = [{ id: 'brief-title', text: title, kind: 'hero' }];
  const add = (
    id: string,
    label: string,
    raw?: string,
    kind: 'paragraph' | 'heading' = 'paragraph',
  ) => {
    const text = raw?.trim();
    if (!text) return;
    // Preserve the customer's own wording without making a single oversized scan target.
    const parts = text.match(/.{1,240}(?:\s|$)|.{1,240}/gu) ?? [];
    for (const [index, part] of parts.slice(0, 4).entries()) {
      const trimmed = part.trim();
      if (trimmed)
        blocks.push({
          id: id + index,
          label: index === 0 ? label : undefined,
          text: trimmed,
          kind,
        });
    }
  };
  add('problem', 'Задача', brief?.problem);
  add('business', 'О компании', brief?.businessHint);
  add('document', 'Техническое задание', brief?.document?.filename, 'heading');
  add('excerpt', 'Фрагмент ТЗ', brief?.document?.excerpt);
  return {
    url: '',
    path: '/brief',
    title,
    host: '',
    protocol: 'brief',
    blocks,
    themeHint: 'dark',
    status: 'fallback',
  };
}

function readTimeline(events: readonly CrawlStreamEvent[], initial: CrawlPreviewPage) {
  const pages = new Map<string, CrawlPreviewPage>();
  const evidence = new Map<string, CrawlEvidenceItem[]>();
  let fallback: Extract<CrawlStreamEvent, { type: 'fallback' }>['reason'] | undefined;
  let brief = initial;
  let phase: 'connecting' | 'scanning' | 'extracting' | 'done' | 'error' = 'connecting';
  for (const event of events) {
    switch (event.type) {
      case 'status':
        phase = event.phase;
        break;
      case 'done':
        phase = 'done';
        break;
      case 'error':
        phase = 'error';
        break;
      case 'fallback':
        fallback = event.reason;
        brief = event.page;
        break;
      case 'page':
        if (event.page.status === 'ok') pages.set(getPageKey(event.page), event.page);
        break;
      case 'evidence': {
        const items = evidence.get(event.evidence.blockId) ?? [];
        if (!items.some(({ id }) => id === event.evidence.id)) items.push(event.evidence);
        evidence.set(event.evidence.blockId, items);
        break;
      }
    }
  }
  const snapshots = [...pages.values()];
  const latest = snapshots.at(-1) ?? brief;
  const targets = snapshots.flatMap((page) =>
    page.blocks.flatMap((block) => {
      const facts = evidence.get(block.id)?.filter(({ pagePath }) => pagePath === page.path);
      return facts?.length ? [{ pageKey: getPageKey(page), blockId: block.id, facts }] : [];
    }),
  );
  return { pages, latest, brief, targets, fallback, phase };
}

interface Selection {
  pageKey: string;
  blockId?: string;
  locked?: boolean;
  verified?: boolean;
}

interface Visit {
  selection: Selection;
  facts: CrawlEvidenceItem[];
  time: number;
  lockTime: number;
}

function cameraTarget(previous: number, y: number, height: number, maximum: number) {
  const eyeLine = height * 0.47;
  const deadZone = height * 0.16;
  const difference = y - previous - eyeLine;
  if (Math.abs(difference) <= deadZone) return clamp(previous, 0, maximum);
  return clamp(y - eyeLine - Math.sign(difference) * deadZone, 0, maximum);
}

export function useCrawlerTour(events: readonly CrawlStreamEvent[], brief?: CrawlBrief) {
  const initial = useMemo(() => makeInitialPage(brief), [brief]);
  const timeline = useMemo(() => readTimeline(events, initial), [events, initial]);
  const [selection, setSelection] = useState<Selection>({ pageKey: INITIAL_PAGE });
  const [harvested, setHarvested] = useState<CrawlEvidenceItem[]>([]);
  const [skipped, setSkipped] = useState(false);
  const [complete, setComplete] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.(REDUCED_MOTION).matches ?? false,
  );
  const instant = reducedMotion || skipped;
  const page = instant
    ? timeline.latest
    : (timeline.pages.get(selection.pageKey) ?? timeline.brief);
  const inspect = instant
    ? timeline.targets.find((target) => target.pageKey === getPageKey(page))
    : selection.pageKey === getPageKey(page) && selection.locked
      ? selection
      : undefined;

  const stageRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxes = useRef(new Map<string, Box>());
  const live = useRef({ timeline, page });
  const simulation = useRef<{
    spider?: Spider;
    visit?: Visit;
    visited: Set<string>;
    patrolIndex: number;
    patrolsComplete: number;
    patrolPage?: string;
    scroll: number;
    speed: number;
    cameraGoal: number;
  }>({
    visited: new Set(),
    patrolIndex: 0,
    patrolsComplete: 0,
    scroll: 0,
    speed: 0,
    cameraGoal: 0,
  });

  useLayoutEffect(() => {
    live.current = { timeline, page };
  }, [timeline, page]);

  const marker = events[0];
  const previousMarker = useRef(marker);
  useLayoutEffect(() => {
    if (previousMarker.current && previousMarker.current !== marker) {
      const sim = simulation.current;
      sim.visit = undefined;
      sim.visited.clear();
      sim.patrolIndex = 0;
      sim.patrolsComplete = 0;
      sim.patrolPage = undefined;
      setSelection({ pageKey: INITIAL_PAGE });
      setHarvested([]);
      setSkipped(false);
      setComplete(false);
    }
    previousMarker.current = marker;
  }, [marker]);

  useEffect(() => {
    const media = window.matchMedia?.(REDUCED_MOTION);
    if (!media) return;
    const update = () => setReducedMotion(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: The new DOM snapshot can change the scroll bounds.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    if (instant) scroller.scrollTop = 0;
    const sim = simulation.current;
    sim.scroll = Math.min(
      scroller.scrollTop,
      Math.max(0, scroller.scrollHeight - scroller.clientHeight),
    );
    sim.cameraGoal = sim.scroll;
    sim.speed = 0;
    // Preserve the spider's screen position across page and brief transitions.
    if (sim.spider && !instant) {
      const nextY = clamp(
        sim.spider.body.y,
        sim.scroll + 28,
        sim.scroll + Math.max(28, scroller.clientHeight - 28),
      );
      const shift = nextY - sim.spider.body.y;
      sim.spider.body.y = nextY;
      for (const leg of sim.spider.legs) {
        leg.foot.y += shift;
        if (leg.step) {
          leg.step.from.y += shift;
          leg.step.to.y += shift;
        }
      }
    }
  }, [page, instant]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Remeasure block positions when the DOM snapshot changes.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    const canvas = canvasRef.current;
    if (!stage || !scroller || !content || !canvas) return;

    const sim = simulation.current;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let context: CanvasRenderingContext2D | null = null;
    let palette: ReturnType<typeof readCrawlerPalette>;
    let frame = 0;
    let previous = 0;
    let disposed = false;

    const measure = () => {
      const view = scroller.getBoundingClientRect();
      const next = new Map<string, Box>();
      for (const element of content.querySelectorAll<HTMLElement>('[data-crawl-id]')) {
        const id = element.dataset.crawlId;
        if (!id) continue;
        const box = element.getBoundingClientRect();
        if (box.width && box.height) {
          next.set(id, {
            x: box.left - view.left,
            y: box.top - view.top + scroller.scrollTop,
            width: box.width,
            height: box.height,
          });
        }
      }
      boxes.current = next;
      width = scroller.clientWidth;
      height = scroller.clientHeight;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      if (!width || !height) return;
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context = canvas.getContext('2d');
      palette = readCrawlerPalette(stage);
      const scale = width < 430 ? 0.74 : 1;
      if (!sim.spider || sim.spider.scale !== scale) {
        const body = sim.spider?.body ?? { x: Math.max(38, width - 62), y: 53 };
        sim.spider = createSpider(
          { x: clamp(body.x, 32, Math.max(32, width - 32)), y: body.y },
          scale,
        );
      }
      if (instant && context) {
        const rest = createSpider(
          { x: Math.max(34, width - 48), y: scroller.scrollTop + 48 },
          scale,
        );
        drawCrawler(context, rest, palette, {
          width,
          height,
          scroll: scroller.scrollTop,
          dpr: pixelRatio,
        });
      }
    };

    function nextVisit(data: typeof timeline): Visit | undefined {
      if (data.phase === 'error') return;
      const pending = data.targets.find(({ facts }) =>
        facts.some(({ id }) => !sim.visited.has(id)),
      );
      if (pending) {
        return {
          selection: { pageKey: pending.pageKey, blockId: pending.blockId },
          facts: pending.facts.filter(({ id }) => !sim.visited.has(id)),
          time: 0,
          lockTime: 0,
        };
      }
      const pageKey = getPageKey(data.latest);
      if (sim.patrolPage !== pageKey) {
        sim.patrolPage = pageKey;
        sim.patrolIndex = 0;
        sim.patrolsComplete = 0;
      }
      const candidates = data.latest.blocks.filter(({ id }) => !sim.visited.has(id));
      const editorial = candidates.filter(({ kind }) => kind !== 'hero');
      const path = pageKey === INITIAL_PAGE && editorial.length ? editorial : candidates;
      if (
        data.phase === 'done' &&
        (data.targets.length || sim.patrolsComplete >= Math.min(2, path.length))
      )
        return;
      const pick = path[sim.patrolIndex % Math.max(path.length, 1)];
      sim.patrolIndex++;
      return { selection: { pageKey, blockId: pick?.id }, facts: [], time: 0, lockTime: 0 };
    }

    function tick(now: number) {
      frame = 0;
      if (document.hidden || instant) return;
      const spider = sim.spider;
      const dt = previous ? Math.min((now - previous) / 1000, 0.032) : 0;
      previous = now;
      const { timeline: data, page: activePage } = live.current;
      const activeKey = getPageKey(activePage);
      if (!spider && data.phase === 'done') {
        setHarvested(data.targets.flatMap(({ facts }) => facts));
        setSelection({ pageKey: getPageKey(data.latest) });
        setComplete(true);
        return;
      }
      if (spider) {
        const visit = sim.visit;
        const reachedPage = visit?.selection.pageKey === activeKey;
        const box =
          reachedPage && visit.selection.blockId
            ? boxes.current.get(visit.selection.blockId)
            : undefined;
        const scrollBefore = scroller?.scrollTop ?? 0;
        const waypoint = {
          x: clamp(width * (sim.patrolIndex % 2 ? 0.26 : 0.73), 32, Math.max(32, width - 32)),
          y: scrollBefore + height * (sim.patrolIndex % 2 ? 0.38 : 0.61),
        };
        const target =
          box && visit
            ? {
                x: clamp(
                  box.x + box.width * (visit.facts.length ? 0.76 : 0.34),
                  32,
                  Math.max(32, width - 32),
                ),
                y: clamp(
                  box.y + box.height + 19,
                  35,
                  Math.max(35, (scroller?.scrollHeight ?? height) - 35),
                ),
              }
            : visit
              ? waypoint
              : spider.body;
        const anchor: FootAnchor = (desired, hip, reach) => {
          let closest: { point: { x: number; y: number }; gap: number } | undefined;
          for (const candidate of boxes.current.values()) {
            const point = nearestEdge(desired, candidate);
            const gap = distance(point, desired);
            if (
              gap < 12 * spider.scale &&
              distance(point, hip) < reach &&
              (!closest || gap < closest.gap)
            ) {
              closest = { point, gap };
            }
          }
          return closest?.point;
        };
        updateSpider(spider, target, visit ? dt : 0, anchor);
        if (visit && reachedPage) {
          visit.time += dt;
          const pendingFact =
            visit.facts.length === 0 &&
            data.targets.some(({ facts }) => facts.some(({ id }) => !sim.visited.has(id)));
          if (box && (distance(spider.body, target) < 11 || visit.time > 2.1) && !pendingFact) {
            if (visit.lockTime === 0) setSelection({ ...visit.selection, locked: true });
            visit.lockTime += dt;
            if (visit.facts.length && visit.lockTime >= 0.43 && !visit.selection.verified) {
              visit.selection.verified = true;
              const found = visit.facts;
              setSelection({ ...visit.selection, locked: true });
              setHarvested((items) => [
                ...items,
                ...found.filter(({ id }) => !items.some((item) => item.id === id)),
              ]);
            }
          }
          const trackLatest = !visit.facts.length && activeKey !== getPageKey(data.latest);
          if (
            pendingFact ||
            trackLatest ||
            visit.lockTime > (visit.facts.length ? 0.78 : 0.2) ||
            visit.time > (box ? 3 : 0.8)
          ) {
            if (visit.facts.length && !visit.selection.verified) {
              const found = visit.facts;
              setHarvested((items) => [
                ...items,
                ...found.filter(({ id }) => !items.some((item) => item.id === id)),
              ]);
            }
            if (!visit.facts.length && !pendingFact && !trackLatest) sim.patrolsComplete++;
            for (const fact of visit.facts) sim.visited.add(fact.id);
            if (visit.selection.blockId && visit.facts.length)
              sim.visited.add(visit.selection.blockId);
            sim.visit = undefined;
          }
        }

        if (!sim.visit) {
          sim.visit = nextVisit(data);
          if (sim.visit) setSelection(sim.visit.selection);
        }

        if (scroller) {
          const maximum = Math.max(0, scroller.scrollHeight - height);
          if (visit) {
            sim.cameraGoal = cameraTarget(sim.cameraGoal, spider.body.y, height, maximum);
            // Analytic critically damped spring, stable with variable frame times.
            const error = sim.scroll - sim.cameraGoal;
            const momentum = sim.speed + 9 * error;
            const decay = Math.exp(-9 * dt);
            sim.scroll = clamp(sim.cameraGoal + (error + momentum * dt) * decay, 0, maximum);
            sim.speed = (sim.speed - 9 * momentum * dt) * decay;
            scroller.scrollTop = sim.scroll;
          } else {
            sim.scroll = scroller.scrollTop;
            sim.cameraGoal = sim.scroll;
          }
        }
        const scroll = scroller?.scrollTop ?? 0;
        stage?.style.setProperty('--spot-x', `${spider.body.x}px`);
        stage?.style.setProperty('--spot-y', `${spider.body.y - scroll}px`);
        if (context && visit && box) {
          drawCrawler(
            context,
            spider,
            palette,
            { width, height, scroll, dpr: pixelRatio },
            { box, locked: visit.lockTime, verified: Boolean(visit.selection.verified) },
          );
        } else if (context) {
          drawCrawler(context, spider, palette, { width, height, scroll, dpr: pixelRatio });
        }
      }
      if (!sim.visit && (data.phase === 'done' || data.phase === 'error')) {
        if (data.phase === 'done') setComplete(true);
        return;
      }
      // Keep the loop alive for late SSE events. Visibility changes cancel the pending frame.
      frame = requestAnimationFrame(tick);
    }

    const visibility = () => {
      previous = 0;
      if (document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else if (!frame && !instant) {
        frame = requestAnimationFrame(tick);
      }
    };

    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(scroller);
    observer?.observe(content);
    void document.fonts?.ready.then(() => {
      if (!disposed) measure();
    });
    document.addEventListener('visibilitychange', visibility);
    if (instant) scroller.addEventListener('scroll', measure, { passive: true });
    visibility();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      scroller.removeEventListener('scroll', measure);
    };
  }, [page, instant]);

  return {
    stageRef,
    scrollerRef,
    contentRef,
    canvasRef,
    page,
    activeBlockId: inspect?.blockId,
    verified: instant ? Boolean(inspect) : selection.verified,
    facts: instant ? timeline.targets.flatMap(({ facts }) => facts) : harvested,
    phase: timeline.phase === 'done' && !instant && !complete ? 'extracting' : timeline.phase,
    fallback: timeline.fallback,
    reducedMotion,
    skipped,
    skip: () => setSkipped(true),
  };
}
