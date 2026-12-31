/**
 * Mist-Fit 550 configuration catalog — the ONE place that lists the product's options, their assets and their
 * installation procedures. Everything else (selectors, 3D scene, summary, installation, video, AR, saved records,
 * quotes, customer pages) reads it through ConfigStore; nothing keeps its own copy of the options.
 *
 *   6 mountings × 2 HEPA options × 2 carbon states × 2 pre-filtration states = 48 configurations, generated here
 *   (never written out by hand). The pre-filtration option (v1.0) adds "-P1" to the key when it is selected, so every
 *   earlier key (saved records, quotes, customer links) still names the same configuration.
 *
 * Internal ids and key codes are stable identifiers: display labels may change, ids and codes may not (saved records,
 * quote requests and customer links refer to them).
 */

export const PRODUCT = Object.freeze({
  id: 'mf550',
  name: 'Mist-Fit 550',
  description: 'Efficient mist and smoke control with flexible mounting options and advanced filtration.',
  features: Object.freeze([
    Object.freeze({ icon: 'shield', title: 'HEPA Filter - High Efficiency Filter', text: '95% or 99%' }),
    Object.freeze({ icon: 'layers', title: 'Carbon Filter Unit', text: 'Optional' }),
    Object.freeze({ icon: 'gear', title: 'Multiple Mounting Configurations', text: 'Six mounting options' }),
    Object.freeze({ icon: 'check', title: 'Reliable Performance', text: '' }),
  ]),
  asset: 'mf550',
});

/**
 * The six mounting configurations (order = order on screen). `ref` = the supplied reference image (AEROEX_BaseN);
 * `kits` = the AEROEX base kit part numbers the mounting is built from (the CAD supplied on 17 Dec 2026). The Floor
 * Stand and Machine Stand kits have no tray: the Standard base kit bolts on their 10 in pattern (confirmed by AEROEX).
 */
export const MOUNTINGS = Object.freeze([
  { id: 'standard', code: 'STD', label: 'Standard', long: 'Standard Base', ref: 'AEROEX_Base1', kits: ['M05SIK-0011-XC'], asset: 'base-standard', procedure: 'install-standard' },
  { id: 'pedestal', code: 'PED', label: 'Pedestal', long: 'Pedestal Stand', ref: 'AEROEX_Base2', kits: ['M05SIK-0005-XG'], asset: 'base-pedestal', procedure: 'install-pedestal' },
  { id: 'offset-pedestal', code: 'OFFPED', label: 'Offset Pedestal', long: 'Offset Pedestal', ref: 'AEROEX_Base3', kits: ['M05SIK-0008-XA'], asset: 'base-offset-pedestal', procedure: 'install-offset-pedestal' },
  { id: 'side-mount', code: 'SIDE', label: 'Side Mount', long: 'Side Mount', ref: 'AEROEX_Base4', kits: ['M05SIK-0004-XF'], asset: 'base-side-mount', procedure: 'install-side-mount' },
  { id: 'floor-stand', code: 'FLOOR', label: 'Floor Stand', long: 'Floor Stand', ref: 'AEROEX_Base5', kits: ['M05SIK-0026-XD', 'M05SIK-0011-XC'], asset: 'base-floor-stand', procedure: 'install-floor-stand' },
  { id: 'machine-stand', code: 'MACH', label: 'Machine Stand', long: 'Machine Stand', ref: 'AEROEX_Base6', kits: ['M05SIK-0163-XC', 'M05SIK-0011-XC'], asset: 'base-machine-stand', procedure: 'install-machine-stand' },
].map((m) => Object.freeze({ ...m, kits: Object.freeze(m.kits), card: `assets/ui/card-${m.id}.png`, image: `assets/ui/product-${m.id}.png` })));

/**
 * HEPA filtration: one of the two is always selected. The two filters differ in depth (AEROEX ERP, Suppliers workbook):
 * MF55-F004 "HEPA 95%", 14.25 × 14.25 × 4 in, gasket upstream; MF55-F005 "HEPA 99.99%", 14.25 × 14.25 × 8 in, gasket
 * and metal screen. Both seat on the unit's Filter Base.
 */
export const HEPA = Object.freeze([
  Object.freeze({ id: 'h95', code: 'H95', label: '95%', efficiency: 95, asset: 'hepa-95', size: '14.25 × 14.25 × 4 in' }),
  Object.freeze({ id: 'h99', code: 'H99', label: '99%', efficiency: 99, asset: 'hepa-99', size: '14.25 × 14.25 × 8 in' }),
]);

/** Customer-facing title of the HEPA filter (component title wherever it is shown; internal ids and files keep "hepa"). */
export const HEPA_TITLE = 'HEPA Filter - High Efficiency Filter';

