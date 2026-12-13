import type { Material, WorkAction } from './work';

/**
 * Backend-backed control surface for the customer deal widgets.
 *
 * The widget markup is shared between the local demo store and the real
 * `apps/api` backend. When a `remote` object is supplied the widget reads the
 * already-mapped data from its props and delegates every mutation to these
 * callbacks instead of mutating the demo store. Each callback resolves with an
 * empty string on success or a human readable error message.
 */
export type AgreementRemote = {
  propose: (kind: 'safe' | 'external', terms: Record<string, string>) => Promise<string>;
  review: (action: 'accept' | 'request_changes' | 'reject', note: string) => Promise<string>;
  reopen: (note: string) => Promise<string>;
  external: (milestone: 'request_completion' | 'confirm_completion') => Promise<string>;
};

export type WorkRemote = {
  actions: WorkAction[];
  act: (action: WorkAction, input: { note: string; date?: string; file?: File }) => Promise<string>;
  download: (file: Material) => Promise<Blob>;
};

export type ResultsRemote = {
  actions: Array<'submit' | 'verify' | 'allow' | 'revoke' | 'publish' | 'hide'>;
  act: (
    action: 'submit' | 'verify' | 'allow' | 'revoke' | 'publish' | 'hide',
    values: Record<string, string>,
    file?: File,
  ) => Promise<string>;
  download: (file: Material) => Promise<Blob>;
};
