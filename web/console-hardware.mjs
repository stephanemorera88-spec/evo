// Direction C Stainless Console 3D hardware primitives:
// 64-frame WebP knob sprite atlases, skewed 7-segment #2D5BFF LED readouts,
// pooled dark gunmetal steel plates, 3-sliced hardware button caps, scope glow
// curves (with --console-scope-accent), and live #glCanvas porthole geometry sync.

export const EB = '#2D5BFF';
export const EB_MID = '#5E8BFF';
export const EB_HOT = '#E8F1FF';

function polar(cx, cy, r, deg) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

export function parseCssColor(raw) {
  const s = String(raw || '').trim();
  const hex6 = /^#([0-9a-f]{6})$/i.exec(s);
  if (hex6) {
    const n = parseInt(hex6[1], 16);
    return { hex: s, r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const hex3 = /^#([0-9a-f]{3})$/i.exec(s);
  if (hex3) {
    const h = hex3[1];
    const r = parseInt(h[0] + h[0], 16);
    const g = parseInt(h[1] + h[1], 16);
    const b = parseInt(h[2] + h[2], 16);
    return { hex: s, r, g, b };
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
  if (rgb) {
    const r = Number(rgb[1]), g = Number(rgb[2]), b = Number(rgb[3]);
    return { hex: `rgb(${r},${g},${b})`, r, g, b };
  }
  return { hex: EB, r: 45, g: 91, b: 255 };
}

export function makePaletteFromRgb({ hex, r, g, b }) {
  const mix = (c, t, k) => Math.round(c + (t - c) * k);
  return {
    hex,
    r,
    g,
    b,
    midR: mix(r, 255, 0.28),
    midG: mix(g, 255, 0.30),
    midB: mix(b, 255, 0.35),
    hotR: mix(r, 255, 0.86),
    hotG: mix(g, 255, 0.89),
    hotB: mix(b, 255, 0.94),
  };
}

export const BLUE_PALETTE = makePaletteFromRgb(parseCssColor(EB));

export function getScopeAccentPalette() {
  if (typeof getComputedStyle === 'function' && document?.documentElement?.nodeType === 1) {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--console-scope-accent');
    if (raw && raw.trim()) return makePaletteFromRgb(parseCssColor(raw));
  }
  return BLUE_PALETTE;
}

export function drawStainlessScopeGrid(ctx, w, h, pal = BLUE_PALETTE) {
  ctx.strokeStyle = `rgba(${pal.r}, ${pal.g}, ${pal.b}, 0.14)`;
  ctx.lineWidth = 1;
  const cols = 12, rows = 4;
  for (let i = 1; i < cols; i++) {
    const x = Math.round((w * i) / cols) + 0.5;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let j = 1; j < rows; j++) {
    const y = Math.round((h * j) / rows) + 0.5;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  ctx.strokeStyle = `rgba(${pal.midR}, ${pal.midG}, ${pal.midB}, 0.24)`;
  const cy = Math.round(h * 0.5) + 0.5;
  ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(w, cy); ctx.stroke();
}

export function strokeGlowingCurve(ctx, pts, { pal = BLUE_PALETTE, alpha = 1.0, width = 2.0, fillBottom = null } = {}) {
  if (!pts.length) return;
  if (fillBottom !== null && typeof ctx.createLinearGradient === 'function') {
    const grad = ctx.createLinearGradient(0, 0, 0, fillBottom);
    if (grad && typeof grad.addColorStop === 'function') {
      grad.addColorStop(0, `rgba(${pal.r}, ${pal.g}, ${pal.b}, ${(0.28 * alpha).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${pal.r}, ${pal.g}, ${pal.b}, 0.01)`);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], fillBottom);
      for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.lineTo(pts[pts.length - 1][0], fillBottom);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.strokeStyle = `rgba(${pal.r}, ${pal.g}, ${pal.b}, ${(0.64 * alpha).toFixed(3)})`;
  ctx.lineWidth = width * 2.8;
  ctx.shadowColor = pal.hex;
  ctx.shadowBlur = 12;
  ctx.stroke();

  ctx.shadowBlur = 5;
  ctx.strokeStyle = `rgba(${pal.midR}, ${pal.midG}, ${pal.midB}, ${(0.90 * alpha).toFixed(3)})`;
  ctx.lineWidth = width * 1.4;
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = `rgba(${pal.hotR}, ${pal.hotG}, ${pal.hotB}, ${(0.96 * alpha).toFixed(3)})`;
  ctx.lineWidth = width * 0.68;
  ctx.stroke();
  ctx.restore();
}

const SEG_MAP = {
  '0': [1,1,1,1,1,1,0], '1': [0,1,1,0,0,0,0], '2': [1,1,0,1,1,0,1],
  '3': [1,1,1,1,0,0,1], '4': [0,1,1,0,0,1,1], '5': [1,0,1,1,0,1,1],
  '6': [1,0,1,1,1,1,1], '7': [1,1,1,0,0,0,0], '8': [1,1,1,1,1,1,1],
  '9': [1,1,1,1,0,1,1], '-': [0,0,0,0,0,0,1], 'C': [1,0,0,1,1,1,0],
  'L': [0,0,0,1,1,1,0], 'R': [1,1,1,0,1,1,1], ' ': [0,0,0,0,0,0,0],
};

export function sevenSegSvgMarkup(text, { h = 8.6, slots = 2 } = {}) {
  const raw = String(text);
  const chars = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '.') {
      if (chars.length) chars[chars.length - 1].dot = true;
    } else {
      chars.push({ ch: raw[i].toUpperCase(), dot: false });
    }
  }
  while (chars.length < slots) chars.unshift({ ch: ' ', dot: false });
  if (chars.length > slots + 1) chars.splice(0, chars.length - (slots + 1));

  const dw = h * 0.56;
  const gap = h * 0.22;
  const pitch = dw + gap;
  const dotExtra = chars.some((c) => c.dot) ? h * 0.20 : 0;
  const padX = 3.5, padY = 2.0;
  const totalW = Math.ceil(chars.length * pitch - gap + dotExtra + padX * 2);
  const boxH = Math.ceil(h + padY * 2);
  const t = Math.max(1.2, h * 0.145);

  let glowLayer = '';
  let coreLayer = '';
  let xCursor = padX;

  for (let idx = 0; idx < chars.length; idx++) {
    const item = chars[idx];
    const ox = xCursor, oy = padY, w = dw, hh = h, m = hh / 2;
    const bars = [
      `M ${ox+t*0.7} ${oy} L ${ox+w-t*0.7} ${oy} L ${ox+w-t*1.35} ${oy+t} L ${ox+t*1.35} ${oy+t} Z`,
      `M ${ox+w} ${oy+t*0.6} L ${ox+w} ${oy+m-t*0.35} L ${ox+w-t} ${oy+m-t*0.8} L ${ox+w-t} ${oy+t*1.25} Z`,
      `M ${ox+w} ${oy+m+t*0.35} L ${ox+w} ${oy+hh-t*0.6} L ${ox+w-t} ${oy+hh-t*1.25} L ${ox+w-t} ${oy+m+t*0.8} Z`,
      `M ${ox+t*1.35} ${oy+hh-t} L ${ox+w-t*1.35} ${oy+hh-t} L ${ox+w-t*0.7} ${oy+hh} L ${ox+t*0.7} ${oy+hh} Z`,
      `M ${ox} ${oy+m+t*0.35} L ${ox+t} ${oy+m+t*0.8} L ${ox+t} ${oy+hh-t*1.25} L ${ox} ${oy+hh-t*0.6} Z`,
      `M ${ox} ${oy+t*0.6} L ${ox+t} ${oy+t*1.25} L ${ox+t} ${oy+m-t*0.8} L ${ox} ${oy+m-t*0.35} Z`,
      `M ${ox+t*0.75} ${oy+m} L ${ox+t*1.35} ${oy+m-t*0.52} L ${ox+w-t*1.35} ${oy+m-t*0.52} L ${ox+w-t*0.75} ${oy+m} L ${ox+w-t*1.35} ${oy+m+t*0.52} L ${ox+t*1.35} ${oy+m+t*0.52} Z`,
    ];
    const active = SEG_MAP[item.ch] || SEG_MAP[' '];
    for (let bIdx = 0; bIdx < 7; bIdx++) {
      const d = bars[bIdx];
      if (active[bIdx] === 1) {
        glowLayer += `<path d="${d}" fill="${EB}" stroke="${EB_MID}" stroke-width="0.65" filter="url(#segBloom)"/>`;
        coreLayer += `<path d="${d}" fill="${EB_HOT}"/>`;
      } else {
        coreLayer += `<path d="${d}" fill="rgba(70,110,255,0.06)"/>`;
      }
    }
    if (item.dot) {
      const cx = ox + w + t * 0.95, cy = oy + hh - t * 0.35;
      glowLayer += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(t*0.60).toFixed(1)}" fill="${EB}" filter="url(#segBloom)"/>`;
      coreLayer += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(t*0.48).toFixed(1)}" fill="${EB_HOT}"/>`;
      xCursor += pitch + h * 0.18;
    } else {
      xCursor += pitch;
    }
  }
  return `<svg width="${totalW}" height="${boxH}" viewBox="0 0 ${totalW} ${boxH}" style="transform:skewX(-6deg);display:block">${glowLayer}${coreLayer}</svg>`;
}

export function setSevenSeg(boxEl, text, opts) {
  if (!boxEl) return;
  const s = String(text);
  if (boxEl.dataset && boxEl.dataset.seg === s) return;
  if (boxEl.dataset) boxEl.dataset.seg = s;
  boxEl.innerHTML = sevenSegSvgMarkup(s, opts);
}

export function formatKnobSeg(def, v, norm, id, hero) {
  if (hero && def && def.unit === 'hz') {
    return v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 1 : 2) : String(Math.round(v));
  }
  if (id && /\.pan$|balance/.test(id)) {
    if (Math.abs(v) < 0.03) return '0C';
    return (v < 0 ? 'L' : 'R') + Math.min(9, Math.max(1, Math.round(Math.abs(v) * 9)));
  }
  if (def && def.unit === 'voices') {
    return String(Math.round(v)).padStart(2, '0');
  }
  if (id === 'noise.pitch') {
    const iv = Math.round(v);
    if (iv === 0) return '00';
    return iv < 0 ? '-' + Math.min(9, Math.round(Math.abs(iv) / 7)) : String(Math.min(99, iv)).padStart(2, '0');
  }
  return String(Math.min(99, Math.max(0, Math.round(norm * 99)))).padStart(2, '0');
}