/** Carbon Filter Unit: optional, independent of the HEPA option (it never replaces it). */
export const CARBON = Object.freeze([
  Object.freeze({ id: true, code: 'C1', label: 'Yes', asset: 'carbon-unit' }),
  Object.freeze({ id: false, code: 'C0', label: 'No', asset: null }),
]);

/**
 * Pre-Filtration System (v1.0): the optional Pre-Filter Box of the AEROEX technology sheet (item 5: a filtration module
 * with a non-consumable mechanical element and demister filters, recommended for oil and heavy mist). Its CAD has not
 * been supplied: the option is part of the configuration (key, summary, saved records, quotes, filtration steps) but
 * nothing is drawn for it, and the app says so.
 */
export const PREFILTER = Object.freeze([
  Object.freeze({ id: true, code: 'P1', label: 'Yes', asset: 'prefilter-box' }),
  Object.freeze({ id: false, code: 'P0', label: 'No', asset: null }),
]);
export const PREFILTER_TITLE = 'Pre-Filtration System';

export const DEFAULT_CONFIG = Object.freeze({ mounting: 'standard', hepa: 'h95', carbon: false, prefilter: false });

/**
 * Assets: what each id is, where it comes from and whether it exists yet. `preview` = the URL the app loads now
 * (the Mist-Fit 550 model the assembly app already publishes; the base display meshes in this site, public until the
 * private storage exists — agreed with AEROEX — and the HEPA filter display meshes under the same rule); `storage` =
 * the path in the private bucket (Phase 4).
 * `status: 'pending'` = the file has not been supplied: the app shows "model pending" and never draws a stand-in shape;
 * `status: 'position-pending'` = the model is supplied but where it mounts on the unit is not known yet: it is not drawn
 * on the unit (no invented position) and the app says so.
 */
