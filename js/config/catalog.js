/**
 * Mist-Fit 550 configuration catalog — the ONE place that lists the product's options, their assets and their
 * installation procedures. Everything else (selectors, 3D scene, summary, installation, video, AR, saved records,
 * quotes, customer pages) reads it through ConfigStore; nothing keeps its own copy of the options.
 *
 *   6 mountings × 2 HEPA options × 2 carbon states = 24 configurations, generated here (never written out by hand).
 *
 * Internal ids and key codes are stable identifiers: display labels may change, ids and codes may not (saved records,
 * quote requests and customer links refer to them).
 */

export const PRODUCT = Object.freeze({
  id: 'mf550',
  name: 'Mist-Fit 550',
  description: 'Efficient mist and smoke control with flexible mounting options and advanced filtration.',
  features: Object.freeze([
    Object.freeze({ icon: 'shield', title: 'HEPA Filter Options', text: '95% or 99%' }),
    Object.freeze({ icon: 'layers', title: 'Carbon Filter Unit', text: 'Optional' }),
    Object.freeze({ icon: 'gear', title: 'Multiple Mounting Configurations', text: 'Six mounting options' }),
    Object.freeze({ icon: 'check', title: 'Reliable Performance', text: '' }),
  ]),
  asset: 'mf550',
});

/** The six mounting configurations (order = order on screen). `ref` = the supplied reference image (AEROEX_BaseN). */
export const MOUNTINGS = Object.freeze([
  { id: 'standard', code: 'STD', label: 'Standard', long: 'Standard Base', ref: 'AEROEX_Base1', asset: 'base-standard', procedure: 'install-standard' },
  { id: 'pedestal', code: 'PED', label: 'Pedestal', long: 'Pedestal Stand', ref: 'AEROEX_Base2', asset: 'base-pedestal', procedure: 'install-pedestal' },
  { id: 'offset-pedestal', code: 'OFFPED', label: 'Offset Pedestal', long: 'Offset Pedestal', ref: 'AEROEX_Base3', asset: 'base-offset-pedestal', procedure: 'install-offset-pedestal' },
  { id: 'side-mount', code: 'SIDE', label: 'Side Mount', long: 'Side Mount', ref: 'AEROEX_Base4', asset: 'base-side-mount', procedure: 'install-side-mount' },
  { id: 'floor-stand', code: 'FLOOR', label: 'Floor Stand', long: 'Floor Stand', ref: 'AEROEX_Base5', asset: 'base-floor-stand', procedure: 'install-floor-stand' },
  { id: 'machine-stand', code: 'MACH', label: 'Machine Stand', long: 'Machine Stand', ref: 'AEROEX_Base6', asset: 'base-machine-stand', procedure: 'install-machine-stand' },
].map((m) => Object.freeze({ ...m, card: `assets/ui/card-${m.id}.png`, image: `assets/ui/product-${m.id}.png` })));

/** HEPA filtration: one of the two is always selected. */
export const HEPA = Object.freeze([
  Object.freeze({ id: 'h95', code: 'H95', label: '95%', efficiency: 95, asset: 'hepa-95' }),
  Object.freeze({ id: 'h99', code: 'H99', label: '99%', efficiency: 99, asset: 'hepa-99' }),
]);

/** Carbon Filter Unit: optional, independent of the HEPA option (it never replaces it). */
export const CARBON = Object.freeze([
  Object.freeze({ id: true, code: 'C1', label: 'Yes', asset: 'carbon-unit' }),
  Object.freeze({ id: false, code: 'C0', label: 'No', asset: null }),
]);

export const DEFAULT_CONFIG = Object.freeze({ mounting: 'standard', hepa: 'h95', carbon: false });

/**
 * Assets: what each id is, where it comes from and whether it exists yet. `preview` = a public URL usable before the
 * private storage exists (the Mist-Fit 550 model the assembly app already publishes); `storage` = the path in the
 * private bucket (Phase 4). `status: 'pending'` = the file has not been supplied: the app shows "model pending" and
 * never draws a stand-in shape.
 */