export function buildKnobTicksMarkup(boxSz, size, hero) {
  const cx = boxSz / 2, cy = boxSz / 2;
  const numTicks = hero ? 13 : 9;
  const rIn = size * (hero ? 0.56 : 0.58);
  let out = '';
  for (let i = 0; i < numTicks; i++) {
    const major = hero && i % 3 === 0;
    const dg = 135 + (i / (numTicks - 1)) * 270;
    const len = hero ? (major ? 3.2 : 2.0) : 1.8;
    const p1 = polar(cx, cy, rIn, dg);
    const p2 = polar(cx, cy, rIn + len, dg);
    out += `<line x1="${(p1.x+0.3).toFixed(2)}" y1="${(p1.y+0.45).toFixed(2)}" x2="${(p2.x+0.3).toFixed(2)}" y2="${(p2.y+0.45).toFixed(2)}" stroke="rgba(225,235,250,0.34)" stroke-width="${major ? 1.2 : 0.9}" stroke-linecap="round"/>`;
    out += `<line x1="${p1.x.toFixed(2)}" y1="${p1.y.toFixed(2)}" x2="${p2.x.toFixed(2)}" y2="${p2.y.toFixed(2)}" stroke="${major ? 'rgba(215,225,240,0.75)' : 'rgba(10,12,16,0.85)'}" stroke-width="${major ? 1.1 : 0.85}" stroke-linecap="round"/>`;
  }
  return out;
}

