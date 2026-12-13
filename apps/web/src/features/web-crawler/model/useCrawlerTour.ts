import type {
  BusinessWorkspaceResponse,
  CrawlBrief,
  CrawlEvidenceItem,
  CrawlFieldKey,
  CrawlPreviewPage,
  CrawlStreamEvent,
} from '@app/shared';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  type CameraMode,
  createDirector,
  DIRECTOR,
  readingStep,
  stepDirector,
} from './camera-director';
import { CAMERA, createCamera, rigTransform, stepCamera, unproject } from './camera-rig';
import {
  type Box,
  type CanvasTokenBox,
  type DrawAgent,
  drawOverlay,
  drawScene,
} from './crawler-canvas';
import {
  ANCHOR_SELECTOR,
  type DomToken,
  findLinkTarget,
  localBox,
  matchEvidenceRanges,
  mirrorHasContent,
  mirrorScaleFor,
  prepareMirrorSrcDoc,
  readAnchorHref,
  readClickedFragment,
  rectToBox,
  revealMirrorContent,
  type ScannedDocument,
  scanFallbackArticle,
  scanIframeDocument,
  VIRTUAL_DESKTOP_WIDTH,
} from './dom-scanner';
import type { DossierFact, SiteDossierPin } from './site-dossier';
import {
  decodedPath,
  isExternalLink,
  isSearchPreview,
  isWebLink,
  linkKey,
  matchedSectionLinks,
  resolveLink,
  sectionName,
} from './site-route';
import {
  ageSpiderEffects,
  CRAWLER_CFG,
  clamp,
  distance,
  facePoint,
  gripLink,
  markArrival,
  multiply,
  type Spider,
  shiftSpiderY,
  stepSpiderWithVelocity,
  subtract,
  updateSpider,
  type Vec2,
} from './spider';
import {
  AGENT_IDS,
  type AgentId,
  computeZones,
  pageDwellTarget,
  RAPPEL_S,
  roleOf,
  squadScale,
  squadSize,
  squadSpider,
} from './squad';
import { buildCanvasChipText, buildHudStatus, buildLoupeReadout, formatCount } from './telemetry';
import {
  type Agent,
  anchorToken,
  approach,
  assignPage,
  centerOf,
  deploy,
  type Mission,
  makeAgent,
  mission,
  nextMission,
  planShot,
} from './tour-squad';
import { synthFromWorkspace, synthItems, withSource } from './verify-missions';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const INITIAL_PAGE = 'brief';
export type CrawlPipeline = 'upload' | 'enrich' | 'session' | 'ready';
const MAX_PINS = 5;
const getPageKey = (page: CrawlPreviewPage) => {
  if (page.protocol === 'brief') return INITIAL_PAGE;
  const url = resolveLink(page.url, '');
  return url ? linkKey(url) : page.path;
};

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

function readTimeline(events: readonly CrawlStreamEvent[], initial: CrawlPreviewPage) {
  const pages = new Map<string, CrawlPreviewPage>();
  const evidence = new Map<string, CrawlEvidenceItem>();
  let fallback: Extract<CrawlStreamEvent, { type: 'fallback' }>['reason'] | undefined;
  let brief = initial;
  let workspace: BusinessWorkspaceResponse | undefined;
  let phase: 'connecting' | 'scanning' | 'extracting' | 'done' | 'error' = 'connecting';
  for (const event of events) {
    switch (event.type) {
      case 'status':
        phase = event.phase;
        break;
      case 'page':
        if (event.page.status === 'ok') pages.set(getPageKey(event.page), event.page);
        break;
      case 'evidence':
        evidence.set(event.evidence.id, event.evidence);
        break;
      case 'profile_ready':
        workspace = event.workspace;
        break;
      case 'fallback':
        brief = event.page;
        fallback = event.reason;
        break;
      case 'done':
      case 'error':
        phase = event.type;
        break;
    }
  }

  const pageOrder = [...pages.keys()];
  const evidenceByPage = new Map<string, CrawlEvidenceItem[]>();
  for (const [key, page] of [[INITIAL_PAGE, brief] as const, ...pages]) {
    const blocks = new Set(page.blocks.map(({ id }) => id));
    evidenceByPage.set(
      key,
      [...evidence.values()].filter(
        (fact) => fact.pagePath === page.path && blocks.has(fact.blockId),
      ),
    );
  }
  return { pages, pageOrder, evidenceByPage, brief, fallback, phase, workspace };
}

type HopPhase = 'intent' | 'approach' | 'grip' | 'press' | 'commit' | 'swap' | 'arrive';
interface HopView {
  phase: HopPhase;
  to: string;
  label: string;
  path: string;
  caption?: string;
}
interface Hop extends HopView {
  from: string;
  box: Box;
  element?: Element;
  time: number;
  swapStarted?: number;
  screenY?: number;
  arriveHeading?: number;
}

type Command =
  | { kind: 'hop'; key: string; element: Element; waited: number }
  | { kind: 'fragment'; token: DomToken; pin: boolean; waited: number };

interface Simulation {
  agents: Agent[];
  cam: ReturnType<typeof createCamera>;
  director: ReturnType<typeof createDirector>;
  mode: CameraMode;
  elapsed: number;
  verifiedWorkspace?: BusinessWorkspaceResponse;
  postHop: boolean;
  finalStarted?: number;
  lastFrame: number;
  command?: Command;
  hop?: Hop;
  visited: Set<string>;
  failed: Set<string>;
  harvestedIds: Set<string>;
  marks: Map<string, CanvasTokenBox>;
  pinnedElements: Map<string, Element>;
  pageKey?: string;
  page?: CrawlPreviewPage;
  pageAge: number;
  hintShown: boolean;
  pointer?: Vec2;
  clickPulse?: { point: Vec2; age: number };
  loupeId?: string;
}

function startSimulation(): Simulation {
  return {
    visited: new Set(),
    failed: new Set(),
    harvestedIds: new Set(),
    marks: new Map(),
    pinnedElements: new Map(),
    agents: [],
    cam: createCamera(),
    director: createDirector(),
    mode: 'auto',
    elapsed: 0,
    postHop: false,
    lastFrame: 0,
    pageAge: 0,
    hintShown: false,
  };
}

const emptyScan: ScannedDocument = {
  tokens: [],
  byBlockId: new Map(),
  byEvidenceId: new Map(),
  baselines: [],
  docHeight: 420,
  isLightSurface: true,
};

function standOff(box: Box, spider: Spider, width: number, height: number, forLink = false) {
  const { scale, body } = spider;
  const reach = CRAWLER_CFG.totalReach * scale;
  const center = box.x + box.width * 0.5;
  const side = body.x >= center ? 1 : -1;
  return {
    x: clamp(
      forLink ? center : center + side * Math.min(reach * 0.38, Math.max(24, box.width * 0.3)),
      25,
      Math.max(25, width - 25),
    ),
    y: clamp(box.y + box.height + reach * 0.42, 30, Math.max(30, height - 30)),
  };
}

interface UseCrawlerTourOptions {
  pipeline?: CrawlPipeline;
  showcaseEndsAt?: number;
  website?: string;
  events: readonly CrawlStreamEvent[];
  brief?: CrawlBrief;
  keepPatrolling?: boolean;
  onInteract?: () => void;
  onPinRead?: (text: string) => void;
}

