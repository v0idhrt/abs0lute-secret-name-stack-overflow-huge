import type { CrawlPreviewPage } from '@app/shared';

const SECTION_PATH =
  /about|company|o-kompanii|services|uslugi|products|solutions|resheniya|catalog|katalog|cases|kejsy|portfolio|projects|pricing|prices|tarify|contacts|kontakty|team|komanda|clients|industry|platform|features|услуг|продукт|решени|каталог|компани|контакт|о-нас/iu;
const SECTION_TEXT =
  /о\s+компании|о\s+нас|услуг|продукт|решени|каталог|направлени|кейс|проект|тариф|цен[ыа]|контакт|\b(?:about|company|services?|products?|solutions?|catalog|cases?|portfolio|pricing|contacts?|team|clients?)\b/iu;
const EXCLUDED_PATH =
  /^\/(?:login|logout|signin|sign-in|signup|sign-up|register|auth|account|cart|basket|checkout|privacy|policy|terms|search)(?:\/|$)/i;
const FILE_EXTENSION =
  /\.(?:pdf|jpe?g|png|gif|webp|svg|ico|bmp|zip|rar|7z|gz|tar|xml|json|txt|csv|docx?|xlsx?|pptx?|mp4|mp3|avi|mov)$/i;

export function resolveLink(href: string, base: string): URL | undefined {
  try {
    return new URL(href, base || undefined);
  } catch {
    return undefined;
  }
}

export function decodedPath(path: string) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

export function isWebLink(link: URL | undefined): link is URL {
  return link?.protocol === 'https:' || link?.protocol === 'http:';
}

export function linkKey(link: URL) {
  return link.origin.toLowerCase() + decodedPath(link.pathname).replace(/\/+$/, '');
}

export function isExternalLink(href: string, base: string) {
  const link = resolveLink(href, base);
  return Boolean(
    link &&
      (link.protocol === 'mailto:' ||
        link.protocol === 'tel:' ||
        (isWebLink(link) && link.host !== resolveLink(base, '')?.host)),
  );
}

export function matchedSectionLinks(
  page: CrawlPreviewPage,
  links: readonly { href?: string; text: string }[],
) {
  const base = resolveLink(page.url, '');
  if (!base) return 0;
  const paths = new Set<string>();
  for (const { href, text } of links) {
    const link = href && resolveLink(href, page.url);
    if (
      link &&
      link.origin === base.origin &&
      linkKey(link) !== linkKey(base) &&
      !EXCLUDED_PATH.test(link.pathname) &&
      !FILE_EXTENSION.test(link.pathname) &&
      (SECTION_PATH.test(decodedPath(link.pathname)) || SECTION_TEXT.test(text))
    ) {
      paths.add(linkKey(link));
    }
  }
  return paths.size;
}

export const isSearchPreview = (page: CrawlPreviewPage) =>
  page.renderMode === 'synthesized_dom' && page.title.startsWith('Веб-поиск:');

export function sectionName(page: CrawlPreviewPage, linkText?: string) {
  const label = linkText?.trim();
  if (label && label.length <= 24) return label;
  if (isSearchPreview(page)) return 'Открытые источники';
  const path = decodedPath(page.path).replace(/\/+$/, '');
  const slug = path.split('/').at(-1)?.toLowerCase() ?? '';
  if (!path) return 'Главная';
  if (['about', 'company', 'o-kompanii', 'о-нас'].includes(slug)) return 'О компании';
  if (['services', 'uslugi', 'услуги'].includes(slug)) return 'Услуги';
  if (slug === 'products') return 'Продукты';
  return (page.title.split(/[—·|]/)[0]?.trim() || slug).slice(0, 24);
}