const ASSEMBLY_APP = 'https://opinofaeroex.github.io/mf550-assembly/public/';
export const ASSETS = Object.freeze({
  mf550: Object.freeze({
    kind: 'product', status: 'available', label: 'Mist-Fit 550 (MF-550-210-B)',
    source: 'MF-550-210-B STEP (AEROEX), converted by the assembly app',
    preview: `${ASSEMBLY_APP}assets/unit/MF-550-210-B_GROUPED_ASSEMBLY.glb`, storage: 'models/mf550/MF-550-210-B.glb',
    // CAD frame: metres, Y up, front (access door, gauge) facing +X. Measured from the CAD (assembly.json + meshes):
    //  bottomY  = underside of the Unit Body (the face that stands on a base tray's plate);
    //  seat     = (x, z) centre of the 8 bottom clip nuts, the unit's only fixing points to a base;
    //  fixings  = the 8 clip-nut hole centres (screws through the tray's flange slots), for the fit test.
    frame: Object.freeze({
      units: 'm', up: 'Y', front: '+X', bottomY: -0.316751, seat: Object.freeze([-0.1905, 0]),
      fixings: Object.freeze([
        [0.00455, -0.30166, -0.1016], [0.00455, -0.30166, 0.1016], [-0.38317, -0.30166, -0.1016], [-0.38317, -0.30166, 0.1016],
        [-0.0889, -0.30166, -0.19382], [-0.0889, -0.30166, 0.19382], [-0.2921, -0.30166, -0.19382], [-0.2921, -0.30166, 0.19382],
      ].map((p) => Object.freeze(p))),
    }),
    // the HEPA filter that is part of the unit CAD (HepaFilter, item 70 = the 99 % filter): hidden while the selected
    // filter's own model is shown, so the unit never holds two filters
    hepaNode: 'n51',
    // the impeller assembly (n190, 'Impeller'): the parts that turn — 8 Impeller Blades, the Impeller Shroud and the
    // Impeller Back Plate (names from the CAD). The Impeller Drive Motor (n201) and the Inlet Bellmouth (n202) stay.
    // The axis (CAD Y through the back plate's centre) and the sense (from the blade curve) are measured at run time.
    impeller: Object.freeze({ assembly: 'n190', rotor: Object.freeze(['n191', 'n192', 'n193', 'n194', 'n195', 'n196', 'n197', 'n198', 'n199', 'n200']), centre: 'n200', blades: Object.freeze(['n191', 'n192', 'n193', 'n194', 'n195', 'n196', 'n197', 'n198']), still: Object.freeze(['n201', 'n202']) }),
    // filter clamp, its 2 hex bolts, 2 hex nuts and 2 knobs: not drawn while the Carbon Filter Unit sits on the HEPA
    // filter (with the 8 in filter the clamp bar would cross the carbon plate; agreed, to be confirmed by AEROEX)
    clampNodes: Object.freeze(['n165', 'n98', 'n100', 'n99', 'n101', 'n102', 'n103']),
  }),
  // the demonstration CNC lathe of the installation view (Phase 3): the supplied look-alike of a DN Solutions PUMA
  // TT1800SY with demonstration openings and hoses per mounting (pipeline/cnc_demo.py); `data` = placements + checks.
  cnc: Object.freeze({
    kind: 'machine', status: 'available', label: 'CNC lathe — demonstration model (PUMA TT1800SY envelope)',
    source: 'CNC_Lathe_TT1800SY_NoBracket STEP (supplied by AEROEX), adapted by pipeline/cnc_demo.py',
    preview: 'assets/models/cnc/tt1800sy-demo.glb', data: 'data/installation/tt1800sy-demo.json', storage: 'models/cnc/tt1800sy-demo.glb',
  }),
  // bases: display meshes made from the AEROEX kit STEP files by pipeline/convert_base.py. GLB frame: metres, Y up,
  // origin = the seat (top face of the tray plate, centre of its flange-slot pattern), unit front towards +Z.
  // `manifest` = parts, bounds, measured tray slots and stand joints (data/bases/<id>.json).
  ...Object.fromEntries(MOUNTINGS.map((m) => [m.asset, Object.freeze({
    kind: 'base', status: 'available', label: `${m.label} base`, kits: m.kits,
    source: `${m.kits.join(' + ')} STEP (AEROEX, SolidWorks 2022), converted by pipeline/convert_base.py`,
    preview: `assets/models/bases/${m.id}.glb`, manifest: `data/bases/${m.id}.json`, storage: `models/bases/${m.id}.glb`,
    frame: Object.freeze({ units: 'm', up: 'Y', origin: 'seat', front: '+Z' }),
  })])),
  // HEPA filters: display meshes made from the AEROEX filter STEP files by pipeline/convert_filter.py, in the unit CAD
  // frame (frame 'unit': the scene gives them the unit's transform). 99 %: MF05-F005-C, the same filter as the unit
  // CAD's HepaFilter, placed on its 10 blind rivets (bounding box within 0.01 mm). 95 %: MF05-F004-B, gasket face down
  // on the face the unit's Filter Gasket sits on, centred on it. `manifest` = placement and checks (data/filters/).
  'hepa-95': Object.freeze({
    kind: 'hepa', status: 'available', label: 'HEPA Filter 95%', frame: 'unit', size: '14.25 × 14.25 × 4 in', erp: 'MF55-F004',
    source: 'MF05-F004-B STEP (AEROEX, SolidWorks 2022), converted by pipeline/convert_filter.py',
    preview: 'assets/models/filters/hepa-95.glb', manifest: 'data/filters/hepa-95.json', storage: 'models/filters/hepa-95.glb',
  }),
  'hepa-99': Object.freeze({
    kind: 'hepa', status: 'available', label: 'HEPA Filter 99%', frame: 'unit', size: '14.25 × 14.25 × 8 in', erp: 'MF55-F005',
    source: 'MF05-F005-C STEP (AEROEX, SolidWorks 2022), converted by pipeline/convert_filter.py',
    preview: 'assets/models/filters/hepa-99.glb', manifest: 'data/filters/hepa-99.json', storage: 'models/filters/hepa-99.glb',
  }),
  // Carbon Filter Unit (v0.9): M05SAF-0218-XB with 4 × 12 in canisters (supplied STEP, SolidWorks 2022). Its HEPA
  // Housing Gasket is the HEPA filter's size (14.25 in square): seated on the top face of the selected HEPA filter,
  // centred (agreed; to be confirmed by AEROEX). The seats are measured by the pipeline (GLB scene extras); the filter
  // clamp is not drawn while it is shown (ASSETS.mf550.clampNodes). It replaces the earlier MF05-F011-XD panel model.
  'carbon-unit': Object.freeze({
    kind: 'carbon', status: 'available', label: 'Carbon Filter Unit', frame: 'unit', erp: 'M05SAF-0218-XB',
    size: '14.5 in square tray, 4 canisters 11.9 in tall (13.5 in overall)',
    source: 'M05SAF-0218-XB with Canister-12in STEP (AEROEX, SolidWorks 2022), converted by pipeline/convert_carbon.py; seated on the HEPA filter (agreed, to be confirmed by AEROEX)',
    preview: 'assets/models/filters/carbon.glb', manifest: 'data/filters/carbon.json', storage: 'models/filters/carbon.glb',
  }),
  // Pre-Filter Box (v1.0 option): no CAD yet — not drawn (no stand-in shape), listed as "3D model to follow"
  'prefilter-box': Object.freeze({
    kind: 'prefilter', status: 'pending', label: 'Pre-Filtration System', frame: 'unit',
    source: 'Pre-Filter Box (AEROEX technology sheet, item 5): CAD not supplied yet', storage: 'models/filters/prefilter-box.glb',
  }),
});

