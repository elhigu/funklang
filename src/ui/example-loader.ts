// src/ui/example-loader.ts
//
// The help modal's "LOAD EXAMPLE" control. AmigaKlang's example patches ship
// with funklang (public/examples/patches, bundled with the authors' permission —
// the upstream GitHub repo is gone), so this reads the bundled index.json, lists
// the patches, and on click fetches the chosen .akp from the site itself and
// hands its bytes to the editor's normal adopt path. The listing is cached for
// the session and only refetched after a failed attempt.
import type { StatusBar } from './status-bar';

/** The bundled examples folder (public/examples/patches), relative to the page. */
const EXAMPLES_DIR = 'examples/patches/';

interface ExampleEntry { name: string; url: string }

export interface ExampleLoaderOpts {
  /** Hand the fetched patch (full filename incl. `.akp`, raw bytes) to the editor. */
  onLoad: (name: string, bytes: Uint8Array) => void;
  /** Called after a successful load — e.g. close the help modal. */
  onAfterLoad?: () => void;
  /** Footer activity light; a byte fetch registers here as "LOADING". */
  status?: StatusBar;
  /** Injectable fetch (tests pass a mock); defaults to the global. */
  fetchImpl?: typeof fetch;
}

const stripAkp = (name: string): string => name.replace(/\.akp$/i, '');

/** Path-encode a file name: spaces etc. via encodeURI, plus `#` / `?`; `&`, `!`,
 *  `(`, `)` stay literal — some static servers (e.g. Vite's) don't decode `%26`. */
const pathPart = (name: string): string => encodeURI(name).replace(/#/g, '%23').replace(/\?/g, '%3F');

export function wireExampleLoader(root: HTMLElement, opts: ExampleLoaderOpts): void {
  const btn = root.querySelector('#load-example-btn') as HTMLButtonElement | null;
  const list = root.querySelector('#example-list') as HTMLElement | null;
  if (!btn || !list) return;
  const doFetch = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  let entries: ExampleEntry[] | null = null;   // session cache (null = not yet loaded)
  let loading = false;

  const open = (): void => list.classList.remove('hidden');
  const close = (): void => list.classList.add('hidden');
  const isOpen = (): boolean => !list.classList.contains('hidden');

  const renderMessage = (cls: string, text: string): void => {
    list.innerHTML = `<div class="${cls}">${text}</div>`;
  };

  const renderRows = (items: ExampleEntry[]): void => {
    list.innerHTML = '';
    for (const e of items) {
      const row = document.createElement('button');
      row.className = 'example-row';
      row.type = 'button';
      row.textContent = stripAkp(e.name);
      row.title = `Load the AmigaKlang example ${e.name}`;
      row.addEventListener('click', () => { void loadEntry(e, row); });
      list.appendChild(row);
    }
  };

  const fetchListing = async (): Promise<void> => {
    if (loading) return;
    loading = true;
    renderMessage('example-empty', 'loading…');
    try {
      const res = await doFetch(`${EXAMPLES_DIR}index.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const names = (await res.json()) as string[];
      entries = names
        .filter((n) => /\.akp$/i.test(n))
        .map((n) => ({ name: n, url: EXAMPLES_DIR + pathPart(n) }));
      renderRows(entries);
    } catch {
      entries = null;   // leave uncached so the next open retries
      renderMessage(
        'example-error',
        'Couldn’t load the example list (connection problem?). Click LOAD&nbsp;EXAMPLE to retry.',
      );
    } finally {
      loading = false;
    }
  };

  const loadEntry = async (e: ExampleEntry, row: HTMLButtonElement): Promise<void> => {
    if (row.classList.contains('loading')) return;
    row.classList.add('loading');
    const endTask = opts.status?.begin('LOADING');
    try {
      const res = await doFetch(e.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      opts.onLoad(e.name, bytes);
      opts.onAfterLoad?.();
    } catch {
      row.classList.remove('loading');
      row.classList.add('row-error');
      row.title = 'Failed to load — click to retry';
    } finally {
      endTask?.();
    }
  };

  btn.addEventListener('click', () => {
    if (isOpen()) { close(); return; }
    open();
    if (!entries) void fetchListing();   // fetch on first open (or after a prior failure)
  });
}
