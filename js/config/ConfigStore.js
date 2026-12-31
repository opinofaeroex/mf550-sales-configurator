import { DEFAULT_CONFIG, configKey, parseKey, resolve, validate } from './catalog.js';

/**
 * The single source of truth for the current selection. Every control writes through `set()`, every view listens with
 * `subscribe()`. An invalid change is refused (the state never holds a configuration that is not one of the 48).
 * The key is mirrored in the address (#/configure/MF550-…), so a configuration can be reopened or bookmarked.
 */
export class ConfigStore {
  constructor(initial = DEFAULT_CONFIG, { hash = true } = {}) {
    this.listeners = new Set();
    this.hash = hash;
    const fromHash = hash ? ConfigStore.keyFromHash(location.hash) : null;
    this.state = { prefilter: false, ...((fromHash ? parseKey(fromHash) : null) || { ...initial }) };
    this.view = resolve(this.state);
    this.changes = 0;
    if (hash) window.addEventListener('hashchange', () => {
      const k = ConfigStore.keyFromHash(location.hash), c = k && parseKey(k);
      if (c && k !== this.view.key) this.set(c, { source: 'address' });
    });
  }

  static keyFromHash(h) { const m = /#\/configure\/([A-Z0-9-]+)/i.exec(h || ''); return m ? m[1].toUpperCase() : null; }

  get key() { return this.view.key; }

  /** Change part of the selection. Returns true when the configuration changed. */
  set(partial, { source = 'ui' } = {}) {
    const next = { ...this.state, ...partial };
    if (typeof partial.carbon === 'string') next.carbon = partial.carbon === 'true';
    if (typeof partial.prefilter === 'string') next.prefilter = partial.prefilter === 'true';
    next.prefilter = !!next.prefilter;                             // a record or key from before v1.0: no pre-filtration
    const v = validate(next);
    if (!v.ok) { console.warn('[config] refused:', v.errors.join('; ')); return false; }
    if (configKey(next) === this.view.key) return false;
    const prev = this.view;
    this.state = next;
    this.view = resolve(next);
    this.changes++;
    if (this.hash && source !== 'address') history.replaceState(null, '', `#/configure/${this.view.key}`);
    for (const fn of this.listeners) fn(this.view, prev, source);
    return true;
  }

  reset() { return this.set({ ...DEFAULT_CONFIG }, { source: 'reset' }); }

  /** fn(view, previousView, source) — called now with the current view, then on every change. */
  subscribe(fn) { this.listeners.add(fn); fn(this.view, null, 'init'); return () => this.listeners.delete(fn); }
}
