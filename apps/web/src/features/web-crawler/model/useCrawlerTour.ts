import type {
  CrawlBrief,
  CrawlEvidenceItem,
  CrawlMirrorResponse,
  CrawlPreviewPage,
  CrawlStreamEvent,
} from '@app/shared';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getCustomerToken, hasCustomerSessionTokens } from '@/entities/session';
import { CrawlStreamError, fetchCrawlMirror } from '../api/stream';
import {
  type Box,
  type CanvasTokenBox,
  type CrawlerPalette,
  drawCrawler,
  nearestEdge,
  readCrawlerPalette,
} from './crawler-canvas';
import {
  type DomToken,
  prepareMirrorSrcDoc,
  type ScannedDocument,
  scanFallbackArticle,
  scanIframeDocument,
} from './dom-scanner';
import {
  CRAWLER_CFG,
  clamp,
  createSpider,
  distance,
  type FootAnchor,
  type Spider,
  shiftSpiderY,
  updateSpider,
  type Vec2,
} from './spider';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const INITIAL_PAGE = 'brief';
const getPageKey = (page: CrawlPreviewPage) => page.url || INITIAL_PAGE;

export interface LoupeDisplay {
  tokenId: string;
  beforeText: string;
  tokenText: string;
  afterText: string;
  tagLabel: string;
  isLink: boolean;
  lineNumber: number;
  visible: boolean;
}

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
    const parts = text.match(/.{1,240}(?:\s|$)|.{1,240}/gu) ?? [];
    for (const [index, part] of parts.slice(0, 4).entries()) {
      const trimmed = part.trim();
      if (trimmed) {
        blocks.push({
          id: id + index,
          label: index === 0 ? label : undefined,
          text: trimmed,
          kind,
        });
      }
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

function normalizeUserUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname?.includes('.')) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function readTimeline(
  events: readonly CrawlStreamEvent[],
  initial: CrawlPreviewPage,
  extraPages: readonly CrawlPreviewPage[],
  extraEvidence: readonly CrawlEvidenceItem[],
) {
  const pages = new Map<string, CrawlPreviewPage>();
  const evidenceByPage = new Map<string, CrawlEvidenceItem[]>();
  const evidenceByBlock = new Map<string, CrawlEvidenceItem[]>();
  let fallback: Extract<CrawlStreamEvent, { type: 'fallback' }>['reason'] | undefined;
  let brief = initial;
  let phase: 'connecting' | 'scanning' | 'extracting' | 'done' | 'error' = 'connecting';

  const recordEvidence = (item: CrawlEvidenceItem) => {
    const blockList = evidenceByBlock.get(item.blockId) ?? [];
    if (!blockList.some(({ id }) => id === item.id)) blockList.push(item);
    evidenceByBlock.set(item.blockId, blockList);

    const pathList = evidenceByPage.get(item.pagePath) ?? [];
    if (!pathList.some(({ id }) => id === item.id)) pathList.push(item);
    evidenceByPage.set(item.pagePath, pathList);
  };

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
      case 'evidence':
        recordEvidence(event.evidence);
        break;
    }
  }

  for (const page of extraPages) {
    pages.set(getPageKey(page), page);
  }
  for (const item of extraEvidence) {
    recordEvidence(item);
  }

  const snapshots = [...pages.values()];
  const latest = snapshots.at(-1) ?? brief;
  const targets = snapshots.flatMap((page) =>
    page.blocks.flatMap((block) => {
      const facts = evidenceByBlock.get(block.id)?.filter(({ pagePath }) => pagePath === page.path);
      return facts?.length ? [{ pageKey: getPageKey(page), blockId: block.id, facts }] : [];
    }),
  );

  return { pages, evidenceByPage, latest, brief, targets, fallback, phase };
}

interface Selection {
  pageKey: string;
  blockId?: string;
  tokenId?: string;
  locked?: boolean;
  verified?: boolean;
}

interface Visit {
  selection: Selection;
  token?: DomToken;
  facts: CrawlEvidenceItem[];
  time: number;
  lockTime: number;
  readDuration: number;
  forced?: boolean;
}

function cameraTarget(previous: number, y: number, height: number, maximum: number) {
  const eyeLine = height * 0.45;
  const deadZone = height * 0.14;
  const difference = y - previous - eyeLine;
  if (Math.abs(difference) <= deadZone) return clamp(previous, 0, maximum);
  return clamp(y - eyeLine - Math.sign(difference) * deadZone, 0, maximum);
}

function tokenHexId(id: string): string {
  let hash = 0x3f;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) & 0xff;
  }
  return hash.toString(16).toUpperCase().padStart(2, '0');
}

function computeStandOff(
  box: Box,
  spiderPos: Vec2,
  viewportW: number,
  docH: number,
  scale: number,
): Vec2 {
  const reach = CRAWLER_CFG.totalReach * scale;
  const cx = box.x + box.width * 0.5;
  const offset = 0.72 * reach;

  // Prefer standing slightly below-right or below-left so the spider straddles the text cleanly
  const sideSign = spiderPos.x >= cx ? 1 : -1;
  const desiredX = cx + sideSign * Math.min(offset * 0.55, Math.max(24, box.width * 0.3));
  const desiredY = box.y + box.height + Math.min(48 * scale, offset * 0.62);

  return {
    x: clamp(desiredX, 34, Math.max(34, viewportW - 34)),
    y: clamp(desiredY, 40, Math.max(40, docH - 40)),
  };
}