export function setKnobAtlasFrame(spriteEl, norm) {
  const frame = Math.max(0, Math.min(63, Math.round(norm * 63)));
  const gx = frame & 7;
  const gy = frame >> 3;
  spriteEl.style.backgroundPosition = `${((gx / 7) * 100).toFixed(3)}% ${((gy / 7) * 100).toFixed(3)}%`;
}

export function addCornerScrews(plateEl, doc = document) {
  ['tl', 'tr', 'bl', 'br'].forEach((pos) => {
    const s = doc.createElement('span');
    s.className = `torx-screw corner ${pos}`;
    plateEl.appendChild(s);
  });
}

export function syncPortholeGeometry(portholeStageEl) {
  if (!portholeStageEl || !document?.documentElement?.style?.setProperty) return;
  const r = portholeStageEl.getBoundingClientRect();
  if (!r || r.width < 40 || r.height < 40) return;
  const cx = r.left + r.width * 0.5;
  const cy = r.top + r.height * 0.5;
  const ringSz = Math.round(r.width * 1.021);
  const clipR = Math.round(ringSz * 0.34);
  const canvasSz = Math.round(clipR * 2.46);
  const st = document.documentElement.style;
  st.setProperty('--porthole-cx', `${cx.toFixed(1)}px`);
  st.setProperty('--porthole-cy', `${cy.toFixed(1)}px`);
  st.setProperty('--porthole-ring-sz', `${ringSz}px`);
  st.setProperty('--porthole-canvas-sz', `${canvasSz}px`);
  st.setProperty('--porthole-clip-r', `${clipR}px`);
}