const ASSEMBLY_APP = 'https://opinofaeroex.github.io/mf550-assembly/public/';
export const ASSETS = Object.freeze({
  mf550: Object.freeze({
    kind: 'product', status: 'available', label: 'Mist-Fit 550 (MF-550-210-B)',
    source: 'MF-550-210-B STEP (AEROEX), converted by the assembly app',
    preview: `${ASSEMBLY_APP}assets/unit/MF-550-210-B_GROUPED_ASSEMBLY.glb`, storage: 'models/mf550/MF-550-210-B.glb',
    // CAD frame: metres, Y up, front (access door, gauge) facing +X; bottom of the unit body at y = −0.317 m
    frame: Object.freeze({ units: 'm', up: 'Y', front: '+X', bottomY: -0.317 }),
  }),
  ...Object.fromEntries(MOUNTINGS.map((m) => [m.asset, Object.freeze({
    kind: 'base', status: 'pending', label: `${m.label} base`, source: 'CAD file to be supplied by AEROEX', preview: null, storage: `models/bases/${m.id}.glb`,
  })])),
  'hepa-95': Object.freeze({ kind: 'hepa', status: 'pending', label: 'HEPA element 95%', source: 'Model or drawing to be supplied by AEROEX', preview: null, storage: 'models/filters/hepa-95.glb' }),
  'hepa-99': Object.freeze({ kind: 'hepa', status: 'pending', label: 'HEPA element 99%', source: 'Model or drawing to be supplied by AEROEX', preview: null, storage: 'models/filters/hepa-99.glb' }),
  'carbon-unit': Object.freeze({ kind: 'carbon', status: 'pending', label: 'Carbon Filter Unit', source: 'Model and mounting position to be supplied by AEROEX', preview: null, storage: 'models/filters/carbon-unit.glb' }),
});

const byId = (list, id) => list.find((x) => x.id === id) || null;
export const mountingOf = (id) => byId(MOUNTINGS, id);
export const hepaOf = (id) => byId(HEPA, id);
export const carbonOf = (on) => byId(CARBON, !!on);

/** A complete, valid configuration (unknown values → error; nothing is silently replaced). */
export function validate(c) {
  const errors = [];
  if (!c || typeof c !== 'object') return { ok: false, errors: ['not a configuration'] };
  if (!mountingOf(c.mounting)) errors.push(`unknown mounting "${c.mounting}"`);
  if (!hepaOf(c.hepa)) errors.push(`unknown HEPA option "${c.hepa}"`);
  if (typeof c.carbon !== 'boolean') errors.push('carbon must be true or false');
  return { ok: errors.length === 0, errors };
}

/** Deterministic key: MF550-<mounting code>-<HEPA code>-<C1|C0>, e.g. MF550-OFFPED-H99-C1. */
export function configKey(c) {
  const v = validate(c);
  if (!v.ok) throw new Error(`invalid configuration: ${v.errors.join('; ')}`);
  return `MF550-${mountingOf(c.mounting).code}-${hepaOf(c.hepa).code}-${carbonOf(c.carbon).code}`;
}

/** The configuration a key stands for, or null when the key is not one of the 24. */
export function parseKey(key) {
  const m = /^MF550-([A-Z]+)-(H95|H99)-(C0|C1)$/.exec(String(key || '').trim().toUpperCase());
  if (!m) return null;
  const mounting = MOUNTINGS.find((x) => x.code === m[1]);
  const hepa = HEPA.find((x) => x.code === m[2]);
  if (!mounting || !hepa) return null;
  return { mounting: mounting.id, hepa: hepa.id, carbon: m[3] === 'C1' };
}

/** All 24 configurations, generated from the catalog. */
export function allConfigurations() {
  const out = [];
  for (const m of MOUNTINGS) for (const h of HEPA) for (const c of CARBON) out.push({ mounting: m.id, hepa: h.id, carbon: c.id });
  return out;
}

/**
 * Everything the rest of the app needs about one configuration: labels, key, assets per scene slot (with their status),
 * installation procedure. The 3D scene, summary, installation viewer, video and AR all read THIS — so they cannot
 * disagree about what was selected.
 */
export function resolve(c) {
  const m = mountingOf(c.mounting), h = hepaOf(c.hepa), k = carbonOf(c.carbon);
  const slot = (id) => (id ? { id, ...ASSETS[id] } : null);
  return {
    key: configKey(c),
    selection: { mounting: m.id, hepa: h.id, carbon: !!c.carbon },
    labels: { mounting: m.label, mountingLong: m.long, hepa: `HEPA ${h.label}`, carbon: c.carbon ? 'Included' : 'Not included' },
    slots: { product: slot(PRODUCT.asset), base: slot(m.asset), hepa: slot(h.asset), carbon: slot(k.asset) },
    procedure: m.procedure,
    pending: [m.asset, h.asset, k.asset].filter((a) => a && ASSETS[a].status !== 'available'),
  };
}