export function useCrawlerTour({
  events,
  brief,
  keepPatrolling = false,
  pipeline,
  showcaseEndsAt,
  website,
  onInteract,
  onPinRead,
}: UseCrawlerTourOptions) {
  const initial = useMemo(() => makeInitialPage(brief), [brief]);
  const timeline = useMemo(() => readTimeline(events, initial), [events, initial]);
  const [currentPageKey, setCurrentPageKey] = useState<string>();
  const [activeBlock, setActiveBlock] = useState<{ id?: string; verified?: boolean }>();
  const [readingField, setReadingField] = useState<CrawlFieldKey>();
  const [harvested, setHarvested] = useState<DossierFact[]>([]);
  const [pins, setPins] = useState<SiteDossierPin[]>([]);
  const [sections, setSections] = useState<{ key: string; label: string }[]>([]);
  const [complete, setComplete] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [loupe, setLoupe] = useState<DomToken>();
  const [hopView, setHopView] = useState<HopView>();
  const [freshPath, setFreshPath] = useState(false);
  const [navCount, setNavCount] = useState(0);
  const [notice, setNotice] = useState<{ text: string; tone: 'warn' | 'hint'; ms: number }>();
  const [hud, setHud] = useState<string>();
  const [skipped, setSkipped] = useState(false);
  // Once the stream has filled the dossier, resuming the animation must not hide those facts.
  const [view, setView] = useState<'initial' | 'collapsed' | 'resumed'>('initial');
  const mobileCollapsed = view === 'collapsed';
  const [darkHabitat, setDarkHabitat] = useState(false);
  const [textPage, setTextPage] = useState<CrawlPreviewPage>();
  const [loadedSrcDoc, setLoadedSrcDoc] = useState('');
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.(REDUCED_MOTION).matches ?? false,
  );

  const [camera, setCameraView] = useState<{
    mode: CameraMode;
    focus: AgentId;
    size: number;
    dark: boolean;
    pulse: boolean;
  }>({ mode: 'auto', focus: '01', size: 3, dark: false, pulse: false });
  const instant = reducedMotion || skipped || mobileCollapsed;
  const pageKey =
    (!instant && timeline.fallback && timeline.brief.protocol !== 'brief' && !currentPageKey
      ? INITIAL_PAGE
      : currentPageKey && timeline.pages.has(currentPageKey)
        ? currentPageKey
        : timeline.pageOrder[0]) ?? INITIAL_PAGE;
  const page = timeline.pages.get(pageKey) ?? timeline.brief;
  const useIframe = Boolean(page.sanitizedHtml) && page !== textPage;
  // Start loading the next section while the leader approaches its link.
  // Preserve its DOM and render the same srcdoc when the camera switches over.
  const prepareFrame = useMemo(() => {
    const cache = new WeakMap<CrawlPreviewPage, { key: string; html: string }>();
    return (target?: CrawlPreviewPage) => {
      if (!target?.sanitizedHtml) return;
      const existing = cache.get(target);
      if (existing) return existing;
      const frame = {
        key: `${getPageKey(target)}:${darkHabitat}`,
        html: prepareMirrorSrcDoc(target, darkHabitat),
      };
      cache.set(target, frame);
      return frame;
    };
  }, [darkHabitat]);
  const mirror = useIframe ? prepareFrame(page) : undefined;
  const nextMirror =
    hopView && hopView.to !== pageKey && !instant
      ? prepareFrame(timeline.pages.get(hopView.to))
      : undefined;
  const preparedSrcDoc = mirror?.html ?? '';
  // A URL is not an invitation to scan the local brief while the server opens the site.
  const waitingForSite = Boolean(
    website?.trim() && page.protocol === 'brief' && !timeline.fallback,
  );
  const pageReady = !waitingForSite && (!useIframe || loadedSrcDoc === preparedSrcDoc);
  const committed = hopView && ['commit', 'swap'].includes(hopView.phase) ? hopView.to : undefined;
  const routeKey = (mobileCollapsed ? timeline.pageOrder.at(-1) : committed) ?? pageKey;
  const routePage = timeline.pages.get(routeKey) ?? page;
  const firstPage = timeline.pages.get(timeline.pageOrder[0] ?? '');
  const evidence = timeline.evidenceByPage.get(pageKey);

  const stageRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const rigRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLDivElement>(null);
  const lensMoveRef = useRef<HTMLDivElement>(null);
  const loupeProgressRef = useRef<HTMLDivElement>(null);
  const loupeMetaRef = useRef<HTMLSpanElement>(null);
  const simulation = useRef<Simulation>(startSimulation());
  const scannedRef = useRef(emptyScan);
  const live = useRef({
    timeline,
    page,
    pageKey,
    pins,
    onInteract,
    onPinRead,
    pipeline,
    showcaseEndsAt,
    website,
  });
  const refresh = useRef<() => void>(undefined);
  const marker = events[0];
  const previousMarker = useRef(marker);

  useLayoutEffect(() => {
    live.current = {
      timeline,
      page,
      pageKey,
      pins,
      onInteract,
      onPinRead,
      pipeline,
      showcaseEndsAt,
      website,
    };
  });

  useLayoutEffect(() => {
    if (previousMarker.current && previousMarker.current !== marker) {
      simulation.current = startSimulation();
      setLoadedSrcDoc('');
      setTextPage(undefined);
      setHud(undefined);
      setCurrentPageKey(undefined);
      setActiveBlock(undefined);
      setHarvested([]);
      setReadingField(undefined);
      setPins([]);
      setSections([]);
      setLoupe(undefined);
      setHopView(undefined);
      setNotice(undefined);
      setSkipped(false);
      setView('initial');
      setComplete(false);
      setVerifying(false);
      setNavCount(0);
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
    if (!mobileCollapsed) return;
    const mobile = window.matchMedia?.('(max-width: 640px)');
    if (!mobile) return;
    const expand = () => {
      if (!mobile.matches) setView('resumed');
    };
    mobile.addEventListener('change', expand);
    return () => mobile.removeEventListener('change', expand);
  }, [mobileCollapsed]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), notice.ms);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!freshPath || committed) return;
    const timer = setTimeout(() => setFreshPath(false), 600);
    return () => clearTimeout(timer);
  }, [freshPath, committed]);

  const recordSection = useCallback((nextKey: string, label: string) => {
    if (nextKey === INITIAL_PAGE) return;
    setSections((visited) =>
      visited.some(({ key }) => key === nextKey) ? visited : [...visited, { key: nextKey, label }],
    );
  }, []);

  const unpin = useCallback((index: number) => {
    const sim = simulation.current;
    const pin = live.current.pins[index];
    if (!pin) return;
    const id = `fragment:${pin.text}`;
    const element = sim.pinnedElements.get(id);
    sim.pinnedElements.delete(id);
    if (element && ![...sim.pinnedElements.values()].includes(element)) {
      element.classList.remove('crawl-spider-pinned');
    }
    sim.marks.delete(id);
    for (const agent of sim.agents) if (agent.active?.token.id === id) agent.active = undefined;
    if (sim.command?.kind === 'fragment' && sim.command.token.id === id) sim.command = undefined;
    setPins((previous) => previous.filter((item) => item !== pin));
    live.current.onInteract?.();
    refresh.current?.();
  }, []);

  const setCamera = useCallback((mode: CameraMode) => {
    const sim = simulation.current;
    sim.mode = mode;
    setCameraView((c) => ({ ...c, mode }));
    live.current.onInteract?.();
    refresh.current?.();
  }, []);

  const openMirror = useCallback(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc?.body?.hasChildNodes() || doc.readyState === 'loading') return false;
    revealMirrorContent(doc);
    if (!mirrorHasContent(doc)) return false;
    setLoadedSrcDoc(preparedSrcDoc);
    return true;
  }, [preparedSrcDoc]);

  // The iframe load event waits for every image. Start on the first laid-out
  // document with its styles applied, while the rest of the media streams in.
  useLayoutEffect(() => {
    if (!useIframe || pageReady) return;
    const iframe = iframeRef.current;
    // Keep the existing article view as a bounded alternative to a broken
    // mirror. Its blocks and evidence come from this exact page, never the brief.
    const fallback = setTimeout(() => setTextPage(page), 2800);
    const timer = setInterval(() => {
      const doc = iframe?.contentDocument;
      if (
        doc &&
        doc.readyState !== 'loading' &&
        doc.head?.querySelector('style[data-crawler-host]')
      ) {
        const waiting = Array.from(
          doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
        ).some(
          (link) =>
            !link.sheet &&
            !link.disabled &&
            (!link.media || doc.defaultView?.matchMedia(link.media).matches),
        );
        if (!waiting && openMirror()) clearInterval(timer);
      }
    }, 48);
    return () => {
      clearInterval(timer);
      clearTimeout(fallback);
    };
  }, [useIframe, pageReady, openMirror, page]);

  // Frame state lives in the simulation. React receives changes at navigation and read boundaries.
  useLayoutEffect(() => {
    if (waitingForSite) return;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    const rig = rigRef.current;
    if (!stage || !canvas) return;
    const iframe = iframeRef.current;
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    const sim = simulation.current;
    let doc: Document | undefined;
    try {
      doc = iframe?.contentDocument ?? undefined;
    } catch {
      // Treat an inaccessible iframe as unloaded.
    }
    const win = doc?.defaultView;
    const pointerRoot = useIframe ? doc : content;
    let width = 0;
    let height = 0;
    let dpr = 1;
    /** Stage pixels per iframe pixel: real sites lay out at 1280px and shrink to the stage. */
    let mirrorScale = 1;
    let context: CanvasRenderingContext2D | null = null;
    let overlayContext: CanvasRenderingContext2D | null = null;
    const cam = sim.cam;
    const scrollRoot = win ?? scroller;
    let measuredWorkspace: BusinessWorkspaceResponse | undefined;
    let zones = computeZones([], 420, 640, 360);
    let lastView = '';
    let lastBlock = '';
    let lastField: CrawlFieldKey | undefined;
    const leader = () => sim.agents[0]?.spider;
    const focused = () => sim.agents.find((a) => a.id === sim.director.focus) ?? sim.agents[0];
    function publishCamera(now: number) {
      const focus = sim.director.focus,
        mode = sim.mode,
        size = sim.agents.length,
        dark = !scannedRef.current.isLightSurface;
      const ms = now - (sim.director.reticleAt ?? -Infinity);
      const pulse = ms >= 0 && ms < 240;
      const key = [focus, mode, size, dark, pulse].join();
      if (key === lastView) return;
      lastView = key;
      setCameraView({ mode, focus, size, dark, pulse });
    }
    let frame = 0;
    let previous = 0;
    let inView = true;
    let disposed = false;
    let lastHud: string | undefined;
    let actualScroll = 0;
    let wasSettled: boolean | undefined;
    let wasVerifying: boolean | undefined;
    let measuredEvidence: readonly CrawlEvidenceItem[] | undefined;

    // Scroll is stored in stage pixels; the mirror window scrolls in its own (unscaled) pixels.
    function readScroll() {
      return useIframe
        ? win
          ? win.scrollY * mirrorScale
          : cam.scroll
        : (scroller?.scrollTop ?? 0);
    }

    function writeScroll(y: number) {
      if (useIframe) {
        const top = y / mirrorScale;
        if (win && (Math.abs(win.scrollY - top) > 0.25 || win.scrollX !== 0))
          win.scrollTo?.({ top, left: 0, behavior: 'instant' });
      } else if (scroller) {
        scroller.scrollTop = y;
      }
    }

    function contentOffset() {
      const rect = scroller?.getBoundingClientRect();
      return {
        x: useIframe ? (win?.scrollX ?? 0) * mirrorScale : -(rect?.left ?? 0),
        y: readScroll() * (useIframe ? 1 : cam.zoom) - (useIframe ? 0 : (rect?.top ?? 0)),
      };
    }

    /** Lays the mirror out at a virtual desktop width, then scales it back onto the stage. */
    function applyMirrorScale() {
      if (!iframe) return;
      const scaled = mirrorScale < 1;
      iframe.style.width = scaled ? `${VIRTUAL_DESKTOP_WIDTH}px` : '';
      iframe.style.height = scaled ? `${100 / mirrorScale}%` : '';
      iframe.style.transformOrigin = scaled ? '0 0' : '';
      iframe.style.transform = scaled ? `scale(${mirrorScale})` : '';
      if (scaled) iframe.dataset.mirrorScale = mirrorScale.toFixed(4);
      else delete iframe.dataset.mirrorScale;
    }

    function updateHud(value: string) {
      if (lastHud !== value) {
        lastHud = value;
        setHud(value);
      }
    }

    function verifyPage() {
      const { timeline, page } = live.current;
      const ws = timeline.workspace;
      if (!ws) return;
      // A brief-only response can contain profile defaults, not evidence from a site.
      if (timeline.fallback === 'no_website' && !timeline.pages.size) {
        sim.verifiedWorkspace = ws;
        return;
      }
      const arrived = [...timeline.evidenceByPage.values()].flat();
      const values = synthFromWorkspace(ws, arrived, instant ? 3 : sim.agents.length);
      const items = synthItems(values, page.path);
      const offset = contentOffset();
      const matches =
        doc?.body && page.protocol !== 'brief'
          ? matchEvidenceRanges(doc, items, { scale: mirrorScale })
          : content && page.protocol !== 'brief'
            ? matchEvidenceRanges(content.ownerDocument, items, {
                root: content,
                zoom: cam.zoom,
                offsetX: offset.x,
                offsetY: offset.y,
              })
            : new Map<string, DomToken>();
      const facts = items.map((item) => withSource(item, matches.get(item.id)));
      if (instant) {
        setHarvested(facts);
        return;
      }
      sim.verifiedWorkspace = ws;
      for (const [i, fact] of facts.entries()) {
        const a = sim.agents.find((a) => a.id === values[i]?.owner);
        if (
          !a ||
          sim.harvestedIds.has(fact.id) ||
          sim.agents.some((other) => other.active?.facts.some((f) => f.id === fact.id))
        )
          continue;
        const token = matches.get(fact.id) ?? anchorToken(fact, a.anchor);
        a.queue.push(mission('verify', token, 1.15, fact));
      }
    }
    function measure() {
      const current = live.current;
      measuredEvidence = current.timeline.evidenceByPage.get(current.pageKey);
      width = stage?.clientWidth || scroller?.clientWidth || 640;
      height = stage?.clientHeight || scroller?.clientHeight || 360;
      dpr = Math.min((window.devicePixelRatio || 1) * CAMERA.overscan, 2.75);
      const pageEvidence = measuredEvidence ?? [];
      mirrorScale = mirrorScaleFor(width, useIframe ? current.page.renderMode : undefined);
      applyMirrorScale();
      if (!pageReady) return;
      scannedRef.current = doc?.body
        ? scanIframeDocument(doc, current.page, pageEvidence, darkHabitat, mirrorScale)
        : scroller && content
          ? scanFallbackArticle(scroller, content, pageEvidence, cam.zoom)
          : emptyScan;
      const scan = scannedRef.current;
      zones = computeZones(scan.tokens, Math.max(height, scan.docHeight), width, height);
      const size = squadSize(
        width,
        current.page.protocol === 'brief' ? 'brief_dom' : current.page.renderMode,
        instant,
      );
      const oldSize = sim.agents.length;
      sim.agents = AGENT_IDS.slice(0, size).map((id, i) => {
        const agent = sim.agents[i];
        if (!agent) return makeAgent(id, zones, sim.postHop, readScroll());
        if (agent.spider.scale !== squadScale(width)) {
          agent.spider = squadSpider(id, agent.spider.body, width);
        }
        return agent;
      });
      if (!sim.agents.some((a) => a.id === sim.mode)) sim.mode = 'auto';
      if (!sim.agents.some((a) => a.id === sim.director.focus))
        sim.director = createDirector(sim.lastFrame);
      if (oldSize !== size) {
        sim.verifiedWorkspace = undefined;
        for (const a of sim.agents) a.queue = a.queue.filter((m) => m.kind !== 'verify');
      }
      assignPage(sim.agents, zones, scan, pageEvidence, sim.harvestedIds, height);
      measuredWorkspace = current.timeline.workspace;
      if (instant && measuredWorkspace) verifyPage();
      publishCamera(sim.lastFrame);
      if (current.pageKey === current.timeline.pageOrder[0]) {
        const tokens = scannedRef.current.tokens.filter(({ kind }) => kind === 'link');
        const links = doc?.body
          ? [...doc.body.querySelectorAll(ANCHOR_SELECTOR)].map((element) => ({
              href: readAnchorHref(element),
              text: element.textContent?.trim() ?? '',
            }))
          : tokens;
        setNavCount(matchedSectionLinks(current.page, [...current.page.blocks, ...links]));
      }
      if (!canvas || !width || !height) return;
      const pixelWidth = Math.round(width * dpr);
      const pixelHeight = Math.round(height * dpr);
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      context = canvas.getContext('2d');
      if (overlay) {
        if (overlay.width !== pixelWidth) overlay.width = pixelWidth;
        if (overlay.height !== pixelHeight) overlay.height = pixelHeight;
        overlayContext = overlay.getContext('2d');
      }
    }

    function resume() {
      if (!frame && !instant && !document.hidden && inView) {
        previous = 0;
        frame = requestAnimationFrame(tick);
      }
    }

    function refreshPage() {
      if (
        live.current.timeline.evidenceByPage.get(live.current.pageKey) !== measuredEvidence ||
        live.current.timeline.workspace !== measuredWorkspace
      )
        measure();
      if (instant) draw();
      else resume();
    }

    function hideLoupe() {
      if (sim.loupeId !== undefined) {
        sim.loupeId = undefined;
        setLoupe(undefined);
      }
    }

    function clearMissions() {
      for (const a of sim.agents) {
        a.active = undefined;
        a.queue = [];
      }
      setReadingField(undefined);
      setActiveBlock(undefined);
      lastBlock = '';
      lastField = undefined;
      hideLoupe();
    }

    function setHopPhase(hop: Hop, phase: HopPhase) {
      if (phase === 'press') cam.vZoom += CAMERA.pressKick * CAMERA.omegaZoom * 2;
      hop.phase = phase;
      hop.time = 0;
      setHopView({ phase, to: hop.to, label: hop.label, path: hop.path });
    }

    function clearHop() {
      sim.hop?.element?.classList.remove('crawl-spider-link-arm');
      sim.hop = undefined;
      setHopView(undefined);
    }

    function beginHop(key: string, clicked?: Element) {
      const current = live.current;
      const next = current.timeline.pages.get(key);
      if (!next || key === current.pageKey || sim.failed.has(key)) return;
      if (clicked) setNotice(undefined);
      const root = useIframe ? doc?.body : (content ?? undefined);
      const offset = contentOffset();
      const link = findLinkTarget(root, current.page.url, next.url, offset, clicked, mirrorScale);
      const menuRect = root
        ?.querySelector('nav, header, [role="navigation"]')
        ?.getBoundingClientRect();
      const menu = menuRect ? rectToBox(menuRect, mirrorScale) : undefined;
      const fallback = { x: width * 0.5 - 30, y: readScroll() + 28, width: 60, height: 16 };
      const rawRect =
        link?.box ??
        (menu?.width && menu.height
          ? {
              ...fallback,
              y: menu.y + offset.y + Math.min(menu.height, 24),
              x: menu.x + offset.x + menu.width * 0.5 - 30,
            }
          : fallback);
      const rect = useIframe || rawRect === fallback ? rawRect : localBox(rawRect, cam.zoom);
      const focusWidth = Math.min(rect.width, 85 * (leader()?.scale ?? 1));
      const box = {
        ...rect,
        x: rect.x + (rect.width - focusWidth) * 0.5,
        width: focusWidth,
        height: Math.min(rect.height, 30),
      };
      const label =
        current.pageKey === INITIAL_PAGE && current.timeline.fallback && !link
          ? 'Оригинал сайта'
          : sectionName(next, (clicked ?? link?.element)?.textContent ?? undefined);
      if (instant) {
        recordSection(key, label);
        setCurrentPageKey(key);
        return;
      }
      clearMissions();
      sim.verifiedWorkspace = undefined;
      setComplete(false);
      setVerifying(false);
      const hop: Hop = {
        from: current.pageKey,
        to: key,
        label,
        path: decodedPath(next.path),
        phase: 'intent',
        time: 0,
        box,
        element: link?.element,
      };
      sim.hop = hop;
      setHopPhase(hop, 'intent');
    }

    function arrive(hop: Hop) {
      const spider = leader();
      writeScroll(0);
      Object.assign(cam, createCamera());
      if (spider) {
        if (hop.screenY !== undefined) shiftSpiderY(spider, hop.screenY - spider.body.y);
        markArrival(spider);
        hop.arriveHeading = spider.heading;
      }
      recordSection(hop.to, hop.label);
      setHopPhase(hop, 'arrive');
    }

    function advanceHop(hop: Hop, dt: number, now: number) {
      hop.time += dt;
      const spider = leader();
      const center = { x: hop.box.x + hop.box.width * 0.5, y: hop.box.y + hop.box.height * 0.5 };
      switch (hop.phase) {
        case 'intent':
          if (spider) {
            facePoint(spider, center, Math.min(1, dt * 10));
            updateSpider(spider, spider.body, 0);
          }
          if (hop.time >= 0.2) setHopPhase(hop, 'approach');
          break;
        case 'approach': {
          const target =
            spider && standOff(hop.box, spider, width, scannedRef.current.docHeight, true);
          if (!spider || !target || distance(spider.body, target) < 13) {
            hop.element?.classList.add('crawl-spider-link-arm');
            setHopPhase(hop, 'grip');
          } else if (hop.time > 1.4) {
            const delta = subtract(target, spider.body);
            const remaining = Math.max(0.12, 2.1 - hop.time);
            const speed = Math.min(1 / remaining, 1000 / Math.hypot(delta.x, delta.y));
            stepSpiderWithVelocity(spider, { x: delta.x * speed, y: delta.y * speed }, dt);
          } else {
            updateSpider(spider, target, dt, { speedMultiplier: 1.6 });
          }
          break;
        }
        case 'grip':
          if (hop.time >= 0.22) setHopPhase(hop, 'press');
          break;
        case 'press':
          if (hop.time >= 0.06) {
            setFreshPath(true);
            setHopPhase(hop, 'commit');
          }
          break;
        case 'commit':
          if (hop.time >= 0.1) setHopPhase(hop, 'swap');
          break;
        case 'swap':
          if (hop.swapStarted === undefined && hop.time >= 0.14) {
            hop.swapStarted = now;
            if (spider)
              hop.screenY = clamp(spider.body.y - readScroll(), 40, Math.max(40, height - 36));
            hop.element?.classList.remove('crawl-spider-link-arm');
            setLoadedSrcDoc('');
            setCurrentPageKey(hop.to);
          } else if (hop.swapStarted !== undefined) {
            const wait = now - hop.swapStarted;
            if (wait >= 4000) {
              sim.failed.add(hop.to);
              clearHop();
              setFreshPath(false);
              setCurrentPageKey(hop.from);
              setNotice({ text: 'Раздел не открылся — продолжаю здесь', tone: 'warn', ms: 2000 });
            } else if (wait >= 900 && !hop.caption) {
              hop.caption = `Открываю ${hop.path}…`;
              setHopView((view) => view && { ...view, caption: hop.caption });
            }
          }
          break;
        case 'arrive':
          if (spider && hop.arriveHeading !== undefined) {
            spider.heading = hop.arriveHeading + 0.25 * Math.sin((hop.time / 0.32) * Math.PI * 2);
            updateSpider(spider, spider.body, dt);
          }
          if (hop.time >= 0.32) clearHop();
          break;
      }
    }

    function pinFragment(token: DomToken, path: string) {
      const current = live.current;
      if (!current.pins.some((pin) => pin.text === token.text)) {
        setPins((items) =>
          items.length >= MAX_PINS ? items : [...items, { text: token.text, path }],
        );
      }
      token.element?.classList.add('crawl-spider-pinned');
      if (token.element) sim.pinnedElements.set(token.id, token.element);
      sim.marks.set(token.id, toCanvas(token, { user: true, harvested: true }));
      current.onPinRead?.(token.text);
    }

    function handleClick(event: Event) {
      // An iframe's Element constructor belongs to a different realm.
      const node = event.target as Node | null;
      const target = node?.nodeType === 1 ? (node as Element) : node?.parentElement;
      if (!target) return;
      const anchor = target.closest(ANCHOR_SELECTOR);
      const element =
        anchor ??
        target.closest(
          'p, li, h1, h2, h3, h4, td, th, [data-crawl-id], span, .tn-atom[field^="tn_text_"]',
        );
      if (!element) return;
      event.preventDefault();
      if (skipped) return;
      const current = live.current;
      current.onInteract?.();
      const href = anchor && readAnchorHref(anchor);
      if (href && isExternalLink(href, current.page.url)) {
        setNotice({ text: 'Внешние ссылки не открываю', tone: 'warn', ms: 1800 });
        if (!/^(mailto|tel):/i.test(href)) return;
      }
      if (sim.hop?.phase === 'swap' || sim.hop?.phase === 'commit') return;
      if (sim.hop) {
        clearHop();
        assignPage(
          sim.agents,
          zones,
          scannedRef.current,
          measuredEvidence ?? [],
          sim.harvestedIds,
          height,
        );
      }
      if (href && !href.startsWith('#')) {
        const resolved = resolveLink(href, current.page.url);
        if (isWebLink(resolved)) {
          const key = linkKey(resolved);
          if (key !== current.pageKey && current.timeline.pages.has(key) && !sim.failed.has(key)) {
            if (instant) beginHop(key, element);
            else {
              sim.command = { kind: 'hop', key, element, waited: 0 };
              setNotice({ text: 'Перейду по ссылке после чтения', tone: 'hint', ms: 1800 });
              resume();
            }
            return;
          }
          if (key !== current.pageKey) {
            setNotice({ text: 'Этот раздел вне быстрого обхода', tone: 'warn', ms: 1800 });
          }
        }
      }
      const bounds = element.getBoundingClientRect();
      const point =
        'clientX' in event
          ? { x: event.clientX as number, y: (event as MouseEvent).clientY }
          : { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      const offset = contentOffset();
      const token = readClickedFragment(element, point, offset, mirrorScale);
      if (!token) return;
      if (!useIframe) {
        token.box = localBox(token.box, cam.zoom);
        token.lineBox = token.box;
      }
      const pin = token.text.length >= 12;
      if (
        pin &&
        current.pins.length >= MAX_PINS &&
        !current.pins.some((item) => item.text === token.text)
      ) {
        setNotice({ text: 'Можно выделить до 5 фрагментов', tone: 'warn', ms: 1800 });
        return;
      }
      if (instant) {
        if (pin) pinFragment(token, current.page.path);
        draw();
      } else {
        sim.clickPulse = { point: pointerPoint(point), age: 0 };
        sim.command = { kind: 'fragment', token, pin, waited: 0 };
        resume();
      }
    }

    function overrideScroll() {
      live.current.onInteract?.();
      if (instant) return;
      cam.userOverrideUntil = (sim.lastFrame || performance.now()) + CAMERA.userOverrideMs;
      resume();
    }
    function handleKey(event: Event) {
      if (
        [
          'PageUp',
          'PageDown',
          ' ',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'Home',
          'End',
        ].includes((event as KeyboardEvent).key)
      )
        overrideScroll();
      if (
        (event as KeyboardEvent).key === 'Enter' &&
        (event.target as Element)?.closest(ANCHOR_SELECTOR)
      ) {
        handleClick(event);
      }
    }

    function handleFocus() {
      live.current.onInteract?.();
    }

    function pointerPoint(point: Vec2) {
      // Pointer coordinates arrive in iframe pixels; spider space is the scaled stage.
      if (useIframe)
        return {
          x: point.x * mirrorScale + (win?.scrollX ?? 0) * mirrorScale,
          y: point.y * mirrorScale + readScroll(),
        };
      const rect = stage?.getBoundingClientRect();
      const local = unproject(
        { x: point.x - (rect?.left ?? 0), y: point.y - (rect?.top ?? 0) },
        cam,
        width,
        height,
      );
      return { ...local, y: local.y + readScroll() };
    }
    function handlePointer(event: Event) {
      const { clientX: x, clientY: y } = event as MouseEvent;
      sim.pointer = pointerPoint({ x, y });
    }

    function storeFacts(a: Agent, m: Mission, now: number) {
      m.verified = true;
      a.harvestedAt = now;
      for (const fact of m.facts) sim.harvestedIds.add(fact.id);
      setHarvested((items) => [...items, ...m.facts]);
      sim.marks.set(m.token.id, { ...toCanvas(m.token, scanForVisit(m)), owner: a.id });
    }
    function processCommand(dt: number, canHop: boolean) {
      const command = sim.command;
      if (!command) return;
      if (command.kind === 'hop') {
        if (!canHop) return;
        sim.command = undefined;
        beginHop(command.key, command.element);
        return;
      }
      command.waited += dt;
      const point = centerOf(command.token.box);
      const score = (a: Agent) => {
        const [lo, hi] = zones[a.id];
        const busy = a.active && !a.active.verified && (a.active.user || a.active.facts.length);
        return (
          (busy ? 1e6 : 0) +
          distance(point, a.spider.body) +
          (point.y >= lo && point.y <= hi ? 0 : 0.01)
        );
      };
      const a = sim.agents.filter((a) => a.landed).sort((a, b) => score(a) - score(b))[0];
      if (!a) return;
      const old = a.active;
      if (old && !old.verified && (old.facts.length || old.user)) {
        if (command.waited < 0.4 && old.lockTime) return;
        if (!old.user)
          a.queue.unshift(mission(old.kind, old.token, old.readDuration, ...old.facts));
      }
      sim.command = undefined;
      a.active = { ...mission('pin', command.token, 1.05), user: true, pin: command.pin };
    }
    // The squad can approach concurrently. Reserve the next close-up before starting
    // an off-camera read so a third simultaneous lock cannot exhaust its 1.2s hold.
    function waitingForShot(a: Agent, now: number) {
      const d = sim.director;
      if (sim.mode !== 'auto' || cam.userOverrideUntil > now || d.focus === a.id) return false;
      const current = focused();
      const earliest = Math.max(
        d.shotStartedAt + DIRECTOR.MIN_SHOT_MS,
        d.hardHoldUntil,
        (current?.harvestedAt ?? -Infinity) + DIRECTOR.POST_HARVEST_MS,
      );
      const active = current?.active;
      if (earliest > now + 250 || (active?.facts.length && !active.verified)) return true;
      return sim.agents.some((other) => {
        const m = other.active;
        return (
          other !== a &&
          ((m?.facts.length && !m.verified) || other.queue.some((job) => job.facts.length))
        );
      });
    }
    function advanceAgent(a: Agent, dt: number, now: number, remaining: number) {
      if (!deploy(a, dt, a.landed ? 0 : readScroll())) return;
      const done = live.current.timeline.phase === 'done';
      if (a.queue.length && a.active?.kind === 'patrol') a.active = undefined;
      if (!a.active) {
        if (a.queue[0]?.kind === 'verify' && remaining < 1.95) a.queue = [];
        a.active = nextMission(a, done);
      }
      const m = a.active;
      if (!m) return;
      if (!m.arrived) {
        if (!approach(a, m, sim.agents, sim.director.focus, scannedRef.current, width, dt)) return;
        m.arrived = true;
      } else if (a.spider.legs.some((leg) => !leg.stance)) {
        stepSpiderWithVelocity(a.spider, { x: 0, y: 0 }, dt);
      } else ageSpiderEffects(a.spider, dt);
      if (m.facts.length) {
        if (!m.lockTime && waitingForShot(a, now)) return;
        const { focus, cut } = sim.director;
        const visible = focus === a.id && (!cut || now - cut.t0 >= cut.duration * 0.85);
        Object.assign(m, readingStep(m, dt, now, visible));
        if (!m.verified && m.lockTime >= m.readDuration * 0.52) storeFacts(a, m, now);
      } else m.lockTime += dt;
      if (m.lockTime < m.readDuration) return;
      if (m.pin && !m.verified) {
        m.verified = true;
        pinFragment(m.token, live.current.page.path);
      }
      if (!m.pin || m.lockTime >= m.readDuration + 0.36) a.active = undefined;
    }
    function regroup(dt: number) {
      const lead = leader();
      if (!lead || !sim.hop) return;
      for (const a of sim.agents.slice(1)) {
        if (sim.hop.phase === 'arrive') {
          deploy(a, dt, readScroll());
          continue;
        }
        if (!a.landed || sim.hop.phase === 'swap' || sim.hop.phase === 'commit') continue;
        const destination = {
          x: a.anchor.x,
          y: clamp(a.anchor.y, readScroll() + 50, readScroll() + height - 50),
        };
        const delta = subtract(destination, a.spider.body);
        stepSpiderWithVelocity(
          a.spider,
          multiply(delta, Math.min(6, 1 / Math.max(0.1, 1.2 - sim.hop.time))),
          dt,
        );
        facePoint(a.spider, lead.body, 0.3);
        a.spider.heading += 0.024 * Math.sin(sim.pageAge * 4);
      }
    }
    function formation(dt: number, now: number) {
      if (sim.finalStarted === undefined) {
        clearMissions();
        sim.finalStarted = now;
      }
      const left = Math.max(0.08, 1 - (now - sim.finalStarted) / 1000);
      for (const a of sim.agents) {
        a.landed = true;
        a.age = 1;
        const offset = a.id === '01' ? 0 : a.id === '02' ? -0.22 : 0.22;
        const goal = { x: width * (0.5 + offset), y: height * 0.5 };
        const delta = subtract(goal, a.spider.body);
        stepSpiderWithVelocity(a.spider, multiply(delta, 1 / left), dt);
        a.spider.heading = -Math.PI / 2;
        a.spider.angularVelocity = 0;
        updateSpider(a.spider, a.spider.body, 0);
      }
    }
    function updateCamera(dt: number, now: number) {
      const phase = sim.hop?.phase;
      const link =
        phase === 'grip' || phase === 'press' || phase === 'commit' ? sim.hop?.box : undefined;
      const final = sim.finalStarted !== undefined;
      const maxScroll = Math.max(0, scannedRef.current.docHeight - height);
      const shots = sim.agents.map((a) =>
        planShot(
          a,
          width,
          height,
          maxScroll,
          dt,
          a.id === '01' ? link : undefined,
          final ? { x: width / 2, y: height / 2 } : undefined,
        ),
      );
      const userOverride = cam.userOverrideUntil > now;
      const resume = cam.userOverrideUntil > 0 && !userOverride;
      if (resume) cam.userOverrideUntil = 0;
      sim.director = stepDirector(
        sim.director,
        {
          shots,
          mode: sim.mode,
          cam,
          height,
          final,
          userOverride,
          resume,
          pinOwner: sim.agents.find((a) => a.active?.user)?.id,
          hopping: !!sim.hop,
        },
        now,
      );
      const shot = shots.find((s) => s.id === sim.director.focus);
      if (!shot || !rig) return;
      if (userOverride) {
        actualScroll = readScroll();
        Object.assign(cam, createCamera(), {
          scroll: actualScroll,
          userOverrideUntil: cam.userOverrideUntil,
        });
      } else {
        if (phase === 'swap') {
          Object.assign(cam, createCamera(), { scroll: readScroll() });
        } else stepCamera(cam, shot.goal, dt, now, sim.director.cut);
        writeScroll(clamp(cam.scroll, 0, maxScroll));
        actualScroll = readScroll();
        if (Math.abs(actualScroll - cam.scroll) > 1) {
          cam.scroll = actualScroll;
          cam.vScroll = 0;
        }
      }
      rig.style.transform = rigTransform(cam, width, height);
      publishCamera(now);
    }
    function syncReading(m: Mission | undefined) {
      const field = m?.verified ? undefined : m?.facts[0]?.fieldKey;
      if (lastField !== field) {
        setReadingField(field);
        lastField = field;
      }
      const id = m?.lockTime ? m.token.blockId : undefined;
      const key = id ? id + String(m?.verified) : '';
      if (lastBlock !== key) {
        lastBlock = key;
        setActiveBlock({ id, verified: m?.verified });
      }
      updateLoupe(m);
    }

    let loupeMeasure: { token: DomToken; left: number; width: number } | undefined;
    function updateLoupe(visit: Mission | undefined) {
      const band = loupeRef.current;
      if (!visit?.lockTime || !band || sim.hop) {
        hideLoupe();
        return;
      }
      const { token } = visit;
      if (sim.loupeId !== token.id) {
        sim.loupeId = token.id;
        setLoupe(token);
      }
      const progress = clamp(visit.lockTime / visit.readDuration, 0, 1);
      if (band.dataset.dark !== String(!scannedRef.current.isLightSurface))
        band.dataset.dark = String(!scannedRef.current.isLightSurface);
      const lens = lensMoveRef.current;
      if (lens && loupeMeasure?.token !== token) {
        const mark = lens.querySelector('mark');
        if (mark?.textContent?.startsWith(token.text)) {
          loupeMeasure = { token, left: mark.offsetLeft, width: mark.offsetWidth || 80 };
        }
      }
      if (lens && loupeMeasure) {
        // The capsule is parked bottom-left: keep the read token centered inside `.lensClip`.
        const clipWidth = lens.parentElement?.clientWidth || band.clientWidth * 0.55;
        const x =
          clipWidth * 0.46 - (loupeMeasure.left + loupeMeasure.width * (0.2 + 0.65 * progress));
        lens.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      }
      if (loupeProgressRef.current) {
        loupeProgressRef.current.style.transform = `scaleX(${progress.toFixed(3)})`;
      }
      const meta = loupeMetaRef.current;
      if (meta?.firstElementChild && meta.lastElementChild) {
        const readout = buildLoupeReadout(scanForVisit(visit), progress);
        if (meta.firstElementChild.textContent !== readout.text)
          meta.firstElementChild.textContent = readout.text;
        if (meta.lastElementChild.textContent !== readout.percent)
          meta.lastElementChild.textContent = readout.percent;
        if (readout.tone) meta.dataset.tone = readout.tone;
        else delete meta.dataset.tone;
      }
    }

    function scanForVisit(visit: Mission) {
      return {
        token: visit.token,
        field: visit.facts[0]?.fieldKey,
        source: visit.facts[0]?.source,
        label: visit.facts[0]?.label,
        locked: visit.lockTime > 0,
        harvested: visit.verified,
        user: visit.user,
      };
    }

    function toCanvas(
      token: DomToken,
      info: Omit<Parameters<typeof buildCanvasChipText>[0], 'token'>,
    ): CanvasTokenBox {
      const chip = buildCanvasChipText({ token, ...info });
      return {
        id: token.id,
        box: token.box,
        tagLabel: chip.label,
        entity: info.source === 'synth',
        telemetry: chip.status,
        harvested: info.harvested,
        locked: info.locked,
        mode: info.user ? (info.harvested ? 'pinned' : 'user') : 'read',
        dashed: info.user && !info.harvested,
        accent: info.field ? 'coral' : token.accent,
      };
    }

    function renderAgent(agent: Agent): DrawAgent {
      const { spider, active: visit, id } = agent;
      const hop = id === '01' ? sim.hop : undefined;
      let activeToken: CanvasTokenBox | undefined;
      let pressDepth: number | undefined;
      if (hop && hop.phase !== 'arrive' && hop.swapStarted === undefined) {
        const approach = hop.phase === 'intent' || hop.phase === 'approach';
        const pressAge =
          hop.phase === 'press'
            ? hop.time
            : hop.phase === 'commit'
              ? hop.time + 0.06
              : hop.phase === 'swap'
                ? hop.time + 0.16
                : undefined;
        const pressure =
          pressAge === undefined ? 0 : clamp(1 - Math.abs(pressAge - 0.08) / 0.08, 0, 1);
        pressDepth = 3 * pressure;
        if (!approach) {
          facePoint(
            spider,
            { x: hop.box.x + hop.box.width / 2, y: hop.box.y + hop.box.height / 2 },
            1,
          );
          gripLink(
            spider,
            { x: hop.box.x - 3, y: hop.box.y - 2 },
            {
              x: hop.box.x + hop.box.width + 3,
              y: hop.box.y + hop.box.height + 2,
            },
          );
        }
        activeToken = {
          id: 'section-link',
          box: hop.box,
          tagLabel: approach
            ? hop.element
              ? `Ссылка · ${hop.label}`
              : hop.from === INITIAL_PAGE
                ? 'Оригинал сайта'
                : 'Раздел из карты сайта'
            : `Переход → ${hop.path}`,
          telemetry: approach ? 'иду к ссылке' : 'нажимаю',
          mode: 'hop',
          dashed: approach,
          locked: !approach,
          lockAge: hop.phase === 'grip' ? hop.time : 1,
          pressAge,
          pressAlpha: pressAge === undefined ? undefined : 0.06 + 0.12 * pressure,
        };
      } else if (visit && !hop) {
        activeToken = toCanvas(visit.token, scanForVisit(visit));
        activeToken.lockAge = visit.lockTime;
        if (visit.lockTime) {
          const box = visit.token.lineBox;
          activeToken.beamTarget = {
            x: box.x + box.width * clamp(visit.lockTime / visit.readDuration, 0, 1),
            y: box.y + box.height / 2,
          };
        }
      }
      if (activeToken) activeToken.owner = id;
      return {
        id,
        spider,
        role: roleOf(id, sim.agents.length),
        activeToken,
        pressDepth,
        thread: id !== '01' ? clamp(1 - (agent.age - RAPPEL_S) / 0.3, 0, 1) : undefined,
        holding: visit?.holdAt !== undefined,
        regroup: sim.hop?.phase === 'commit',
        final: sim.finalStarted !== undefined,
      };
    }
    function draw() {
      if (!context) return;
      const agents = sim.agents
        .filter((a) => a.id === '01' || (a.age >= 0 && sim.hop?.phase !== 'swap'))
        .map(renderAgent);
      const scene = {
        width,
        height,
        scroll: instant ? readScroll() : actualScroll,
        dpr,
        lightSurface: scannedRef.current.isLightSurface,
        harvestedTokens: [...sim.marks.values()],
        clickPulse: sim.clickPulse,
        idleLookAt: sim.pointer,
      };
      drawScene(context, agents, scene, sim.director.focus);
      if (overlayContext && !instant)
        drawOverlay(
          overlayContext,
          agents,
          scene,
          cam,
          sim.director.focus,
          sim.lastFrame,
          sim.director.reticleAt,
        );
    }

    function tick(now: number) {
      frame = 0;
      if (document.hidden || !inView) return;
      const dt = previous ? clamp((now - previous) / 1000, 0, 0.032) : 0;
      previous = sim.lastFrame = now;
      if (!sim.elapsed && !sim.pageAge && sim.director.shotStartedAt === 0)
        sim.director = createDirector(now);
      const {
        timeline: current,
        pageKey: key,
        page: activePage,
        showcaseEndsAt,
        pipeline,
        website,
      } = live.current;
      sim.elapsed += dt;
      sim.pageAge += dt;
      if (sim.clickPulse) {
        sim.clickPulse.age += dt;
        if (sim.clickPulse.age > 0.3) sim.clickPulse = undefined;
      }
      const remaining =
        showcaseEndsAt === undefined
          ? Infinity
          : (showcaseEndsAt - Date.now() - DIRECTOR.FINAL_SHOT_MS) / 1000;
      const final = remaining <= 0;
      const pending = (k: string) =>
        current.evidenceByPage.get(k)?.some((f) => !sim.harvestedIds.has(f.id));
      const next = current.pageOrder.find(
        (k) => k !== key && !sim.failed.has(k) && (!sim.visited.has(k) || pending(k)),
      );
      const dwell = pageDwellTarget(current.pageOrder.length);
      if (!final) sim.finalStarted = undefined;
      if (sim.hop) {
        regroup(dt);
        advanceHop(sim.hop, dt, now);
      } else {
        if (!sim.visited.has(key)) {
          sim.visited.add(key);
          recordSection(key, sectionName(activePage));
        }
        const canHop =
          sim.pageAge >= dwell &&
          !(sim.director.reason === 'pin' && now < sim.director.hardHoldUntil) &&
          !pending(key) &&
          !sim.agents.some((a) => a.active?.kind === 'evidence' || a.active?.user);
        processCommand(dt, canHop);
        if (current.phase === 'error') {
          if (!wasSettled) clearMissions();
        } else if (final && !sim.command && !sim.agents.some((a) => a.active?.user)) {
          formation(dt, now);
        } else if (!sim.hop) {
          if (next && canHop && !sim.command) beginHop(next);
          else {
            if (
              !next &&
              !pending(key) &&
              sim.pageAge >= dwell &&
              current.workspace &&
              sim.verifiedWorkspace !== current.workspace
            )
              verifyPage();
            for (const a of sim.agents) advanceAgent(a, dt, now, remaining);
          }
        }
      }
      updateCamera(dt, now);
      const active = focused()?.active;
      syncReading(active);
      draw();
      // SSE can finish several sections ahead of the camera. Keep the dossier
      // collecting until the last reading and workspace verification finish.
      const checkedPages =
        !sim.command && !sim.hop && !next && !pending(key) && sim.pageAge >= dwell;
      const checking = checkedPages && (current.phase === 'extracting' || current.phase === 'done');
      if (checking !== wasVerifying) {
        wasVerifying = checking;
        setVerifying(checking);
      }
      const settled =
        current.phase === 'error' ||
        (current.phase === 'done' &&
          checkedPages &&
          !sim.agents.some((a) => a.active?.facts.length || a.queue.some((m) => m.facts.length)));
      if (
        !sim.hintShown &&
        key === current.pageOrder[0] &&
        sim.pageAge >= 2.5 &&
        !sim.hop &&
        !active?.facts.length &&
        !active?.user &&
        current.phase !== 'done'
      ) {
        sim.hintShown = true;
        setNotice({ text: 'Нажмите на фразу — я добавлю её в бриф', tone: 'hint', ms: 4000 });
      }
      if (settled !== wasSettled) {
        wasSettled = settled;
        setComplete(settled);
      }
      updateHud(
        buildHudStatus({
          phase: settled ? current.phase : checking ? 'extracting' : 'scanning',
          brief: activePage.protocol === 'brief' && !!current.fallback,
          facts: sim.harvestedIds.size,
          scan: active ? scanForVisit(active) : undefined,
          section: sim.hop?.label,
          arrived: sim.hop?.phase === 'arrive',
          callsign: sim.director.focus,
          pipeline: settled ? pipeline : undefined,
          final,
          waiting: key === INITIAL_PAGE && !current.fallback && !!website,
          slow: sim.elapsed > 2.5,
          host: key === INITIAL_PAGE && website ? resolveLink(website, '')?.host : undefined,
          blocked: key === INITIAL_PAGE && current.fallback === 'blocked',
        }),
      );
      const busy = sim.agents.some(
        (a) => a.active?.user || a.active?.facts.length || a.queue.length,
      );
      if (
        !settled ||
        keepPatrolling ||
        showcaseEndsAt ||
        busy ||
        sim.command ||
        sim.clickPulse ||
        cam.userOverrideUntil ||
        sim.director.cut
      )
        frame = requestAnimationFrame(tick);
    }
    if (
      sim.pageKey !== pageKey ||
      sim.page?.sanitizedHtml !== page.sanitizedHtml ||
      sim.page?.url !== page.url
    ) {
      sim.page = page;
      sim.pageKey = pageKey;
      sim.pageAge = 0;
      sim.postHop = sim.hop?.phase === 'swap';
      sim.marks.clear();
      sim.pinnedElements.clear();
      clearMissions();
      sim.agents = sim.postHop ? sim.agents.slice(0, 1) : [];
      for (const a of sim.agents) a.index = 0;
      sim.verifiedWorkspace = undefined;
      sim.director = createDirector(sim.lastFrame);
      writeScroll(0);
      Object.assign(cam, createCamera());
      if (rig) rig.style.transform = '';
    }
    if (instant) {
      Object.assign(cam, createCamera());
      if (rig) rig.style.transform = '';
      sim.agents = [];
      sim.director = createDirector();
    }
    measure();
    if (!pageReady) {
      // During a section change only the existing return-to-previous-page timeout runs.
      const hop = sim.hop;
      if (hop?.phase !== 'swap') return;
      const waitForSwap = (now: number) => {
        advanceHop(hop, 0, now);
        if (sim.hop === hop) frame = requestAnimationFrame(waitForSwap);
      };
      frame = requestAnimationFrame(waitForSwap);
      return () => cancelAnimationFrame(frame);
    }
    refresh.current = refreshPage;
    if (!sim.visited.has(pageKey)) {
      sim.visited.add(pageKey);
      recordSection(pageKey, sim.hop?.to === pageKey ? sim.hop.label : sectionName(page));
    }
    if (sim.hop?.phase === 'swap' && sim.hop.to === pageKey) arrive(sim.hop);
    if (instant) {
      clearHop();
      clearMissions();
      draw();
    }
    pointerRoot?.addEventListener('click', handleClick, true);
    pointerRoot?.addEventListener('auxclick', handleClick, true);
    doc?.addEventListener('keydown', handleKey);
    pointerRoot?.addEventListener('focusin', handleFocus);
    doc?.addEventListener('pointerdown', handleFocus);
    pointerRoot?.addEventListener('mousemove', handlePointer, { passive: true });
    if (instant) scrollRoot?.addEventListener('scroll', draw, { passive: true });
    scrollRoot?.addEventListener('wheel', overrideScroll, { passive: true });
    scrollRoot?.addEventListener('touchstart', overrideScroll, { passive: true });
    if (scroller) scroller.addEventListener('keydown', handleKey);

    function visibility() {
      if (document.hidden || !inView) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else resume();
    }
    const resize =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            measure();
            if (instant || !frame) draw();
          });
    resize?.observe(stage);
    if (content) resize?.observe(content);
    if (doc?.body) resize?.observe(doc.body);
    const intersection =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver((entries) => {
            inView = entries.some((entry) => entry.isIntersecting);
            visibility();
          });
    intersection?.observe(stage);
    void (doc?.fonts ?? document.fonts)?.ready.then(() => {
      if (!disposed) measure();
    });
    document.addEventListener('visibilitychange', visibility);
    resume();

    return () => {
      disposed = true;
      refresh.current = undefined;
      cancelAnimationFrame(frame);
      resize?.disconnect();
      intersection?.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      pointerRoot?.removeEventListener('click', handleClick, true);
      pointerRoot?.removeEventListener('auxclick', handleClick, true);
      doc?.removeEventListener('keydown', handleKey);
      pointerRoot?.removeEventListener('focusin', handleFocus);
      doc?.removeEventListener('pointerdown', handleFocus);
      pointerRoot?.removeEventListener('mousemove', handlePointer);
      scrollRoot?.removeEventListener('scroll', draw);
      scrollRoot?.removeEventListener('wheel', overrideScroll);
      scrollRoot?.removeEventListener('touchstart', overrideScroll);
      scroller?.removeEventListener('keydown', handleKey);
    };
  }, [
    page,
    pageKey,
    useIframe,
    waitingForSite,
    pageReady,
    instant,
    skipped,
    darkHabitat,
    keepPatrolling,
    recordSection,
  ]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Stream updates refresh DOM measures and wake the animation after idle.
  useLayoutEffect(() => {
    refresh.current?.();
  }, [evidence, timeline.phase, timeline.workspace, showcaseEndsAt, pipeline]);

  const awaitingPage = !pageReady && !skipped && !mobileCollapsed;
  const streamPhase: typeof timeline.phase =
    timeline.phase === 'error' || (waitingForSite && timeline.phase === 'done')
      ? 'error'
      : awaitingPage
        ? 'connecting'
        : timeline.phase;
  const phase =
    !instant && (streamPhase === 'done' || streamPhase === 'extracting') && !complete
      ? verifying
        ? 'extracting'
        : 'scanning'
      : streamPhase;
  const facts = useMemo(
    () =>
      (instant || view === 'resumed') && !awaitingPage
        ? [
            ...new Map(
              [...timeline.evidenceByPage.values()].flat().map((item) => [item.id, item]),
            ).values(),
            ...harvested.filter((f) => f.source),
          ]
        : harvested,
    [timeline.evidenceByPage, instant, harvested, view, awaitingPage],
  );
  const total = isSearchPreview(routePage)
    ? 0
    : Math.min(
        3,
        Math.max(
          timeline.pageOrder.length,
          timeline.phase === 'scanning' && firstPage ? 1 + navCount : timeline.pageOrder.length,
        ),
      );
  const index = Math.max(1, timeline.pageOrder.indexOf(routeKey) + 1);
  const trail = useMemo(() => sections.map(({ label }) => label).slice(0, 3), [sections]);
  const sectionLabel = committed
    ? hopView?.label
    : sections.find(({ key }) => key === routeKey)?.label;
  const announcement =
    complete && total > 1
      ? `Паук обошёл ${formatCount(sections.length, 'раздел сайта', 'раздела сайта', 'разделов сайта')}`
      : sectionLabel && total > 1
        ? `Паук перешёл в раздел «${sectionLabel}», ${index} из ${total}`
        : '';
  const quickFact = instant ? evidence?.[0] : undefined;
  const hudText =
    notice?.text ??
    (instant ? undefined : hud) ??
    buildHudStatus({
      phase,
      facts: facts.length,
      brief: !!timeline.fallback,
    });

  return {
    stageRef,
    rigRef,
    overlayRef,
    camera,
    setCamera,
    scrollerRef,
    contentRef,
    iframeRef,
    canvasRef,
    loupeRef,
    lensMoveRef,
    loupeProgressRef,
    loupeMetaRef,
    page,
    useIframe,
    mirror,
    nextMirror,
    waitingForSite,
    pageReady,
    onIframeLoad: openMirror,
    activeBlockId: quickFact?.blockId ?? activeBlock?.id,
    verified: Boolean(quickFact || activeBlock?.verified),
    facts,
    pins,
    unpin,
    readingField: mobileCollapsed ? undefined : readingField,
    mobileCollapsed,
    toggleMobile: () => setView(mobileCollapsed ? 'resumed' : 'collapsed'),
    loupe: instant || !pageReady ? undefined : loupe,
    phase,
    streamPhase,
    fallback: pageKey === INITIAL_PAGE ? timeline.fallback : undefined,
    reducedMotion,
    skipped,
    darkHabitat,
    hudText: !pageReady && !notice && phase === 'connecting' ? 'Открываю сайт…' : hudText,
    hudTone: notice?.tone ?? (phase === 'done' ? 'ok' : undefined),
    hop: hopView,
    route: {
      page: routePage,
      index,
      total,
      trail,
      announcement,
      freshPath,
      loading: Boolean(committed),
      nextIndex: hopView && timeline.pageOrder.indexOf(hopView.to) + 1,
      complete,
    },
    toggleDarkHabitat: () => setDarkHabitat((value) => !value),
    skip: () => setSkipped(true),
  };
}