function sliceButtonCapUrl(img, targetW, targetH) {
  const dpr = 2;
  const cw = Math.max(24, Math.round(targetW * dpr));
  const ch = Math.max(16, Math.round(targetH * dpr));
  const cv = document.createElement('canvas');
  cv.width = cw;
  cv.height = ch;
  const ctx = cv.getContext('2d');
  const sw = img.naturalWidth, sh = img.naturalHeight;
  const sLeft = Math.round(sw * 0.36);
  const sRight = Math.round(sw * 0.16);
  const sMid = sw - sLeft - sRight;

  const dLeft = Math.min(Math.round(cw * 0.52), Math.round((sLeft / sh) * ch));
  const dRight = Math.min(Math.round(cw * 0.25), Math.round((sRight / sh) * ch));
  const dMid = Math.max(1, cw - dLeft - dRight);

  ctx.drawImage(img, 0, 0, sLeft, sh, 0, 0, dLeft, ch);
  ctx.drawImage(img, sLeft, 0, sMid, sh, dLeft, 0, dMid, ch);
  ctx.drawImage(img, sw - sRight, 0, sRight, sh, dLeft + dMid, 0, dRight, ch);
  return cv.toDataURL('image/png');
}

function makePooledSteelUrl(baseImg, w, h, { ox = 0, oy = 0, poolX = 0.48, poolY = 0.30, poolBoost = 0.22, edgeDark = 0.35, seed = 1 } = {}) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');

  const bw = baseImg.naturalWidth, bh = baseImg.naturalHeight;
  const sx = Math.floor(ox * Math.max(1, bw - Math.min(bw, w))) % Math.max(1, bw - 200);
  const sy = Math.floor(oy * Math.max(1, bh - Math.min(bh, h))) % Math.max(1, bh - 120);
  const sw = Math.min(bw - sx, Math.max(320, w));
  const sh = Math.min(bh - sy, Math.max(200, h));
  ctx.drawImage(baseImg, sx, sy, sw, sh, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  let s = (seed * 2654435761) >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let y = 0; y < h; y++) {
    const rowGain = 1.0 + (rnd() - 0.5) * 0.16;
    let streak = (rnd() - 0.5) * 14;
    for (let x = 0; x < w; x++) {
      streak = streak * 0.96 + (rnd() - 0.5) * 5.2;
      const idx = (y * w + x) * 4;
      const baseLum = (d[idx] * 0.3 + d[idx + 1] * 0.59 + d[idx + 2] * 0.11) * 0.90 * rowGain + streak + 12;
      const r = Math.max(36, Math.min(158, baseLum));
      d[idx] = r;
      d[idx + 1] = Math.min(162, r + 1.4);
      d[idx + 2] = Math.min(168, r + 3.4);
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const gLight = ctx.createRadialGradient(w * poolX, h * poolY, w * 0.03, w * poolX, h * poolY, Math.max(w, h) * 0.56);
  gLight.addColorStop(0, `rgba(210, 218, 230, ${poolBoost})`);
  gLight.addColorStop(0.48, `rgba(165, 172, 184, ${(poolBoost * 0.34).toFixed(3)})`);
  gLight.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = gLight;
  ctx.fillRect(0, 0, w, h);

  const gVig = ctx.createRadialGradient(w * 0.5, h * 0.38, Math.min(w, h) * 0.16, w * 0.5, h * 0.52, Math.max(w, h) * 0.74);
  gVig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  gVig.addColorStop(1, `rgba(4, 5, 8, ${edgeDark})`);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = gVig;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  return cv.toDataURL('image/png');
}

export function hydrateStainlessHardware(rootEl) {
  if (typeof Image === 'undefined' || !rootEl) return { refreshButtons() {}, ready: Promise.resolve(false) };

  const loadImg = (rel) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = new URL(rel, import.meta.url).href;
  });

  let btnAssets = null;
  const sliceCache = new Map();
  const getSliced = (key, img, w, h) => {
    const qw = Math.max(28, Math.round(w / 2) * 2);
    const qh = Math.max(18, Math.round(h));
    const ck = `${key}_${qw}_${qh}`;
    if (!sliceCache.has(ck)) sliceCache.set(ck, `url(${sliceButtonCapUrl(img, qw, qh)})`);
    return sliceCache.get(ck);
  };

  function refreshButtons() {
    if (!btnAssets) return;
    const all = document.querySelectorAll('#analogConsole .hw-btn, #analogConsole .ac-btn:not(.compact-op), #analogConsole .ac-tab-btn, #evoModeToggle .mode-btn');
    for (let i = 0; i < all.length; i++) {
      const b = all[i];
      if (!b.style || typeof b.style.setProperty !== 'function') continue;
      const r = b.getBoundingClientRect();
      if (!r || r.width < 12 || r.height < 12) continue;
      if (b.classList.contains('morph')) {
        b.style.setProperty('--cap-morph', getSliced('morph', btnAssets.morph, r.width, r.height));
      } else {
        b.style.setProperty('--cap-off', getSliced('off', btnAssets.off, r.width, r.height));
        b.style.setProperty('--cap-lit', getSliced('lit', btnAssets.lit, r.width, r.height));
        b.style.setProperty('--cap-act', getSliced('act', btnAssets.act, r.width, r.height));
      }
    }
  }

  const ready = Promise.all([
    loadImg('./assets/console/steel_plate_base.webp'),
    loadImg('./assets/console/btn_off.webp'),
    loadImg('./assets/console/btn_lit.webp'),
    loadImg('./assets/console/btn_active.webp'),
    loadImg('./assets/console/morph_lit.webp'),
  ]).then(([steelImg, off, lit, act, morph]) => {
    btnAssets = { off, lit, act, morph };
    const plateSpecs = [
      ['earL', 30, 700, { ox: 0.05, oy: 0.10, poolX: 0.50, poolY: 0.30, poolBoost: 0.15, edgeDark: 0.36, seed: 11 }],
      ['earR', 30, 700, { ox: 0.88, oy: 0.15, poolX: 0.50, poolY: 0.30, poolBoost: 0.15, edgeDark: 0.36, seed: 12 }],
      ['plateWings', 520, 420, { ox: 0.08, oy: 0.06, poolX: 0.46, poolY: 0.28, poolBoost: 0.22, edgeDark: 0.34, seed: 21 }],
      ['plateCore', 520, 260, { ox: 0.18, oy: 0.52, poolX: 0.48, poolY: 0.30, poolBoost: 0.20, edgeDark: 0.35, seed: 22 }],
      ['plateCenter', 460, 620, { ox: 0.42, oy: 0.12, poolX: 0.50, poolY: 0.26, poolBoost: 0.24, edgeDark: 0.33, seed: 23 }],
      ['plateCrown', 520, 340, { ox: 0.62, oy: 0.08, poolX: 0.52, poolY: 0.28, poolBoost: 0.22, edgeDark: 0.34, seed: 24 }],
      ['plateHalo', 520, 350, { ox: 0.55, oy: 0.48, poolX: 0.52, poolY: 0.32, poolBoost: 0.20, edgeDark: 0.35, seed: 25 }],
      ['plateFoot', 960, 110, { ox: 0.12, oy: 0.78, poolX: 0.46, poolY: 0.38, poolBoost: 0.18, edgeDark: 0.36, seed: 26 }],
    ];
    for (const [id, w, h, opts] of plateSpecs) {
      const node = rootEl.querySelector ? rootEl.querySelector(`#${id}`) : null;
      if (node) node.style.backgroundImage = `url(${makePooledSteelUrl(steelImg, w, h, opts)})`;
    }
    refreshButtons();
    return true;
  }).catch(() => false);

  if (typeof window !== 'undefined') window.__CONSOLE_HW_READY__ = ready;
  return { refreshButtons, ready };
}