export interface UseCrawlerTourOptions {
  events: readonly CrawlStreamEvent[];
  brief?: CrawlBrief;
  keepPatrolling?: boolean;
  onRequestUrl?: (url: string) => Promise<CrawlMirrorResponse | undefined> | undefined;
}

export function useCrawlerTour(
  eventsOrOptions: readonly CrawlStreamEvent[] | UseCrawlerTourOptions,
  legacyBrief?: CrawlBrief,
) {
  const opts: UseCrawlerTourOptions = Array.isArray(eventsOrOptions)
    ? { events: eventsOrOptions, brief: legacyBrief }
    : (eventsOrOptions as UseCrawlerTourOptions);
  const { events, brief, keepPatrolling = false, onRequestUrl } = opts;

  const initial = useMemo(() => makeInitialPage(brief), [brief]);
  const [extraPages, setExtraPages] = useState<CrawlPreviewPage[]>([]);
  const [extraEvidence, setExtraEvidence] = useState<CrawlEvidenceItem[]>([]);
  const [overridePageKey, setOverridePageKey] = useState<string | undefined>();
  const [mirrorLoading, setMirrorLoading] = useState(false);
  const [mirrorError, setMirrorError] = useState<string | undefined>();
  const [darkHabitat, setDarkHabitat] = useState(false);

  const timeline = useMemo(
    () => readTimeline(events, initial, extraPages, extraEvidence),
    [events, initial, extraPages, extraEvidence],
  );

  const [selection, setSelection] = useState<Selection>({ pageKey: INITIAL_PAGE });
  const [harvested, setHarvested] = useState<CrawlEvidenceItem[]>([]);
  const [skipped, setSkipped] = useState(false);
  const [complete, setComplete] = useState(false);
  const [loupe, setLoupe] = useState<LoupeDisplay | undefined>();
  const [iframeTick, setIframeTick] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.(REDUCED_MOTION).matches ?? false,
  );

  const instant = reducedMotion || skipped;
  const page = overridePageKey
    ? (timeline.pages.get(overridePageKey) ?? timeline.latest)
    : instant
      ? timeline.latest
      : (timeline.pages.get(selection.pageKey) ?? timeline.brief);

  const useIframe = Boolean(page.sanitizedHtml);
  const preparedSrcDoc = useMemo(
    () => (page.sanitizedHtml ? prepareMirrorSrcDoc(page, darkHabitat) : ''),
    [page, darkHabitat],
  );

  const inspect = instant
    ? timeline.targets.find((target) => target.pageKey === getPageKey(page))
    : selection.pageKey === getPageKey(page) && selection.locked
      ? selection
      : undefined;

  const stageRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLDivElement>(null);
  const lensMoveRef = useRef<HTMLDivElement>(null);
  const loupeProgressRef = useRef<HTMLDivElement>(null);
  const loupeMetaRef = useRef<HTMLSpanElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);

  const mirrorAbortRef = useRef<AbortController | null>(null);
  const scannedRef = useRef<ScannedDocument>({
    tokens: [],
    byBlockId: new Map(),
    byEvidenceId: new Map(),
    baselines: [],
    docHeight: 420,
    isLightSurface: true,
  });
  const live = useRef({ timeline, page, useIframe, darkHabitat });
  const simulation = useRef<{
    spider?: Spider;
    visit?: Visit;
    forcedToken?: DomToken;
    visited: Set<string>;
    harvestedTokens: Map<string, CanvasTokenBox>;
    patrolIndex: number;
    patrolsComplete: number;
    patrolPage?: string;
    scroll: number;
    speed: number;
    cameraGoal: number;
    pointerDoc?: Vec2;
    loupeTokenId?: string;
    inView: boolean;
  }>({
    visited: new Set(),
    harvestedTokens: new Map(),
    patrolIndex: 0,
    patrolsComplete: 0,
    scroll: 0,
    speed: 0,
    cameraGoal: 0,
    inView: true,
  });

  useLayoutEffect(() => {
    live.current = { timeline, page, useIframe, darkHabitat };
  }, [timeline, page, useIframe, darkHabitat]);

  const marker = events[0];
  const previousMarker = useRef(marker);
  useLayoutEffect(() => {
    if (previousMarker.current && previousMarker.current !== marker) {
      const sim = simulation.current;
      sim.visit = undefined;
      sim.forcedToken = undefined;
      sim.visited.clear();
      sim.harvestedTokens.clear();
      sim.patrolIndex = 0;
      sim.patrolsComplete = 0;
      sim.patrolPage = undefined;
      sim.loupeTokenId = undefined;
      setSelection({ pageKey: INITIAL_PAGE });
      setOverridePageKey(undefined);
      setExtraPages([]);
      setExtraEvidence([]);
      setHarvested([]);
      setLoupe(undefined);
      setSkipped(false);
      setComplete(false);
      setMirrorError(undefined);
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

  useEffect(() => {
    return () => {
      mirrorAbortRef.current?.abort();
    };
  }, []);

  const navigateToUrl = useCallback(
    async (rawUrl: string) => {
      const normalized = normalizeUserUrl(rawUrl);
      if (!normalized) {
        setMirrorError(
          'Введите корректный адрес сайта (например, habr.com или https://example.com)',
        );
        return;
      }

      mirrorAbortRef.current?.abort();
      const controller = new AbortController();
      mirrorAbortRef.current = controller;
      setMirrorLoading(true);
      setMirrorError(undefined);

      try {
        let result: CrawlMirrorResponse | undefined;
        if (onRequestUrl) {
          const maybe = await onRequestUrl(normalized);
          if (maybe) result = maybe;
        } else {
          if (!hasCustomerSessionTokens()) {
            throw new CrawlStreamError(
              'UNAUTHENTICATED',
              'Войдите в аккаунт заказчика, чтобы загрузить произвольный сайт.',
            );
          }
          result = await fetchCrawlMirror({
            token: getCustomerToken() ?? undefined,
            url: normalized,
            signal: controller.signal,
          });
        }

        if (controller.signal.aborted) return;

        if (result) {
          const { page: mirroredPage, evidence } = result;
          const nextKey = getPageKey(mirroredPage);
          setExtraPages((prev) => [
            ...prev.filter((item) => getPageKey(item) !== nextKey),
            mirroredPage,
          ]);
          if (evidence.length) {
            setExtraEvidence((prev) => [
              ...prev,
              ...evidence.filter((item) => !prev.some((existing) => existing.id === item.id)),
            ]);
          }
          setOverridePageKey(nextKey);
          setSelection({ pageKey: nextKey });
          setComplete(false);
          const sim = simulation.current;
          sim.visit = undefined;
          sim.forcedToken = undefined;
          sim.harvestedTokens.clear();
          sim.patrolIndex = 0;
          sim.patrolsComplete = 0;
          sim.patrolPage = nextKey;
          sim.loupeTokenId = undefined;
          setLoupe(undefined);
        }
      } catch (issue) {
        if (controller.signal.aborted) return;
        const message =
          issue instanceof Error && issue.message
            ? issue.message
            : 'Не удалось загрузить страницу сайта';
        setMirrorError(message);
      } finally {
        if (mirrorAbortRef.current === controller) {
          setMirrorLoading(false);
        }
      }
    },
    [onRequestUrl],
  );

  const navigateRef = useRef(navigateToUrl);
  useLayoutEffect(() => {
    navigateRef.current = navigateToUrl;
  }, [navigateToUrl]);

  const commandInspectToken = useCallback((token: DomToken) => {
    const sim = simulation.current;
    sim.forcedToken = token;
    sim.visit = undefined;
    setComplete(false);
  }, []);

  const onIframeLoad = useCallback(() => {
    setIframeTick((n) => n + 1);
  }, []);

  // Preserve viewport position across page transitions
  // biome-ignore lint/correctness/useExhaustiveDependencies: Page transitions update scroll bounds.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const iframeWin = iframeRef.current?.contentWindow;
    const sim = simulation.current;
    if (instant) {
      if (scroller) scroller.scrollTop = 0;
      try {
        iframeWin?.scrollTo(0, 0);
      } catch {
        // Ignore cross-origin or jsdom scrollTo errors
      }
    }
    const viewportH = stageRef.current?.clientHeight || scroller?.clientHeight || 360;
    const currentScroll = useIframe ? (iframeWin?.scrollY ?? 0) : (scroller?.scrollTop ?? 0);
    const maxScroll = Math.max(0, scannedRef.current.docHeight - viewportH);
    sim.scroll = clamp(currentScroll, 0, maxScroll);
    sim.cameraGoal = sim.scroll;
    sim.speed = 0;
    sim.harvestedTokens.clear();
    sim.loupeTokenId = undefined;
    setLoupe(undefined);

    if (sim.spider && !instant) {
      const nextY = clamp(
        sim.spider.body.y,
        sim.scroll + 34,
        sim.scroll + Math.max(34, viewportH - 34),
      );
      shiftSpiderY(sim.spider, nextY - sim.spider.body.y);
    }
  }, [page, instant, useIframe]);

  // Main measurement, interaction & rAF simulation effect
  // biome-ignore lint/correctness/useExhaustiveDependencies: Rebind when page, mode, or iframe load changes.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const scroller = scrollerRef.current;
    const content = contentRef.current;
    const iframe = iframeRef.current;
    const sim = simulation.current;

    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let context: CanvasRenderingContext2D | null = null;
    let palette: CrawlerPalette = readCrawlerPalette(stage);
    let frame = 0;
    let previous = 0;
    let disposed = false;
    let iframeCleanup: (() => void) | undefined;

    const readScroll = () => {
      if (live.current.useIframe) {
        try {
          return iframe?.contentWindow?.scrollY ?? sim.scroll;
        } catch {
          return sim.scroll;
        }
      }
      return scroller?.scrollTop ?? 0;
    };

    const writeScroll = (y: number) => {
      if (live.current.useIframe) {
        try {
          iframe?.contentWindow?.scrollTo(0, y);
        } catch {
          // Ignore jsdom scrollTo gaps
        }
      } else if (scroller) {
        scroller.scrollTop = y;
      }
    };

    const measure = () => {
      const current = live.current;
      const pageEvidence = current.timeline.evidenceByPage.get(current.page.path) ?? [];
      width = stage.clientWidth || scroller?.clientWidth || 0;
      height = stage.clientHeight || scroller?.clientHeight || 0;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

      if (current.useIframe) {
        let iframeDoc: Document | null = null;
        try {
          iframeDoc = iframe?.contentDocument ?? null;
        } catch {
          iframeDoc = null;
        }
        if (iframeDoc?.body) {
          scannedRef.current = scanIframeDocument(
            iframeDoc,
            current.page,
            pageEvidence,
            current.darkHabitat,
          );
        }
      } else if (scroller && content) {
        scannedRef.current = scanFallbackArticle(scroller, content, pageEvidence);
      }

      if (!width || !height) return;
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context = canvas.getContext('2d');
      palette = readCrawlerPalette(stage);

      const scale = width < 640 ? 0.8 : 1;
      if (!sim.spider || sim.spider.scale !== scale) {
        const body = sim.spider?.body ?? { x: Math.max(48, width - 82), y: 68 };
        sim.spider = createSpider(
          { x: clamp(body.x, 36, Math.max(36, width - 36)), y: body.y },
          scale,
        );
      }

      if (instant && context) {
        const firstToken =
          scannedRef.current.tokens.find((t) => t.evidenceIds.length > 0) ??
          scannedRef.current.tokens[0];
        const scrollNow = readScroll();
        const restPos = firstToken
          ? computeStandOff(
              firstToken.box,
              { x: width * 0.72, y: firstToken.box.y },
              width,
              scannedRef.current.docHeight,
              scale,
            )
          : { x: Math.max(48, width - 72), y: scrollNow + 68 };
        const rest = createSpider(restPos, scale);
        drawCrawler(context, rest, palette, {
          width,
          height,
          scroll: scrollNow,
          dpr: pixelRatio,
          lightSurface: scannedRef.current.isLightSurface,
          activeToken: firstToken
            ? {
                id: firstToken.id,
                box: firstToken.box,
                tagLabel: firstToken.tagLabel,
                telemetry: `TKN·0x${tokenHexId(firstToken.id)} · L${firstToken.lineNumber}`,
                harvested: firstToken.evidenceIds.length > 0,
                locked: true,
                lockAge: 1,
                accent: firstToken.accent,
              }
            : undefined,
        });
      }
    };

    // Wire click & hover interaction inside iframe.contentDocument
    if (useIframe && iframe) {
      let doc: Document | null = null;
      try {
        doc = iframe.contentDocument;
      } catch {
        doc = null;
      }
      if (doc) {
        const onDocClick = (event: MouseEvent) => {
          const targetEl = event.target instanceof Element ? event.target : null;
          if (!targetEl) return;
          const anchorEl = targetEl.closest('a[href]');
          if (anchorEl) {
            event.preventDefault();
            const rawHref = anchorEl.getAttribute('href')?.trim();
            if (rawHref && !rawHref.startsWith('#') && !/^javascript:/i.test(rawHref)) {
              try {
                const resolved = new URL(rawHref, live.current.page.url || undefined);
                if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
                  void navigateRef.current(resolved.href);
                  return;
                }
              } catch {
                // Ignore invalid URL
              }
            }
          }

          // Command spider to walk over and inspect clicked word/element!
          const scrollY = readScroll();
          const clickPt = { x: event.clientX, y: event.clientY + scrollY };
          let closest: DomToken | undefined;
          let bestDist = Infinity;
          for (const token of scannedRef.current.tokens) {
            const cx = token.box.x + token.box.width * 0.5;
            const cy = token.box.y + token.box.height * 0.5;
            const d = distance(clickPt, { x: cx, y: cy });
            if (d < bestDist) {
              bestDist = d;
              closest = token;
            }
          }
          if (closest && bestDist < 180) {
            commandInspectToken(closest);
            if (!frame && !instant) frame = requestAnimationFrame(tick);
          } else {
            const rect = targetEl.getBoundingClientRect();
            const text = (targetEl.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 64);
            if (rect.width > 4 && rect.height > 4 && text) {
              const box: Box = {
                x: rect.left,
                y: rect.top + scrollY,
                width: rect.width,
                height: rect.height,
              };
              commandInspectToken({
                id: `click-${Math.round(box.x)}-${Math.round(box.y)}`,
                evidenceIds: [],
                kind: 'word',
                tagLabel: targetEl.tagName.slice(0, 6).toUpperCase(),
                text,
                box,
                lineBox: box,
                beforeText: '',
                afterText: '',
                lineNumber: 1,
                accent: 'cyan',
              });
              if (!frame && !instant) frame = requestAnimationFrame(tick);
            }
          }
        };

        const onDocMove = (event: MouseEvent) => {
          sim.pointerDoc = { x: event.clientX, y: event.clientY + readScroll() };
        };

        const onIframeScroll = () => {
          if (instant) measure();
        };

        doc.addEventListener('click', onDocClick);
        doc.addEventListener('mousemove', onDocMove, { passive: true });
        iframe.contentWindow?.addEventListener('scroll', onIframeScroll, { passive: true });
        iframeCleanup = () => {
          doc?.removeEventListener('click', onDocClick);
          doc?.removeEventListener('mousemove', onDocMove);
          iframe.contentWindow?.removeEventListener('scroll', onIframeScroll);
        };
      }
    }

    function nextVisit(
      data: typeof timeline,
      activeKey: string,
      spiderPos: Vec2,
    ): Visit | undefined {
      if (data.phase === 'error') return;

      // 0. User-clicked DOM word/element takes highest priority
      if (sim.forcedToken) {
        const chosen = sim.forcedToken;
        sim.forcedToken = undefined;
        return {
          selection: {
            pageKey: activeKey,
            blockId: chosen.blockId,
            tokenId: chosen.id,
          },
          token: chosen,
          facts: [],
          time: 0,
          lockTime: 0,
          readDuration: 1.05,
          forced: true,
        };
      }

      // 1. Unvisited grounded evidence items, nearest-neighbor ordered on current page
      const unvisitedTargets = data.targets.filter(({ facts }) =>
        facts.some(({ id }) => !sim.visited.has(id)),
      );
      if (unvisitedTargets.length > 0) {
        const samePage = unvisitedTargets.filter((t) => t.pageKey === activeKey);
        const pool = samePage.length ? samePage : unvisitedTargets;
        let chosen = pool[0];
        if (samePage.length > 1) {
          let bestDist = Infinity;
          for (const candidate of samePage) {
            const tok =
              scannedRef.current.byBlockId.get(candidate.blockId) ??
              scannedRef.current.byEvidenceId.get(candidate.facts[0]?.id ?? '');
            if (!tok) continue;
            const d = distance(spiderPos, { x: tok.box.x, y: tok.box.y });
            if (d < bestDist) {
              bestDist = d;
              chosen = candidate;
            }
          }
        }
        if (chosen) {
          const pendingFacts = chosen.facts.filter(({ id }) => !sim.visited.has(id));
          const token =
            scannedRef.current.byBlockId.get(chosen.blockId) ??
            scannedRef.current.byEvidenceId.get(pendingFacts[0]?.id ?? '');
          return {
            selection: {
              pageKey: chosen.pageKey,
              blockId: chosen.blockId,
              tokenId: token?.id,
            },
            token,
            facts: pendingFacts,
            time: 0,
            lockTime: 0,
            readDuration: data.phase === 'done' ? 0.78 : 1.15,
          };
        }
      }

      // 2. Patrol real DOM tokens (links, headings, INNs, tech words)
      const pageKey = overridePageKey ?? getPageKey(data.latest);
      if (sim.patrolPage !== pageKey) {
        sim.patrolPage = pageKey;
        sim.patrolIndex = 0;
        sim.patrolsComplete = 0;
      }

      const domTokens = scannedRef.current.tokens.filter((t) => !sim.visited.has(t.id));
      const fallbackBlocks = (data.pages.get(pageKey) ?? data.latest).blocks.filter(
        ({ id }) => !sim.visited.has(id),
      );
      const editorialBlocks = fallbackBlocks.filter(({ kind }) => kind !== 'hero');
      const blockPath =
        pageKey === INITIAL_PAGE && editorialBlocks.length ? editorialBlocks : fallbackBlocks;

      const allowStop = !overridePageKey && !keepPatrolling && data.phase === 'done';
      if (
        allowStop &&
        (data.targets.length > 0 ||
          sim.patrolsComplete >= Math.min(3, Math.max(domTokens.length, blockPath.length)))
      ) {
        return;
      }

      const patrolTokens = domTokens.length > 0 ? domTokens : scannedRef.current.tokens;
      if (pageKey === activeKey && patrolTokens.length > 0) {
        const pick = patrolTokens[sim.patrolIndex % patrolTokens.length];
        sim.patrolIndex++;
        return {
          selection: { pageKey, blockId: pick?.blockId, tokenId: pick?.id },
          token: pick,
          facts: [],
          time: 0,
          lockTime: 0,
          readDuration: overridePageKey || keepPatrolling ? 1.15 : 0.75,
        };
      }

      const fallbackPool =
        blockPath.length > 0 ? blockPath : (data.pages.get(pageKey) ?? data.latest).blocks;
      const pickBlock = fallbackPool[sim.patrolIndex % Math.max(fallbackPool.length, 1)];
      sim.patrolIndex++;
      return {
        selection: { pageKey, blockId: pickBlock?.id },
        token: pickBlock ? scannedRef.current.byBlockId.get(pickBlock.id) : undefined,
        facts: [],
        time: 0,
        lockTime: 0,
        readDuration: keepPatrolling ? 1.05 : 0.65,
      };
    }

    function updateLoupeDom(
      token: DomToken | undefined,
      lockTime: number,
      readDuration: number,
      camY: number,
      spiderY: number,
    ) {
      const band = loupeRef.current;
      if (!token || lockTime <= 0 || !band) {
        if (sim.loupeTokenId) {
          sim.loupeTokenId = undefined;
          setLoupe(undefined);
        }
        return;
      }

      if (sim.loupeTokenId !== token.id) {
        sim.loupeTokenId = token.id;
        setLoupe({
          tokenId: token.id,
          beforeText: token.beforeText,
          tokenText: token.text,
          afterText: token.afterText,
          tagLabel: token.tagLabel,
          isLink: token.kind === 'link',
          lineNumber: token.lineNumber,
          visible: true,
        });
      }

      const progress = clamp(lockTime / Math.max(0.25, readDuration), 0, 1);
      band.dataset.dark = String(!scannedRef.current.isLightSurface);
      // Position 40px band below scanned line; push below spider (or above line) if it overlaps legs/chassis
      const spiderScreenY = spiderY - camY;
      let bandTop = token.lineBox.y + token.lineBox.height - camY + 14;
      if (Math.abs(bandTop + 20 - spiderScreenY) < 58) {
        const belowSpider = spiderScreenY + 58;
        const aboveLine = token.lineBox.y - camY - 54;
        if (belowSpider <= height - 46) {
          bandTop = belowSpider;
        } else if (aboveLine >= 8) {
          bandTop = aboveLine;
        }
      }
      bandTop = clamp(bandTop, 8, Math.max(8, height - 46));
      band.style.transform = `translate3d(0, ${Math.round(bandTop)}px, 0)`;

      // Sweep horizontally across the magnified 2.3x text strip so the active <mark> glides directly across the 38% coral cursor
      if (lensMoveRef.current) {
        const markEl = lensMoveRef.current.querySelector('mark');
        const cursorX = width * 0.38;
        if (markEl) {
          const tokenLeft = markEl.offsetLeft || 0;
          const tokenW = markEl.offsetWidth || 80;
          const tx = cursorX - (tokenLeft + tokenW * (0.2 + 0.65 * progress));
          lensMoveRef.current.style.transform = `translate3d(${tx.toFixed(1)}px, 0, 0)`;
        } else {
          const lensW = lensMoveRef.current.scrollWidth || width;
          const startX = cursorX;
          const endX = Math.min(startX - 40, cursorX - Math.max(120, lensW * 0.62));
          const tx = startX + (endX - startX) * progress;
          lensMoveRef.current.style.transform = `translate3d(${tx.toFixed(1)}px, 0, 0)`;
        }
      }
      if (loupeProgressRef.current) {
        loupeProgressRef.current.style.transform = `scaleX(${progress.toFixed(3)})`;
      }
      if (loupeMetaRef.current) {
        const col = Math.round(token.lineBox.x + token.lineBox.width * progress);
        loupeMetaRef.current.textContent = `×2.3 · L${token.lineNumber} · C${col}`;
      }
    }

    function tick(now: number) {
      frame = 0;
      if (document.hidden || instant || !sim.inView) return;

      const spider = sim.spider;
      const dt = previous ? Math.min((now - previous) / 1000, 0.032) : 0;
      previous = now;
      const { timeline: data, page: activePage } = live.current;
      const activeKey = getPageKey(activePage);
      const scanned = scannedRef.current;

      if (!spider && data.phase === 'done' && !overridePageKey) {
        setHarvested(data.targets.flatMap(({ facts }) => facts));
        setSelection({ pageKey: getPageKey(data.latest) });
        setComplete(true);
        return;
      }

      if (spider) {
        const visit = sim.visit;
        const reachedPage = visit?.selection.pageKey === activeKey;
        const activeToken =
          reachedPage && visit
            ? (visit.token ??
              (visit.selection.blockId
                ? scanned.byBlockId.get(visit.selection.blockId)
                : undefined) ??
              (visit.facts[0] ? scanned.byEvidenceId.get(visit.facts[0].id) : undefined))
            : undefined;
        const box = activeToken?.box;
        const docH = Math.max(height, scanned.docHeight);
        const scrollBefore = readScroll();

        const waypoint: Vec2 = {
          x: clamp(width * (sim.patrolIndex % 2 ? 0.28 : 0.72), 38, Math.max(38, width - 38)),
          y: clamp(
            scrollBefore + height * (sim.patrolIndex % 2 ? 0.36 : 0.62),
            44,
            Math.max(44, docH - 44),
          ),
        };

        const target: Vec2 =
          box && visit
            ? computeStandOff(box, spider.body, width, docH, spider.scale)
            : visit
              ? waypoint
              : spider.body;

        // Snap feet onto real measured DOM words/links and text baselines
        const anchor: FootAnchor = (desired, root, reach) => {
          let closest: { point: Vec2; gap: number } | undefined;
          for (const candidate of scanned.tokens) {
            const point = nearestEdge(desired, candidate.box);
            const gap = distance(point, desired);
            if (
              gap < 15 * spider.scale &&
              distance(point, root) < reach &&
              (!closest || gap < closest.gap)
            ) {
              closest = { point, gap };
            }
          }
          return closest?.point;
        };

        const snapToBaseline = (y: number, radius = 5): number => {
          let best = y;
          let bestDiff = radius;
          for (const base of scanned.baselines) {
            const diff = Math.abs(base - y);
            if (diff <= bestDiff) {
              bestDiff = diff;
              best = base;
            }
          }
          return best;
        };

        const speedMultiplier = data.phase === 'done' && !overridePageKey ? 1.2 : 1.0;
        updateSpider(spider, target, visit ? dt : 0, {
          anchor,
          snapToBaseline,
          speedMultiplier,
        });

        let beamTarget: Vec2 | undefined;
        if (visit && reachedPage) {
          visit.time += dt;
          const pendingFact =
            !visit.forced &&
            visit.facts.length === 0 &&
            data.targets.some(({ facts }) => facts.some(({ id }) => !sim.visited.has(id)));
          const arrived = box
            ? distance(spider.body, target) < 18 * spider.scale || visit.time > 1.7
            : false;

          if (box && arrived && !pendingFact) {
            if (visit.lockTime === 0) {
              setSelection({ ...visit.selection, locked: true });
            }
            visit.lockTime += dt;
            const progress = clamp(visit.lockTime / Math.max(0.25, visit.readDuration), 0, 1);
            if (activeToken) {
              beamTarget = {
                x: activeToken.lineBox.x + activeToken.lineBox.width * progress,
                y: activeToken.lineBox.y + activeToken.lineBox.height * 0.5,
              };
            }

            const harvestThreshold = visit.readDuration * 0.52;
            if (
              visit.facts.length &&
              visit.lockTime >= harvestThreshold &&
              !visit.selection.verified
            ) {
              visit.selection.verified = true;
              const found = visit.facts;
              setSelection({ ...visit.selection, locked: true });
              setHarvested((items) => [
                ...items,
                ...found.filter(({ id }) => !items.some((item) => item.id === id)),
              ]);
              if (activeToken) {
                sim.harvestedTokens.set(activeToken.id, {
                  id: activeToken.id,
                  box: activeToken.box,
                  tagLabel: activeToken.tagLabel,
                  harvested: true,
                  accent: 'coral',
                });
              }
            }
          }

          const trackLatest =
            !visit.forced &&
            !overridePageKey &&
            !visit.facts.length &&
            activeKey !== getPageKey(data.latest);

          if (
            pendingFact ||
            trackLatest ||
            visit.lockTime >= visit.readDuration ||
            visit.time > (box ? 2.6 : 0.75)
          ) {
            if (visit.facts.length && !visit.selection.verified) {
              const found = visit.facts;
              setHarvested((items) => [
                ...items,
                ...found.filter(({ id }) => !items.some((item) => item.id === id)),
              ]);
              if (activeToken) {
                sim.harvestedTokens.set(activeToken.id, {
                  id: activeToken.id,
                  box: activeToken.box,
                  tagLabel: activeToken.tagLabel,
                  harvested: true,
                  accent: 'coral',
                });
              }
            }
            if (!visit.facts.length && !pendingFact && !trackLatest) sim.patrolsComplete++;
            for (const fact of visit.facts) sim.visited.add(fact.id);
            if (visit.selection.blockId && visit.facts.length) {
              sim.visited.add(visit.selection.blockId);
            }
            if (activeToken && !visit.forced && !overridePageKey) {
              sim.visited.add(activeToken.id);
            }
            sim.visit = undefined;
          }
        }

        if (!sim.visit) {
          if (
            keepPatrolling &&
            data.phase === 'done' &&
            !data.targets.some(({ facts }) => facts.some(({ id }) => !sim.visited.has(id))) &&
            (data.targets.length > 0 || sim.patrolsComplete >= 2)
          ) {
            setComplete(true);
          }
          sim.visit = nextVisit(data, activeKey, spider.body);
          if (sim.visit) setSelection(sim.visit.selection);
        }

        // Critically damped camera spring synchronized with iframe/scroller
        const maximum = Math.max(0, docH - height);
        if (visit) {
          sim.cameraGoal = cameraTarget(sim.cameraGoal, spider.body.y, height, maximum);
          const error = sim.scroll - sim.cameraGoal;
          const momentum = sim.speed + 9 * error;
          const decay = Math.exp(-9 * dt);
          sim.scroll = clamp(sim.cameraGoal + (error + momentum * dt) * decay, 0, maximum);
          sim.speed = (sim.speed - 9 * momentum * dt) * decay;
          writeScroll(sim.scroll);
        } else {
          sim.scroll = readScroll();
          sim.cameraGoal = sim.scroll;
        }

        const scroll = readScroll();
        stage?.style.setProperty('--spot-x', `${spider.body.x}px`);
        stage?.style.setProperty('--spot-y', `${spider.body.y - scroll}px`);

        // Update 2.3x horizontal loupe strip & HUD without React re-renders
        updateLoupeDom(
          activeToken,
          visit?.lockTime ?? 0,
          visit?.readDuration ?? 0.9,
          scroll,
          spider.body.y,
        );

        if (hudRef.current) {
          const modeTag =
            visit && visit.lockTime > 0
              ? `Строка ${activeToken?.lineNumber ?? 1} · ×2.3`
              : visit
                ? 'Обход DOM'
                : 'Готово';
          hudRef.current.textContent = `PoDelu · ${modeTag}`;
        }

        if (context) {
          const activeCanvasToken: CanvasTokenBox | undefined =
            visit && activeToken
              ? {
                  id: activeToken.id,
                  box: activeToken.box,
                  tagLabel: activeToken.tagLabel,
                  telemetry: `TKN·0x${tokenHexId(activeToken.id)} · L${activeToken.lineNumber}`,
                  harvested: Boolean(visit.selection.verified),
                  locked: visit.lockTime > 0,
                  lockAge: visit.lockTime,
                  beamTarget,
                  accent: activeToken.accent,
                }
              : undefined;

          drawCrawler(context, spider, palette, {
            width,
            height,
            scroll,
            dpr: pixelRatio,
            lightSurface: scanned.isLightSurface,
            activeToken: activeCanvasToken,
            harvestedTokens: [...sim.harvestedTokens.values()],
            idleLookAt: !activeCanvasToken ? sim.pointerDoc : undefined,
          });
        }
      }

      if (!sim.visit && !overridePageKey && (data.phase === 'done' || data.phase === 'error')) {
        if (sim.loupeTokenId) {
          sim.loupeTokenId = undefined;
          setLoupe(undefined);
        }
        if (data.phase === 'done') setComplete(true);
        return;
      }

      frame = requestAnimationFrame(tick);
    }

    const visibility = () => {
      previous = 0;
      if (document.hidden || !sim.inView) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else if (!frame && !instant) {
        frame = requestAnimationFrame(tick);
      }
    };

    const onFallbackContentClick = (event: MouseEvent) => {
      const targetEl = event.target instanceof Element ? event.target : null;
      const blockEl = targetEl?.closest<HTMLElement>('[data-crawl-id]');
      if (!blockEl) return;
      const href = blockEl.dataset.crawlHref;
      if (href) {
        void navigateRef.current(href);
        return;
      }
      const blockId = blockEl.dataset.crawlId;
      if (blockId) {
        const tok = scannedRef.current.byBlockId.get(blockId);
        if (tok) {
          commandInspectToken(tok);
          if (!frame && !instant) frame = requestAnimationFrame(tick);
        }
      }
    };

    const onStagePointerMove = (event: MouseEvent) => {
      const rect = stage.getBoundingClientRect();
      sim.pointerDoc = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top + readScroll(),
      };
    };

    measure();
    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resizeObserver?.observe(stage);
    if (scroller) resizeObserver?.observe(scroller);
    if (content) resizeObserver?.observe(content);

    const intersectionObserver =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            const visible = entries.some((entry) => entry.isIntersecting);
            sim.inView = visible;
            visibility();
          });
    intersectionObserver?.observe(stage);

    void document.fonts?.ready.then(() => {
      if (!disposed) measure();
    });
    document.addEventListener('visibilitychange', visibility);
    stage.addEventListener('mousemove', onStagePointerMove, { passive: true });
    content?.addEventListener('click', onFallbackContentClick);
    if (instant && scroller) scroller.addEventListener('scroll', measure, { passive: true });
    visibility();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      iframeCleanup?.();
      document.removeEventListener('visibilitychange', visibility);
      stage.removeEventListener('mousemove', onStagePointerMove);
      content?.removeEventListener('click', onFallbackContentClick);
      scroller?.removeEventListener('scroll', measure);
    };
  }, [
    page,
    instant,
    useIframe,
    darkHabitat,
    iframeTick,
    overridePageKey,
    keepPatrolling,
    commandInspectToken,
  ]);

  const effectivePhase = mirrorLoading
    ? 'scanning'
    : overridePageKey
      ? 'scanning'
      : timeline.phase === 'done' && !instant && !complete
        ? 'extracting'
        : timeline.phase;

  return {
    stageRef,
    scrollerRef,
    contentRef,
    iframeRef,
    canvasRef,
    loupeRef,
    lensMoveRef,
    loupeProgressRef,
    loupeMetaRef,
    hudRef,
    page,
    useIframe,
    preparedSrcDoc,
    onIframeLoad,
    activeBlockId: inspect?.blockId,
    activeTokenId: selection.tokenId,
    verified: instant ? Boolean(inspect) : selection.verified,
    facts: instant ? timeline.targets.flatMap(({ facts }) => facts) : harvested,
    loupe: instant ? undefined : loupe,
    phase: effectivePhase,
    fallback: overridePageKey ? undefined : timeline.fallback,
    reducedMotion,
    skipped,
    mirrorLoading,
    mirrorError,
    darkHabitat,
    toggleDarkHabitat: () => setDarkHabitat((prev) => !prev),
    navigateToUrl,
    inspectBlockId: (blockId: string) => {
      const tok = scannedRef.current.byBlockId.get(blockId);
      if (tok) commandInspectToken(tok);
    },
    skip: () => setSkipped(true),
  };
}