/** Why an asset is not drawn yet (null when it is drawn). */
export function pendingReason(id) {
  const st = ASSETS[id] && ASSETS[id].status;
  if (st === 'pending') return '3D model to follow';
  if (st === 'position-pending') return 'position to be confirmed';
  return null;
}

const byId = (list, id) => list.find((x) => x.id === id) || null;
export const mountingOf = (id) => byId(MOUNTINGS, id);
export const hepaOf = (id) => byId(HEPA, id);
export const carbonOf = (on) => byId(CARBON, !!on);
export const prefilterOf = (on) => byId(PREFILTER, !!on);

/** A complete, valid configuration (unknown values → error; nothing is silently replaced). */
export function validate(c) {
  const errors = [];
  if (!c || typeof c !== 'object') return { ok: false, errors: ['not a configuration'] };
  if (!mountingOf(c.mounting)) errors.push(`unknown mounting "${c.mounting}"`);
  if (!hepaOf(c.hepa)) errors.push(`unknown HEPA option "${c.hepa}"`);
  if (typeof c.carbon !== 'boolean') errors.push('carbon must be true or false');
  if (c.prefilter !== undefined && typeof c.prefilter !== 'boolean') errors.push('prefilter must be true or false');
  return { ok: errors.length === 0, errors };
}

/**
 * Deterministic key: MF550-<mounting code>-<HEPA code>-<C1|C0>, plus -P1 with the Pre-Filtration System, e.g.
 * MF550-OFFPED-H99-C1 or MF550-OFFPED-H99-C1-P1 (a key without -P1 = no pre-filtration: the 24 earlier keys unchanged).
 */
export function configKey(c) {
  const v = validate(c);
  if (!v.ok) throw new Error(`invalid configuration: ${v.errors.join('; ')}`);
  return `MF550-${mountingOf(c.mounting).code}-${hepaOf(c.hepa).code}-${carbonOf(c.carbon).code}${c.prefilter ? '-P1' : ''}`;
}

/** The configuration a key stands for, or null when the key is not one of the 48 ("-P0" is read as no pre-filtration). */
export function parseKey(key) {
  const m = /^MF550-([A-Z]+)-(H95|H99)-(C0|C1)(?:-(P0|P1))?$/.exec(String(key || '').trim().toUpperCase());
  if (!m) return null;
  const mounting = MOUNTINGS.find((x) => x.code === m[1]);
  const hepa = HEPA.find((x) => x.code === m[2]);
  if (!mounting || !hepa) return null;
  return { mounting: mounting.id, hepa: hepa.id, carbon: m[3] === 'C1', prefilter: m[4] === 'P1' };
}

/** All 48 configurations, generated from the catalog. */
export function allConfigurations() {
  const out = [];
  for (const m of MOUNTINGS) for (const h of HEPA) for (const c of CARBON) for (const p of PREFILTER) out.push({ mounting: m.id, hepa: h.id, carbon: c.id, prefilter: p.id });
  return out;
}

/**
 * Everything the rest of the app needs about one configuration: labels, key, assets per scene slot (with their status),
 * installation procedure. The 3D scene, summary, installation viewer, video and AR all read THIS — so they cannot
 * disagree about what was selected.
 */
export function resolve(c) {
  const m = mountingOf(c.mounting), h = hepaOf(c.hepa), k = carbonOf(c.carbon), p = prefilterOf(c.prefilter);
  const slot = (id) => (id ? { id, ...ASSETS[id] } : null);
  return {
    key: configKey(c),
    selection: { mounting: m.id, hepa: h.id, carbon: !!c.carbon, prefilter: !!c.prefilter },
    labels: { mounting: m.label, mountingLong: m.long, kits: m.kits.join(' + '), hepa: `HEPA ${h.label}`, carbon: c.carbon ? 'Included' : 'Not included', prefilter: c.prefilter ? 'Included' : 'Not included' },
    slots: { product: slot(PRODUCT.asset), base: slot(m.asset), hepa: slot(h.asset), carbon: slot(k.asset), prefilter: slot(p.asset) },
    procedure: m.procedure,
    pending: [m.asset, h.asset, k.asset, p.asset].filter((a) => a && ASSETS[a].status !== 'available'),
  };
}
