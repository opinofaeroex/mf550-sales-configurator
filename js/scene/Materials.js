import * as THREE from 'three';

/**
 * Material system: physically based display materials by part class (powder-coated sheet metal, galvanised steel,
 * aluminium, zinc-plated fasteners, rubber, plastic, filter media, painted machine panels).
 *
 * Geometry is never touched: a class sets roughness, metalness, clear coat and a fine PROCEDURAL surface — orange peel
 * on powder coat, spangle on galvanised steel, brushing on aluminium, fibres on filter media. The CAD meshes have no
 * texture coordinates, so the surface detail is computed in the shader from the object-space position (3D value
 * noise, scaled to metres by the mesh's own transform — the GLBs are quantised; faded out where it would be finer than
 * a pixel, so it never shimmers): no texture files, nothing to
 * download, and it stays fixed to the part when the part moves. The colour of a
 * part stays its CAD colour (filter media: the tan of the AEROEX product photos; carbon media: dark).
 *
 * Materials are cached per (class, colour), so the whole scene uses a few dozen materials.
 */
const GLSL_NOISE = /* glsl */`
uniform vec3 uSurfScale;
uniform float uSurfAmp, uRoughVar, uAlbedoVar;
varying vec3 vSurfPos, vSAx, vSAy, vSAz;
float sHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float sNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sHash(i + vec3(0,0,0)), sHash(i + vec3(1,0,0)), f.x), mix(sHash(i + vec3(0,1,0)), sHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(sHash(i + vec3(0,0,1)), sHash(i + vec3(1,0,1)), f.x), mix(sHash(i + vec3(0,1,1)), sHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float sField(vec3 p) { return 0.65 * sNoise(p) + 0.35 * sNoise(p * 2.07 + 11.3); }
`;

/** Class definitions. `scale` = noise frequency per metre along x, y, z (unequal = brushed); `amp` = normal strength. */
export const CLASSES = Object.freeze({
  powder: { rough: 0.5, metal: 0.0, clearcoat: 0.2, ccRough: 0.5, scale: [400, 400, 400], amp: 0.012, roughVar: 0.06, albedoVar: 0.015 },
  'powder-dark': { rough: 0.55, metal: 0.05, clearcoat: 0.2, ccRough: 0.5, scale: [400, 400, 400], amp: 0.02, roughVar: 0.08, albedoVar: 0.03 },
  galv: { rough: 0.38, metal: 0.85, scale: [55, 55, 55], amp: 0.012, roughVar: 0.32, albedoVar: 0.16, tint: [0.86, 0.88, 0.9] },
  // HEPA filter frame (the box around the pleated media): bright galvanised sheet that stays readable on the black stage
  frame: { rough: 0.42, metal: 0.45, env: 2.6, scale: [55, 55, 55], amp: 0.008, roughVar: 0.22, albedoVar: 0.08, tint: [0.80, 0.82, 0.84] },
  // the same light finish with a fine, even grain: the carbon unit's tray and round canisters (the coarse frame grain
  // reads as facets on a curved surface)
  'frame-fine': { rough: 0.4, metal: 0.45, env: 2.4, scale: [420, 420, 420], amp: 0.006, roughVar: 0.05, albedoVar: 0.02, tint: [0.80, 0.82, 0.84] },
  stainless: { rough: 0.3, metal: 1.0, scale: [30, 900, 900], amp: 0.02, roughVar: 0.1, albedoVar: 0.04, tint: [0.78, 0.79, 0.8] },
  alu: { rough: 0.33, metal: 1.0, scale: [24, 900, 900], amp: 0.02, roughVar: 0.12, albedoVar: 0.05, tint: [0.88, 0.89, 0.9] },
  zinc: { rough: 0.26, metal: 1.0, scale: [400, 400, 400], amp: 0.01, roughVar: 0.15, albedoVar: 0.05, tint: [0.82, 0.84, 0.88] },
  mesh: { rough: 0.42, metal: 1.0, scale: [500, 500, 500], amp: 0.06, roughVar: 0.2, albedoVar: 0.1, tint: [0.72, 0.73, 0.75] },
  rubber: { rough: 0.9, metal: 0.0, scale: [1500, 1500, 1500], amp: 0.05, roughVar: 0.05, albedoVar: 0.02, tint: [0.035, 0.035, 0.037] },
  plastic: { rough: 0.48, metal: 0.0, clearcoat: 0.1, ccRough: 0.4, scale: [700, 700, 700], amp: 0.02, roughVar: 0.05, albedoVar: 0.01 },
  gauge: { rough: 0.35, metal: 0.2, clearcoat: 0.6, ccRough: 0.15, scale: [500, 500, 500], amp: 0.0, roughVar: 0.0, albedoVar: 0.0 },
  label: { rough: 0.35, metal: 0.6, scale: [500, 500, 500], amp: 0.01, roughVar: 0.05, albedoVar: 0.02 },
  motor: { rough: 0.45, metal: 0.3, clearcoat: 0.3, ccRough: 0.4, scale: [700, 700, 700], amp: 0.04, roughVar: 0.06, albedoVar: 0.02 },
  media: { rough: 0.92, metal: 0.0, scale: [900, 900, 900], amp: 0.12, roughVar: 0.05, albedoVar: 0.12, tint: [0.62, 0.5, 0.26] },
  'carbon-media': { rough: 0.95, metal: 0.0, scale: [900, 900, 900], amp: 0.12, roughVar: 0.04, albedoVar: 0.2, tint: [0.05, 0.05, 0.055] },
  paint: { rough: 0.42, metal: 0.05, clearcoat: 0.35, ccRough: 0.35, scale: [700, 700, 700], amp: 0.03, roughVar: 0.05, albedoVar: 0.015 },
  'paint-dark': { rough: 0.5, metal: 0.1, clearcoat: 0.2, ccRough: 0.45, scale: [700, 700, 700], amp: 0.03, roughVar: 0.06, albedoVar: 0.02 },
  hose: { rough: 0.7, metal: 0.0, scale: [300, 300, 300], amp: 0.08, roughVar: 0.05, albedoVar: 0.03 },
  keep: { rough: 0.5, metal: 0.2, scale: [600, 600, 600], amp: 0.0, roughVar: 0.0, albedoVar: 0.0 },
});

