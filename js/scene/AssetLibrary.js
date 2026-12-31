import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ASSETS } from '../config/catalog.js';
import { MaterialSystem } from './Materials.js';

/**
 * Loads the catalog's 3D assets once and hands out instances. Instances share geometry and materials with the cached
 * template (cloning a node tree, not its buffers), so switching a configuration back and forth never re-downloads or
 * duplicates GPU memory.
 *
 * Where a file comes from is decided by `resolveUrl(asset)`: the public preview URL now; a short-lived signed URL from
 * the private storage once the backend exists (Phase 4) — the rest of the app does not change.
 */
export class AssetLibrary {
  constructor({ resolveUrl = (a) => a.preview, materials = new MaterialSystem(), base = '' } = {}) {
    this.resolveUrl = resolveUrl; this.materials = materials; this.base = base;
    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.templates = new Map();      // asset id -> Promise<THREE.Object3D>
    this.loads = 0;                  // network loads (tests: each asset loads once)
  }

  available(id) { return !!ASSETS[id] && ASSETS[id].status === 'available'; }

  /** A fresh instance of the asset (shared geometry / materials), or null when the asset is pending. */
  async instance(id) {
    if (!this.available(id)) return null;
    if (!this.templates.has(id)) {
      // the promise is stored at once (before the URL is resolved), so two requests at the same moment share one load
      const kind = ASSETS[id].kind;
      this.templates.set(id, (async () => {
        const url = await this.resolveUrl(ASSETS[id]);
        if (!url) throw new Error(`no source for asset ${id}`);
        this.loads++;
        const [g] = await Promise.all([this.loader.loadAsync(url), kind === 'product' && this.materials ? this.materials.loadUnitClasses(`${this.base}data/components/materials.json`) : null]);
        const root = g.scene; root.name = `asset:${id}`;
        root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        if (this.materials) this.materials.apply(root, kind);       // physically based display materials (Materials.js)
        return root;
      })().catch((err) => { this.templates.delete(id); throw err; }));
    }
    const tpl = await this.templates.get(id);
    const inst = tpl.clone(true);
    inst.userData.assetId = id;
    return inst;
  }
}
