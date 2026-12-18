import * as THREE from 'three';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';

/**
 * View in AR (Phase 5) — the configured product (base + Mist-Fit 550, exactly as in the 3D view, at 1:1 scale):
 *   iPhone / iPad (Safari): AR Quick Look with a USDZ file generated in the browser from the current scene;
 *   Android (Chrome + ARCore): WebXR immersive-ar with hit-test — tap to place it on the floor;
 *   anything else: the 3D view stays the fallback, with a QR code to open the same configuration on a phone.
 */
export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export async function arSupport() {
  const a = document.createElement('a');
  const quickLook = !!(a.relList && a.relList.supports && a.relList.supports('ar')) && isIOS();
  let webxr = false;
  try { webxr = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch { webxr = false; }
  return { quickLook, webxr, any: quickLook || webxr };
}

/** A copy of the configured product with solid materials (the filter view's transparency is not exported). */
function exportable(product) {
  const root = product.root.clone(true);
  root.position.set(0, 0, 0);
  const overlays = [];
  root.traverse((o) => { if (o.userData.selOverlay || !o.visible) overlays.push(o); else if (o.isMesh && o.userData.solid) o.material = o.userData.solid; });
  for (const o of overlays) o.removeFromParent();                // the selection highlight and hidden parts (the unit's own HEPA) are not exported
  return root;
}

/** USDZ of the configured product (metres, Y up — Quick Look's units), as a Blob. */
export async function exportUSDZ(product) {
  const root = exportable(product);
  const scene = new THREE.Scene(); scene.add(root);
  const data = await new USDZExporter().parseAsync(scene, { quickLookCompatible: true });
  return new Blob([data], { type: 'model/vnd.usdz+zip' });
}

/** iOS: open AR Quick Look on the generated USDZ (must run from a tap). */
export async function openQuickLook(product, name = 'Mist-Fit-550') {
  const url = URL.createObjectURL(await exportUSDZ(product));
  const a = document.createElement('a'); a.rel = 'ar'; a.href = `${url}#allowsContentScaling=0`; a.download = `${name}.usdz`;
  a.append(document.createElement('img'));                         // Quick Look needs an <img> child
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * Android: WebXR AR session on the viewer's renderer. A ring follows the floor (hit-test); a tap places the product;
 * the overlay's Exit button ends the session. The product's scale is never changed (1:1).
 */
export async function startWebXR({ viewer, product, overlay, onEnd = () => {} }) {
  const r = viewer.renderer;
  const session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'local-floor'], domOverlay: { root: overlay } });
  const saved = { background: viewer.scene.background, stage: viewer.stage.visible, cam: viewer.camera.position.clone(), target: viewer.controls.target.clone() };
  viewer.scene.background = null; viewer.stage.visible = false; viewer.xrActive = true;
  r.xr.enabled = true; r.xr.setReferenceSpaceType('local'); await r.xr.setSession(session);
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3aa0ff }));
  reticle.matrixAutoUpdate = false; reticle.visible = false; viewer.scene.add(reticle);
  const root = product.root, home = root.position.clone(); root.visible = false;
  const viewerSpace = await session.requestReferenceSpace('viewer');
  const hitSource = await session.requestHitTestSource({ space: viewerSpace });
  session.addEventListener('select', () => {
    if (!reticle.visible) return;
    const m = new THREE.Matrix4().copy(reticle.matrix), p = new THREE.Vector3().setFromMatrixPosition(m);
    root.position.copy(p); root.visible = true; viewer.requestRender();
  });
  r.setAnimationLoop((t, frame) => {
    if (frame) {
      const hits = frame.getHitTestResults(hitSource);
      if (hits.length) { const pose = hits[0].getPose(r.xr.getReferenceSpace()); reticle.visible = true; reticle.matrix.fromArray(pose.transform.matrix); } else reticle.visible = false;
    }
    r.render(viewer.scene, viewer.camera);
  });
  session.addEventListener('end', () => {
    r.setAnimationLoop(null); r.xr.enabled = false; hitSource.cancel && hitSource.cancel();
    reticle.removeFromParent(); root.position.copy(home); root.visible = true;
    viewer.scene.background = saved.background; viewer.stage.visible = saved.stage; viewer.xrActive = false;
    viewer.camera.position.copy(saved.cam); viewer.controls.target.copy(saved.target); viewer.resize(); viewer.requestRender();
    onEnd();
  });
  return session;
}
