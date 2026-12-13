import { screens } from './seed';

export const screenIds = Object.keys(screens) as (keyof typeof screens)[];

export function getScreen(id: string) {
  return Object.hasOwn(screens, id) ? screens[id as keyof typeof screens] : undefined;
}
