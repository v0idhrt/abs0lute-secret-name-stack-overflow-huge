export const productRoutes = {
  'home-client': '/customer',
  'home-provider': '/contractor',
  'client-login': '/customer/login',
  'client-code': '/customer/code',
  'client-name': '/customer/name',
  'client-company': '/customer/company',
  'client-done': '/customer/done',
  'client-brief': '/customer/brief',
  'client-review': '/customer/review',
  'client-spec': '/customer/spec',
  'client-match': '/customer/match',
  'client-exchange': '/customer/exchange',
  'client-projects': '/customer/projects',
  'client-chat': '/customer/chat',
  'client-favorites': '/customer/favorites',
  'client-notifications': '/customer/notifications',
  'client-profile': '/customer/profile',
  'client-settings': '/customer/settings',
  'client-dashboard': '/customer/dashboard',
  'provider-login': '/contractor/login',
  'provider-code': '/contractor/code',
  'provider-register': '/contractor/register',
  'provider-profile': '/contractor/profile',
  'provider-settings': '/contractor/settings',
  'provider-curator': '/contractor/curator',
  'provider-review': '/contractor/review',
  'provider-verification': '/contractor/verification',
  'provider-portfolio': '/contractor/portfolio',
  'provider-case': '/contractor/case',
  'provider-public': '/contractor/public',
  'provider-market': '/contractor/market',
  'provider-order': '/contractor/order',
  'provider-response': '/contractor/response',
  'provider-invites': '/contractor/invites',
  'provider-replies': '/contractor/replies',
  'provider-favorites': '/contractor/favorites',
  'provider-notifications': '/contractor/notifications',
  'provider-chat': '/contractor/chat',
  'provider-projects': '/contractor/projects',
  'provider-deal': '/contractor/deal',
  'provider-external': '/contractor/external',
  'provider-offer': '/contractor/offer',
  'provider-work': '/contractor/work',
  'provider-results': '/contractor/results',
} as const;

export type ScreenId = keyof typeof productRoutes;
export type CustomerStep =
  Extract<ScreenId, `client-${string}`> extends `client-${infer Step}` ? Step : never;
export type ContractorStep =
  Extract<ScreenId, `provider-${string}`> extends `provider-${infer Step}` ? Step : never;
export type Environment = 'product' | 'viewer';

export function isScreenId(id: string): id is ScreenId {
  return Object.hasOwn(productRoutes, id);
}

export function viewerPath(id: ScreenId) {
  return '/viewer/' + id;
}