/** A physical material with the class's procedural surface; survives clone() (highlights, x-ray). */
export class StudioMaterial extends THREE.MeshPhysicalMaterial {
  constructor(params, cls) {
    super(params);
    if (cls) this.setSurface(cls);
  }

  setSurface(cls) {
    const c = CLASSES[cls] || CLASSES.keep;
    this.surfClass = cls;
    this.userData.surf = { scale: new THREE.Vector3(...c.scale), amp: c.amp, roughVar: c.roughVar, albedoVar: c.albedoVar };
    const s = this.userData.surf;
    this.onBeforeCompile = (shader) => {
      shader.uniforms.uSurfScale = { value: s.scale }; shader.uniforms.uSurfAmp = { value: s.amp };
      shader.uniforms.uRoughVar = { value: s.roughVar }; shader.uniforms.uAlbedoVar = { value: s.albedoVar };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSurfPos, vSAx, vSAy, vSAz;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurfPos = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));\nvSAx = normalize(mat3(modelViewMatrix) * vec3(1.0, 0.0, 0.0)); vSAy = normalize(mat3(modelViewMatrix) * vec3(0.0, 1.0, 0.0)); vSAz = normalize(mat3(modelViewMatrix) * vec3(0.0, 0.0, 1.0));');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${GLSL_NOISE}`)
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 sp = vSurfPos * uSurfScale; float sAA = clamp(1.0 - 2.2 * length(fwidth(sp)), 0.0, 1.0); float sn = mix(0.5, sField(sp), sAA);\ndiffuseColor.rgb *= 1.0 + uAlbedoVar * (sn - 0.5);')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + uRoughVar * (sn - 0.5), 0.04, 1.0);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uSurfAmp > 0.0 && sAA > 0.0) {
          float e = 0.35;
          vec3 g = vec3(sField(sp + vec3(e, 0.0, 0.0)) - sn, sField(sp + vec3(0.0, e, 0.0)) - sn, sField(sp + vec3(0.0, 0.0, e)) - sn) / e;
          vec3 gv = g.x * vSAx + g.y * vSAy + g.z * vSAz;          // object axes in view space, without the mesh scale
          normal = normalize(normal - sAA * uSurfAmp * (gv - dot(gv, normal) * normal));
        }`);
    };
    this.customProgramCacheKey = () => `studio:${cls}`;
    this.needsUpdate = true;
  }

  copy(src) {
    super.copy(src);
    if (src.surfClass) this.setSurface(src.surfClass);
    return this;
  }
}

const linear = (c) => [c.r, c.g, c.b];
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export class MaterialSystem {
  constructor() {
    this.cache = new Map();
    this.unitClasses = null;                                      // data/components/materials.json (node id -> class)
    this.count = 0;
  }

  async loadUnitClasses(url = 'data/components/materials.json') {
    if (!this.unitLoad) this.unitLoad = fetch(url).then((r) => (r.ok ? r.json() : null)).then((d) => { this.unitClasses = d && d.classes; return this.unitClasses; }).catch(() => null);
    return this.unitLoad;
  }

  /** The shared material of a class with a given base colour (linear RGB). */
  material(cls, color, extra = {}) {
    const c = CLASSES[cls] || CLASSES.keep;
    const rgb = c.tint ? c.tint : color;
    const key = `${cls}|${rgb.map((x) => x.toFixed(3)).join(',')}|${extra.transparent ? 't' : ''}`;
    if (!this.cache.has(key)) {
      const m = new StudioMaterial({
        color: new THREE.Color(...rgb), roughness: c.rough, metalness: c.metal,
        clearcoat: c.clearcoat || 0, clearcoatRoughness: c.ccRough || 0, envMapIntensity: c.env || (c.metal > 0.5 ? 2.2 : 1.0),
        side: extra.doubleSided ? THREE.DoubleSide : THREE.FrontSide, ...('opacity' in extra ? { transparent: true, opacity: extra.opacity } : {}),
      }, cls);
      m.name = `studio:${cls}`;
      this.cache.set(key, m);
    }
    return this.cache.get(key);
  }

  /** Replace the materials of a loaded asset (template, before it is cloned). `kind` = catalog asset kind. */
  apply(root, kind) {
    root.traverse((o) => {
      if (!o.isMesh || o.userData.selOverlay) return;
      const src = Array.isArray(o.material) ? o.material[0] : o.material;
      const color = src && src.color ? linear(src.color) : [0.6, 0.6, 0.6];
      const cls = this.classify(o, kind, color, src);
      if (!cls) return;
      o.material = this.material(cls, color, { doubleSided: src && src.side === THREE.DoubleSide, ...(src && src.transparent ? { opacity: src.opacity } : {}) });
      o.userData.surfClass = cls; this.count++;
    });
  }

  classify(o, kind, color, src) {
    const name = (x) => { for (let p = x; p; p = p.parent) if (p.name) { const n = p.name; if (/^n\d+$/.test(n) || ['housing', 'element', 'gasket', 'rivets', 'rails', 'plenum', 'canisters', 'fasteners'].includes(n) || n.startsWith('DEMO_')) return n; } return ''; };
    const n = name(o);
    if (kind === 'product') {
      // the GLB nodes carry the CAD node ids (n2, n64 …): their class comes from the verified part names
      for (let p = o; p; p = p.parent) if (this.unitClasses && this.unitClasses[p.name]) return this.unitClasses[p.name];
      return 'keep';
    }
    if (kind === 'carbon') {                                        // M05SAF-0218-XB (pipeline/convert_carbon.py node names)
      return { housing: 'frame-fine', plenum: 'frame-fine', canisters: 'frame-fine', gasket: 'rubber', fasteners: 'alu' }[n] || 'keep';   // light galvanised (reads on the black stage)
    }
    if (kind === 'hepa') {
      return { housing: 'frame', rails: 'galv', gasket: 'rubber', rivets: 'alu', element: 'media' }[n] || 'keep';
    }
    if (kind === 'base') {
      // sheet-metal parts are the kit's powder-coat finish (agreed grey); the rest keep their STEP colours as zinc / steel
      if (src && src.name === 'm0') return 'powder-dark';
      return lum(color) > 0.3 ? 'zinc' : lum(color) > 0.15 ? 'galv' : 'powder-dark';
    }
    if (kind === 'machine') {
      if (n.startsWith('DEMO_Hose')) return 'hose';
      if (src && src.transparent) return null;                     // glass stays as supplied
      const l = lum(color), sat = Math.max(...color) - Math.min(...color);
      if (sat > 0.25) return 'plastic';                            // signal tower, buttons
      return l > 0.25 ? 'paint' : 'paint-dark';
    }
    return null;
  }
}
