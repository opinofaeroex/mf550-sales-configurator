import * as THREE from 'three';

/**
 * Tags: small labels with a leader line pinned to points in the 3D scene (hardware names during the installation,
 * filtration stages, hotspot descriptions). Re-projected on every rendered frame; a tag whose point is behind the
 * camera or outside the view is hidden. Pure HTML over the canvas: no pointer events unless the tag is interactive.
 *
 *   tags.set(id, { at: () => Vector3 (world), title, sub, dx, dy, cls })   — create or update
 *   tags.remove(id) · tags.clear(prefix)
 */
export class Tags {
  constructor(viewer, layer) {
    this.viewer = viewer; this.layer = layer; this.items = new Map();
    viewer.afterRender.add(() => this.update());
  }

  set(id, spec) {
    let t = this.items.get(id);
    if (!t) {
      const el = document.createElement('div'); el.className = 'tag'; el.dataset.tag = id;
      el.innerHTML = '<i class="tag-line"></i><i class="tag-dot"></i><div class="tag-label"><b></b><small></small></div>';
      this.layer.append(el);
      t = { el, line: el.querySelector('.tag-line'), dot: el.querySelector('.tag-dot'), label: el.querySelector('.tag-label') };
      this.items.set(id, t);
    }
    Object.assign(t, spec);
    t.el.className = `tag ${spec.cls || ''}`;
    if (t.shownTitle !== spec.title || t.shownSub !== spec.sub) {
      t.label.querySelector('b').textContent = spec.title || '';
      const s = t.label.querySelector('small'); s.textContent = spec.sub || ''; s.hidden = !spec.sub;
      t.shownTitle = spec.title; t.shownSub = spec.sub;
    }
    this.viewer.requestRender();
    return t;
  }

  has(id) { return this.items.has(id); }
  remove(id) { const t = this.items.get(id); if (t) { t.el.remove(); this.items.delete(id); this.viewer.requestRender(); } }
  clear(prefix = '') { for (const id of [...this.items.keys()]) if (id.startsWith(prefix)) this.remove(id); }

  /** Where each tag is on screen now (tests). */
  positions() { const o = {}; for (const [id, t] of this.items) o[id] = t.screen || null; return o; }

  update() {
    const w = this.layer.clientWidth, h = this.layer.clientHeight, cam = this.viewer.camera, v = new THREE.Vector3();
    const shown = [];
    for (const t of this.items.values()) {
      const p = t.at && t.at(); if (!p) { t.el.style.display = 'none'; t.screen = null; continue; }
      v.copy(p).project(cam);
      if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { t.el.style.display = 'none'; t.screen = null; continue; }
      t.el.style.display = '';
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      const lw = t.label.offsetWidth || 150, lh = t.label.offsetHeight || 30;
      let lx = x + (t.dx ?? 40), ly = y + (t.dy ?? -50) - lh / 2;
      if (t.dx < 0) lx = x + t.dx - lw;
      lx = Math.max(6, Math.min(w - lw - 6, lx)); ly = Math.max(6, Math.min(h - lh - 6, ly));
      shown.push({ t, x, y, lx, ly, lw, lh });
    }
    // labels never cover each other: top to bottom, a label that overlaps one above it moves down below that one
    shown.sort((a, b) => a.ly - b.ly);
    for (let i = 0; i < shown.length; i++) {
      const a = shown[i];
      for (let k = 0; k < i; k++) {
        const b = shown[k];
        if (a.lx < b.lx + b.lw + 4 && b.lx < a.lx + a.lw + 4 && a.ly < b.ly + b.lh + 4 && b.ly < a.ly + a.lh + 4) { a.ly = b.ly + b.lh + 4; k = -1; }
      }
      a.ly = Math.min(h - a.lh - 6, a.ly);
    }
    for (const { t, x, y, lx, ly, lw, lh } of shown) {
      t.dot.style.transform = `translate(${x - 4}px, ${y - 4}px)`;
      t.label.style.transform = `translate(${lx}px, ${ly}px)`;
      const ex = lx + (lx + lw / 2 < x ? lw : 0), ey = ly + lh / 2, len = Math.hypot(ex - x, ey - y), ang = Math.atan2(ey - y, ex - x);
      t.line.style.width = `${len}px`; t.line.style.transform = `translate(${x}px, ${y}px) rotate(${ang}rad)`;
      t.screen = { x, y, label: { x: lx, y: ly, w: lw, h: lh } };
    }
  }
}
