(() => {
  'use strict';

  /* =========================================================
     1. UTILITIES
  ========================================================= */
  const $ = (id) => document.getElementById(id);
  const uid = () => 'id_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  function showToast(msg, isError = false) {
    const container = $('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.22s';
      setTimeout(() => el.remove(), 240);
    }, 2800);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function canvasToBlob(canvas, type = 'image/png', quality = 0.92) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }

  function loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось декодировать изображение')); };
      img.src = url;
    });
  }

  function loadImageFromUrl(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
    const num = parseInt(full, 16) || 0;
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(x => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function hsvToRgb(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    if (h < 0) h += 360;
    return { h, s: max === 0 ? 0 : d / max, v: max };
  }

  /* =========================================================
     2. ZIP / OPENRASTER (.ORA) & PHOTOSHOP (.PSD) CODECS
  ========================================================= */
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function createZip(entries) {
    const enc = new TextEncoder();
    const localParts = [], centralParts = [];
    let offset = 0;
    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name);
      const data = entry.data;
      const crc = crc32(data);
      const lh = new ArrayBuffer(30 + nameBytes.length);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      new Uint8Array(lh, 30).set(nameBytes);
      localParts.push(new Uint8Array(lh), data);

      const ch = new ArrayBuffer(46 + nameBytes.length);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true); cv.setUint32(42, offset, true);
      new Uint8Array(ch, 46).set(nameBytes);
      centralParts.push(new Uint8Array(ch));
      offset += 30 + nameBytes.length + data.length;
    }
    const centralSize = centralParts.reduce((a, b) => a + b.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], { type: 'application/zip' });
  }

  async function readZip(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const dec = new TextDecoder();
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocdOffset = i; break; }
    }
    if (eocdOffset < 0) throw new Error('Некорректный ZIP/ORA архив');
    const totalEntries = view.getUint16(eocdOffset + 10, true);
    let cdOffset = view.getUint32(eocdOffset + 16, true);
    const files = {};
    for (let i = 0; i < totalEntries; i++) {
      if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
      const method = view.getUint16(cdOffset + 10, true);
      const compSize = view.getUint32(cdOffset + 20, true);
      const nameLen = view.getUint16(cdOffset + 28, true);
      const extraLen = view.getUint16(cdOffset + 30, true);
      const commentLen = view.getUint16(cdOffset + 32, true);
      const localOffset = view.getUint32(cdOffset + 42, true);
      const name = dec.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const rawData = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) files[name] = rawData;
      else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        try {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          writer.write(rawData); writer.close();
          files[name] = new Uint8Array(await new Response(ds.readable).arrayBuffer());
        } catch {}
      }
      cdOffset += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  function decodePsdComposite(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    if (view.getUint32(0, false) !== 0x38425053) throw new Error('Файл не является корректным PSD');
    if (view.getUint16(4, false) !== 1) throw new Error('Поддерживаются только стандартные PSD (v1)');
    const channels = view.getUint16(12, false);
    const height = view.getUint32(14, false);
    const width = view.getUint32(18, false);
    const depth = view.getUint16(22, false);
    const colorMode = view.getUint16(24, false);
    if (depth !== 8 || (colorMode !== 3 && colorMode !== 1)) throw new Error('Поддерживаются PSD 8-бит RGB/Grayscale');

    let pos = 26;
    pos += 4 + view.getUint32(pos, false);
    pos += 4 + view.getUint32(pos, false);
    pos += 4 + view.getUint32(pos, false);
    const compression = view.getUint16(pos, false); pos += 2;
    const pixelCount = width * height;
    const planeBytes = new Uint8Array(channels * pixelCount);

    if (compression === 0) {
      planeBytes.set(bytes.subarray(pos, pos + Math.min(planeBytes.length, bytes.length - pos)));
    } else if (compression === 1) {
      pos += channels * height * 2;
      let outIdx = 0;
      const totalOut = channels * pixelCount;
      while (outIdx < totalOut && pos < bytes.length) {
        const n = view.getInt8(pos++);
        if (n >= 0) {
          const count = n + 1;
          for (let k = 0; k < count && pos < bytes.length && outIdx < totalOut; k++) planeBytes[outIdx++] = bytes[pos++];
        } else if (n !== -128) {
          const count = -n + 1, val = bytes[pos++];
          for (let k = 0; k < count && outIdx < totalOut; k++) planeBytes[outIdx++] = val;
        }
      }
    } else throw new Error('Неподдерживаемое сжатие PSD');

    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const ctx = c.getContext('2d');
    const imgData = ctx.createImageData(width, height);
    const dst = imgData.data;
    for (let i = 0; i < pixelCount; i++) {
      const p4 = i * 4;
      if (colorMode === 1) {
        const g = planeBytes[i];
        dst[p4] = g; dst[p4 + 1] = g; dst[p4 + 2] = g;
        dst[p4 + 3] = channels >= 2 ? planeBytes[pixelCount + i] : 255;
      } else {
        dst[p4] = planeBytes[i];
        dst[p4 + 1] = channels >= 2 ? planeBytes[pixelCount + i] : planeBytes[i];
        dst[p4 + 2] = channels >= 3 ? planeBytes[pixelCount * 2 + i] : planeBytes[i];
        dst[p4 + 3] = channels >= 4 ? planeBytes[pixelCount * 3 + i] : 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return { width, height, canvas: c };
  }

  /* =========================================================
     3. INDEXEDDB STORAGE
  ========================================================= */
  const Storage = {
    db: null,
    memoryFallback: { projects: {}, settings: {} },
    async init() {
      if (!('indexedDB' in window)) return;
      return new Promise((resolve) => {
        try {
          const req = indexedDB.open('ChromaStudioDB', 1);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
          };
          req.onsuccess = (e) => { this.db = e.target.result; resolve(); };
          req.onerror = () => resolve();
        } catch { resolve(); }
      });
    },
    async getSetting(key, fallback = null) {
      let lsVal = null;
      try { const raw = localStorage.getItem('velora_setting_' + key); if (raw !== null) lsVal = JSON.parse(raw); } catch (_) {}
      if (!this.db) return this.memoryFallback.settings[key] ?? lsVal ?? fallback;
      return new Promise((resolve) => {
        const tx = this.db.transaction('settings', 'readonly');
        const req = tx.objectStore('settings').get(key);
        req.onsuccess = () => resolve(req.result ? req.result.value : (lsVal ?? fallback));
        req.onerror = () => resolve(lsVal ?? fallback);
      });
    },
    async setSetting(key, value) {
      this.memoryFallback.settings[key] = value;
      try { localStorage.setItem('velora_setting_' + key, JSON.stringify(value)); } catch (_) {}
      if (!this.db) return;
      return new Promise((resolve) => {
        const tx = this.db.transaction('settings', 'readwrite');
        tx.objectStore('settings').put({ key, value });
        tx.oncomplete = () => resolve(); tx.onerror = () => resolve();
      });
    },
    async saveProject(projData) {
      this.memoryFallback.projects[projData.id] = projData;
      if (!this.db) return;
      return new Promise((resolve) => {
        const tx = this.db.transaction('projects', 'readwrite');
        tx.objectStore('projects').put(projData);
        tx.oncomplete = () => resolve(); tx.onerror = () => resolve();
      });
    },
    async getProject(id) {
      if (!this.db) return this.memoryFallback.projects[id] || null;
      return new Promise((resolve) => {
        const tx = this.db.transaction('projects', 'readonly');
        const req = tx.objectStore('projects').get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    },
    async listProjects() {
      if (!this.db) return Object.values(this.memoryFallback.projects);
      return new Promise((resolve) => {
        const tx = this.db.transaction('projects', 'readonly');
        const req = tx.objectStore('projects').getAll();
        req.onsuccess = () => resolve((req.result || []).sort((a, b) => b.updatedAt - a.updatedAt));
        req.onerror = () => resolve([]);
      });
    },
    async deleteProject(id) {
      delete this.memoryFallback.projects[id];
      if (!this.db) return;
      return new Promise((resolve) => {
        const tx = this.db.transaction('projects', 'readwrite');
        tx.objectStore('projects').delete(id);
        tx.oncomplete = () => resolve(); tx.onerror = () => resolve();
      });
    }
  };

  /* =========================================================
     4. TOOL GROUPS (FLYOUTS) & 200-BRUSH LIBRARY
  ========================================================= */
  const TOOL_GROUPS = {
    move: [
      { id: 'move', name: 'Перемещение', kbd: 'V', svg: '<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>' },
      { id: 'freeTransform', name: 'Свободная трансформация', kbd: 'Ctrl+T', isAction: true, svg: '<rect x="4" y="4" width="16" height="16" rx="1"/><circle cx="4" cy="4" r="1.5" fill="currentColor"/><circle cx="20" cy="4" r="1.5" fill="currentColor"/><circle cx="4" cy="20" r="1.5" fill="currentColor"/><circle cx="20" cy="20" r="1.5" fill="currentColor"/>' }
    ],
    marquee: [
      { id: 'rectSelect', name: 'Прямоугольная область', kbd: 'M', svg: '<rect x="4" y="5" width="16" height="14" rx="1" stroke-dasharray="3 2"/>' },
      { id: 'ellipseSelect', name: 'Овальная область', kbd: 'Shift+M', svg: '<ellipse cx="12" cy="12" rx="8" ry="6" stroke-dasharray="3 2"/>' }
    ],
    lasso: [
      { id: 'lasso', name: 'Свободное лассо', kbd: 'L', svg: '<path d="M7 22a5 5 0 0 1-2-4"/><path d="M3.3 14A6.8 6.8 0 0 1 2 10c0-4.4 4.5-8 10-8s10 3.6 10 8-4.5 8-10 8a12 12 0 0 1-5-1"/><circle cx="5" cy="16" r="2"/>' },
      { id: 'polyLasso', name: 'Прямолинейное лассо', kbd: 'Shift+L', svg: '<polygon points="4 18 9 5 20 8 15 19" stroke-dasharray="2.5 1.5"/><circle cx="4" cy="18" r="1.5" fill="currentColor"/>' }
    ],
    wand: [
      { id: 'magicWand', name: 'Волшебная палочка', kbd: 'W', svg: '<path d="m15 4-1 2 2 1-2 1 1 2-2-1-1 2-1-2-2 1 1-2-2-1 2-1-1-2 2 1 1-2 1 2Z"/><path d="m3 21 9-9"/>' },
      { id: 'quickSelect', name: 'Быстрое выделение', kbd: 'Shift+W', svg: '<circle cx="11" cy="11" r="6" stroke-dasharray="3 2"/><path d="m16 16 5 5"/>' }
    ],
    retouch: [
      { id: 'patch', name: 'Заплатка (Patch)', kbd: 'J', svg: '<rect x="4" y="8" width="16" height="8" rx="4" transform="rotate(-35 12 12)"/><circle cx="10.5" cy="12" r="0.8" fill="currentColor"/><circle cx="13.5" cy="12" r="0.8" fill="currentColor"/>' },
      { id: 'spotHeal', name: 'Точечная восстанавливающая', kbd: 'Shift+J', svg: '<circle cx="12" cy="12" r="7"/><path d="M12 8v8M8 12h8"/>' },
      { id: 'clone', name: 'Штамп (Clone Stamp)', kbd: 'S', svg: '<path d="M5 17h14v4H5z"/><path d="M10 17v-3a2 2 0 0 0-1-1.7A4 4 0 1 1 15 12.3a2 2 0 0 0-1 1.7v3"/>' }
    ],
    paint: [
      { id: 'brush', name: 'Кисть', kbd: 'B', svg: '<path d="M18.37 2.63L14 7l-1.59-1.59a2 2 0 0 0-2.82 0L8 7l9 9 1.59-1.59a2 2 0 0 0 0-2.82L17 10l4.37-4.37a2.12 2.12 0 1 0-3-3Z"/><path d="M9 8c-2 3-4 3.5-7 4l8 10c2-1 6-5 6-7"/>' },
      { id: 'pencil', name: 'Карандаш', kbd: 'N', svg: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>' },
      { id: 'mixerBrush', name: 'Микс-кисть', kbd: 'Shift+B', svg: '<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/><path d="M9 14c1.5 1.5 4.5 1.5 6 0"/>' }
    ],
    erase: [
      { id: 'eraser', name: 'Ластик', kbd: 'E', svg: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>' },
      { id: 'magicEraser', name: 'Волшебный ластик', kbd: 'Shift+E', svg: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M18 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>' }
    ],
    fill: [
      { id: 'fill', name: 'Заливка', kbd: 'G', svg: '<path d="m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11Z"/><path d="M2 13h15"/><path d="M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z"/>' },
      { id: 'gradient', name: 'Градиент', kbd: 'Shift+G', svg: '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="7" y1="8" x2="7" y2="16"/><line x1="11" y1="8" x2="11" y2="16" opacity="0.65"/><line x1="15" y1="8" x2="15" y2="16" opacity="0.3"/>' }
    ],
    filterBrush: [
      { id: 'smudge', name: 'Палец (Размазывание)', kbd: 'R', svg: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>' },
      { id: 'blur', name: 'Размытие (Blur)', kbd: 'Shift+R', svg: '<circle cx="12" cy="12" r="7" stroke-dasharray="2 2"/><circle cx="12" cy="12" r="3"/>' },
      { id: 'sharpen', name: 'Резкость (Sharpen)', kbd: '', svg: '<polygon points="12 3 20 19 4 19"/>' }
    ],
    tone: [
      { id: 'dodge', name: 'Осветлитель (Dodge)', kbd: 'O', svg: '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2"/>' },
      { id: 'burn', name: 'Затемнитель (Burn)', kbd: 'Shift+O', svg: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>' },
      { id: 'sponge', name: 'Губка (Насыщенность)', kbd: '', svg: '<rect x="4" y="6" width="16" height="12" rx="3"/><circle cx="9" cy="10" r="1" fill="currentColor"/><circle cx="15" cy="13" r="1" fill="currentColor"/><circle cx="11" cy="15" r="0.8" fill="currentColor"/>' }
    ],
    symmetry: [
      { id: 'sym_horizontal', name: 'Горизонтальная', kbd: '', isAction: true, svg: '<line x1="3" y1="12" x2="21" y2="12" stroke-dasharray="2 2"/><path d="M7 9l5-5 5 5H7z"/><path d="M7 15l5 5 5-5H7z"/>' },
      { id: 'sym_vertical', name: 'Вертикальная', kbd: '', isAction: true, svg: '<line x1="12" y1="3" x2="12" y2="21" stroke-dasharray="2 2"/><path d="M9 7L4 12l5 5V7z"/><path d="M15 7l5 5-5 5V7z"/>' },
      { id: 'sym_diagonal', name: 'Углы (45° / 135°)', kbd: '', isAction: true, svg: '<line x1="4" y1="4" x2="20" y2="20" stroke-dasharray="2 2"/><line x1="20" y1="4" x2="4" y2="20" stroke-dasharray="2 2"/><circle cx="12" cy="12" r="2.5"/>' },
      { id: 'sym_all', name: 'Все вместе (8 осей)', kbd: '', isAction: true, svg: '<line x1="12" y1="2" x2="12" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="4.9" y1="4.9" x2="19.1" y2="19.1"/><line x1="19.1" y1="4.9" x2="4.9" y2="19.1"/>' },
      { id: 'sym_custom', name: 'Кастом (лучи / угол)', kbd: '', isAction: true, svg: '<polygon points="12 2 15 9 22 9 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9 9 9"/>' },
      { id: 'sym_off', name: 'Выключить симметрию', kbd: '', isAction: true, svg: '<line x1="4" y1="4" x2="20" y2="20"/><line x1="20" y1="4" x2="4" y2="20"/>' }
    ],
    nav: [
      { id: 'hand', name: 'Рука (Панорама)', kbd: 'H', svg: '<path d="M18 11V6a2 2 0 0 0-4 0v0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>' },
      { id: 'zoom', name: 'Лупа (Масштаб)', kbd: 'Z', svg: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>' }
    ]
  };

  function build200Brushes() {
    const categories = [
      {
        cat: 'Базовые и Круглые',
        items: [
          ['Жёсткая круглая 100%', 'round', 16, 100, 6, 0, 0, 1, 0, 0, false],
          ['Жёсткая круглая 85%', 'round', 18, 85, 8, 0, 0, 1, 0, 0, false],
          ['Полумягкая круглая', 'round', 24, 55, 10, 0, 0, 1, 0, 0, false],
          ['Мягкая круглая', 'round', 36, 15, 10, 0, 0, 1, 0, 0, false],
          ['Ультрамягкая растушёвка', 'round', 64, 2, 12, 0, 0, 1, 0, 0, false],
          ['Тонкая техническая', 'round', 3, 100, 5, 0, 0, 1, 0, 0, false],
          ['Микро-лайнер 1px', 'round', 1.5, 100, 5, 0, 0, 1, 0, 0, false],
          ['Плотный овал 70%', 'round', 22, 90, 7, 0, 15, 0.7, 0, 0, false],
          ['Плоский овал 40%', 'round', 26, 90, 7, 0, 30, 0.4, 0, 0, false],
          ['Сплющенный овал 25%', 'round', 30, 85, 6, 0, 0, 0.25, 0, 0, true],
          ['Пиксельный квадрат', 'square', 8, 100, 5, 0, 0, 1, 0, 0, false],
          ['Изометрический ромб', 'square', 14, 100, 8, 0, 45, 0.6, 0, 0, false],
          ['Широкий блок', 'square', 32, 95, 10, 0, 0, 0.45, 0, 0, false],
          ['Пунктирная линия', 'round', 8, 95, 180, 0, 0, 1, 0, 0, false],
          ['Редкие точки', 'round', 10, 90, 220, 0, 0, 1, 0, 0, false],
          ['Бусины', 'round', 14, 80, 110, 0, 0, 1, 35, 0, false],
          ['Мягкий штамп', 'round', 48, 35, 25, 0, 0, 1, 0, 0, false],
          ['Контурная с нажимом', 'round', 12, 95, 5, 0, 0, 1, 0, 0, false],
          ['Гладкий эскиз', 'round', 9, 70, 6, 0, 0, 0.85, 0, 0, true],
          ['Плотная заливка', 'round', 80, 92, 12, 0, 0, 1, 0, 0, false]
        ]
      },
      {
        cat: 'Карандаши и Графит',
        items: [
          ['Карандаш 2H твёрдый', 'charcoal', 3, 90, 5, 2, 0, 1, 10, 45, false],
          ['Карандаш HB', 'charcoal', 5, 85, 6, 3, 0, 1, 15, 60, false],
          ['Карандаш 2B', 'charcoal', 7, 75, 6, 4, 10, 0.9, 20, 90, false],
          ['Карандаш 4B мягкий', 'charcoal', 10, 65, 7, 6, 15, 0.8, 25, 120, false],
          ['Карандаш 6B жирный', 'charcoal', 14, 55, 8, 8, 20, 0.75, 30, 180, false],
          ['Механический 0.5мм', 'charcoal', 2, 98, 4, 1, 0, 1, 5, 0, false],
          ['Штриховка боком грифеля', 'charcoal', 26, 50, 9, 10, 35, 0.35, 15, 20, true],
          ['Скетч-карандаш зернистый', 'charcoal', 9, 70, 10, 12, 0, 0.85, 35, 360, false],
          ['Архитектурный карандаш', 'flat', 8, 88, 6, 2, 45, 0.4, 10, 15, false],
          ['Сухой графит', 'charcoal', 18, 60, 11, 14, 0, 0.7, 40, 180, false],
          ['Сангина', 'charcoal', 16, 65, 9, 9, 25, 0.65, 25, 90, false],
          ['Сепия карандаш', 'charcoal', 12, 72, 8, 6, 15, 0.8, 20, 60, false],
          ['Растушёвка графита', 'cloud', 28, 15, 14, 10, 0, 1, 30, 360, false],
          ['Быстрый набросок', 'rake', 11, 80, 7, 5, 0, 0.7, 25, 20, true],
          ['Зернистый контур', 'stipple', 6, 90, 9, 8, 0, 1, 30, 360, false],
          ['Шершавый грифель', 'charcoal', 15, 80, 12, 16, 0, 0.6, 45, 360, false],
          ['Тонкая штриховка', 'rake', 14, 90, 15, 2, 45, 0.5, 10, 0, false],
          ['Перекрёстная штриховка', 'rake', 18, 85, 18, 5, 45, 0.6, 15, 90, false],
          ['Плотный соус', 'charcoal', 22, 45, 8, 8, 0, 0.85, 20, 180, false],
          ['Пыльца графита', 'spray', 30, 20, 18, 35, 0, 1, 40, 360, false]
        ]
      },
      {
        cat: 'Тушь и Каллиграфия',
        items: [
          ['Перо G-Pen (манга)', 'round', 8, 100, 4, 0, 0, 1, 0, 0, false],
          ['Перо Maru-Pen тонкое', 'round', 3, 100, 4, 0, 0, 1, 0, 0, false],
          ['Каллиграфия 45°', 'flat', 20, 98, 5, 0, 45, 0.25, 0, 0, false],
          ['Каллиграфия 30°', 'flat', 22, 98, 5, 0, 30, 0.22, 0, 0, false],
          ['Каллиграфия 60°', 'flat', 18, 98, 5, 0, 60, 0.25, 0, 0, false],
          ['Ленточное перо', 'flat', 24, 95, 5, 0, 0, 0.2, 0, 0, true],
          ['Готическое перо', 'square', 20, 100, 5, 0, 40, 0.22, 0, 0, false],
          ['Кисть суми-э', 'bristle', 24, 92, 6, 2, 0, 0.8, 15, 30, true],
          ['Японская тушевая', 'bristle', 18, 95, 5, 1, 0, 0.9, 10, 15, true],
          ['Живая тушь с брызгами', 'splatter', 16, 98, 12, 18, 0, 0.85, 45, 360, false],
          ['Рапидограф 0.3', 'round', 2.5, 100, 4, 0, 0, 1, 0, 0, false],
          ['Рапидограф 0.8', 'round', 6, 100, 5, 0, 0, 1, 0, 0, false],
          ['Сухая тушь', 'rake', 16, 95, 9, 4, 0, 0.5, 20, 15, true],
          ['Кисть для леттеринга', 'flat', 16, 95, 4, 0, 20, 0.45, 0, 0, false],
          ['Тонкий брашпен', 'round', 9, 98, 4, 0, 0, 1, 0, 0, false],
          ['Толстый брашпен', 'round', 24, 96, 5, 0, 0, 1, 0, 0, false],
          ['Рваный контур туши', 'charcoal', 10, 96, 6, 5, 0, 0.9, 25, 360, false],
          ['Восточная плоская', 'flat', 28, 90, 7, 2, 15, 0.3, 5, 10, true],
          ['Каллиграфия с разбросом', 'flat', 18, 95, 10, 8, 45, 0.28, 20, 15, false],
          ['Чернильное пятно', 'cloud', 26, 85, 18, 12, 0, 0.9, 40, 360, false]
        ]
      },
      {
        cat: 'Масло и Акрил',
        items: [
          ['Щетина плоская', 'bristle', 30, 88, 8, 3, 0, 0.5, 10, 15, true],
          ['Щетина круглая', 'bristle', 24, 85, 8, 4, 0, 1, 15, 360, false],
          ['Мастихин широкий', 'flat', 42, 95, 6, 1, 20, 0.22, 5, 10, true],
          ['Мастихин острый', 'flat', 24, 98, 5, 0, 45, 0.15, 0, 5, true],
          ['Импассто густое', 'bristle', 34, 92, 7, 5, 0, 0.7, 20, 45, true],
          ['Масло мягкое', 'bristle', 28, 60, 10, 4, 0, 0.85, 15, 180, false],
          ['Акрил плотный', 'flat', 26, 90, 7, 2, 10, 0.4, 8, 10, true],
          ['Акрил фактурный', 'rake', 32, 88, 9, 4, 0, 0.6, 15, 20, true],
          ['Сухая щетина', 'rake', 36, 92, 12, 6, 0, 0.55, 25, 15, true],
          ['Веерная кисть', 'rake', 44, 85, 14, 3, 90, 0.35, 10, 10, true],
          ['Фильберт (овал щетины)', 'bristle', 28, 78, 8, 3, 0, 0.65, 10, 15, true],
          ['Гуашь матовая', 'flat', 24, 82, 8, 2, 0, 0.6, 10, 30, true],
          ['Гуашь сухая', 'charcoal', 22, 75, 10, 8, 0, 0.75, 25, 90, false],
          ['Темпера', 'bristle', 20, 86, 8, 3, 15, 0.7, 15, 45, false],
          ['Мазок Ван Гога', 'rake', 28, 90, 10, 4, 0, 0.5, 10, 12, true],
          ['Крупный мазок', 'flat', 56, 85, 10, 5, 15, 0.45, 15, 25, true],
          ['Фактурный шпатель', 'square', 38, 92, 12, 4, 25, 0.3, 20, 20, true],
          ['Смешанная щетина', 'bristle', 32, 75, 11, 10, 0, 0.8, 35, 360, false],
          ['Рельефная паста', 'bristle', 26, 95, 9, 6, 0, 0.75, 25, 180, false],
          ['Художественный ворс', 'rake', 22, 80, 8, 3, 0, 0.65, 15, 25, true]
        ]
      },
      {
        cat: 'Акварель и Размытие',
        items: [
          ['Акварель мокрая', 'round', 42, 12, 14, 5, 0, 1, 20, 360, false],
          ['Акварельное пятно', 'cloud', 52, 18, 22, 12, 0, 0.9, 35, 360, false],
          ['Акварель с краем', 'round', 34, 72, 16, 4, 0, 0.85, 25, 180, false],
          ['Заливка водой', 'round', 70, 5, 15, 8, 0, 1, 15, 0, false],
          ['Белка круглая №6', 'round', 20, 35, 10, 2, 0, 0.9, 10, 0, true],
          ['Белка плоская', 'flat', 32, 28, 10, 2, 0, 0.4, 10, 10, true],
          ['Солевая текстура', 'splatter', 38, 25, 28, 45, 0, 1, 50, 360, false],
          ['Развод туши в воде', 'cloud', 46, 10, 18, 15, 0, 0.8, 40, 360, false],
          ['Лессировка мягкая', 'round', 48, 8, 12, 0, 0, 1, 0, 0, false],
          ['Влажный штрих', 'bristle', 30, 22, 12, 6, 0, 0.75, 25, 90, true],
          ['Капля акварели', 'round', 26, 65, 45, 18, 0, 0.95, 45, 360, false],
          ['Тонкая кисть №2', 'round', 8, 45, 8, 0, 0, 1, 0, 0, false],
          ['Растекание пигмента', 'cloud', 60, 14, 24, 20, 0, 1, 45, 360, false],
          ['Мягкая дымка цвета', 'round', 54, 4, 15, 10, 0, 1, 20, 0, false],
          ['Полупрозрачный мазок', 'flat', 36, 30, 12, 4, 20, 0.45, 15, 15, true],
          ['Акварельный брызг', 'spray', 40, 20, 25, 40, 0, 1, 50, 360, false],
          ['Акварель грануляция', 'stipple', 32, 35, 16, 18, 0, 1, 40, 360, false],
          ['Нежный градиент', 'round', 85, 0, 18, 0, 0, 1, 0, 0, false],
          ['Мокрая бумага', 'cloud', 40, 20, 20, 10, 0, 0.85, 30, 360, false],
          ['Колонок тонкий', 'round', 12, 55, 8, 0, 0, 1, 0, 0, false]
        ]
      },
      {
        cat: 'Пастель, Мел и Уголь',
        items: [
          ['Сухая пастель', 'charcoal', 24, 65, 10, 12, 0, 0.8, 25, 180, false],
          ['Масляная пастель', 'bristle', 20, 82, 8, 6, 15, 0.7, 20, 45, true],
          ['Школьный мел', 'charcoal', 22, 70, 11, 16, 0, 0.65, 30, 360, false],
          ['Уголь ивовый', 'charcoal', 18, 55, 9, 14, 25, 0.6, 35, 180, false],
          ['Уголь прессованный', 'charcoal', 14, 78, 7, 8, 0, 0.85, 20, 90, false],
          ['Широкий мел боком', 'flat', 40, 60, 10, 10, 30, 0.3, 20, 15, true],
          ['Крошка мела', 'stipple', 28, 75, 22, 45, 0, 1, 55, 360, false],
          ['Текстура холста', 'rake', 26, 65, 12, 8, 45, 0.7, 20, 90, false],
          ['Грубый уголь', 'charcoal', 30, 72, 12, 22, 0, 0.75, 45, 360, false],
          ['Белила меловые', 'charcoal', 16, 80, 9, 10, 0, 0.8, 25, 180, false],
          ['Мягкий пастельный блок', 'square', 34, 50, 12, 12, 10, 0.5, 20, 20, true],
          ['Шершавая пастель', 'rake', 24, 75, 14, 14, 0, 0.65, 35, 180, false],
          ['Угольная пыль', 'spray', 44, 15, 20, 40, 0, 1, 45, 360, false],
          ['Тонкий пастельный карандаш', 'charcoal', 7, 82, 7, 5, 0, 1, 15, 90, false],
          ['Растёртый мел', 'cloud', 36, 18, 16, 15, 0, 0.9, 30, 360, false],
          ['Зернистый карбон', 'stipple', 18, 85, 12, 18, 0, 1, 40, 360, false],
          ['Крафт-мелок', 'charcoal', 20, 70, 10, 12, 45, 0.55, 25, 45, false],
          ['Контур углём', 'charcoal', 9, 85, 6, 7, 0, 0.9, 20, 180, false],
          ['Штрих пастелью', 'flat', 28, 68, 9, 8, 35, 0.38, 15, 15, false],
          ['Древесный уголь', 'rake', 22, 80, 11, 12, 0, 0.6, 30, 60, true]
        ]
      },
      {
        cat: 'Маркеры и Скетчинг',
        items: [
          ['Copic широкий', 'flat', 32, 92, 6, 0, 25, 0.3, 0, 0, false],
          ['Copic пуля (средний)', 'round', 14, 90, 6, 0, 0, 1, 0, 0, false],
          ['Copic тонкий', 'round', 5, 96, 5, 0, 0, 1, 0, 0, false],
          ['Текстовыделитель', 'flat', 26, 95, 5, 0, 15, 0.25, 0, 0, false],
          ['Спиртовой маркер', 'flat', 24, 84, 7, 0, 35, 0.35, 0, 0, false],
          ['Фломастер классический', 'round', 10, 94, 6, 0, 0, 1, 0, 0, false],
          ['Сухой маркер', 'rake', 24, 90, 9, 3, 25, 0.32, 10, 5, false],
          ['Скетч-лайнер 0.5', 'round', 3, 98, 5, 0, 0, 1, 0, 0, false],
          ['Скетч-маркер со скосом', 'square', 22, 92, 6, 0, 30, 0.35, 0, 0, false],
          ['Широкий плакатный', 'square', 48, 96, 8, 0, 0, 0.35, 0, 0, false],
          ['Маркер-кисть мягкий', 'round', 18, 86, 5, 0, 0, 1, 0, 0, false],
          ['Перманентный маркер', 'round', 12, 98, 5, 0, 0, 1, 0, 0, false],
          ['Акриловый маркер (Posca)', 'round', 16, 100, 5, 0, 0, 1, 0, 0, false],
          ['Белый корректор', 'round', 7, 100, 5, 0, 0, 1, 0, 0, false],
          ['Быстрый концепт-блок', 'flat', 40, 88, 8, 2, 0, 0.45, 5, 10, true],
          ['Гелевая ручка', 'round', 2.5, 100, 4, 0, 0, 1, 0, 0, false],
          ['Шариковая ручка', 'charcoal', 2, 95, 4, 1, 0, 1, 10, 0, false],
          ['Линер с нажимом', 'round', 6, 98, 4, 0, 0, 1, 0, 0, false],
          ['Штрих-маркер', 'rake', 18, 92, 8, 2, 45, 0.3, 5, 0, false],
          ['Тоновый маркер', 'flat', 30, 70, 7, 0, 20, 0.4, 0, 0, false]
        ]
      },
      {
        cat: 'Аэрограф и Дымка',
        items: [
          ['Аэрограф мягкий', 'round', 48, 0, 10, 0, 0, 1, 0, 0, false],
          ['Аэрограф точечный', 'spray', 22, 30, 10, 12, 0, 1, 15, 360, false],
          ['Аэрограф широкий', 'round', 96, 0, 15, 0, 0, 1, 0, 0, false],
          ['Зернистый аэрограф', 'spray', 45, 25, 16, 30, 0, 1, 35, 360, false],
          ['Крупный распылитель', 'spray', 80, 15, 22, 55, 0, 1, 45, 360, false],
          ['Граффити-баллончик', 'spray', 54, 40, 14, 28, 0, 1, 30, 360, false],
          ['Дымка лёгкая', 'cloud', 64, 5, 18, 18, 0, 0.9, 30, 360, false],
          ['Густой дым', 'cloud', 50, 22, 16, 14, 0, 0.85, 35, 360, false],
          ['Туман мягкий', 'cloud', 90, 2, 22, 20, 0, 0.7, 25, 360, false],
          ['Неоновое свечение', 'round', 36, 5, 8, 0, 0, 1, 0, 0, false],
          ['Лазерная сердцевина', 'round', 14, 65, 5, 0, 0, 1, 0, 0, false],
          ['Пыль в воздухе', 'stipple', 60, 40, 35, 95, 0, 1, 60, 360, false],
          ['Аэрограф жёсткий край', 'spray', 34, 70, 12, 18, 0, 1, 20, 360, false],
          ['Градиентная тень', 'round', 75, 0, 14, 0, 0, 0.7, 0, 0, true],
          ['Световой луч', 'flat', 55, 8, 12, 5, 45, 0.25, 10, 5, false],
          ['Облачная кисть', 'cloud', 44, 18, 20, 16, 0, 0.8, 40, 360, false],
          ['Туманный шлейф', 'spray', 65, 10, 18, 35, 0, 0.6, 30, 180, true],
          ['Микро-пыль', 'spray', 28, 50, 15, 25, 0, 1, 25, 360, false],
          ['Рассеянный блик', 'round', 40, 12, 30, 30, 0, 1, 50, 0, false],
          ['Мягкий виньет', 'round', 120, 0, 20, 0, 0, 1, 0, 0, false]
        ]
      },
      {
        cat: 'Текстуры, Шум и Гранж',
        items: [
          ['Белый шум', 'spray', 40, 90, 16, 40, 0, 1, 45, 360, false],
          ['Зерно плёнки', 'stipple', 35, 85, 18, 50, 0, 1, 50, 360, false],
          ['Гранж потёртость', 'charcoal', 38, 75, 16, 30, 0, 0.7, 50, 360, false],
          ['Текстура камня', 'bristle', 34, 88, 14, 24, 0, 0.8, 45, 360, false],
          ['Бетон и асфальт', 'stipple', 42, 80, 15, 35, 0, 0.9, 55, 360, false],
          ['Древесная кора', 'rake', 30, 90, 10, 8, 90, 0.5, 25, 15, false],
          ['Металл царапины', 'rake', 26, 95, 14, 20, 35, 0.35, 40, 180, false],
          ['Ржавчина', 'splatter', 32, 70, 20, 45, 0, 0.85, 60, 360, false],
          ['Штрих-сетка', 'rake', 28, 92, 16, 4, 45, 0.6, 15, 90, false],
          ['Полутон (Halftone)', 'round', 10, 100, 140, 0, 0, 1, 0, 0, false],
          ['Точечный растр', 'stipple', 22, 95, 35, 25, 0, 1, 35, 360, false],
          ['Ткань / Лён', 'rake', 24, 80, 18, 4, 0, 0.7, 10, 90, false],
          ['Потрескавшаяся земля', 'square', 26, 90, 45, 40, 0, 0.7, 60, 360, false],
          ['Глитч-блоки', 'square', 24, 100, 40, 65, 0, 0.3, 60, 0, false],
          ['Цифровой шум', 'square', 16, 100, 35, 80, 0, 1, 70, 0, false],
          ['Песок мелкий', 'spray', 36, 92, 18, 35, 0, 1, 30, 360, false],
          ['Мох / Лишайник', 'bristle', 28, 82, 20, 35, 0, 0.9, 50, 360, false],
          ['Шерсть / Мех', 'rake', 24, 85, 9, 10, 0, 0.6, 30, 25, true],
          ['Потёртый штамп', 'charcoal', 34, 82, 22, 25, 0, 0.8, 45, 360, false],
          ['Битая штукатурка', 'splatter', 40, 85, 24, 40, 0, 0.8, 55, 360, false]
        ]
      },
      {
        cat: 'Эффекты, Брызги и Природа',
        items: [
          ['Листва мелкая', 'leaf', 18, 92, 42, 65, 0, 0.75, 45, 360, false],
          ['Листва густая', 'leaf', 28, 90, 30, 55, 0, 0.8, 50, 360, false],
          ['Трава пучками', 'rake', 24, 92, 18, 25, 90, 0.6, 30, 25, false],
          ['Опавшие листья', 'leaf', 24, 95, 65, 110, 0, 0.7, 50, 360, false],
          ['Облака кучевые', 'cloud', 56, 35, 24, 30, 0, 0.85, 45, 360, false],
          ['Брызги краски', 'splatter', 34, 95, 38, 95, 0, 1, 60, 360, false],
          ['Мелкие капли', 'splatter', 20, 96, 35, 80, 0, 1, 50, 360, false],
          ['Звёздное небо', 'star', 14, 98, 65, 130, 0, 1, 65, 360, false],
          ['Искры магии', 'star', 18, 85, 45, 95, 0, 1, 55, 360, false],
          ['Снежинки / Хлопья', 'cloud', 16, 75, 55, 120, 0, 1, 60, 360, false],
          ['Дождь косой', 'flat', 22, 85, 55, 95, 72, 0.12, 40, 6, false],
          ['Боке огни', 'round', 28, 70, 75, 115, 0, 1, 60, 0, false],
          ['Огни города мягкие', 'round', 34, 25, 80, 120, 0, 1, 55, 0, false],
          ['Конфетти', 'square', 14, 100, 65, 125, 0, 0.65, 40, 360, false],
          ['Цепь / Штрих-пунктир', 'flat', 14, 98, 120, 0, 0, 0.4, 0, 0, true],
          ['Чешуя', 'round', 20, 88, 60, 20, 0, 0.8, 15, 0, true],
          ['Перья / Пух', 'leaf', 22, 65, 32, 45, 0, 0.45, 35, 45, true],
          ['Пузырьки', 'round', 18, 92, 70, 95, 0, 1, 65, 0, false],
          ['Огненные языки', 'leaf', 26, 40, 22, 35, 90, 0.5, 40, 30, true],
          ['Волшебная пыльца', 'star', 10, 90, 35, 110, 0, 1, 60, 360, false]
        ]
      }
    ];

    const result = [];
    let idx = 1;
    for (const group of categories) {
      for (const [name, shape, size, hardness, spacing, scatter, angle, roundness, sizeJitter, angleJitter, followDirection] of group.items) {
        result.push({
          id: `b_${idx++}`,
          cat: group.cat,
          name, shape, size, hardness, spacing, scatter, angle,
          roundness, sizeJitter, angleJitter, followDirection
        });
      }
    }
    return result;
  }

  const DEFAULT_BRUSHES = build200Brushes();

  const DEFAULT_SHORTCUTS = {
    move: { label: 'Перемещение', combo: 'V' },
    rectSelect: { label: 'Прямоугольное выделение', combo: 'M' },
    ellipseSelect: { label: 'Овальное выделение', combo: 'Shift+M' },
    lasso: { label: 'Свободное лассо', combo: 'L' },
    polyLasso: { label: 'Прямолинейное лассо', combo: 'Shift+L' },
    magicWand: { label: 'Волшебная палочка', combo: 'W' },
    quickSelect: { label: 'Быстрое выделение', combo: 'Shift+W' },
    crop: { label: 'Кадрирование', combo: 'C' },
    eyedropper: { label: 'Пипетка', combo: 'I' },
    patch: { label: 'Заплатка (Patch)', combo: 'J' },
    spotHeal: { label: 'Точечная восстанавливающая', combo: 'Shift+J' },
    clone: { label: 'Штамп', combo: 'S' },
    brush: { label: 'Кисть', combo: 'B' },
    pencil: { label: 'Карандаш', combo: 'N' },
    mixerBrush: { label: 'Микс-кисть', combo: 'Shift+B' },
    eraser: { label: 'Ластик', combo: 'E' },
    magicEraser: { label: 'Волшебный ластик', combo: 'Shift+E' },
    fill: { label: 'Заливка', combo: 'G' },
    gradient: { label: 'Градиент', combo: 'Shift+G' },
    smudge: { label: 'Палец (Размазывание)', combo: 'R' },
    blur: { label: 'Размытие', combo: 'Shift+R' },
    dodge: { label: 'Осветлитель', combo: 'O' },
    burn: { label: 'Затемнитель', combo: 'Shift+O' },
    text: { label: 'Текст', combo: 'T' },
    shape: { label: 'Фигуры', combo: 'U' },
    hand: { label: 'Рука', combo: 'H' },
    zoomTool: { label: 'Лупа', combo: 'Z' },
    freeTransform: { label: 'Свободная трансформация', combo: 'Ctrl+T' },
    undo: { label: 'Отменить', combo: 'Ctrl+Z' },
    redo: { label: 'Повторить', combo: 'Ctrl+Shift+Z' },
    saveNow: { label: 'Сохранить в браузер', combo: 'Ctrl+S' },
    openFile: { label: 'Открыть файл', combo: 'Ctrl+O' },
    newProject: { label: 'Новый документ', combo: 'Ctrl+Alt+N' },
    exportImage: { label: 'Экспорт', combo: 'Ctrl+E' },
    brushLarger: { label: 'Увеличить кисть', combo: ']' },
    brushSmaller: { label: 'Уменьшить кисть', combo: '[' },
    zoomIn: { label: 'Приблизить', combo: 'Ctrl+=' },
    zoomOut: { label: 'Отдалить', combo: 'Ctrl+-' },
    zoomFit: { label: 'Вписать в экран', combo: 'Ctrl+0' },
    addLayer: { label: 'Новый слой', combo: 'Ctrl+Shift+N' },
    groupLayers: { label: 'Сгруппировать слои', combo: 'Ctrl+G' },
    renameLayer: { label: 'Переименовать слой', combo: 'F2' },
    mergeDown: { label: 'Объединить с нижним', combo: 'Ctrl+M' },
    deselect: { label: 'Снять выделение', combo: 'Ctrl+D' },
    swapColors: { label: 'Поменять цвета', combo: 'X' },
    togglePanels: { label: 'Скрыть/показать панели', combo: 'Tab' }
  };

  const QUICK_SWATCHES = [
    '#000000', '#3F3F46', '#71717A', '#D4D4D8', '#FFFFFF', '#EF4444', '#F97316', '#F59E0B', '#EAB308',
    '#84CC16', '#22C55E', '#10B981', '#06B6D4', '#3B82F6', '#6366F1', '#7C5CFF', '#EC4899', '#F43F5E'
  ];

  /* =========================================================
     5. STATE
  ========================================================= */
  const state = {
    project: { id: uid(), name: 'Без названия', width: 1280, height: 720, dpi: 300 },
    layers: [],
    activeLayerId: null,
    selectedLayerIds: [],
    layerSelectionAnchorId: null,
    tool: 'brush',
    fgColor: '#7C5CFF',
    bgColor: '#FFFFFF',
    recentColors: [],
    hsv: { h: 252, s: 0.64, v: 1 },
    brush: {
      presetId: 'b_1',
      size: 18,
      opacity: 100,
      hardness: 85,
      smoothing: 25,
      spacing: 10,
      scatter: 0,
      angle: 0,
      roundness: 1,
      sizeJitter: 0,
      angleJitter: 0,
      followDirection: false,
      shape: 'round',
      pressureSize: true,
      pressureOpacity: false,
      penOnly: false
    },
    strength: 50,
    fillTolerance: 24,
    contiguous: true,
    sampleAllLayers: true,
    cloneAligned: true,
    patchMode: 'source',
    spongeMode: 'saturate',
    customBrushes: [...DEFAULT_BRUSHES],
    brushFilterCat: 'Базовые и Круглые',
    brushSearch: '',
    shortcuts: structuredClone(DEFAULT_SHORTCUTS),
    view: { zoom: 1, panX: 0, panY: 0 },
    selection: { active: false, maskCanvas: null, maskCtx: null, pathPoints: [], rect: null, ellipse: null },
    polyLassoActive: false,
    patch: { phase: 'idle', points: [], maskCanvas: null, bbox: null, dragStart: null, curDelta: { x: 0, y: 0 } },
    transform: { active: false, layerId: null, origCanvas: null, cx: 0, cy: 0, w: 0, h: 0, scaleX: 1, scaleY: 1, angle: 0, dragMode: null, startPt: null, startState: null, snappedAngleDeg: null },
    crop: { active: false, rect: null, startPt: null },
    cloneSource: null,
    cloneOffset: null,
    mixerColor: null,
    pendingImportFile: null,
    pendingTextPos: null,
    symmetry: { mode: 'off', axes: 6, angle: 0, mirror: true, cx: 0.5, cy: 0.5 },
    history: [],
    historyIndex: -1,
    maxHistory: 25,
    isDirty: false,
    autosaveTimer: null,
    needsComposite: false,
    spacePressed: false
  };

  /* =========================================================
     6. RENDERING & VIEWPORT
  ========================================================= */
  const displayCanvas = $('displayCanvas');
  const displayCtx = displayCanvas.getContext('2d', { alpha: true });
  const overlayCanvas = $('overlayCanvas');
  const overlayCtx = overlayCanvas.getContext('2d', { alpha: true });
  const canvasStage = $('canvasStage');
  const canvasViewport = $('canvasViewport');
  const brushCursor = $('brushCursor');

  const strokeCanvas = document.createElement('canvas');
  const strokeCtx = strokeCanvas.getContext('2d');
  let isDrawingStroke = false;

  function scheduleComposite() {
    if (!state.needsComposite) {
      state.needsComposite = true;
      requestAnimationFrame(compositeAll);
    }
  }

  function compositeAll() {
    state.needsComposite = false;
    const w = state.project.width, h = state.project.height;
    displayCtx.clearRect(0, 0, w, h);
    for (const layer of state.layers) {
      if (layer.type === 'folder' || !isLayerVisible(layer)) continue;
      displayCtx.save();
      displayCtx.globalAlpha = getLayerEffectiveOpacity(layer);
      displayCtx.globalCompositeOperation = layer.blendMode || 'source-over';
      if (state.transform.active && layer.id === state.transform.layerId && state.transform.origCanvas) {
        const t = state.transform;
        displayCtx.translate(t.cx, t.cy);
        displayCtx.rotate(t.angle);
        displayCtx.scale(t.scaleX, t.scaleY);
        displayCtx.drawImage(t.origCanvas, -t.w / 2, -t.h / 2);
      } else {
        displayCtx.drawImage(layer.canvas, layer.x || 0, layer.y || 0);
      }
      if (isDrawingStroke && layer.id === state.activeLayerId && ['brush', 'pencil', 'mixerBrush'].includes(state.tool)) {
        displayCtx.globalAlpha = layer.opacity * (state.brush.opacity / 100);
        displayCtx.drawImage(strokeCanvas, 0, 0);
      }
      displayCtx.restore();
    }
  }

  function applyViewportTransform() {
    canvasStage.style.width = state.project.width + 'px';
    canvasStage.style.height = state.project.height + 'px';
    canvasStage.style.transform = `translate(${state.view.panX}px, ${state.view.panY}px) scale(${state.view.zoom})`;
    $('zoomLabel').textContent = Math.round(state.view.zoom * 100) + '%';
    displayCanvas.classList.toggle('pixelated', state.view.zoom >= 4);
    updateCursorAppearance();
    if (state.transform.active) drawTransformOverlay();
    else if (state.crop.active) drawCropOverlay();
    else if (state.selection.active || state.polyLassoActive) drawSelectionOverlay();
    else drawSymmetryOverlay();
  }

  function zoomToFit() {
    const rect = canvasViewport.getBoundingClientRect();
    const pad = 48;
    const z = clamp(Math.min((rect.width - pad) / state.project.width, (rect.height - pad) / state.project.height), 0.05, 8);
    state.view.zoom = z;
    state.view.panX = Math.round((rect.width - state.project.width * z) / 2);
    state.view.panY = Math.round((rect.height - state.project.height * z) / 2);
    applyViewportTransform();
  }

  function zoomAt(factor, clientX, clientY) {
    const rect = canvasViewport.getBoundingClientRect();
    const mx = (clientX ?? rect.left + rect.width / 2) - rect.left;
    const my = (clientY ?? rect.top + rect.height / 2) - rect.top;
    const oldZoom = state.view.zoom;
    const newZoom = clamp(oldZoom * factor, 0.05, 16);
    const ratio = newZoom / oldZoom;
    state.view.panX = mx - (mx - state.view.panX) * ratio;
    state.view.panY = my - (my - state.view.panY) * ratio;
    state.view.zoom = newZoom;
    applyViewportTransform();
  }

  /* =========================================================
     7. LAYERS (Folders, Multi-Select, Mouse Drag-and-Drop)
  ========================================================= */
  const SVG_EYE_ON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  const SVG_EYE_OFF = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  const SVG_FOLDER = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
  const SVG_CHEV_DOWN = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>';
  const SVG_CHEV_RIGHT = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>';
  const SVG_PENCIL = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>';

  function createLayerObject(name, width, height, fill = null, type = 'layer') {
    const canvas = document.createElement('canvas');
    if (type === 'folder') {
      canvas.width = 1; canvas.height = 1;
    } else {
      canvas.width = width; canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (type !== 'folder' && fill && fill !== 'transparent') { ctx.fillStyle = fill; ctx.fillRect(0, 0, width, height); }
    return { id: uid(), name, type, parentId: null, collapsed: false, visible: true, opacity: 1, blendMode: 'source-over', x: 0, y: 0, canvas, ctx };
  }

  function isLayerVisible(layer) {
    let cur = layer;
    const seen = new Set();
    while (cur) {
      if (!cur.visible) return false;
      if (!cur.parentId || seen.has(cur.parentId)) break;
      seen.add(cur.parentId);
      cur = state.layers.find((l) => l.id === cur.parentId);
    }
    return true;
  }

  function getLayerEffectiveOpacity(layer) {
    let op = layer.opacity ?? 1;
    let pId = layer.parentId;
    const seen = new Set();
    while (pId && !seen.has(pId)) {
      seen.add(pId);
      const p = state.layers.find((l) => l.id === pId);
      if (!p) break;
      op *= (p.opacity ?? 1);
      pId = p.parentId;
    }
    return op;
  }

  function getLayerDepth(layer) {
    let d = 0, pId = layer.parentId;
    const seen = new Set();
    while (pId && !seen.has(pId)) {
      seen.add(pId);
      const p = state.layers.find((l) => l.id === pId);
      if (!p) break;
      d++;
      pId = p.parentId;
    }
    return d;
  }

  function isHiddenInCollapsedFolder(layer) {
    let pId = layer.parentId;
    const seen = new Set();
    while (pId && !seen.has(pId)) {
      seen.add(pId);
      const p = state.layers.find((l) => l.id === pId);
      if (!p) break;
      if (p.collapsed) return true;
      pId = p.parentId;
    }
    return false;
  }

  function isDescendantOf(childId, ancestorId) {
    let cur = state.layers.find((l) => l.id === childId);
    const seen = new Set();
    while (cur && cur.parentId && !seen.has(cur.parentId)) {
      if (cur.parentId === ancestorId) return true;
      seen.add(cur.parentId);
      cur = state.layers.find((l) => l.id === cur.parentId);
    }
    return false;
  }

  function getDescendantIds(folderId) {
    const out = new Set();
    let added = true;
    while (added) {
      added = false;
      for (const l of state.layers) {
        if (l.parentId && (l.parentId === folderId || out.has(l.parentId)) && !out.has(l.id)) {
          out.add(l.id);
          added = true;
        }
      }
    }
    return out;
  }

  function getSelectedLayerSet() {
    const valid = new Set(state.layers.map((l) => l.id));
    const sel = (state.selectedLayerIds || []).filter((id) => valid.has(id));
    if (!sel.length && state.activeLayerId && valid.has(state.activeLayerId)) sel.push(state.activeLayerId);
    state.selectedLayerIds = sel;
    return new Set(sel);
  }

  function getActiveLayer() {
    const found = state.layers.find((l) => l.id === state.activeLayerId);
    if (found) return found;
    return state.layers.find((l) => l.type !== 'folder') || state.layers[0];
  }

  function renderLayersUI() {
    const list = $('layersList');
    if (!list) return;
    list.innerHTML = '';
    $('layerCountBadge').textContent = state.layers.length;
    const selSet = getSelectedLayerSet();
    const visibleOrder = [];

    for (let i = state.layers.length - 1; i >= 0; i--) {
      const layer = state.layers[i];
      if (isHiddenInCollapsedFolder(layer)) continue;
      visibleOrder.push(layer.id);

      const depth = getLayerDepth(layer);
      const isFolder = layer.type === 'folder';
      const item = document.createElement('div');
      item.className = 'layer-item'
        + (layer.id === state.activeLayerId ? ' active' : '')
        + (selSet.has(layer.id) ? ' selected' : '')
        + (isFolder ? ' is-folder' : '');
      item.dataset.layerId = layer.id;
      if (depth > 0) item.style.paddingLeft = (6 + depth * 14) + 'px';

      if (isFolder) {
        const chev = document.createElement('button');
        chev.className = 'layer-folder-toggle';
        chev.innerHTML = layer.collapsed ? SVG_CHEV_RIGHT : SVG_CHEV_DOWN;
        chev.title = layer.collapsed ? 'Развернуть папку' : 'Свернуть папку';
        chev.addEventListener('click', (e) => {
          e.stopPropagation();
          layer.collapsed = !layer.collapsed;
          renderLayersUI(); markDirty();
        });
        item.appendChild(chev);
      }

      const visBtn = document.createElement('button');
      visBtn.className = 'layer-vis-btn' + (layer.visible ? '' : ' hidden-layer');
      visBtn.innerHTML = layer.visible ? SVG_EYE_ON : SVG_EYE_OFF;
      visBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextVis = !layer.visible;
        if (selSet.has(layer.id) && selSet.size > 1) {
          for (const l of state.layers) { if (selSet.has(l.id)) l.visible = nextVis; }
        } else {
          layer.visible = nextVis;
        }
        renderLayersUI(); scheduleComposite(); markDirty();
      });

      let thumbEl;
      if (isFolder) {
        thumbEl = document.createElement('div');
        thumbEl.className = 'layer-folder-ico';
        thumbEl.innerHTML = SVG_FOLDER;
      } else {
        thumbEl = document.createElement('canvas');
        thumbEl.className = 'layer-thumb'; thumbEl.width = 64; thumbEl.height = 48;
        thumbEl.getContext('2d').drawImage(layer.canvas, 0, 0, 64, 48);
      }

      const info = document.createElement('div'); info.className = 'layer-info';
      const nameEl = document.createElement('div'); nameEl.className = 'layer-name'; nameEl.textContent = layer.name;
      nameEl.addEventListener('dblclick', (e) => { e.stopPropagation(); startRenameLayer(layer.id); });

      const metaEl = document.createElement('div'); metaEl.className = 'layer-meta';
      if (isFolder) {
        const childCount = state.layers.filter((l) => l.parentId === layer.id).length;
        metaEl.textContent = `Папка · ${childCount} эл. · ${Math.round(layer.opacity * 100)}%`;
      } else {
        metaEl.textContent = `${Math.round(layer.opacity * 100)}%`;
      }
      info.append(nameEl, metaEl);

      const renBtn = document.createElement('button');
      renBtn.className = 'layer-rename-btn';
      renBtn.innerHTML = SVG_PENCIL;
      renBtn.title = 'Переименовать (F2)';
      renBtn.addEventListener('click', (e) => { e.stopPropagation(); startRenameLayer(layer.id); });

      item.append(visBtn, thumbEl, info, renBtn);

      // Mouse Drag-and-Drop Reordering + Multi-Select
      let didDrag = false;
      item.addEventListener('pointerdown', (pe) => {
        if (pe.button !== 0) return;
        if (pe.target.closest('button') || pe.target.tagName === 'INPUT') return;
        if (pe.shiftKey || pe.ctrlKey || pe.metaKey) return;
        const startY = pe.clientY;
        didDrag = false;
        let dropTargetId = null;
        let dropPos = null; // 'above' | 'below' | 'into'

        const clearIndicators = () => {
          list.querySelectorAll('.layer-item').forEach((el) => el.classList.remove('drop-above', 'drop-below', 'drop-into', 'dragging'));
        };

        const onMove = (me) => {
          if (!didDrag && Math.abs(me.clientY - startY) < 5) return;
          didDrag = true;
          clearIndicators();
          item.classList.add('dragging');
          const elUnder = document.elementFromPoint(me.clientX, me.clientY)?.closest('.layer-item');
          if (!elUnder || elUnder === item) { dropTargetId = null; dropPos = null; return; }
          const tid = elUnder.dataset.layerId;
          const targetLayer = state.layers.find((l) => l.id === tid);
          if (!targetLayer) return;
          const rect = elUnder.getBoundingClientRect();
          const relY = (me.clientY - rect.top) / Math.max(1, rect.height);
          dropTargetId = tid;
          if (targetLayer.type === 'folder' && relY > 0.25 && relY < 0.75) {
            dropPos = 'into';
            elUnder.classList.add('drop-into');
          } else if (relY < 0.5) {
            dropPos = 'above';
            elUnder.classList.add('drop-above');
          } else {
            dropPos = 'below';
            elUnder.classList.add('drop-below');
          }
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          clearIndicators();
          if (didDrag && dropTargetId && dropPos) {
            moveLayersByDrag(layer.id, dropTargetId, dropPos);
          }
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });

      item.addEventListener('click', (e) => {
        if (didDrag) { didDrag = false; return; }
        if (state.transform.active && state.transform.layerId !== layer.id) applyFreeTransform();

        if (e.shiftKey && state.layerSelectionAnchorId) {
          const idxA = visibleOrder.indexOf(state.layerSelectionAnchorId);
          const idxB = visibleOrder.indexOf(layer.id);
          if (idxA >= 0 && idxB >= 0) {
            const lo = Math.min(idxA, idxB), hi = Math.max(idxA, idxB);
            state.selectedLayerIds = visibleOrder.slice(lo, hi + 1);
            state.activeLayerId = layer.id;
          }
        } else if (e.ctrlKey || e.metaKey) {
          const cur = new Set(getSelectedLayerSet());
          if (cur.has(layer.id) && cur.size > 1) cur.delete(layer.id);
          else cur.add(layer.id);
          state.selectedLayerIds = Array.from(cur);
          state.activeLayerId = layer.id;
          state.layerSelectionAnchorId = layer.id;
        } else {
          state.selectedLayerIds = [layer.id];
          state.activeLayerId = layer.id;
          state.layerSelectionAnchorId = layer.id;
        }
        syncLayerControls();
        renderLayersUI();
      });

      list.appendChild(item);
    }
    syncLayerControls();
  }

  function startRenameLayer(layerId) {
    const layer = state.layers.find((l) => l.id === layerId);
    const row = document.querySelector(`.layer-item[data-layer-id="${layerId}"]`);
    const nameEl = row?.querySelector('.layer-name');
    if (!layer || !nameEl) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = layer.name;
    input.style.width = '100%';
    input.style.padding = '2px 4px';
    nameEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const commit = () => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (v && v !== layer.name) {
        layer.name = v;
        pushHistory('Переименование');
        markDirty();
      }
      renderLayersUI();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (ke) => {
      if (ke.key === 'Enter') input.blur();
      if (ke.key === 'Escape') { done = true; renderLayersUI(); }
    });
  }

  function renameActiveLayer() {
    const a = getActiveLayer();
    if (a) startRenameLayer(a.id);
  }

  function moveLayersByDrag(draggedId, targetId, pos) {
    if (draggedId === targetId) return;
    if (state.transform.active) applyFreeTransform();
    const selSet = getSelectedLayerSet();
    const movingSeeds = selSet.has(draggedId) ? Array.from(selSet) : [draggedId];
    const movingSet = new Set(movingSeeds);
    for (const id of movingSeeds) {
      const l = state.layers.find((x) => x.id === id);
      if (l && l.type === 'folder') {
        for (const did of getDescendantIds(l.id)) movingSet.add(did);
      }
    }
    if (movingSet.has(targetId)) return; // Prevent dropping folder into itself/descendant

    const targetLayer = state.layers.find((l) => l.id === targetId);
    if (!targetLayer) return;

    const movingItems = state.layers.filter((l) => movingSet.has(l.id));
    const remaining = state.layers.filter((l) => !movingSet.has(l.id));

    // Determine new parentId for top-level roots of the moved set
    const newParentId = pos === 'into' ? targetLayer.id : (targetLayer.parentId || null);
    for (const m of movingItems) {
      if (!m.parentId || !movingSet.has(m.parentId)) {
        m.parentId = newParentId;
      }
    }
    if (pos === 'into') targetLayer.collapsed = false;

    const tIdx = remaining.findIndex((l) => l.id === targetId);
    // Remember: state.layers is bottom-to-top (end of array = top of visual list)
    // 'above' in visual list = insert AFTER target (tIdx + 1)
    // 'below' or 'into' = insert BEFORE target (tIdx) so children sit visually below folder header
    const insertIdx = pos === 'above' ? tIdx + 1 : tIdx;
    remaining.splice(Math.max(0, insertIdx), 0, ...movingItems);
    state.layers = remaining;

    pushHistory('Порядок слоёв');
    renderLayersUI();
    scheduleComposite();
    markDirty();
  }

  function syncLayerControls() {
    const active = getActiveLayer();
    if (!active) return;
    $('selLayerBlend').value = active.blendMode || 'source-over';
    const opPct = Math.round(active.opacity * 100);
    $('rngLayerOpacity').value = opPct;
    if ($('numLayerOpacity')) $('numLayerOpacity').value = opPct;
    $('valLayerOpacity').textContent = opPct + '%';
  }

  function addLayer(name = null) {
    if (state.transform.active) applyFreeTransform();
    const active = getActiveLayer();
    const layer = createLayerObject(name || `Слой ${state.layers.length + 1}`, state.project.width, state.project.height, null, 'layer');
    if (active) {
      layer.parentId = active.type === 'folder' ? active.id : (active.parentId || null);
      if (active.type === 'folder') active.collapsed = false;
    }
    const activeIdx = state.layers.findIndex((l) => l.id === state.activeLayerId);
    const insertIdx = active?.type === 'folder' ? Math.max(0, activeIdx) : (activeIdx >= 0 ? activeIdx + 1 : state.layers.length);
    state.layers.splice(insertIdx, 0, layer);
    state.activeLayerId = layer.id;
    state.selectedLayerIds = [layer.id];
    state.layerSelectionAnchorId = layer.id;
    pushHistory('Новый слой'); renderLayersUI(); scheduleComposite(); markDirty();
    return layer;
  }

  function addFolder(name = null) {
    if (state.transform.active) applyFreeTransform();
    const folderCount = state.layers.filter((l) => l.type === 'folder').length;
    const folder = createLayerObject(name || `Папка ${folderCount + 1}`, 1, 1, null, 'folder');
    const activeIdx = state.layers.findIndex((l) => l.id === state.activeLayerId);
    state.layers.splice(activeIdx >= 0 ? activeIdx + 1 : state.layers.length, 0, folder);
    state.activeLayerId = folder.id;
    state.selectedLayerIds = [folder.id];
    state.layerSelectionAnchorId = folder.id;
    pushHistory('Новая папка'); renderLayersUI(); markDirty();
    return folder;
  }

  function groupSelectedLayersIntoFolder() {
    if (state.transform.active) applyFreeTransform();
    const selSet = getSelectedLayerSet();
    if (!selSet.size) return;
    const selectedIndices = [];
    state.layers.forEach((l, i) => { if (selSet.has(l.id)) selectedIndices.push(i); });
    if (!selectedIndices.length) return;

    const topIdx = Math.max(...selectedIndices);
    const topLayer = state.layers[topIdx];
    const folderCount = state.layers.filter((l) => l.type === 'folder').length;
    const folder = createLayerObject(`Группа ${folderCount + 1}`, 1, 1, null, 'folder');
    folder.parentId = topLayer.parentId || null;

    // Extract selected items (and descendants of any selected folder) in order
    const moveSet = new Set(selSet);
    for (const id of selSet) {
      const l = state.layers.find((x) => x.id === id);
      if (l?.type === 'folder') getDescendantIds(l.id).forEach((d) => moveSet.add(d));
    }
    const moved = state.layers.filter((l) => moveSet.has(l.id));
    for (const m of moved) {
      if (!m.parentId || !moveSet.has(m.parentId)) m.parentId = folder.id;
    }
    const anchorAfter = state.layers[topIdx + 1]?.id || null;
    state.layers = state.layers.filter((l) => !moveSet.has(l.id));
    const insertAt = anchorAfter ? state.layers.findIndex((l) => l.id === anchorAfter) : state.layers.length;
    state.layers.splice(insertAt < 0 ? state.layers.length : insertAt, 0, ...moved, folder);

    state.activeLayerId = folder.id;
    state.selectedLayerIds = [folder.id];
    state.layerSelectionAnchorId = folder.id;
    pushHistory('Группировка в папку'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function duplicateActiveLayer() {
    if (state.transform.active) applyFreeTransform();
    const active = getActiveLayer(); if (!active) return;
    const copy = createLayerObject(active.name + ' копия', state.project.width, state.project.height, null, active.type || 'layer');
    copy.opacity = active.opacity; copy.blendMode = active.blendMode; copy.visible = active.visible; copy.parentId = active.parentId || null;
    if (copy.type !== 'folder') copy.ctx.drawImage(active.canvas, 0, 0);
    state.layers.splice(state.layers.indexOf(active) + 1, 0, copy);
    state.activeLayerId = copy.id;
    state.selectedLayerIds = [copy.id];
    pushHistory('Дубликат слоя'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function deleteActiveLayer() {
    if (state.transform.active) applyFreeTransform();
    const selSet = getSelectedLayerSet();
    const delSet = new Set(selSet);
    for (const id of selSet) {
      const l = state.layers.find((x) => x.id === id);
      if (l?.type === 'folder') getDescendantIds(l.id).forEach((d) => delSet.add(d));
    }
    const remainingRaster = state.layers.filter((l) => !delSet.has(l.id) && l.type !== 'folder');
    if (!remainingRaster.length) { showToast('Должен остаться хотя бы один слой', true); return; }
    state.layers = state.layers.filter((l) => !delSet.has(l.id));
    const fallback = state.layers[state.layers.length - 1];
    state.activeLayerId = fallback.id;
    state.selectedLayerIds = [fallback.id];
    state.layerSelectionAnchorId = fallback.id;
    pushHistory('Удаление слоёв'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function moveActiveLayer(dir) {
    const idx = state.layers.findIndex((l) => l.id === state.activeLayerId);
    const target = idx + dir;
    if (target < 0 || target >= state.layers.length) return;
    const [item] = state.layers.splice(idx, 1);
    state.layers.splice(target, 0, item);
    pushHistory('Порядок слоёв'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function mergeLayerDown() {
    if (state.transform.active) applyFreeTransform();
    const idx = state.layers.findIndex((l) => l.id === state.activeLayerId);
    if (idx <= 0) { showToast('Нет нижнего слоя', true); return; }
    const top = state.layers[idx], bottom = state.layers[idx - 1];
    if (top.type === 'folder' || bottom.type === 'folder') { showToast('Выберите обычный слой над другим слоем', true); return; }
    bottom.ctx.save(); bottom.ctx.globalAlpha = top.opacity; bottom.ctx.globalCompositeOperation = top.blendMode || 'source-over';
    bottom.ctx.drawImage(top.canvas, (top.x || 0) - (bottom.x || 0), (top.y || 0) - (bottom.y || 0)); bottom.ctx.restore();
    state.layers.splice(idx, 1); state.activeLayerId = bottom.id; state.selectedLayerIds = [bottom.id];
    pushHistory('Объединение'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function flattenAllLayers() {
    if (state.transform.active) applyFreeTransform();
    const merged = createLayerObject('Фон', state.project.width, state.project.height);
    for (const l of state.layers) {
      if (l.type === 'folder' || !isLayerVisible(l)) continue;
      merged.ctx.save(); merged.ctx.globalAlpha = getLayerEffectiveOpacity(l); merged.ctx.globalCompositeOperation = l.blendMode || 'source-over';
      merged.ctx.drawImage(l.canvas, l.x || 0, l.y || 0); merged.ctx.restore();
    }
    state.layers = [merged]; state.activeLayerId = merged.id; state.selectedLayerIds = [merged.id];
    pushHistory('Сведение'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  async function exportActiveLayerPng() {
    const active = getActiveLayer(); if (!active || active.type === 'folder') { showToast('Выберите обычный слой', true); return; }
    downloadBlob(await canvasToBlob(active.canvas, 'image/png'), `${state.project.name}_${active.name}.png`);
    showToast(`Слой «${active.name}» сохранён`);
  }

  /* =========================================================
     7.5. DISK STORAGE (OPFS History + 1 Autosave + 3 Backups)
  ========================================================= */
  const DiskCache = (() => {
    let opfsRoot = null;
    let opfsReady = false;
    let userDirHandle = null;
    let lastBackupAt = 0;
    const BACKUP_INTERVAL_MS = 90000; // Rotate 3 backups every 90s or on manual Ctrl+S

    async function ensureOpfs() {
      if (opfsReady) return opfsRoot;
      opfsReady = true;
      try {
        if (navigator.storage && typeof navigator.storage.getDirectory === 'function') {
          opfsRoot = await navigator.storage.getDirectory();
        }
      } catch { opfsRoot = null; }
      return opfsRoot;
    }

    async function getSubDir(root, parts) {
      let cur = root;
      for (const p of parts) cur = await cur.getDirectoryHandle(p, { create: true });
      return cur;
    }

    async function writeFileToDir(dir, name, data) {
      const fh = await dir.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(data);
      await w.close();
    }

    async function readFileFromDir(dir, name) {
      try {
        const fh = await dir.getFileHandle(name);
        return await fh.getFile();
      } catch { return null; }
    }

    async function writeHistBlob(key, blob) {
      const root = await ensureOpfs();
      if (!root || !blob) return false;
      try {
        const dir = await getSubDir(root, ['velora_hist']);
        await writeFileToDir(dir, key + '.png', blob);
        return true;
      } catch { return false; }
    }

    async function readHistBlob(key) {
      const root = await ensureOpfs();
      if (!root || !key) return null;
      try {
        const dir = await getSubDir(root, ['velora_hist']);
        return await readFileFromDir(dir, key + '.png');
      } catch { return null; }
    }

    async function deleteHistBlob(key) {
      const root = await ensureOpfs();
      if (!root || !key) return;
      try {
        const dir = await getSubDir(root, ['velora_hist']);
        await dir.removeEntry(key + '.png');
      } catch {}
    }

    async function rotateAndWriteSaves(dir, basePrefix, jsonStr, forceBackup) {
      const mainName = `${basePrefix}autosave.velora`;
      const b1 = `${basePrefix}backup_1.velora`;
      const b2 = `${basePrefix}backup_2.velora`;
      const b3 = `${basePrefix}backup_3.velora`;

      const now = Date.now();
      const shouldRotate = forceBackup || (now - lastBackupAt >= BACKUP_INTERVAL_MS);
      if (shouldRotate) {
        const prevMain = await readFileFromDir(dir, mainName);
        if (prevMain && prevMain.size > 20) {
          const prevB2 = await readFileFromDir(dir, b2);
          if (prevB2) await writeFileToDir(dir, b3, prevB2);
          const prevB1 = await readFileFromDir(dir, b1);
          if (prevB1) await writeFileToDir(dir, b2, prevB1);
          await writeFileToDir(dir, b1, prevMain);
          lastBackupAt = now;
        }
      }
      await writeFileToDir(dir, mainName, jsonStr);
    }

    async function saveProjectFiles(projectId, projectName, dataObj, forceBackup = false) {
      const jsonStr = JSON.stringify(dataObj);
      const safeName = (projectName || 'project').replace(/[^\w\-\u0400-\u04FF]+/g, '_');

      // 1. Always save 1 autosave + 3 rotating backups to OPFS disk
      const root = await ensureOpfs();
      if (root) {
        try {
          const dir = await getSubDir(root, ['velora_saves', projectId]);
          await rotateAndWriteSaves(dir, '', jsonStr, forceBackup);
        } catch {}
      }

      // 2. If user connected a real folder on Chromebook/Desktop, sync 1 autosave + 3 backups there too
      if (userDirHandle) {
        try {
          const sub = await getSubDir(userDirHandle, [safeName]);
          await rotateAndWriteSaves(sub, safeName + '_', jsonStr, forceBackup);
        } catch {}
      }
    }

    async function listBackups(projectId) {
      const root = await ensureOpfs();
      if (!root) return [];
      const out = [];
      try {
        const dir = await getSubDir(root, ['velora_saves', projectId]);
        const slots = [
          { file: 'autosave.velora', label: 'Основное автосохранение' },
          { file: 'backup_1.velora', label: 'Бэкап #1 (свежий)' },
          { file: 'backup_2.velora', label: 'Бэкап #2' },
          { file: 'backup_3.velora', label: 'Бэкап #3 (старый)' }
        ];
        for (const s of slots) {
          const f = await readFileFromDir(dir, s.file);
          if (f) out.push({ ...s, size: f.size, lastModified: f.lastModified, fileObj: f });
        }
      } catch {}
      return out;
    }

    async function pickRealFolder() {
      if (typeof window.showDirectoryPicker !== 'function') {
        showToast('Выбор папки не поддерживается в этом окне; OPFS-диск уже работает автоматически', true);
        return null;
      }
      try {
        userDirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        if ($('diskFolderStatus')) $('diskFolderStatus').textContent = `OPFS-диск активен · Папка: ${userDirHandle.name}`;
        showToast(`Папка «${userDirHandle.name}» подключена (1 авто + 3 бэкапа)`);
        await saveCurrentProjectToDB(true, true);
        return userDirHandle;
      } catch (e) {
        if (e.name !== 'AbortError') showToast('Не удалось подключить папку', true);
        return null;
      }
    }

    return {
      ensureOpfs, writeHistBlob, readHistBlob, deleteHistBlob,
      saveProjectFiles, listBackups, pickRealFolder,
      getFolderName: () => userDirHandle?.name || null
    };
  })();

  /* =========================================================
     8. UNDO / REDO (CPU-RAM Blob History + GPU Wipe Recovery)
  ========================================================= */
  const _probeCanvas = document.createElement('canvas');
  _probeCanvas.width = 16; _probeCanvas.height = 16;
  const _probeCtx = _probeCanvas.getContext('2d', { willReadFrequently: true });
  const lastKnownGoodBlobs = new Map(); // layerId -> { blob, width, height, hasContent }
  let isRestoringHistory = false;

  function canvasHasContent(canvas) {
    if (!canvas || canvas.width < 1 || canvas.height < 1) return false;
    try {
      _probeCtx.clearRect(0, 0, 16, 16);
      _probeCtx.drawImage(canvas, 0, 0, 16, 16);
      const d = _probeCtx.getImageData(0, 0, 16, 16).data;
      for (let i = 3; i < d.length; i += 4) {
        if (d[i] > 0) return true;
      }
    } catch {}
    return false;
  }

  function freeCanvasMemory(c) {
    if (!c) return;
    try { c.width = 0; c.height = 0; } catch {}
  }

  async function drawBlobToCtx(blob, ctx) {
    if (!blob || !ctx) return;
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob);
      ctx.drawImage(bmp, 0, 0);
      bmp.close?.();
    } else {
      const url = URL.createObjectURL(blob);
      try {
        const img = await loadImageFromUrl(url);
        ctx.drawImage(img, 0, 0);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }

  function encodeLayerToHistoryEntry(l, prevEntry, forceEncode) {
    const base = {
      id: l.id, name: l.name, type: l.type || 'layer', parentId: l.parentId || null, collapsed: !!l.collapsed,
      visible: l.visible, opacity: l.opacity, blendMode: l.blendMode, x: l.x || 0, y: l.y || 0,
      width: l.canvas.width, height: l.canvas.height, blob: null, _tempCanvas: null
    };
    if (base.type === 'folder') return base;

    if (!forceEncode && prevEntry && prevEntry.blob && prevEntry.width === base.width && prevEntry.height === base.height) {
      base.blob = prevEntry.blob;
      return base;
    }

    // Keep temporary canvas only until async PNG Blob compression completes (~15ms), then free GPU backing store
    const c = document.createElement('canvas');
    c.width = l.canvas.width; c.height = l.canvas.height;
    c.getContext('2d').drawImage(l.canvas, 0, 0);
    base._tempCanvas = c;
    const hasContent = canvasHasContent(l.canvas);

    c.toBlob(async (blob) => {
      if (blob) {
        lastKnownGoodBlobs.set(l.id, { blob, width: base.width, height: base.height, hasContent });
        const dKey = `${state.project.id}_${l.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const ok = await DiskCache.writeHistBlob(dKey, blob);
        if (ok) { base.diskKey = dKey; base.blob = null; }
        else { base.blob = blob; }
      }
      if (base._tempCanvas) {
        freeCanvasMemory(base._tempCanvas);
        base._tempCanvas = null;
      }
    }, 'image/png');

    return base;
  }

  function captureSnapshot(label = 'Действие') {
    const prevSnap = state.history[state.historyIndex];
    const prevMap = new Map((prevSnap?.layers || []).map((pl) => [pl.id, pl]));
    const allChanged = ['Создан', 'Открыт', 'Открыто изображение', 'Размер холста', 'Кадрирование', 'Отразить', 'Сведение'].includes(label)
      || label.startsWith('Поворот') || label.startsWith('Импорт');

    return {
      label, width: state.project.width, height: state.project.height,
      activeLayerId: state.activeLayerId, selectedLayerIds: [...(state.selectedLayerIds || [])],
      layers: state.layers.map((l) => {
        const prev = prevMap.get(l.id);
        const force = allChanged || !prev || l.id === state.activeLayerId;
        return encodeLayerToHistoryEntry(l, prev, force);
      })
    };
  }

  function pushHistory(label = 'Действие') {
    if (state.historyIndex < state.history.length - 1) {
      const dropped = state.history.slice(state.historyIndex + 1);
      dropped.forEach((s) => s.layers?.forEach((sl) => { freeCanvasMemory(sl._tempCanvas); if (sl.diskKey) DiskCache.deleteHistBlob(sl.diskKey); }));
      state.history = state.history.slice(0, state.historyIndex + 1);
    }
    state.history.push(captureSnapshot(label));
    if (state.history.length > state.maxHistory) {
      const old = state.history.shift();
      old?.layers?.forEach((sl) => { freeCanvasMemory(sl._tempCanvas); if (sl.diskKey) DiskCache.deleteHistBlob(sl.diskKey); });
    }
    state.historyIndex = state.history.length - 1;
    updateHistoryStatus();
  }

  async function restoreSnapshot(snap) {
    if (!snap || isRestoringHistory) return;
    isRestoringHistory = true;
    try {
      const oldLayers = state.layers;
      if (snap.width !== state.project.width || snap.height !== state.project.height) setCanvasDimensions(snap.width, snap.height);

      const restored = [];
      for (const l of snap.layers) {
        const c = document.createElement('canvas');
        c.width = l.width || (l.type === 'folder' ? 1 : state.project.width);
        c.height = l.height || (l.type === 'folder' ? 1 : state.project.height);
        const ctx = c.getContext('2d');
        if (l.type !== 'folder') {
          if (l._tempCanvas) ctx.drawImage(l._tempCanvas, 0, 0);
          else if (l.blob) await drawBlobToCtx(l.blob, ctx);
          else if (l.diskKey) {
            const diskBlob = await DiskCache.readHistBlob(l.diskKey);
            if (diskBlob) await drawBlobToCtx(diskBlob, ctx);
          }
        }
        restored.push({
          id: l.id, name: l.name, type: l.type || 'layer', parentId: l.parentId || null, collapsed: !!l.collapsed,
          visible: l.visible, opacity: l.opacity, blendMode: l.blendMode, x: l.x || 0, y: l.y || 0, canvas: c, ctx
        });
      }
      oldLayers.forEach((ol) => freeCanvasMemory(ol.canvas));
      state.layers = restored;
      state.activeLayerId = snap.activeLayerId;
      state.selectedLayerIds = snap.selectedLayerIds ? [...snap.selectedLayerIds] : [snap.activeLayerId];
      renderLayersUI(); scheduleComposite(); markDirty();
    } finally {
      isRestoringHistory = false;
    }
  }

  let isRecoveringGpu = false;
  async function checkAndRecoverGpuWipe() {
    if (isRecoveringGpu || isRestoringHistory || !state.layers.length) return false;
    const broken = [];
    for (const l of state.layers) {
      if (l.type === 'folder') continue;
      const backup = lastKnownGoodBlobs.get(l.id);
      if (backup && backup.hasContent && !canvasHasContent(l.canvas)) {
        broken.push({ layer: l, backup });
      }
    }
    if (!broken.length) return false;

    isRecoveringGpu = true;
    try {
      for (const { layer, backup } of broken) {
        const fresh = document.createElement('canvas');
        fresh.width = backup.width || state.project.width;
        fresh.height = backup.height || state.project.height;
        const fctx = fresh.getContext('2d');
        await drawBlobToCtx(backup.blob, fctx);
        freeCanvasMemory(layer.canvas);
        layer.canvas = fresh;
        layer.ctx = fctx;
      }
      renderLayersUI();
      scheduleComposite();
      showToast(`Восстановлено слоёв после сброса GPU-памяти: ${broken.length}`);
      return true;
    } finally {
      isRecoveringGpu = false;
    }
  }

  function undo() { if (state.historyIndex > 0) { state.historyIndex--; restoreSnapshot(state.history[state.historyIndex]); updateHistoryStatus(); } }
  function redo() { if (state.historyIndex < state.history.length - 1) { state.historyIndex++; restoreSnapshot(state.history[state.historyIndex]); updateHistoryStatus(); } }
  function updateHistoryStatus() {
    $('statusHistory').textContent = `История: ${state.historyIndex + 1}/${state.history.length}`;
    $('btnUndo').disabled = state.historyIndex <= 0;
    $('btnRedo').disabled = state.historyIndex >= state.history.length - 1;
  }

  /* =========================================================
     9. SELECTION, MAGIC WAND, QUICK SELECT, PATCH TOOL
  ========================================================= */
  function ensureSelectionMask() {
    if (!state.selection.maskCanvas || state.selection.maskCanvas.width !== state.project.width || state.selection.maskCanvas.height !== state.project.height) {
      const c = document.createElement('canvas'); c.width = state.project.width; c.height = state.project.height;
      state.selection.maskCanvas = c; state.selection.maskCtx = c.getContext('2d');
    }
  }

  function clearSelection() {
    state.selection.active = false; state.selection.pathPoints = []; state.selection.rect = null; state.selection.ellipse = null;
    state.polyLassoActive = false;
    if (state.selection.maskCtx) state.selection.maskCtx.clearRect(0, 0, state.project.width, state.project.height);
    overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
    $('selectionBar').classList.remove('visible');
  }

  function invertSelection() {
    if (!state.selection.active) return;
    ensureSelectionMask();
    const ctx = state.selection.maskCtx;
    ctx.save(); ctx.globalCompositeOperation = 'xor'; ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, state.project.width, state.project.height); ctx.restore();
    state.selection.rect = null; state.selection.ellipse = null; state.selection.pathPoints = [];
    drawSelectionOverlay();
  }

  function clearSelectedPixels() {
    const active = getActiveLayer(); if (!active) return;
    if (!state.selection.active) active.ctx.clearRect(0, 0, state.project.width, state.project.height);
    else {
      active.ctx.save(); active.ctx.globalCompositeOperation = 'destination-out';
      active.ctx.drawImage(state.selection.maskCanvas, 0, 0); active.ctx.restore();
    }
    pushHistory('Очистка'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function magicWandSelect(startX, startY, addToExisting = false) {
    const active = getActiveLayer(); if (!active) return;
    const w = state.project.width, h = state.project.height;
    const sx = Math.floor(startX), sy = Math.floor(startY);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;

    const src = active.ctx.getImageData(0, 0, w, h).data;
    const idx0 = (sy * w + sx) * 4;
    const sr = src[idx0], sg = src[idx0 + 1], sb = src[idx0 + 2], sa = src[idx0 + 3];
    const tol = state.fillTolerance;

    ensureSelectionMask();
    const maskImg = addToExisting && state.selection.active
      ? state.selection.maskCtx.getImageData(0, 0, w, h)
      : state.selection.maskCtx.createImageData(w, h);
    const md = maskImg.data;
    const matches = (pos) => {
      const p4 = pos * 4;
      return Math.abs(src[p4] - sr) <= tol && Math.abs(src[p4 + 1] - sg) <= tol &&
             Math.abs(src[p4 + 2] - sb) <= tol && Math.abs(src[p4 + 3] - sa) <= tol;
    };

    if (!state.contiguous) {
      for (let p = 0; p < w * h; p++) {
        if (matches(p)) { const p4 = p * 4; md[p4] = 255; md[p4 + 1] = 255; md[p4 + 2] = 255; md[p4 + 3] = 255; }
      }
    } else {
      const visited = new Uint8Array(w * h);
      const stack = [sx, sy];
      while (stack.length > 0) {
        const cy = stack.pop(), cx = stack.pop();
        if (visited[cy * w + cx] || !matches(cy * w + cx)) continue;
        let left = cx; while (left > 0 && !visited[cy * w + left - 1] && matches(cy * w + left - 1)) left--;
        let right = cx; while (right < w - 1 && !visited[cy * w + right + 1] && matches(cy * w + right + 1)) right++;
        for (let x = left; x <= right; x++) {
          const p = cy * w + x; visited[p] = 1;
          const p4 = p * 4; md[p4] = 255; md[p4 + 1] = 255; md[p4 + 2] = 255; md[p4 + 3] = 255;
          if (cy > 0 && !visited[(cy - 1) * w + x] && matches((cy - 1) * w + x)) stack.push(x, cy - 1);
          if (cy < h - 1 && !visited[(cy + 1) * w + x] && matches((cy + 1) * w + x)) stack.push(x, cy + 1);
        }
      }
    }

    state.selection.maskCtx.putImageData(maskImg, 0, 0);
    state.selection.active = true; state.selection.rect = null; state.selection.ellipse = null; state.selection.pathPoints = [];
    $('selectionBar').classList.add('visible');
    drawSelectionOverlay();
  }

  function magicEraseAt(startX, startY) {
    const active = getActiveLayer(); if (!active) return;
    const w = state.project.width, h = state.project.height;
    const sx = Math.floor(startX), sy = Math.floor(startY);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;
    const imgData = active.ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const idx0 = (sy * w + sx) * 4;
    const sr = data[idx0], sg = data[idx0 + 1], sb = data[idx0 + 2], sa = data[idx0 + 3];
    if (sa === 0) return;
    const tol = state.fillTolerance;
    const matches = (pos) => {
      const p4 = pos * 4;
      return Math.abs(data[p4] - sr) <= tol && Math.abs(data[p4 + 1] - sg) <= tol &&
             Math.abs(data[p4 + 2] - sb) <= tol && Math.abs(data[p4 + 3] - sa) <= tol;
    };
    if (!state.contiguous) {
      for (let p = 0; p < w * h; p++) if (matches(p)) data[p * 4 + 3] = 0;
    } else {
      const visited = new Uint8Array(w * h);
      const stack = [sx, sy];
      while (stack.length > 0) {
        const cy = stack.pop(), cx = stack.pop();
        if (visited[cy * w + cx] || !matches(cy * w + cx)) continue;
        let left = cx; while (left > 0 && !visited[cy * w + left - 1] && matches(cy * w + left - 1)) left--;
        let right = cx; while (right < w - 1 && !visited[cy * w + right + 1] && matches(cy * w + right + 1)) right++;
        for (let x = left; x <= right; x++) {
          const p = cy * w + x; visited[p] = 1; data[p * 4 + 3] = 0;
          if (cy > 0 && !visited[(cy - 1) * w + x] && matches((cy - 1) * w + x)) stack.push(x, cy - 1);
          if (cy < h - 1 && !visited[(cy + 1) * w + x] && matches((cy + 1) * w + x)) stack.push(x, cy + 1);
        }
      }
    }
    active.ctx.putImageData(imgData, 0, 0);
    pushHistory('Волшебный ластик'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function applyPatchCommit() {
    const p = state.patch;
    const active = getActiveLayer();
    if (!active || !p.maskCanvas) return;
    const w = state.project.width, h = state.project.height;
    const dx = Math.round(p.curDelta.x), dy = Math.round(p.curDelta.y);
    const patchC = document.createElement('canvas'); patchC.width = w; patchC.height = h;
    const pctx = patchC.getContext('2d');

    pctx.save();
    pctx.filter = 'blur(3px)';
    pctx.drawImage(p.maskCanvas, 0, 0);
    pctx.restore();

    pctx.save();
    pctx.globalCompositeOperation = 'source-in';
    if (state.patchMode === 'source') {
      pctx.drawImage(active.canvas, -dx, -dy);
      pctx.restore();
      active.ctx.drawImage(patchC, 0, 0);
    } else {
      pctx.drawImage(active.canvas, 0, 0);
      pctx.restore();
      active.ctx.drawImage(patchC, dx, dy);
    }

    state.patch = { phase: 'idle', points: [], maskCanvas: null, bbox: null, dragStart: null, curDelta: { x: 0, y: 0 } };
    overlayCtx.clearRect(0, 0, w, h);
    pushHistory('Заплатка'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function drawPatchOverlay() {
    const p = state.patch;
    overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
    if (p.points.length < 2) return;
    overlayCtx.save();
    overlayCtx.lineWidth = 1.5 / state.view.zoom;
    overlayCtx.setLineDash([5 / state.view.zoom, 4 / state.view.zoom]);
    overlayCtx.strokeStyle = '#10b981';
    overlayCtx.beginPath();
    overlayCtx.moveTo(p.points[0].x + p.curDelta.x, p.points[0].y + p.curDelta.y);
    for (let i = 1; i < p.points.length; i++) overlayCtx.lineTo(p.points[i].x + p.curDelta.x, p.points[i].y + p.curDelta.y);
    if (p.phase !== 'drawing') overlayCtx.closePath();
    overlayCtx.stroke();
    overlayCtx.restore();
  }

  function drawSelectionOverlay() {
    overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
    if (!state.selection.active && !state.selection.rect && !state.selection.ellipse && state.selection.pathPoints.length === 0) return;
    overlayCtx.save();
    overlayCtx.lineWidth = Math.max(1, 1.5 / state.view.zoom);
    overlayCtx.setLineDash([6 / state.view.zoom, 4 / state.view.zoom]);
    const drawPath = () => {
      if (state.selection.rect) { const r = state.selection.rect; overlayCtx.strokeRect(r.x, r.y, r.w, r.h); }
      else if (state.selection.ellipse) { const e = state.selection.ellipse; overlayCtx.beginPath(); overlayCtx.ellipse(e.cx, e.cy, e.rx, e.ry, 0, 0, Math.PI * 2); overlayCtx.stroke(); }
      else if (state.selection.pathPoints.length > 1) {
        overlayCtx.beginPath(); overlayCtx.moveTo(state.selection.pathPoints[0].x, state.selection.pathPoints[0].y);
        for (let i = 1; i < state.selection.pathPoints.length; i++) overlayCtx.lineTo(state.selection.pathPoints[i].x, state.selection.pathPoints[i].y);
        if (state.selection.active) overlayCtx.closePath();
        overlayCtx.stroke();
      } else if (state.selection.active && state.selection.maskCanvas) {
        overlayCtx.globalAlpha = 0.22; overlayCtx.fillStyle = '#7c5cff'; overlayCtx.fillRect(0, 0, state.project.width, state.project.height);
        overlayCtx.globalCompositeOperation = 'destination-out'; overlayCtx.globalAlpha = 1; overlayCtx.drawImage(state.selection.maskCanvas, 0, 0);
      }
    };
    overlayCtx.strokeStyle = '#000'; overlayCtx.lineDashOffset = 0; drawPath();
    overlayCtx.strokeStyle = '#fff'; overlayCtx.lineDashOffset = 5 / state.view.zoom; drawPath();
    overlayCtx.restore();
  }

  /* =========================================================
     10. FREE TRANSFORM & CROP
  ========================================================= */
  function startFreeTransform(initialScale = 1) {
    const active = getActiveLayer(); if (!active) return;
    if (state.transform.active) cancelFreeTransform();
    const copy = document.createElement('canvas'); copy.width = active.canvas.width; copy.height = active.canvas.height;
    copy.getContext('2d').drawImage(active.canvas, 0, 0);
    const cx = (active.x || 0) + active.canvas.width / 2;
    const cy = (active.y || 0) + active.canvas.height / 2;
    state.transform = { active: true, layerId: active.id, origCanvas: copy, cx, cy, w: active.canvas.width, h: active.canvas.height, scaleX: initialScale, scaleY: initialScale, angle: 0, dragMode: null, startPt: null, startState: null, snappedAngleDeg: null };
    updateOptionsBar(); drawTransformOverlay(); scheduleComposite();
  }

  function applyFreeTransform() {
    if (!state.transform.active) return;
    const t = state.transform;
    const target = state.layers.find(l => l.id === t.layerId) || getActiveLayer();
    if (!target || !t.origCanvas) { cancelFreeTransform(); return; }
    const sw = t.w * Math.abs(t.scaleX), sh = t.h * Math.abs(t.scaleY);
    const cos = Math.abs(Math.cos(t.angle)), sin = Math.abs(Math.sin(t.angle));
    const newW = Math.max(1, Math.ceil(sw * cos + sh * sin));
    const newH = Math.max(1, Math.ceil(sw * sin + sh * cos));
    target.canvas.width = newW;
    target.canvas.height = newH;
    target.x = Math.round(t.cx - newW / 2);
    target.y = Math.round(t.cy - newH / 2);
    target.ctx.clearRect(0, 0, newW, newH);
    target.ctx.save();
    target.ctx.translate(newW / 2, newH / 2);
    target.ctx.rotate(t.angle);
    target.ctx.scale(t.scaleX, t.scaleY);
    target.ctx.drawImage(t.origCanvas, -t.w / 2, -t.h / 2);
    target.ctx.restore();
    state.transform.active = false; state.transform.layerId = null; state.transform.origCanvas = null; state.transform.snappedAngleDeg = null;
    overlayCtx.clearRect(0, 0, state.project.width, state.project.height); drawSymmetryOverlay();
    updateOptionsBar(); pushHistory('Трансформация'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function cancelFreeTransform() {
    state.transform.active = false; state.transform.layerId = null; state.transform.origCanvas = null; state.transform.snappedAngleDeg = null;
    overlayCtx.clearRect(0, 0, state.project.width, state.project.height); drawSymmetryOverlay();
    updateOptionsBar(); scheduleComposite();
  }

  function getTransformHandles() {
    const t = state.transform, hw = (t.w * t.scaleX) / 2, hh = (t.h * t.scaleY) / 2;
    const cos = Math.cos(t.angle), sin = Math.sin(t.angle);
    const map = (lx, ly) => ({ x: t.cx + lx * cos - ly * sin, y: t.cy + lx * sin + ly * cos });
    return { tl: map(-hw, -hh), tr: map(hw, -hh), br: map(hw, hh), bl: map(-hw, hh), rot: map(0, -hh - 28 / state.view.zoom) };
  }

  function drawTransformOverlay(guideX = null, guideY = null) {
    const pw = state.project.width, ph = state.project.height;
    overlayCtx.clearRect(0, 0, pw, ph);
    const t = state.transform, h = getTransformHandles(), z = state.view.zoom, r = 6 / z;
    overlayCtx.save();

    // Smart alignment guides while moving
    if (guideX !== null || guideY !== null) {
      overlayCtx.strokeStyle = '#ff3b8b';
      overlayCtx.lineWidth = Math.max(1, 1.5 / z);
      overlayCtx.setLineDash([6 / z, 4 / z]);
      if (guideX !== null) { overlayCtx.beginPath(); overlayCtx.moveTo(guideX, 0); overlayCtx.lineTo(guideX, ph); overlayCtx.stroke(); }
      if (guideY !== null) { overlayCtx.beginPath(); overlayCtx.moveTo(0, guideY); overlayCtx.lineTo(pw, guideY); overlayCtx.stroke(); }
      overlayCtx.setLineDash([]);
    }

    // Center crosshair & rotation alignment axis guide
    const cross = 8 / z;
    overlayCtx.strokeStyle = 'rgba(16, 185, 129, 0.85)';
    overlayCtx.lineWidth = 1.2 / z;
    overlayCtx.beginPath();
    overlayCtx.moveTo(t.cx - cross, t.cy); overlayCtx.lineTo(t.cx + cross, t.cy);
    overlayCtx.moveTo(t.cx, t.cy - cross); overlayCtx.lineTo(t.cx, t.cy + cross);
    overlayCtx.stroke();

    if (t.dragMode === 'rotate' || Math.abs(t.angle) > 0.001) {
      const R = Math.hypot(pw, ph);
      const isSnapped = t.snappedAngleDeg !== null;
      // Reference 0-degree horizontal & vertical axis through center
      overlayCtx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      overlayCtx.lineWidth = 1 / z;
      overlayCtx.setLineDash([4 / z, 4 / z]);
      overlayCtx.beginPath(); overlayCtx.moveTo(t.cx - R, t.cy); overlayCtx.lineTo(t.cx + R, t.cy); overlayCtx.stroke();
      overlayCtx.beginPath(); overlayCtx.moveTo(t.cx, t.cy - R); overlayCtx.lineTo(t.cx, t.cy + R); overlayCtx.stroke();

      // Current rotation axis guide line through object center
      const ax = t.angle - Math.PI / 2;
      overlayCtx.strokeStyle = isSnapped ? '#10b981' : 'rgba(124, 92, 255, 0.85)';
      overlayCtx.lineWidth = (isSnapped ? 1.8 : 1.2) / z;
      overlayCtx.setLineDash(isSnapped ? [] : [6 / z, 4 / z]);
      overlayCtx.beginPath();
      overlayCtx.moveTo(t.cx - Math.cos(ax) * R, t.cy - Math.sin(ax) * R);
      overlayCtx.lineTo(t.cx + Math.cos(ax) * R, t.cy + Math.sin(ax) * R);
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);

      // Angle badge next to rotation handle
      const deg = Math.round(((t.angle * 180) / Math.PI) * 10) / 10;
      const label = `${deg}°`;
      const fontPx = Math.max(10, Math.round(12 / z));
      overlayCtx.font = `600 ${fontPx}px system-ui, sans-serif`;
      const tw = overlayCtx.measureText(label).width + 10 / z;
      const th = fontPx + 6 / z;
      const bx = h.rot.x + 12 / z, by = h.rot.y - th / 2;
      overlayCtx.fillStyle = isSnapped ? 'rgba(16, 185, 129, 0.92)' : 'rgba(15, 15, 20, 0.88)';
      overlayCtx.fillRect(bx, by, tw, th);
      overlayCtx.fillStyle = '#fff';
      overlayCtx.textBaseline = 'middle';
      overlayCtx.fillText(label, bx + 5 / z, by + th / 2);
    }

    overlayCtx.strokeStyle = '#7c5cff'; overlayCtx.lineWidth = 1.5 / z;
    overlayCtx.beginPath(); overlayCtx.moveTo(h.tl.x, h.tl.y); overlayCtx.lineTo(h.tr.x, h.tr.y); overlayCtx.lineTo(h.br.x, h.br.y); overlayCtx.lineTo(h.bl.x, h.bl.y); overlayCtx.closePath(); overlayCtx.stroke();
    overlayCtx.beginPath(); overlayCtx.moveTo((h.tl.x + h.tr.x) / 2, (h.tl.y + h.tr.y) / 2); overlayCtx.lineTo(h.rot.x, h.rot.y); overlayCtx.stroke();
    for (const key of ['tl', 'tr', 'br', 'bl', 'rot']) {
      overlayCtx.fillStyle = key === 'rot' ? '#10b981' : '#fff'; overlayCtx.strokeStyle = '#000';
      overlayCtx.beginPath(); overlayCtx.arc(h[key].x, h[key].y, r, 0, Math.PI * 2); overlayCtx.fill(); overlayCtx.stroke();
    }
    overlayCtx.restore();
  }

  function drawCropOverlay() {
    overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
    const r = state.crop.rect; if (!r) return;
    overlayCtx.save(); overlayCtx.fillStyle = 'rgba(0,0,0,0.55)'; overlayCtx.fillRect(0, 0, state.project.width, state.project.height);
    overlayCtx.clearRect(r.x, r.y, r.w, r.h); overlayCtx.strokeStyle = '#10b981'; overlayCtx.lineWidth = 2 / state.view.zoom;
    overlayCtx.strokeRect(r.x, r.y, r.w, r.h); overlayCtx.restore();
  }

  function applyCrop() {
    const r = state.crop.rect; if (!r || r.w < 4 || r.h < 4) return;
    const nw = Math.round(r.w), nh = Math.round(r.h), sx = Math.round(r.x), sy = Math.round(r.y);
    for (const layer of state.layers) {
      if (layer.type === 'folder') continue;
      const nc = document.createElement('canvas'); nc.width = nw; nc.height = nh;
      nc.getContext('2d').drawImage(layer.canvas, -sx, -sy);
      layer.canvas = nc; layer.ctx = nc.getContext('2d');
    }
    setCanvasDimensions(nw, nh); state.crop.active = false; state.crop.rect = null;
    overlayCtx.clearRect(0, 0, nw, nh); updateOptionsBar(); pushHistory('Кадрирование'); renderLayersUI(); zoomToFit(); scheduleComposite(); markDirty();
  }

  /* =========================================================
     11. BRUSH ENGINE & RETOUCH / CORRECTION TOOLS
  ========================================================= */
  let lastPt = null, smoothPt = null, distRemainder = 0, moveStart = null, moveLayerSnapshot = null, moveStartLayerPos = { x: 0, y: 0 }, panStart = null, isPanning = false, shapeStart = null;

  function drawDab(ctx, x, y, radius, color, hardness, shape, angleDeg, scatter, alpha, opts = {}) {
    const sj = opts.sizeJitter || 0;
    const aj = opts.angleJitter || 0;
    const roundness = opts.roundness ?? 1;
    if (sj > 0) radius *= (1 - (Math.random() * sj) / 100);
    if (radius < 0.05) radius = 0.05;

    let dx = x, dy = y;
    if (scatter > 0) {
      const dist = (Math.random() * scatter * 0.02) * radius * 2;
      const a = Math.random() * Math.PI * 2;
      dx += Math.cos(a) * dist; dy += Math.sin(a) * dist;
    }

    const totalAngle = (angleDeg || 0) + (aj > 0 ? (Math.random() - 0.5) * aj : 0);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(dx, dy);
    if (totalAngle) ctx.rotate((totalAngle * Math.PI) / 180);
    if (roundness !== 1 && shape === 'round') ctx.scale(1, roundness);
    ctx.fillStyle = color;

    if (shape === 'square') {
      const h = radius * roundness;
      ctx.fillRect(-radius, -h, radius * 2, h * 2);
    } else if (shape === 'round') {
      if (hardness >= 96 || radius < 1.5) {
        ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill();
      } else {
        const innerR = radius * (hardness / 100) * 0.85;
        const grad = ctx.createRadialGradient(0, 0, innerR, 0, 0, radius);
        const rgb = hexToRgb(color);
        grad.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},1)`);
        grad.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill();
      }
    } else if (shape === 'flat') {
      ctx.beginPath(); ctx.ellipse(0, 0, radius, Math.max(1, radius * (roundness < 0.9 ? roundness : 0.28)), 0, 0, Math.PI * 2); ctx.fill();
    } else if (shape === 'bristle') {
      const count = Math.max(6, Math.min(20, Math.round(radius)));
      for (let i = 0; i < count; i++) {
        const bx = (Math.random() - 0.5) * radius * 1.4, by = (Math.random() - 0.5) * radius * 1.4 * roundness;
        const br = Math.max(0.6, radius * 0.22 * Math.random());
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
      }
    } else if (shape === 'rake') {
      const tines = 6;
      for (let i = 0; i < tines; i++) {
        const off = ((i / (tines - 1)) - 0.5) * radius * 1.7;
        ctx.beginPath(); ctx.arc(off, 0, Math.max(0.7, radius * 0.13), 0, Math.PI * 2); ctx.fill();
      }
    } else if (shape === 'charcoal') {
      const grains = Math.max(10, Math.round(radius * 1.7));
      for (let i = 0; i < grains; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius, gs = 1 + Math.random() * 1.5;
        ctx.globalAlpha = alpha * (0.3 + Math.random() * 0.7);
        ctx.fillRect(Math.cos(a) * r, Math.sin(a) * r * roundness, gs, gs);
      }
    } else if (shape === 'stipple') {
      const dots = Math.max(6, Math.round(radius * 0.9));
      for (let i = 0; i < dots; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius;
        ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 0.9 + Math.random() * 1.2, 0, Math.PI * 2); ctx.fill();
      }
    } else if (shape === 'spray') {
      const dots = Math.max(8, Math.round(radius * 1.3));
      for (let i = 0; i < dots; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius;
        ctx.fillRect(Math.cos(a) * r, Math.sin(a) * r, 1.3, 1.3);
      }
    } else if (shape === 'splatter') {
      const drops = 5 + Math.floor(Math.random() * 6);
      for (let i = 0; i < drops; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * radius, dr = 1 + Math.random() * (radius * 0.28);
        ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, dr, 0, Math.PI * 2); ctx.fill();
      }
    } else if (shape === 'leaf') {
      ctx.beginPath();
      ctx.moveTo(0, -radius);
      ctx.quadraticCurveTo(radius * 0.85, 0, 0, radius);
      ctx.quadraticCurveTo(-radius * 0.85, 0, 0, -radius);
      ctx.fill();
    } else if (shape === 'cloud') {
      for (let i = 0; i < 4; i++) {
        const ox = (Math.random() - 0.5) * radius * 0.8, oy = (Math.random() - 0.5) * radius * 0.8;
        const rr = radius * (0.45 + Math.random() * 0.45);
        ctx.globalAlpha = alpha * 0.35;
        ctx.beginPath(); ctx.arc(ox, oy, rr, 0, Math.PI * 2); ctx.fill();
      }
    } else if (shape === 'star') {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? radius : radius * 0.4;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }


  // ===== SMART GUIDES (PHOTOSHOP SNAP) & SYMMETRY =====
  function computeSmartSnap(x, y, w, h) {
    const pw = state.project.width, ph = state.project.height;
    const thresh = 8 / Math.max(0.1, state.view.zoom);
    let snapX = x, snapY = y, guideX = null, guideY = null;

    const xTargets = [
      { target: pw / 2, val: x + w / 2, offset: -w / 2, prio: 0 },
      { target: 0, val: x, offset: 0, prio: 1 },
      { target: pw, val: x + w, offset: -w, prio: 1 },
      { target: 0, val: x + w / 2, offset: -w / 2, prio: 2 },
      { target: pw, val: x + w / 2, offset: -w / 2, prio: 2 }
    ];
    let bestDx = thresh + 1, bestXPrio = 99;
    for (const c of xTargets) {
      const d = Math.abs(c.val - c.target);
      if (d <= thresh && (d < bestDx - 0.5 || (Math.abs(d - bestDx) <= 0.5 && c.prio < bestXPrio))) {
        bestDx = d; bestXPrio = c.prio;
        snapX = Math.round(c.target + c.offset);
        guideX = c.target;
      }
    }

    const yTargets = [
      { target: ph / 2, val: y + h / 2, offset: -h / 2, prio: 0 },
      { target: 0, val: y, offset: 0, prio: 1 },
      { target: ph, val: y + h, offset: -h, prio: 1 },
      { target: 0, val: y + h / 2, offset: -h / 2, prio: 2 },
      { target: ph, val: y + h / 2, offset: -h / 2, prio: 2 }
    ];
    let bestDy = thresh + 1, bestYPrio = 99;
    for (const c of yTargets) {
      const d = Math.abs(c.val - c.target);
      if (d <= thresh && (d < bestDy - 0.5 || (Math.abs(d - bestDy) <= 0.5 && c.prio < bestYPrio))) {
        bestDy = d; bestYPrio = c.prio;
        snapY = Math.round(c.target + c.offset);
        guideY = c.target;
      }
    }
    return { x: snapX, y: snapY, guideX, guideY };
  }

  function drawSmartGuides(guideX, guideY, clearFirst = true) {
    const pw = state.project.width, ph = state.project.height;
    if (clearFirst) overlayCtx.clearRect(0, 0, pw, ph);
    if (guideX === null && guideY === null) return;
    overlayCtx.save();
    overlayCtx.strokeStyle = '#ff3be5';
    overlayCtx.lineWidth = Math.max(1, 1.4 / state.view.zoom);
    overlayCtx.setLineDash([6 / state.view.zoom, 4 / state.view.zoom]);
    if (guideX !== null) {
      overlayCtx.beginPath(); overlayCtx.moveTo(guideX, 0); overlayCtx.lineTo(guideX, ph); overlayCtx.stroke();
    }
    if (guideY !== null) {
      overlayCtx.beginPath(); overlayCtx.moveTo(0, guideY); overlayCtx.lineTo(pw, guideY); overlayCtx.stroke();
    }
    overlayCtx.restore();
  }

  function getSymmetryTransforms() {
    const s = state.symmetry;
    if (!s || s.mode === 'off') return [(p) => p];
    const cx = state.project.width * (s.cx ?? 0.5);
    const cy = state.project.height * (s.cy ?? 0.5);
    const rot = (p, th) => {
      const dx = p.x - cx, dy = p.y - cy, c = Math.cos(th), sn = Math.sin(th);
      return { x: cx + dx * c - dy * sn, y: cy + dx * sn + dy * c };
    };
    const refl = (p, th) => {
      const dx = p.x - cx, dy = p.y - cy, c = Math.cos(2 * th), sn = Math.sin(2 * th);
      return { x: cx + dx * c + dy * sn, y: cy + dx * sn - dy * c };
    };
    if (s.mode === 'horizontal') return [(p) => p, (p) => ({ x: p.x, y: 2 * cy - p.y })];
    if (s.mode === 'vertical') return [(p) => p, (p) => ({ x: 2 * cx - p.x, y: p.y })];
    if (s.mode === 'diagonal') return [
      (p) => p,
      (p) => refl(p, Math.PI / 4),
      (p) => refl(p, -Math.PI / 4),
      (p) => ({ x: 2 * cx - p.x, y: 2 * cy - p.y })
    ];
    if (s.mode === 'all') {
      const tfs = [];
      for (let i = 0; i < 4; i++) {
        const th = (i * Math.PI) / 2;
        tfs.push((p) => rot(p, th));
        tfs.push((p) => refl(p, (i * Math.PI) / 4));
      }
      return tfs;
    }
    if (s.mode === 'custom') {
      const n = clamp(parseInt(s.axes, 10) || 6, 1, 16);
      const base = ((parseFloat(s.angle) || 0) * Math.PI) / 180;
      const tfs = [];
      for (let i = 0; i < n; i++) {
        const th = base + (i * 2 * Math.PI) / n;
        tfs.push((p) => rot(p, th));
        if (s.mirror) tfs.push((p) => refl(p, base / 2 + (i * Math.PI) / n));
      }
      return tfs;
    }
    return [(p) => p];
  }

  function drawSymmetryOverlay() {
    if (state.transform.active || state.crop.active || state.selection.active || state.pendingTextPos) return;
    const pw = state.project.width, ph = state.project.height;
    overlayCtx.clearRect(0, 0, pw, ph);
    const s = state.symmetry;
    if (!s || s.mode === 'off') return;
    const cx = pw * (s.cx ?? 0.5), cy = ph * (s.cy ?? 0.5);
    const R = Math.hypot(pw, ph);
    overlayCtx.save();
    overlayCtx.strokeStyle = 'rgba(16, 185, 129, 0.85)';
    overlayCtx.lineWidth = Math.max(1, 1.5 / state.view.zoom);
    overlayCtx.setLineDash([7 / state.view.zoom, 5 / state.view.zoom]);
    const drawRay = (th) => {
      overlayCtx.beginPath();
      overlayCtx.moveTo(cx - Math.cos(th) * R, cy - Math.sin(th) * R);
      overlayCtx.lineTo(cx + Math.cos(th) * R, cy + Math.sin(th) * R);
      overlayCtx.stroke();
    };
    if (s.mode === 'horizontal') drawRay(0);
    else if (s.mode === 'vertical') drawRay(Math.PI / 2);
    else if (s.mode === 'diagonal') { drawRay(Math.PI / 4); drawRay(-Math.PI / 4); }
    else if (s.mode === 'all') { drawRay(0); drawRay(Math.PI / 2); drawRay(Math.PI / 4); drawRay(-Math.PI / 4); }
    else if (s.mode === 'custom') {
      const n = clamp(parseInt(s.axes, 10) || 6, 1, 16);
      const base = ((parseFloat(s.angle) || 0) * Math.PI) / 180;
      for (let i = 0; i < n; i++) drawRay(base + (i * Math.PI) / n);
    }
    overlayCtx.setLineDash([]);
    overlayCtx.fillStyle = '#10b981';
    overlayCtx.beginPath();
    overlayCtx.arc(cx, cy, 4 / state.view.zoom, 0, Math.PI * 2);
    overlayCtx.fill();
    overlayCtx.restore();
  }

  function setSymmetryMode(mode) {
    state.symmetry.mode = mode;
    if ($('optSymCustomWrap')) $('optSymCustomWrap').style.display = mode === 'custom' ? 'flex' : 'none';
    const btn = $('btnSymmetryTool');
    if (btn) {
      btn.classList.toggle('active', mode !== 'off');
      btn.style.color = mode !== 'off' ? 'var(--green)' : '';
    }
    drawSymmetryOverlay();
    const names = { off: 'Выключена', horizontal: 'Горизонтальная', vertical: 'Вертикальная', diagonal: 'Углы (45°/135°)', all: 'Все вместе (8 осей)', custom: 'Кастом' };
    showToast('Симметрия: ' + (names[mode] || mode));
  }

  function stampSegment(ctx, p0, p1, pressure, overrideColor = null, keepRemainder = false) {
    const b = state.brush;
    const isPencil = state.tool === 'pencil';
    const effSize = (b.pressureSize && !isPencil) ? Math.max(0.1, b.size * (0.15 + 0.85 * pressure)) : Math.max(0.1, b.size);
    const radius = effSize / 2;
    const spacingPx = Math.max(0.2, effSize * ((isPencil ? 5 : b.spacing) / 100));
    const dabAlpha = (b.pressureOpacity && !isPencil) ? clamp(0.1 + 0.9 * pressure, 0.05, 1) : 1;
    const color = overrideColor || (state.tool === 'eraser' ? '#000000' : state.fgColor);
    const shape = isPencil ? 'round' : b.shape;
    const hardness = isPencil ? 100 : b.hardness;

    const dx = p1.x - p0.x, dy = p1.y - p0.y;
    const dist = Math.hypot(dx, dy);
    const strokeAngle = b.followDirection && dist > 0.5 ? (Math.atan2(dy, dx) * 180) / Math.PI : b.angle;
    const opts = { roundness: b.roundness, sizeJitter: isPencil ? 0 : b.sizeJitter, angleJitter: isPencil ? 0 : b.angleJitter };

    if (dist === 0) {
      drawDab(ctx, p1.x, p1.y, radius, color, hardness, shape, strokeAngle, isPencil ? 0 : b.scatter, dabAlpha, opts);
      return;
    }
    let step = distRemainder;
    while (step <= dist) {
      const t = step / dist;
      drawDab(ctx, p0.x + dx * t, p0.y + dy * t, radius, color, hardness, shape, strokeAngle, isPencil ? 0 : b.scatter, dabAlpha, opts);
      step += spacingPx;
    }
    if (!keepRemainder) distRemainder = step - dist;
  }

  function applyCloneDab(activeCtx, x, y) {
    if (!state.cloneSource || !state.cloneOffset) return;
    const r = state.brush.size / 2;
    const sx = x + state.cloneOffset.x, sy = y + state.cloneOffset.y;
    activeCtx.save();
    activeCtx.globalAlpha = state.brush.opacity / 100;
    activeCtx.beginPath(); activeCtx.arc(x, y, r, 0, Math.PI * 2); activeCtx.clip();
    activeCtx.drawImage(activeCtx.canvas, sx - r, sy - r, r * 2, r * 2, x - r, y - r, r * 2, r * 2);
    activeCtx.restore();
  }

  function applySpotHealDab(activeCtx, x, y) {
    const r = Math.max(4, state.brush.size / 2);
    const box = Math.ceil(r * 2.4);
    const bx = clamp(Math.round(x - box / 2), 0, state.project.width - 1);
    const by = clamp(Math.round(y - box / 2), 0, state.project.height - 1);
    const tmp = document.createElement('canvas'); tmp.width = box; tmp.height = box;
    const tctx = tmp.getContext('2d');
    tctx.filter = `blur(${Math.max(3, Math.round(r * 0.55))}px)`;
    tctx.drawImage(activeCtx.canvas, bx, by, box, box, 0, 0, box, box);
    activeCtx.save();
    activeCtx.beginPath(); activeCtx.arc(x, y, r, 0, Math.PI * 2); activeCtx.clip();
    activeCtx.drawImage(tmp, bx, by);
    activeCtx.restore();
  }

  function applySmudgeDab(activeCtx, prevX, prevY, x, y) {
    const r = Math.max(2, state.brush.size / 2), d = Math.ceil(r * 2);
    activeCtx.save();
    activeCtx.globalAlpha = clamp((state.strength / 100) * 0.75, 0.08, 0.85);
    activeCtx.beginPath(); activeCtx.arc(x, y, r, 0, Math.PI * 2); activeCtx.clip();
    activeCtx.drawImage(activeCtx.canvas, prevX - r, prevY - r, d, d, x - r, y - r, d, d);
    activeCtx.restore();
  }

  function applyBlurSharpenDab(activeCtx, x, y, isSharpen) {
    const r = Math.max(4, state.brush.size / 2);
    const x0 = clamp(Math.floor(x - r), 0, state.project.width - 1);
    const y0 = clamp(Math.floor(y - r), 0, state.project.height - 1);
    const w = clamp(Math.ceil(r * 2), 1, state.project.width - x0);
    const h = clamp(Math.ceil(r * 2), 1, state.project.height - y0);
    if (w < 3 || h < 3) return;

    if (!isSharpen) {
      const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
      const tctx = tmp.getContext('2d');
      tctx.filter = `blur(${clamp(Math.round(state.strength / 18), 1, 8)}px)`;
      tctx.drawImage(activeCtx.canvas, x0, y0, w, h, 0, 0, w, h);
      activeCtx.save(); activeCtx.beginPath(); activeCtx.arc(x, y, r, 0, Math.PI * 2); activeCtx.clip();
      activeCtx.drawImage(tmp, x0, y0); activeCtx.restore();
    } else {
      const srcImg = activeCtx.getImageData(x0, y0, w, h);
      const s = srcImg.data;
      const out = activeCtx.createImageData(w, h);
      const d = out.data;
      const amt = (state.strength / 100) * 0.8;
      for (let py = 1; py < h - 1; py++) {
        for (let px = 1; px < w - 1; px++) {
          if (Math.hypot(x0 + px - x, y0 + py - y) > r) {
            const p4 = (py * w + px) * 4;
            d[p4] = s[p4]; d[p4 + 1] = s[p4 + 1]; d[p4 + 2] = s[p4 + 2]; d[p4 + 3] = s[p4 + 3];
            continue;
          }
          const p4 = (py * w + px) * 4;
          for (let c = 0; c < 3; c++) {
            const avg = (s[((py - 1) * w + px) * 4 + c] + s[((py + 1) * w + px) * 4 + c] + s[(py * w + px - 1) * 4 + c] + s[(py * w + px + 1) * 4 + c]) * 0.25;
            d[p4 + c] = clamp(s[p4 + c] + (s[p4 + c] - avg) * amt, 0, 255);
          }
          d[p4 + 3] = s[p4 + 3];
        }
      }
      activeCtx.putImageData(out, x0, y0);
    }
  }

  function applyToneDab(activeCtx, x, y) {
    const r = state.brush.size / 2;
    if (state.tool === 'sponge') {
      const x0 = clamp(Math.floor(x - r), 0, state.project.width - 1);
      const y0 = clamp(Math.floor(y - r), 0, state.project.height - 1);
      const w = clamp(Math.ceil(r * 2), 1, state.project.width - x0);
      const h = clamp(Math.ceil(r * 2), 1, state.project.height - y0);
      const img = activeCtx.getImageData(x0, y0, w, h);
      const d = img.data;
      const factor = state.spongeMode === 'saturate' ? 1 + (state.strength / 250) : 1 - (state.strength / 250);
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          if (Math.hypot(x0 + px - x, y0 + py - y) > r) continue;
          const p4 = (py * w + px) * 4;
          if (d[p4 + 3] === 0) continue;
          const gray = 0.299 * d[p4] + 0.587 * d[p4 + 1] + 0.114 * d[p4 + 2];
          d[p4] = clamp(gray + (d[p4] - gray) * factor, 0, 255);
          d[p4 + 1] = clamp(gray + (d[p4 + 1] - gray) * factor, 0, 255);
          d[p4 + 2] = clamp(gray + (d[p4 + 2] - gray) * factor, 0, 255);
        }
      }
      activeCtx.putImageData(img, x0, y0);
      return;
    }
    activeCtx.save();
    activeCtx.globalCompositeOperation = state.tool === 'dodge' ? 'lighter' : 'multiply';
    activeCtx.globalAlpha = clamp((state.brush.opacity / 100) * 0.16, 0.02, 0.35);
    activeCtx.fillStyle = state.tool === 'dodge' ? '#ffffff' : '#666666';
    activeCtx.beginPath(); activeCtx.arc(x, y, r, 0, Math.PI * 2); activeCtx.fill();
    activeCtx.restore();
  }

  function floodFillAt(startX, startY) {
    const active = getActiveLayer(); if (!active) return;
    const w = state.project.width, h = state.project.height;
    const sx = Math.floor(startX), sy = Math.floor(startY);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;

    const imgData = active.ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const selData = state.selection.active ? state.selection.maskCtx.getImageData(0, 0, w, h).data : null;
    const idx0 = (sy * w + sx) * 4;
    if (selData && selData[idx0 + 3] < 128) return;

    const sr = data[idx0], sg = data[idx0 + 1], sb = data[idx0 + 2], sa = data[idx0 + 3];
    const fillRgb = hexToRgb(state.fgColor), fillA = Math.round((state.brush.opacity / 100) * 255), tol = state.fillTolerance;
    if (Math.abs(sr - fillRgb.r) <= 2 && Math.abs(sg - fillRgb.g) <= 2 && Math.abs(sb - fillRgb.b) <= 2 && Math.abs(sa - fillA) <= 2) return;

    const matches = (pos) => {
      const p4 = pos * 4;
      if (selData && selData[p4 + 3] < 128) return false;
      return Math.abs(data[p4] - sr) <= tol && Math.abs(data[p4 + 1] - sg) <= tol && Math.abs(data[p4 + 2] - sb) <= tol && Math.abs(data[p4 + 3] - sa) <= tol;
    };

    if (!state.contiguous) {
      for (let p = 0; p < w * h; p++) if (matches(p)) { const p4 = p * 4; data[p4] = fillRgb.r; data[p4 + 1] = fillRgb.g; data[p4 + 2] = fillRgb.b; data[p4 + 3] = fillA; }
    } else {
      const visited = new Uint8Array(w * h);
      const stack = [sx, sy];
      while (stack.length > 0) {
        const cy = stack.pop(), cx = stack.pop();
        if (visited[cy * w + cx] || !matches(cy * w + cx)) continue;
        let left = cx; while (left > 0 && !visited[cy * w + left - 1] && matches(cy * w + left - 1)) left--;
        let right = cx; while (right < w - 1 && !visited[cy * w + right + 1] && matches(cy * w + right + 1)) right++;
        for (let x = left; x <= right; x++) {
          const p = cy * w + x; visited[p] = 1;
          const p4 = p * 4; data[p4] = fillRgb.r; data[p4 + 1] = fillRgb.g; data[p4 + 2] = fillRgb.b; data[p4 + 3] = fillA;
          if (cy > 0 && !visited[(cy - 1) * w + x] && matches((cy - 1) * w + x)) stack.push(x, cy - 1);
          if (cy < h - 1 && !visited[(cy + 1) * w + x] && matches((cy + 1) * w + x)) stack.push(x, cy + 1);
        }
      }
    }
    active.ctx.putImageData(imgData, 0, 0);
    pushHistory('Заливка'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function renderShape(ctx, p0, p1) {
    const type = $('optShapeType').value, doFill = $('optShapeFill').checked, doStroke = $('optShapeStroke').checked;
    const sw = clamp(parseInt($('optShapeStrokeW').value, 10) || 3, 1, 50);
    const x = Math.min(p0.x, p1.x), y = Math.min(p0.y, p1.y), w = Math.abs(p1.x - p0.x), h = Math.abs(p1.y - p0.y);

    ctx.save(); ctx.globalAlpha = state.brush.opacity / 100; ctx.fillStyle = state.fgColor;
    ctx.strokeStyle = doFill ? state.bgColor : state.fgColor; ctx.lineWidth = sw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    if (type === 'rect') ctx.rect(x, y, w, h);
    else if (type === 'roundRect') ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.2);
    else if (type === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else if (type === 'line') { ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.strokeStyle = state.fgColor; ctx.stroke(); ctx.restore(); return; }
    else if (type === 'arrow') {
      const head = Math.max(12, sw * 4), ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p1.x - head * Math.cos(ang - Math.PI / 6), p1.y - head * Math.sin(ang - Math.PI / 6));
      ctx.moveTo(p1.x, p1.y); ctx.lineTo(p1.x - head * Math.cos(ang + Math.PI / 6), p1.y - head * Math.sin(ang + Math.PI / 6));
      ctx.strokeStyle = state.fgColor; ctx.stroke(); ctx.restore(); return;
    } else if (type === 'polygon' || type === 'star') {
      const pts = type === 'star' ? 10 : 6, cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
      for (let i = 0; i < pts; i++) {
        const k = (type === 'star' && i % 2 === 1) ? 0.42 : 1, a = (i * Math.PI * 2) / pts - Math.PI / 2;
        if (i === 0) ctx.moveTo(cx + rx * k * Math.cos(a), cy + ry * k * Math.sin(a));
        else ctx.lineTo(cx + rx * k * Math.cos(a), cy + ry * k * Math.sin(a));
      }
      ctx.closePath();
    }
    if (doFill) ctx.fill(); if (doStroke) ctx.stroke();
    ctx.restore();
  }

  function renderGradient(ctx, p0, p1) {
    const type = $('optGradType').value, mode = $('optGradMode').value;
    const endColor = mode === 'fg-trans' ? 'rgba(0,0,0,0)' : state.bgColor;
    const grad = type === 'radial'
      ? ctx.createRadialGradient(p0.x, p0.y, 0, p0.x, p0.y, Math.max(1, Math.hypot(p1.x - p0.x, p1.y - p0.y)))
      : ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
    grad.addColorStop(0, state.fgColor); grad.addColorStop(1, endColor);
    ctx.save(); ctx.globalAlpha = state.brush.opacity / 100; ctx.fillStyle = grad;
    ctx.fillRect(0, 0, state.project.width, state.project.height); ctx.restore();
  }

  function pickColorAt(x, y) {
    const px = clamp(Math.floor(x), 0, state.project.width - 1), py = clamp(Math.floor(y), 0, state.project.height - 1);
    const srcCtx = state.sampleAllLayers ? displayCtx : getActiveLayer()?.ctx;
    if (!srcCtx) return;
    const d = srcCtx.getImageData(px, py, 1, 1).data;
    if (d[3] === 0) return;
    setForegroundColor(rgbToHex(d[0], d[1], d[2]));
    showToast(`Цвет: ${state.fgColor}`);
  }

  /* =========================================================
     12. POINTER EVENTS
  ========================================================= */
  function clientToCanvas(clientX, clientY) {
    const rect = canvasViewport.getBoundingClientRect();
    return { x: (clientX - rect.left - state.view.panX) / state.view.zoom, y: (clientY - rect.top - state.view.panY) / state.view.zoom };
  }

  function updateInputBadge(e) {
    const typeMap = { pen: 'Перо', mouse: 'Мышь', touch: 'Тач' };
    $('inputTypeLabel').textContent = typeMap[e.pointerType] || 'Ввод';
    const p = e.pointerType === 'pen' ? clamp(e.pressure || 0.5, 0, 1) : (e.buttons ? 0.5 : 0);
    $('pressureFill').style.width = Math.round(p * 100) + '%';
  }

  function updateCursorAppearance(e = null) {
    const ringTools = ['brush', 'pencil', 'mixerBrush', 'eraser', 'clone', 'spotHeal', 'smudge', 'blur', 'sharpen', 'dodge', 'burn', 'sponge', 'quickSelect'];
    const showRing = ringTools.includes(state.tool) && !state.spacePressed && !isPanning && !state.transform.active;
    if (!showRing) {
      brushCursor.style.display = 'none';
      canvasViewport.style.cursor = state.spacePressed || state.tool === 'hand' ? 'grab' : state.tool === 'zoom' ? 'zoom-in' : state.tool === 'move' ? 'move' : state.tool === 'text' ? 'text' : 'crosshair';
      return;
    }
    canvasViewport.style.cursor = 'none';
    const sizePx = Math.max(4, state.brush.size * state.view.zoom);
    brushCursor.style.width = sizePx + 'px'; brushCursor.style.height = sizePx + 'px';
    if (e) { brushCursor.style.display = 'block'; brushCursor.style.left = e.clientX + 'px'; brushCursor.style.top = e.clientY + 'px'; }
  }

  canvasViewport.addEventListener('pointerdown', (e) => {
    updateInputBadge(e);
    if (e.button === 1 || state.spacePressed || state.tool === 'hand' || (state.brush.penOnly && e.pointerType === 'touch')) {
      isPanning = true; panStart = { x: e.clientX - state.view.panX, y: e.clientY - state.view.panY };
      canvasViewport.setPointerCapture(e.pointerId); canvasViewport.style.cursor = 'grabbing'; return;
    }
    if (e.button !== 0) return;

    const pt = clientToCanvas(e.clientX, e.clientY);

    if (state.transform.active) {
      const h = getTransformHandles(), hitR = 12 / state.view.zoom, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      let mode = 'move';
      if (dist(pt, h.rot) < hitR) mode = 'rotate';
      else if (dist(pt, h.tl) < hitR || dist(pt, h.tr) < hitR || dist(pt, h.br) < hitR || dist(pt, h.bl) < hitR) mode = 'scale';
      state.transform.dragMode = mode; state.transform.startPt = pt; state.transform.startState = { ...state.transform };
      canvasViewport.setPointerCapture(e.pointerId); return;
    }

    if (state.tool === 'zoom') { zoomAt(e.altKey ? 0.75 : 1.35, e.clientX, e.clientY); return; }
    if (state.tool === 'eyedropper') { pickColorAt(pt.x, pt.y); return; }
    if (state.tool === 'fill') { floodFillAt(pt.x, pt.y); return; }
    if (state.tool === 'magicWand') { magicWandSelect(pt.x, pt.y, e.shiftKey); return; }
    if (state.tool === 'magicEraser') { magicEraseAt(pt.x, pt.y); return; }
    if (state.tool === 'quickSelect') { magicWandSelect(pt.x, pt.y, true); return; }

    if (state.tool === 'polyLasso') {
      if (!state.polyLassoActive) {
        clearSelection();
        state.polyLassoActive = true;
        state.selection.pathPoints = [pt];
      } else {
        const first = state.selection.pathPoints[0];
        if (state.selection.pathPoints.length >= 3 && Math.hypot(pt.x - first.x, pt.y - first.y) < 10 / state.view.zoom) {
          ensureSelectionMask();
          const mc = state.selection.maskCtx; mc.clearRect(0, 0, state.project.width, state.project.height); mc.fillStyle = '#fff';
          mc.beginPath(); mc.moveTo(first.x, first.y);
          for (let i = 1; i < state.selection.pathPoints.length; i++) mc.lineTo(state.selection.pathPoints[i].x, state.selection.pathPoints[i].y);
          mc.closePath(); mc.fill();
          state.polyLassoActive = false; state.selection.active = true; $('selectionBar').classList.add('visible');
        } else {
          state.selection.pathPoints.push(pt);
        }
      }
      drawSelectionOverlay();
      return;
    }

    if (state.tool === 'patch') {
      if (state.patch.phase === 'ready' && state.patch.bbox) {
        const b = state.patch.bbox;
        if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
          state.patch.phase = 'dragging'; state.patch.dragStart = pt; canvasViewport.setPointerCapture(e.pointerId); return;
        }
      }
      state.patch = { phase: 'drawing', points: [pt], maskCanvas: null, bbox: null, dragStart: null, curDelta: { x: 0, y: 0 } };
      isDrawingStroke = true; canvasViewport.setPointerCapture(e.pointerId); drawPatchOverlay(); return;
    }

    if (state.tool === 'text') {
      e.preventDefault();
      if (state.pendingTextPos && $('textToolArea').value.trim()) {
        commitTextTool();
      }
      state.pendingTextPos = pt;
      const ta = $('textToolArea');
      ta.style.left = clamp(e.clientX, 10, window.innerWidth - 20) + 'px';
      ta.style.top = clamp(e.clientY, 10, window.innerHeight - 20) + 'px';
      ta.value = '';
      ta.focus({ preventScroll: true });
      requestAnimationFrame(() => ta.focus({ preventScroll: true }));
      setTimeout(() => ta.focus({ preventScroll: true }), 30);
      renderLiveTextPreview();
      return;
    }

    if (state.tool === 'clone' && e.altKey) {
      state.cloneSource = { x: pt.x, y: pt.y }; state.cloneOffset = null; showToast('Источник штампа задан'); return;
    }

    canvasViewport.setPointerCapture(e.pointerId);

    if (state.tool === 'crop') {
      state.crop.active = true; state.crop.startPt = pt; state.crop.rect = { x: pt.x, y: pt.y, w: 0, h: 0 };
      isDrawingStroke = true; updateOptionsBar(); return;
    }

    if (state.tool === 'rectSelect' || state.tool === 'ellipseSelect') {
      clearSelection();
      if (state.tool === 'rectSelect') state.selection.rect = { x: pt.x, y: pt.y, w: 0, h: 0, startX: pt.x, startY: pt.y };
      else state.selection.ellipse = { cx: pt.x, cy: pt.y, rx: 0, ry: 0, startX: pt.x, startY: pt.y };
      isDrawingStroke = true; return;
    }

    if (state.tool === 'lasso') {
      clearSelection(); state.selection.pathPoints = [pt]; isDrawingStroke = true; drawSelectionOverlay(); return;
    }

    if (state.tool === 'shape' || state.tool === 'gradient') { const a = getActiveLayer(); if (!a || a.type === 'folder') { showToast('Выберите обычный слой (не папку)', true); return; } shapeStart = pt; isDrawingStroke = true; return; }

    if (state.tool === 'move') {
      const active = getActiveLayer(); if (!active || active.type === 'folder') { showToast('Выберите обычный слой (не папку)', true); return; }
      moveStart = pt;
      moveStartLayerPos = { x: active.x || 0, y: active.y || 0 };
      moveLayerSnapshot = true; isDrawingStroke = true; return;
    }

    const active = getActiveLayer(); if (!active || active.type === 'folder') { showToast('Выберите обычный слой (не папку)', true); return; }
    if (['brush', 'pencil', 'mixerBrush'].includes(state.tool) && (state.recentColors[0] !== state.fgColor)) pushRecentColor(state.fgColor);
    isDrawingStroke = true; distRemainder = 0; lastPt = pt; smoothPt = pt;

    if (state.tool === 'clone') {
      if (!state.cloneSource) { showToast('Задайте источник: Alt + Клик', true); isDrawingStroke = false; return; }
      if (!state.cloneOffset || !state.cloneAligned) state.cloneOffset = { x: state.cloneSource.x - pt.x, y: state.cloneSource.y - pt.y };
      applyCloneDab(active.ctx, pt.x, pt.y); scheduleComposite(); return;
    }
    const symTfs = getSymmetryTransforms();
    if (state.tool === 'spotHeal') { symTfs.forEach(tf => { const q = tf(pt); applySpotHealDab(active.ctx, q.x, q.y); }); scheduleComposite(); return; }
    if (state.tool === 'blur' || state.tool === 'sharpen') { symTfs.forEach(tf => { const q = tf(pt); applyBlurSharpenDab(active.ctx, q.x, q.y, state.tool === 'sharpen'); }); scheduleComposite(); return; }
    if (['dodge', 'burn', 'sponge'].includes(state.tool)) { symTfs.forEach(tf => { const q = tf(pt); applyToneDab(active.ctx, q.x, q.y); }); scheduleComposite(); return; }
    if (state.tool === 'smudge') return;

    if (state.tool === 'mixerBrush') {
      const d = active.ctx.getImageData(clamp(Math.floor(pt.x), 0, state.project.width - 1), clamp(Math.floor(pt.y), 0, state.project.height - 1), 1, 1).data;
      const fg = hexToRgb(state.fgColor);
      state.mixerColor = d[3] > 20 ? rgbToHex((fg.r + d[0]) / 2, (fg.g + d[1]) / 2, (fg.b + d[2]) / 2) : state.fgColor;
    }

    strokeCanvas.width = state.project.width; strokeCanvas.height = state.project.height;
    strokeCtx.clearRect(0, 0, strokeCanvas.width, strokeCanvas.height);
    const pressure = e.pointerType === 'pen' ? (e.pressure > 0 ? e.pressure : 0.5) : 0.5;

    if (state.tool === 'eraser') {
      active.ctx.save(); active.ctx.globalCompositeOperation = 'destination-out';
      symTfs.forEach(tf => { const q = tf(pt); stampSegment(active.ctx, q, q, pressure); });
      active.ctx.restore();
    } else {
      symTfs.forEach(tf => { const q = tf(pt); stampSegment(strokeCtx, q, q, pressure, state.tool === 'mixerBrush' ? state.mixerColor : null); });
    }
    scheduleComposite();
  });

  canvasViewport.addEventListener('pointermove', (e) => {
    updateInputBadge(e); updateCursorAppearance(e);
    const pt = clientToCanvas(e.clientX, e.clientY);
    $('statusCoords').textContent = `X: ${Math.round(pt.x)}, Y: ${Math.round(pt.y)}`;

    if (isPanning && panStart) { state.view.panX = e.clientX - panStart.x; state.view.panY = e.clientY - panStart.y; applyViewportTransform(); return; }

    if (state.transform.active && state.transform.dragMode) {
      const t = state.transform, st = t.startState;
      if (t.dragMode === 'move') {
        const bw = t.w * Math.abs(t.scaleX), bh = t.h * Math.abs(t.scaleY);
        const rawCx = st.cx + (pt.x - t.startPt.x), rawCy = st.cy + (pt.y - t.startPt.y);
        const snap = computeSmartSnap(rawCx - bw / 2, rawCy - bh / 2, bw, bh);
        t.cx = snap.x + bw / 2; t.cy = snap.y + bh / 2;
        drawTransformOverlay(snap.guideX, snap.guideY); scheduleComposite(); return;
      }
      else if (t.dragMode === 'rotate') {
        let ang = Math.atan2(pt.y - t.cy, pt.x - t.cx) + Math.PI / 2;
        let deg = (ang * 180) / Math.PI;
        while (deg > 180) deg -= 360;
        while (deg < -180) deg += 360;
        if (e.shiftKey) {
          deg = Math.round(deg / 15) * 15;
          t.snappedAngleDeg = deg;
        } else {
          const targets = [-180, -135, -90, -45, 0, 45, 90, 135, 180];
          const nearest = targets.find(tg => Math.abs(deg - tg) <= 3.5);
          if (nearest !== undefined) { deg = nearest; t.snappedAngleDeg = nearest; }
          else { t.snappedAngleDeg = null; }
        }
        t.angle = (deg * Math.PI) / 180;
      }
      else if (t.dragMode === 'scale') {
        const ratio = Math.max(10, Math.hypot(pt.x - t.cx, pt.y - t.cy)) / Math.max(10, Math.hypot(t.startPt.x - t.cx, t.startPt.y - t.cy));
        t.scaleX = st.scaleX * ratio; t.scaleY = st.scaleY * ratio;
      }
      drawTransformOverlay(); scheduleComposite(); return;
    }

    if (state.tool === 'patch' && state.patch.phase === 'dragging' && state.patch.dragStart) {
      state.patch.curDelta = { x: pt.x - state.patch.dragStart.x, y: pt.y - state.patch.dragStart.y };
      drawPatchOverlay(); return;
    }

    if (!isDrawingStroke) return;

    if (state.tool === 'patch' && state.patch.phase === 'drawing') {
      state.patch.points.push(pt); drawPatchOverlay(); return;
    }

    if (state.tool === 'crop' && state.crop.startPt) {
      const s = state.crop.startPt;
      let w = Math.abs(pt.x - s.x), h = Math.abs(pt.y - s.y);
      const ratio = $('optCropRatio').value;
      if (ratio === '1:1') h = w;
      else if (ratio === '16:9') h = w * (9 / 16);
      else if (ratio === '4:3') h = w * (3 / 4);
      state.crop.rect = { x: clamp(Math.min(s.x, pt.x), 0, state.project.width), y: clamp(Math.min(s.y, pt.y), 0, state.project.height), w, h };
      drawCropOverlay(); return;
    }

    if (state.tool === 'rectSelect' && state.selection.rect) {
      const r = state.selection.rect; r.x = Math.min(r.startX, pt.x); r.y = Math.min(r.startY, pt.y); r.w = Math.abs(pt.x - r.startX); r.h = Math.abs(pt.y - r.startY);
      drawSelectionOverlay(); return;
    }
    if (state.tool === 'ellipseSelect' && state.selection.ellipse) {
      const el = state.selection.ellipse; el.cx = (el.startX + pt.x) / 2; el.cy = (el.startY + pt.y) / 2; el.rx = Math.abs(pt.x - el.startX) / 2; el.ry = Math.abs(pt.y - el.startY) / 2;
      drawSelectionOverlay(); return;
    }
    if (state.tool === 'lasso') { state.selection.pathPoints.push(pt); drawSelectionOverlay(); return; }
    if (state.tool === 'shape' && shapeStart) { overlayCtx.clearRect(0, 0, state.project.width, state.project.height); renderShape(overlayCtx, shapeStart, pt); return; }
    if (state.tool === 'gradient' && shapeStart) {
      overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
      overlayCtx.save(); overlayCtx.strokeStyle = '#7c5cff'; overlayCtx.lineWidth = 2 / state.view.zoom;
      overlayCtx.beginPath(); overlayCtx.moveTo(shapeStart.x, shapeStart.y); overlayCtx.lineTo(pt.x, pt.y); overlayCtx.stroke(); overlayCtx.restore(); return;
    }
    if (state.tool === 'move' && moveStart && moveLayerSnapshot) {
      const active = getActiveLayer();
      const rawX = moveStartLayerPos.x + Math.round(pt.x - moveStart.x);
      const rawY = moveStartLayerPos.y + Math.round(pt.y - moveStart.y);
      const snap = computeSmartSnap(rawX, rawY, active.canvas.width, active.canvas.height);
      active.x = snap.x;
      active.y = snap.y;
      drawSmartGuides(snap.guideX, snap.guideY, true);
      scheduleComposite(); return;
    }

    const active = getActiveLayer(); if (!active) return;
    if (state.tool === 'clone') { applyCloneDab(active.ctx, pt.x, pt.y); scheduleComposite(); return; }
    const symTfs = getSymmetryTransforms();
    if (state.tool === 'spotHeal') { symTfs.forEach(tf => { const q = tf(pt); applySpotHealDab(active.ctx, q.x, q.y); }); scheduleComposite(); return; }
    if (state.tool === 'smudge') { symTfs.forEach(tf => { const q0 = tf(lastPt), q1 = tf(pt); applySmudgeDab(active.ctx, q0.x, q0.y, q1.x, q1.y); }); lastPt = pt; scheduleComposite(); return; }
    if (state.tool === 'blur' || state.tool === 'sharpen') { symTfs.forEach(tf => { const q = tf(pt); applyBlurSharpenDab(active.ctx, q.x, q.y, state.tool === 'sharpen'); }); scheduleComposite(); return; }
    if (['dodge', 'burn', 'sponge'].includes(state.tool)) { symTfs.forEach(tf => { const q = tf(pt); applyToneDab(active.ctx, q.x, q.y); }); scheduleComposite(); return; }

    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const smoothFactor = state.brush.smoothing / 100;
    for (const ce of events) {
      const rawPt = clientToCanvas(ce.clientX, ce.clientY);
      const nextPt = { x: smoothPt.x * smoothFactor + rawPt.x * (1 - smoothFactor), y: smoothPt.y * smoothFactor + rawPt.y * (1 - smoothFactor) };
      const pressure = ce.pointerType === 'pen' ? (ce.pressure > 0 ? ce.pressure : 0.5) : 0.5;
      if (state.tool === 'eraser') {
        active.ctx.save(); active.ctx.globalCompositeOperation = 'destination-out';
        symTfs.forEach((tf, idx) => stampSegment(active.ctx, tf(smoothPt), tf(nextPt), pressure, null, idx < symTfs.length - 1));
        active.ctx.restore();
      } else {
        symTfs.forEach((tf, idx) => stampSegment(strokeCtx, tf(smoothPt), tf(nextPt), pressure, state.tool === 'mixerBrush' ? state.mixerColor : null, idx < symTfs.length - 1));
      }
      smoothPt = nextPt; lastPt = nextPt;
    }
    scheduleComposite();
  });

  function finishPointerAction(e) {
    if (isPanning) { isPanning = false; panStart = null; updateCursorAppearance(e); return; }
    if (state.transform.active && state.transform.dragMode) { state.transform.dragMode = null; drawTransformOverlay(); return; }
    if (state.tool === 'patch' && state.patch.phase === 'dragging') { applyPatchCommit(); return; }
    if (!isDrawingStroke) return;
    isDrawingStroke = false;

    const pt = e ? clientToCanvas(e.clientX, e.clientY) : lastPt;

    if (state.tool === 'patch' && state.patch.phase === 'drawing') {
      if (state.patch.points.length > 3) {
        const w = state.project.width, h = state.project.height;
        const mc = document.createElement('canvas'); mc.width = w; mc.height = h;
        const mctx = mc.getContext('2d'); mctx.fillStyle = '#fff';
        mctx.beginPath(); mctx.moveTo(state.patch.points[0].x, state.patch.points[0].y);
        let minX = w, minY = h, maxX = 0, maxY = 0;
        for (const p of state.patch.points) {
          mctx.lineTo(p.x, p.y);
          minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
        }
        mctx.closePath(); mctx.fill();
        state.patch.maskCanvas = mc;
        state.patch.bbox = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        state.patch.phase = 'ready';
        drawPatchOverlay();
        showToast('Перетащите выделенную область заплатки');
      } else {
        state.patch = { phase: 'idle', points: [], maskCanvas: null, bbox: null, dragStart: null, curDelta: { x: 0, y: 0 } };
        overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
      }
      return;
    }

    if (state.tool === 'crop') { drawCropOverlay(); return; }
    if (state.tool === 'rectSelect' && state.selection.rect) {
      const r = state.selection.rect;
      if (r.w > 2 && r.h > 2) {
        ensureSelectionMask(); state.selection.maskCtx.clearRect(0, 0, state.project.width, state.project.height);
        state.selection.maskCtx.fillStyle = '#fff'; state.selection.maskCtx.fillRect(r.x, r.y, r.w, r.h);
        state.selection.active = true; $('selectionBar').classList.add('visible'); drawSelectionOverlay();
      } else clearSelection();
      return;
    }
    if (state.tool === 'ellipseSelect' && state.selection.ellipse) {
      const el = state.selection.ellipse;
      if (el.rx > 2 && el.ry > 2) {
        ensureSelectionMask(); const mc = state.selection.maskCtx; mc.clearRect(0, 0, state.project.width, state.project.height); mc.fillStyle = '#fff';
        mc.beginPath(); mc.ellipse(el.cx, el.cy, el.rx, el.ry, 0, 0, Math.PI * 2); mc.fill();
        state.selection.active = true; $('selectionBar').classList.add('visible'); drawSelectionOverlay();
      } else clearSelection();
      return;
    }
    if (state.tool === 'lasso') {
      if (state.selection.pathPoints.length > 3) {
        ensureSelectionMask(); const mctx = state.selection.maskCtx; mctx.clearRect(0, 0, state.project.width, state.project.height); mctx.fillStyle = '#fff';
        mctx.beginPath(); mctx.moveTo(state.selection.pathPoints[0].x, state.selection.pathPoints[0].y);
        for (let i = 1; i < state.selection.pathPoints.length; i++) mctx.lineTo(state.selection.pathPoints[i].x, state.selection.pathPoints[i].y);
        mctx.closePath(); mctx.fill(); state.selection.active = true; $('selectionBar').classList.add('visible'); drawSelectionOverlay();
      } else clearSelection();
      return;
    }
    if (state.tool === 'shape' && shapeStart) {
      overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
      const active = getActiveLayer(); if (active) renderShape(active.ctx, shapeStart, pt);
      shapeStart = null; pushHistory('Фигура'); renderLayersUI(); scheduleComposite(); markDirty(); return;
    }
    if (state.tool === 'gradient' && shapeStart) {
      overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
      const active = getActiveLayer();
      if (active) {
        const tmp = document.createElement('canvas'); tmp.width = state.project.width; tmp.height = state.project.height;
        const tctx = tmp.getContext('2d'); renderGradient(tctx, shapeStart, pt);
        if (state.selection.active) { tctx.globalCompositeOperation = 'destination-in'; tctx.drawImage(state.selection.maskCanvas, 0, 0); }
        active.ctx.drawImage(tmp, 0, 0);
      }
      shapeStart = null; pushHistory('Градиент'); renderLayersUI(); scheduleComposite(); markDirty(); return;
    }
    if (state.tool === 'move') {
      moveStart = null; moveLayerSnapshot = null; drawSymmetryOverlay(); pushHistory('Перемещение'); renderLayersUI(); markDirty(); return;
    }

    const active = getActiveLayer();
    if (active && ['brush', 'pencil', 'mixerBrush'].includes(state.tool)) {
      if (state.selection.active) {
        strokeCtx.save(); strokeCtx.globalCompositeOperation = 'destination-in'; strokeCtx.drawImage(state.selection.maskCanvas, 0, 0); strokeCtx.restore();
      }
      active.ctx.save(); active.ctx.globalAlpha = state.brush.opacity / 100; active.ctx.drawImage(strokeCanvas, -(active.x || 0), -(active.y || 0)); active.ctx.restore();
      strokeCtx.clearRect(0, 0, strokeCanvas.width, strokeCanvas.height);
    }
    pushHistory('Штрих'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  canvasViewport.addEventListener('pointerup', finishPointerAction);
  canvasViewport.addEventListener('pointercancel', finishPointerAction);
  canvasViewport.addEventListener('pointerleave', () => { brushCursor.style.display = 'none'; });
  canvasViewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(e.deltaY < 0 ? 1.12 : 0.89, e.clientX, e.clientY);
    else { state.view.panX -= e.deltaX; state.view.panY -= e.deltaY; applyViewportTransform(); }
  }, { passive: false });

  /* =========================================================
     13. COLOR PICKER & 200 BRUSHES UI
  ========================================================= */
  function drawSVBox() {
    const canvas = $('svCanvas'), ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    const hueRgb = hsvToRgb(state.hsv.h, 1, 1);
    ctx.fillStyle = `rgb(${hueRgb.r},${hueRgb.g},${hueRgb.b})`; ctx.fillRect(0, 0, w, h);
    const wg = ctx.createLinearGradient(0, 0, w, 0); wg.addColorStop(0, 'rgba(255,255,255,1)'); wg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = wg; ctx.fillRect(0, 0, w, h);
    const bg = ctx.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, 'rgba(0,0,0,0)'); bg.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    $('svThumb').style.left = (state.hsv.s * 100) + '%'; $('svThumb').style.top = ((1 - state.hsv.v) * 100) + '%';
    $('hueThumb').style.left = ((state.hsv.h / 360) * 100) + '%';
  }

  function renderRecentColors() {
    const grid = $('recentSwatches');
    if (!grid) return;
    grid.innerHTML = '';
    const list = state.recentColors || [];
    if (!list.length) {
      grid.innerHTML = '<span style="font-size:10px;color:var(--text-dim);">Пока пусто</span>';
      return;
    }
    for (const c of list) {
      const btn = document.createElement('button');
      btn.className = 'q-swatch';
      btn.style.background = c;
      btn.title = c;
      btn.addEventListener('click', () => setForegroundColor(c, true, true));
      grid.appendChild(btn);
    }
  }

  function pushRecentColor(hex) {
    if (!hex || !/^#[0-9A-Fa-f]{6}$/.test(hex)) return;
    const upper = hex.toUpperCase();
    state.recentColors = [upper, ...(state.recentColors || []).filter(c => c !== upper)].slice(0, 10);
    Storage.setSetting('recentColors', state.recentColors);
    renderRecentColors();
  }

  function setForegroundColor(hex, updateHsv = true, recordRecent = false) {
    state.fgColor = hex.toUpperCase();
    if (updateHsv) { const { r, g, b } = hexToRgb(state.fgColor); state.hsv = rgbToHsv(r, g, b); }
    $('miniFg').style.background = state.fgColor; $('colorPreviewChip').style.background = state.fgColor; $('hexInput').value = state.fgColor;
    drawSVBox();
    if (recordRecent) pushRecentColor(state.fgColor);
  }

  function initColorPicker() {
    const svBox = $('svBox'), hueSlider = $('hueSlider');
    const pickSV = (e) => {
      const r = svBox.getBoundingClientRect();
      state.hsv.s = clamp((e.clientX - r.left) / r.width, 0, 1); state.hsv.v = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
      const rgb = hsvToRgb(state.hsv.h, state.hsv.s, state.hsv.v); setForegroundColor(rgbToHex(rgb.r, rgb.g, rgb.b), false);
    };
    const pickHue = (e) => {
      const r = hueSlider.getBoundingClientRect();
      state.hsv.h = clamp((e.clientX - r.left) / r.width, 0, 1) * 360;
      const rgb = hsvToRgb(state.hsv.h, state.hsv.s, state.hsv.v); setForegroundColor(rgbToHex(rgb.r, rgb.g, rgb.b), false);
    };
    let dSV = false, dHue = false;
    svBox.addEventListener('pointerdown', (e) => { dSV = true; svBox.setPointerCapture(e.pointerId); pickSV(e); });
    svBox.addEventListener('pointermove', (e) => { if (dSV) pickSV(e); });
    svBox.addEventListener('pointerup', () => { if (dSV) pushRecentColor(state.fgColor); dSV = false; });
    hueSlider.addEventListener('pointerdown', (e) => { dHue = true; hueSlider.setPointerCapture(e.pointerId); pickHue(e); });
    hueSlider.addEventListener('pointermove', (e) => { if (dHue) pickHue(e); });
    hueSlider.addEventListener('pointerup', () => { if (dHue) pushRecentColor(state.fgColor); dHue = false; });
    $('hexInput').addEventListener('change', (e) => { if (/^#[0-9A-Fa-f]{6}$/.test(e.target.value.trim())) setForegroundColor(e.target.value.trim(), true, true); });
    const swGrid = $('quickSwatches');
    for (const c of QUICK_SWATCHES) {
      const btn = document.createElement('button'); btn.className = 'q-swatch'; btn.style.background = c;
      btn.addEventListener('click', () => setForegroundColor(c, true, true)); swGrid.appendChild(btn);
    }
    setForegroundColor(state.fgColor);
    renderRecentColors();
  }

  function selectBrushPreset(presetId) {
    const p = state.customBrushes.find((b) => b.id === presetId); if (!p) return;
    state.brush.presetId = p.id;
    state.brush.shape = p.shape;
    state.brush.spacing = p.spacing;
    state.brush.scatter = p.scatter;
    state.brush.angle = p.angle;
    state.brush.hardness = p.hardness;
    state.brush.roundness = p.roundness ?? 1;
    state.brush.sizeJitter = p.sizeJitter ?? 0;
    state.brush.angleJitter = p.angleJitter ?? 0;
    state.brush.followDirection = !!p.followDirection;
    if (p.size) state.brush.size = p.size;

    $('optSize').value = state.brush.size; if ($('optSizeNum')) $('optSizeNum').value = state.brush.size; $('optSizeVal').textContent = state.brush.size + 'px';
    $('optHardness').value = state.brush.hardness; if ($('optHardnessNum')) $('optHardnessNum').value = state.brush.hardness; $('optHardnessVal').textContent = state.brush.hardness + '%';
    $('rngSpacing').value = state.brush.spacing; if ($('numSpacing')) $('numSpacing').value = state.brush.spacing; $('valSpacing').textContent = state.brush.spacing + '%';
    $('rngScatter').value = state.brush.scatter; if ($('numScatter')) $('numScatter').value = state.brush.scatter; $('valScatter').textContent = state.brush.scatter + '%';
    const rndPct = Math.round(state.brush.roundness * 100);
    $('rngRoundness').value = rndPct; if ($('numRoundness')) $('numRoundness').value = rndPct; $('valRoundness').textContent = rndPct + '%';
    $('rngSizeJitter').value = state.brush.sizeJitter; if ($('numSizeJitter')) $('numSizeJitter').value = state.brush.sizeJitter; $('valSizeJitter').textContent = state.brush.sizeJitter + '%';
    $('rngAngleJitter').value = state.brush.angleJitter; if ($('numAngleJitter')) $('numAngleJitter').value = state.brush.angleJitter; $('valAngleJitter').textContent = state.brush.angleJitter + '°';
    $('chkFollowDir').checked = state.brush.followDirection;

    renderBrushPresets();
    updateCursorAppearance();
  }

  function getBrushCategoryIcon(cat, name) {
    const s = (cat + ' ' + name).toLowerCase();
    if (s.includes('карандаш') || s.includes('графит')) {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>';
    }
    if (s.includes('уголь') || s.includes('пастель') || s.includes('мел')) {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="4" width="12" height="16" rx="2" transform="rotate(-25 12 12)"/><path d="M9 19l6-3" stroke-dasharray="2 2"/></svg>';
    }
    if (s.includes('тушь') || s.includes('каллиграф') || s.includes('ручк') || s.includes('лайнер')) {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><circle cx="11" cy="11" r="1.5" fill="currentColor"/></svg>';
    }
    if (s.includes('маркер') || s.includes('скетч') || s.includes('фломастер')) {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 21h10"/><path d="M10 17l-2-2 9-9 4 4-9 9-2-2Z"/><path d="M6 17l2 2"/></svg>';
    }
    if (s.includes('акварел') || s.includes('размыт')) {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>';
    }
    if (s.includes('аэрограф') || s.includes('дымк') || s.includes('спрей')) {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="7" cy="8" r="1" fill="currentColor"/><circle cx="17" cy="9" r="1" fill="currentColor"/><circle cx="16" cy="16" r="1" fill="currentColor"/><circle cx="8" cy="16" r="1" fill="currentColor"/><circle cx="12" cy="6" r="1" fill="currentColor"/></svg>';
    }
    if (s.includes('масло') || s.includes('акрил')) {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9.06 11.9l8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08"/><path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z"/></svg>';
    }
    if (s.includes('текстур') || s.includes('шум') || s.includes('гранж')) {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2"/><path d="M8 9h2M14 9h2M9 15h6"/></svg>';
    }
    if (s.includes('эффект') || s.includes('брызг') || s.includes('природ')) {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8L12 14.6l-5 3.6 1.9-5.8L4 8.8h6.1Z"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="6"/></svg>';
  }

  function populateBrushCategories() {
    const sel = $('brushCategorySelect');
    const cats = [...new Set(state.customBrushes.map(b => b.cat || 'Мои кисти'))];
    sel.innerHTML = `<option value="ALL">Все категории (${state.customBrushes.length})</option>` +
      cats.map(c => `<option value="${c}" ${c === state.brushFilterCat ? 'selected' : ''}>${c}</option>`).join('');
    $('tabBtnBrushes').textContent = `Кисти (${state.customBrushes.length})`;
  }

  function renderBrushPresets() {
    const container = $('brushPresetsContainer');
    container.innerHTML = '';
    const q = state.brushSearch.trim().toLowerCase();
    const filtered = state.customBrushes.filter((b) => {
      const catMatch = state.brushFilterCat === 'ALL' || (b.cat || 'Мои кисти') === state.brushFilterCat;
      const textMatch = !q || b.name.toLowerCase().includes(q) || (b.cat || '').toLowerCase().includes(q);
      return q ? textMatch : catMatch;
    });

    const list = document.createElement('div');
    list.className = 'brush-presets-list';
    for (const b of filtered.slice(0, 60)) {
      const item = document.createElement('button');
      item.className = 'brush-preset-item' + (state.brush.presetId === b.id ? ' active' : '');

      const sc = document.createElement('canvas'); sc.className = 'brush-stroke-canvas'; sc.width = 72; sc.height = 20;
      const sctx = sc.getContext('2d');
      const step = Math.max(2, b.spacing * 0.14);
      for (let x = 8; x <= 64; x += step) {
        const y = 10 + Math.sin(x * 0.12) * 4;
        drawDab(sctx, x, y, 4.2, '#e6e6ec', b.hardness, b.shape, b.angle, b.scatter * 0.18, 0.9, {
          roundness: b.roundness ?? 1, sizeJitter: (b.sizeJitter || 0) * 0.4, angleJitter: b.angleJitter || 0
        });
      }

      const iconWrap = document.createElement('span');
      iconWrap.className = 'brush-cat-icon';
      iconWrap.title = b.cat || 'Кисть';
      iconWrap.innerHTML = getBrushCategoryIcon(b.cat || '', b.name || '');
      const name = document.createElement('span'); name.className = 'brush-preset-name'; name.textContent = b.name;
      item.append(iconWrap, sc, name);
      item.addEventListener('click', () => {
        selectBrushPreset(b.id);
        if (!['brush', 'eraser', 'mixerBrush'].includes(state.tool)) setTool('brush');
      });
      list.appendChild(item);
    }
    if (filtered.length > 60) {
      const hint = document.createElement('div');
      hint.style.cssText = 'font-size:10.5px;color:var(--text-muted);text-align:center;padding:6px 0;';
      hint.textContent = `Показано 60 из ${filtered.length}. Выберите категорию или уточните поиск.`;
      container.append(list, hint);
    } else {
      container.appendChild(list);
    }
  }

  /* =========================================================
     14. IMPORT / EXPORT / AUTOSAVE
  ========================================================= */
  function setCanvasDimensions(w, h) {
    state.project.width = w; state.project.height = h;
    displayCanvas.width = w; displayCanvas.height = h; overlayCanvas.width = w; overlayCanvas.height = h;
    $('statusDims').textContent = `${w} × ${h} px (${state.project.dpi} DPI)`;
  }

  function createFreshProject(name, w, h, dpi, bg) {
    state.project = { id: uid(), name, width: w, height: h, dpi };
    $('projectTitleInput').value = name;
    setCanvasDimensions(w, h);
    const bgLayer = createLayerObject('Фон', w, h, bg);
    const firstLayer = createLayerObject('Слой 1', w, h, 'transparent');
    state.layers = [bgLayer, firstLayer];
    state.activeLayerId = firstLayer.id;
    state.selectedLayerIds = [firstLayer.id];
    state.layerSelectionAnchorId = firstLayer.id;
    lastKnownGoodBlobs.clear(); clearSelection(); state.history = []; state.historyIndex = -1;
    pushHistory('Создан'); renderLayersUI(); zoomToFit(); scheduleComposite(); saveCurrentProjectToDB(true);
  }

  function resizeCurrentCanvas(newW, newH, newDpi, mode) {
    const oldW = state.project.width, oldH = state.project.height;
    state.project.dpi = newDpi;
    for (const layer of state.layers) {
      if (layer.type === 'folder') continue;
      const nc = document.createElement('canvas'); nc.width = newW; nc.height = newH;
      const nctx = nc.getContext('2d');
      if (mode === 'scale') nctx.drawImage(layer.canvas, 0, 0, newW, newH);
      else nctx.drawImage(layer.canvas, Math.round((newW - oldW) / 2), Math.round((newH - oldH) / 2));
      layer.canvas = nc; layer.ctx = nctx;
    }
    setCanvasDimensions(newW, newH); clearSelection();
    pushHistory('Размер холста'); renderLayersUI(); zoomToFit(); scheduleComposite(); markDirty();
  }

  function rotateAllLayers(deg) {
    if (state.transform.active) applyFreeTransform();
    const oldW = state.project.width, oldH = state.project.height;
    const rad = (deg * Math.PI) / 180;
    const swap = Math.abs(deg) === 90 || Math.abs(deg) === 270;
    const newW = swap ? oldH : oldW;
    const newH = swap ? oldW : oldH;
    const ocx = oldW / 2, ocy = oldH / 2, ncx = newW / 2, ncy = newH / 2;
    const cos = Math.cos(rad), sin = Math.sin(rad);

    for (const layer of state.layers) {
      if (layer.type === 'folder') continue;
      const lw = layer.canvas.width, lh = layer.canvas.height;
      const rw = swap ? lh : lw, rh = swap ? lw : lh;
      const tmp = document.createElement('canvas'); tmp.width = rw; tmp.height = rh;
      const tctx = tmp.getContext('2d');
      tctx.save();
      tctx.translate(rw / 2, rh / 2);
      tctx.rotate(rad);
      tctx.drawImage(layer.canvas, -lw / 2, -lh / 2);
      tctx.restore();

      const lcx = (layer.x || 0) + lw / 2 - ocx;
      const lcy = (layer.y || 0) + lh / 2 - ocy;
      const nlcx = ncx + lcx * cos - lcy * sin;
      const nlcy = ncy + lcx * sin + lcy * cos;

      layer.canvas = tmp;
      layer.ctx = tctx;
      layer.x = Math.round(nlcx - rw / 2);
      layer.y = Math.round(nlcy - rh / 2);
    }
    setCanvasDimensions(newW, newH);
    clearSelection();
    pushHistory(`Поворот ${deg}°`);
    renderLayersUI();
    zoomToFit();
    scheduleComposite();
    markDirty();
  }

  function flipAllLayers(horizontal) {
    if (state.transform.active) applyFreeTransform();
    const w = state.project.width, h = state.project.height;
    for (const layer of state.layers) {
      if (layer.type === 'folder') continue;
      const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
      const tctx = tmp.getContext('2d');
      tctx.save(); tctx.translate(horizontal ? w : 0, horizontal ? 0 : h);
      tctx.scale(horizontal ? -1 : 1, horizontal ? 1 : -1); tctx.drawImage(layer.canvas, 0, 0); tctx.restore();
      layer.ctx.clearRect(0, 0, w, h); layer.ctx.drawImage(tmp, 0, 0);
    }
    pushHistory('Отразить'); renderLayersUI(); scheduleComposite(); markDirty();
  }

  function markDirty() {
    saveEditorPrefs();
    state.isDirty = true; $('saveBadge').classList.add('saving'); $('saveStatusText').textContent = 'Изменено';
    clearTimeout(state.autosaveTimer);
    state.autosaveTimer = setTimeout(() => saveCurrentProjectToDB(true), 800);
  }

  function serializeProjectObj() {
    compositeAll();
    const thumbC = document.createElement('canvas'); thumbC.width = 240;
    thumbC.height = Math.max(1, Math.round(240 * (state.project.height / state.project.width)));
    thumbC.getContext('2d').drawImage(displayCanvas, 0, 0, thumbC.width, thumbC.height);
    return {
      format: 'chromastudio-v1', id: state.project.id, name: state.project.name,
      width: state.project.width, height: state.project.height, dpi: state.project.dpi,
      activeLayerId: state.activeLayerId, updatedAt: Date.now(), thumbnail: thumbC.toDataURL('image/png'),
      layers: state.layers.map((l) => ({ id: l.id, name: l.name, type: l.type || 'layer', parentId: l.parentId || null, collapsed: !!l.collapsed, visible: l.visible, opacity: l.opacity, blendMode: l.blendMode, x: l.x || 0, y: l.y || 0, width: l.canvas.width, height: l.canvas.height, dataUrl: l.type === 'folder' ? '' : l.canvas.toDataURL('image/png') }))
    };
  }

  async function saveCurrentProjectToDB(silent = false, forceBackup = false) {
    await checkAndRecoverGpuWipe();
    $('saveBadge').classList.add('saving'); $('saveStatusText').textContent = 'Сохранение...';
    const data = serializeProjectObj();
    await Storage.saveProject(data); await Storage.setSetting('lastProjectId', data.id);
    await DiskCache.saveProjectFiles(data.id, data.name, data, !silent || forceBackup);
    state.isDirty = false; $('saveBadge').classList.remove('saving'); $('saveStatusText').textContent = 'Сохранено';
    if (!silent) showToast('Проект сохранён (авто + бэкап)');
  }

  async function loadProjectFromObj(data) {
    state.project = { id: data.id || uid(), name: data.name || 'Проект', width: data.width || 1280, height: data.height || 720, dpi: data.dpi || 300 };
    $('projectTitleInput').value = state.project.name; setCanvasDimensions(state.project.width, state.project.height);
    const loadedLayers = [];
    for (const l of (data.layers || [])) {
      const layerObj = createLayerObject(l.name, l.width || state.project.width, l.height || state.project.height, null, l.type || 'layer');
      layerObj.id = l.id || uid(); layerObj.parentId = l.parentId || null; layerObj.collapsed = !!l.collapsed; layerObj.visible = l.visible !== false; layerObj.x = l.x || 0; layerObj.y = l.y || 0;
      layerObj.opacity = typeof l.opacity === 'number' ? l.opacity : 1; layerObj.blendMode = l.blendMode || 'source-over';
      if (l.dataUrl) { const img = await loadImageFromUrl(l.dataUrl); layerObj.ctx.drawImage(img, 0, 0); }
      loadedLayers.push(layerObj);
    }
    state.layers = loadedLayers.length ? loadedLayers : [createLayerObject('Слой 1', state.project.width, state.project.height)];
    state.activeLayerId = (data.activeLayerId && state.layers.some(l => l.id === data.activeLayerId)) ? data.activeLayerId : state.layers[state.layers.length - 1].id;
    lastKnownGoodBlobs.clear(); clearSelection(); state.history = []; state.historyIndex = -1;
    pushHistory('Открыт'); renderLayersUI(); zoomToFit(); scheduleComposite();
    await Storage.setSetting('lastProjectId', state.project.id);
  }

  async function exportChromaFile() {
    downloadBlob(new Blob([JSON.stringify(serializeProjectObj())], { type: 'application/json' }), `${state.project.name}.velora`);
    showToast('Проект (.velora) скачан');
  }

  async function exportOpenRaster() {
    compositeAll();
    const enc = new TextEncoder(), entries = [{ name: 'mimetype', data: enc.encode('image/openraster') }];
    const blendToOra = {
      'source-over': 'svg:src-over', 'multiply': 'svg:multiply', 'screen': 'svg:screen', 'overlay': 'svg:overlay',
      'darken': 'svg:darken', 'lighten': 'svg:lighten', 'color-dodge': 'svg:color-dodge', 'color-burn': 'svg:color-burn',
      'hard-light': 'svg:hard-light', 'soft-light': 'svg:soft-light', 'difference': 'svg:difference'
    };
    let stackXml = '';
    for (let i = state.layers.length - 1; i >= 0; i--) {
      const l = state.layers[i]; if (l.type === 'folder') continue; const fname = `data/layer_${i}.png`;
      entries.push({ name: fname, data: new Uint8Array(await (await canvasToBlob(l.canvas, 'image/png')).arrayBuffer()) });
      const safeName = l.name.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      stackXml += `    <layer name="${safeName}" src="${fname}" x="0" y="0" opacity="${l.opacity.toFixed(3)}" visibility="${l.visible ? 'visible' : 'hidden'}" composite-op="${blendToOra[l.blendMode] || 'svg:src-over'}" />\n`;
    }
    entries.push({ name: 'stack.xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<image w="${state.project.width}" h="${state.project.height}" xres="${state.project.dpi}" yres="${state.project.dpi}">\n  <stack>\n${stackXml}  </stack>\n</image>\n`) });
    entries.push({ name: 'mergedimage.png', data: new Uint8Array(await (await canvasToBlob(displayCanvas, 'image/png')).arrayBuffer()) });
    downloadBlob(createZip(entries), `${state.project.name}.ora`);
    showToast('Экспорт OpenRaster (.ora) завершён');
  }

  async function importOpenRaster(file) {
    const files = await readZip(await file.arrayBuffer());
    if (!files['stack.xml']) throw new Error('В .ora отсутствует stack.xml');
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(files['stack.xml']), 'application/xml');
    const imgEl = doc.querySelector('image');
    const w = parseInt(imgEl?.getAttribute('w') || '1280', 10), h = parseInt(imgEl?.getAttribute('h') || '720', 10);
    const dpi = parseInt(imgEl?.getAttribute('xres') || '300', 10);
    const oraToBlend = {
      'svg:src-over': 'source-over', 'svg:multiply': 'multiply', 'svg:screen': 'screen', 'svg:overlay': 'overlay',
      'svg:darken': 'darken', 'svg:lighten': 'lighten', 'svg:color-dodge': 'color-dodge', 'svg:color-burn': 'color-burn',
      'svg:hard-light': 'hard-light', 'svg:soft-light': 'soft-light', 'svg:difference': 'difference'
    };
    const layers = [];
    for (const el of Array.from(doc.querySelectorAll('layer')).reverse()) {
      const src = el.getAttribute('src');
      const lObj = createLayerObject(el.getAttribute('name') || 'Слой', w, h);
      lObj.visible = el.getAttribute('visibility') !== 'hidden';
      lObj.opacity = clamp(parseFloat(el.getAttribute('opacity') ?? '1'), 0, 1);
      lObj.blendMode = oraToBlend[el.getAttribute('composite-op')] || 'source-over';
      if (src && files[src]) {
        const img = await loadImageFromBlob(new Blob([files[src]], { type: 'image/png' }));
        lObj.ctx.drawImage(img, parseInt(el.getAttribute('x') || '0', 10), parseInt(el.getAttribute('y') || '0', 10));
      }
      layers.push(lObj);
    }
    state.project = { id: uid(), name: file.name.replace(/\.ora$/i, ''), width: w, height: h, dpi };
    $('projectTitleInput').value = state.project.name; setCanvasDimensions(w, h);
    state.layers = layers.length ? layers : [createLayerObject('Слой 1', w, h)];
    state.activeLayerId = state.layers[state.layers.length - 1].id;
    lastKnownGoodBlobs.clear(); clearSelection(); state.history = []; state.historyIndex = -1;
    pushHistory('Импорт .ora'); renderLayersUI(); zoomToFit(); scheduleComposite();
    await saveCurrentProjectToDB(true); showToast('Файл .ora импортирован');
  }

  async function importImageAsNewProject(file) {
    if (file.name.toLowerCase().endsWith('.psd')) {
      const psd = decodePsdComposite(await file.arrayBuffer());
      await saveCurrentProjectToDB(true);
      createFreshProject(file.name.replace(/\.psd$/i, ''), psd.width, psd.height, 300, 'transparent');
      getActiveLayer().ctx.drawImage(psd.canvas, 0, 0);
    } else {
      const img = await loadImageFromBlob(file);
      await saveCurrentProjectToDB(true);
      createFreshProject(file.name.replace(/\.[^.]+$/, ''), img.width, img.height, 300, 'transparent');
      getActiveLayer().ctx.drawImage(img, 0, 0);
    }
    pushHistory('Открыто изображение'); renderLayersUI(); scheduleComposite(); await saveCurrentProjectToDB(true);
    showToast(`Открыт файл: ${file.name}`);
  }

  async function importImageAsNewLayer(file) {
    const pw = state.project.width, ph = state.project.height;
    let srcCanvasOrImg = null;
    let sw = 0, sh = 0;
    if (file.name.toLowerCase().endsWith('.psd')) {
      const psd = decodePsdComposite(await file.arrayBuffer());
      srcCanvasOrImg = psd.canvas; sw = psd.canvas.width; sh = psd.canvas.height;
    } else {
      const img = await loadImageFromBlob(file);
      srcCanvasOrImg = img; sw = img.naturalWidth || img.width; sh = img.naturalHeight || img.height;
    }
    const layer = createLayerObject(file.name.replace(/\.[^.]+$/, ''), Math.max(1, sw), Math.max(1, sh));
    layer.x = Math.round((pw - sw) / 2);
    layer.y = Math.round((ph - sh) / 2);
    layer.ctx.drawImage(srcCanvasOrImg, 0, 0);
    const idx = Math.min(state.layers.length, Math.max(0, state.activeLayerIndex + 1));
    state.layers.splice(idx, 0, layer);
    state.activeLayerIndex = idx;
    state.activeLayerId = layer.id;
    const fitScale = Math.min(1, pw / Math.max(1, sw), ph / Math.max(1, sh));
    pushHistory('Импорт слоя'); renderLayersUI(); scheduleComposite(); markDirty();
    startFreeTransform(fitScale);
    showToast(`Слой добавлен — масштабируйте и нажмите Enter`);
  }

  async function openExternalFile(file, forceAsLayer = false) {
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.velora') || lower.endsWith('.chroma')) {
        const data = JSON.parse(await file.text());
        await saveCurrentProjectToDB(true); await loadProjectFromObj(data); await saveCurrentProjectToDB(true);
        showToast('Проект открыт');
      } else if (lower.endsWith('.ora')) {
        await saveCurrentProjectToDB(true); await importOpenRaster(file);
      } else if (forceAsLayer) {
        await importImageAsNewLayer(file);
      } else {
        state.pendingImportFile = file; $('importChoiceName').textContent = file.name; openModal('modalImportChoice');
      }
    } catch (err) { showToast('Ошибка импорта: ' + err.message, true); }
  }

  /* =========================================================
     15. OPTIONS BAR, FLYOUTS & TOOL SWITCHING
  ========================================================= */
  const TOOL_TITLES = {
    move: 'Перемещение', rectSelect: 'Прямоугольная область', ellipseSelect: 'Овальная область',
    lasso: 'Свободное лассо', polyLasso: 'Прямолинейное лассо', magicWand: 'Волшебная палочка',
    quickSelect: 'Быстрое выделение', crop: 'Кадрирование', eyedropper: 'Пипетка',
    patch: 'Заплатка', spotHeal: 'Точечная восстанавливающая', clone: 'Штамп',
    brush: 'Кисть', pencil: 'Карандаш', mixerBrush: 'Микс-кисть',
    eraser: 'Ластик', magicEraser: 'Волшебный ластик', fill: 'Заливка', gradient: 'Градиент',
    smudge: 'Палец', blur: 'Размытие', sharpen: 'Резкость',
    dodge: 'Осветлитель', burn: 'Затемнитель', sponge: 'Губка',
    text: 'Текст', shape: 'Фигуры', hand: 'Рука', zoom: 'Лупа'
  };

  function updateOptionsBar() {
    $('optToolTitle').textContent = state.transform.active ? 'Трансформация' : (TOOL_TITLES[state.tool] || state.tool);
    const show = (key, cond) => { const el = document.querySelector(`[data-opt="${key}"]`); if (el) el.style.display = cond ? 'flex' : 'none'; };
    const brushSized = ['brush', 'pencil', 'mixerBrush', 'eraser', 'clone', 'spotHeal', 'smudge', 'blur', 'sharpen', 'dodge', 'burn', 'sponge', 'quickSelect'].includes(state.tool);
    show('size', brushSized);
    show('opacity', ['brush', 'pencil', 'mixerBrush', 'eraser', 'clone', 'dodge', 'burn', 'fill', 'gradient', 'shape', 'text'].includes(state.tool));
    show('hardness', ['brush', 'eraser', 'mixerBrush'].includes(state.tool));
    show('smoothing', ['brush', 'pencil', 'mixerBrush'].includes(state.tool));
    show('strength', ['smudge', 'blur', 'sharpen', 'sponge'].includes(state.tool));
    show('tolerance', ['fill', 'magicWand', 'magicEraser', 'quickSelect'].includes(state.tool));
    show('eyedropper', state.tool === 'eyedropper');
    show('patch', state.tool === 'patch');
    show('sponge', state.tool === 'sponge');
    show('gradient', state.tool === 'gradient');
    show('shape', state.tool === 'shape');
    show('text', state.tool === 'text');
    show('clone', state.tool === 'clone');
    show('transform', state.transform.active);
    show('crop', state.tool === 'crop' && state.crop.active);
  }

  function setTool(toolName) {
    if (toolName === 'symmetry') {
      const btn = $('btnSymmetryTool');
      if (btn) openToolFlyout(btn);
      return;
    }
    if (state.crop.active && toolName !== 'crop') {
      state.crop.active = false; state.crop.rect = null; overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
    }
    if (state.polyLassoActive && toolName !== 'polyLasso') {
      state.polyLassoActive = false; state.selection.pathPoints = []; overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
    }
    state.tool = toolName;

    // Update toolbar button icon & active state if tool belongs to a group
    document.querySelectorAll('.tool-btn').forEach((btn) => {
      const grp = TOOL_GROUPS[btn.dataset.group];
      const match = grp ? grp.find(t => t.id === toolName) : null;
      if (match) {
        btn.dataset.tool = match.id;
        const svg = btn.querySelector('svg');
        if (svg) svg.innerHTML = match.svg;
        btn.title = `${match.name}${match.kbd ? ' (' + match.kbd + ')' : ''}`;
      }
      btn.classList.toggle('active', btn.dataset.group === 'symmetry' ? state.symmetry.mode !== 'off' : btn.dataset.tool === toolName);
    });

    $('statusTool').textContent = 'Инструмент: ' + (TOOL_TITLES[toolName] || toolName);
    updateOptionsBar();
    updateCursorAppearance();
  }

  function openToolFlyout(btn) {
    const groupKey = btn.dataset.group;
    const items = TOOL_GROUPS[groupKey];
    if (!items || items.length <= 1) return;
    const flyout = $('toolFlyout');
    if (flyout.classList.contains('open') && flyout.dataset.group === groupKey) {
      flyout.classList.remove('open');
      return;
    }
    flyout.dataset.group = groupKey;
    flyout.innerHTML = '';
    for (const item of items) {
      const el = document.createElement('button');
      const isSymActive = item.id.startsWith('sym_') && item.id === 'sym_' + state.symmetry.mode;
      el.className = 'flyout-item' + ((state.tool === item.id || isSymActive) ? ' active' : '');
      el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">${item.svg}</svg><span>${item.name}</span><span class="flyout-kbd">${item.kbd}</span>`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        flyout.classList.remove('open');
        if (item.isAction && ACTION_HANDLERS[item.id]) ACTION_HANDLERS[item.id]();
        else setTool(item.id);
      });
      flyout.appendChild(el);
    }
    const rect = btn.getBoundingClientRect();
    flyout.style.left = (rect.right + 4) + 'px';
    flyout.style.top = clamp(rect.top, 40, Math.max(40, window.innerHeight - 260)) + 'px';
    flyout.classList.add('open');
  }

  /* =========================================================
     16. MODALS, SHORTCUTS & INIT
  ========================================================= */
  function openModal(id) { $(id).classList.add('open'); }
  function closeModal(id) { $(id).classList.remove('open'); }

  async function renderProjectsModal() {
    const grid = $('projectsGrid'); grid.innerHTML = '';
    const list = await Storage.listProjects();
    for (const p of list) {
      const card = document.createElement('div'); card.className = 'project-card' + (p.id === state.project.id ? ' current' : '');
      const img = document.createElement('img'); img.className = 'project-card-thumb'; img.src = p.thumbnail || ''; img.alt = p.name;
      const body = document.createElement('div'); body.className = 'project-card-body';
      const title = document.createElement('strong'); title.textContent = p.name; title.style.fontSize = '12px';
      const meta = document.createElement('span'); meta.style.fontSize = '10.5px'; meta.style.color = 'var(--text-muted)';
      meta.textContent = `${p.width}×${p.height} • ${p.layers?.length || 1} сл.`;
      const actions = document.createElement('div'); actions.className = 'project-card-actions';
      const btnOpen = document.createElement('button'); btnOpen.className = 'pro-btn primary'; btnOpen.style.flex = '1';
      btnOpen.textContent = p.id === state.project.id ? 'Открыт' : 'Открыть'; btnOpen.disabled = p.id === state.project.id;
      btnOpen.addEventListener('click', async () => { await saveCurrentProjectToDB(true); await loadProjectFromObj(p); closeModal('modalProjects'); });
      const btnDel = document.createElement('button'); btnDel.className = 'pro-btn'; btnDel.style.color = 'var(--danger)'; btnDel.textContent = '✕';
      btnDel.addEventListener('click', async () => {
        if (list.length <= 1) { showToast('Нельзя удалить последний проект', true); return; }
        await Storage.deleteProject(p.id); renderProjectsModal();
      });
      actions.append(btnOpen, btnDel); body.append(title, meta, actions); card.append(img, body); grid.appendChild(card);
    }

    const folderName = DiskCache.getFolderName();
    if ($('diskFolderStatus')) {
      $('diskFolderStatus').textContent = folderName ? `OPFS-диск активен · Папка: ${folderName}` : 'OPFS-диск активен · Папка на компьютере не подключена';
    }
    const bList = $('diskBackupsList');
    if (bList) {
      bList.innerHTML = '';
      const backups = await DiskCache.listBackups(state.project.id);
      if (!backups.length) {
        bList.innerHTML = '<div style="font-size:11px;color:var(--text-muted);">Бэкапы появятся после первого сохранения проекта.</div>';
      } else {
        for (const b of backups) {
          const row = document.createElement('div');
          row.className = 'shortcut-row';
          const dt = new Date(b.lastModified).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          const kb = Math.max(1, Math.round(b.size / 1024));
          row.innerHTML = `<div><strong style="font-size:11.5px;">${b.label}</strong> <span style="font-size:10.5px;color:var(--text-muted);">(${dt} · ${kb} КБ)</span></div>`;
          const btnR = document.createElement('button');
          btnR.className = 'pro-btn'; btnR.textContent = 'Восстановить';
          btnR.addEventListener('click', async () => {
            try {
              const parsed = JSON.parse(await b.fileObj.text());
              await loadProjectFromObj(parsed);
              closeModal('modalProjects');
              showToast(`Восстановлено: ${b.label}`);
            } catch { showToast('Ошибка чтения бэкапа', true); }
          });
          row.appendChild(btnR);
          bList.appendChild(row);
        }
      }
    }
  }

  let recordingActionKey = null;
  const CODE_TO_KEY = {
    Space: 'Space', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    NumpadAdd: '=', NumpadSubtract: '-'
  };
  function codeToCanonicalKey(e) {
    const c = e.code || '';
    if (/^Key([A-Z])$/.test(c)) return c.slice(3);
    if (/^Digit([0-9])$/.test(c)) return c.slice(5);
    if (/^Numpad([0-9])$/.test(c)) return c.slice(6);
    if (CODE_TO_KEY[c]) return CODE_TO_KEY[c];
    let key = e.key || '';
    if (key === ' ') return 'Space';
    if (key === '+') return '=';
    if (key.length === 1) return key.toUpperCase();
    return key;
  }
  function eventToCombo(e) {
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    const rawKey = e.key || '';
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(rawKey)) return null;
    const key = codeToCanonicalKey(e);
    if (!key) return null;
    parts.push(key);
    return parts.join('+');
  }
  function isTextEditingElement(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const t = (el.type || 'text').toLowerCase();
      return ['text', 'search', 'number', 'email', 'url', 'password', 'tel'].includes(t);
    }
    return !!el.isContentEditable;
  }

  function updateShortcutLabels() {
    document.querySelectorAll('[data-kbd]').forEach((el) => { el.textContent = state.shortcuts[el.dataset.kbd]?.combo || ''; });
  }

  function renderShortcutsModal() {
    const list = $('shortcutsList'); list.innerHTML = '';
    for (const [actionKey, cfg] of Object.entries(state.shortcuts)) {
      const row = document.createElement('div'); row.className = 'shortcut-row';
      const lbl = document.createElement('span'); lbl.textContent = cfg.label;
      const btn = document.createElement('button'); btn.className = 'shortcut-key-btn'; btn.textContent = cfg.combo;
      btn.addEventListener('click', () => {
        recordingActionKey = actionKey;
        document.querySelectorAll('.shortcut-key-btn').forEach(b => b.classList.remove('recording'));
        btn.classList.add('recording'); btn.textContent = 'Нажмите...';
      });
      row.append(lbl, btn); list.appendChild(row);
    }
  }

  const ACTION_HANDLERS = {
    move: () => setTool('move'), rectSelect: () => setTool('rectSelect'), ellipseSelect: () => setTool('ellipseSelect'),
    lasso: () => setTool('lasso'), polyLasso: () => setTool('polyLasso'), magicWand: () => setTool('magicWand'),
    quickSelect: () => setTool('quickSelect'), crop: () => setTool('crop'), eyedropper: () => setTool('eyedropper'),
    patch: () => setTool('patch'), spotHeal: () => setTool('spotHeal'), clone: () => setTool('clone'),
    brush: () => setTool('brush'), pencil: () => setTool('pencil'), mixerBrush: () => setTool('mixerBrush'),
    eraser: () => setTool('eraser'), magicEraser: () => setTool('magicEraser'), fill: () => setTool('fill'),
    gradient: () => setTool('gradient'), smudge: () => setTool('smudge'), blur: () => setTool('blur'),
    dodge: () => setTool('dodge'), burn: () => setTool('burn'), text: () => setTool('text'),
    shape: () => setTool('shape'), hand: () => setTool('hand'), zoomTool: () => setTool('zoom'),
    freeTransform: () => startFreeTransform(),
    sym_horizontal: () => setSymmetryMode('horizontal'),
    sym_vertical: () => setSymmetryMode('vertical'),
    sym_diagonal: () => setSymmetryMode('diagonal'),
    sym_all: () => setSymmetryMode('all'),
    sym_custom: () => setSymmetryMode('custom'),
    sym_off: () => setSymmetryMode('off'),
    undo: () => undo(), redo: () => redo(), saveNow: () => saveCurrentProjectToDB(false),
    newProject: () => { if ($('newProjBg')) $('newProjBg').value = activeUiConfig.startupBg || 'transparent'; const [sw, sh] = (activeUiConfig.startupSize || '1280x720').split('x'); if ($('newProjW') && sw) $('newProjW').value = sw; if ($('newProjH') && sh) $('newProjH').value = sh; openModal('modalNewProject'); }, openProjects: () => { renderProjectsModal(); openModal('modalProjects'); },
    exportChroma: () => exportChromaFile(), exportOra: () => exportOpenRaster(),
    openFile: () => $('hiddenFileInput').click(), importAsLayer: () => $('hiddenLayerInput').click(), pickDiskFolder: () => DiskCache.pickRealFolder(),
    exportImage: () => { $('exportFilename').value = state.project.name || 'artwork'; openModal('modalExport'); },
    clearLayer: () => clearSelectedPixels(), deselect: () => clearSelection(), invertSelection: () => invertSelection(),
    resizeCanvas: () => { $('resizeW').value = state.project.width; $('resizeH').value = state.project.height; $('resizeDpi').value = state.project.dpi; openModal('modalResize'); },
    flipCanvasH: () => flipAllLayers(true), flipCanvasV: () => flipAllLayers(false),
    rotateCanvasCW: () => rotateAllLayers(90), rotateCanvasCCW: () => rotateAllLayers(-90), rotateCanvas180: () => rotateAllLayers(180),
    addLayer: () => addLayer(), addFolder: () => addFolder(), groupLayers: () => groupSelectedLayersIntoFolder(), renameLayer: () => renameActiveLayer(), duplicateLayer: () => duplicateActiveLayer(),
    mergeDown: () => mergeLayerDown(), flattenAll: () => flattenAllLayers(),
    exportActiveLayer: () => exportActiveLayerPng(), deleteLayer: () => deleteActiveLayer(),
    brushLarger: () => { const step = state.brush.size < 1 ? 0.1 : state.brush.size < 5 ? 0.5 : 4; setBrushSize(state.brush.size + step); },
    brushSmaller: () => { const step = state.brush.size <= 1 ? 0.1 : state.brush.size <= 5 ? 0.5 : 4; setBrushSize(state.brush.size - step); },
    zoomIn: () => zoomAt(1.25), zoomOut: () => zoomAt(0.8), zoomFit: () => zoomToFit(),
    zoom100: () => { state.view.zoom = 1; applyViewportTransform(); },
    swapColors: () => { const t = state.fgColor; setForegroundColor(state.bgColor); state.bgColor = t; $('miniBg').style.background = state.bgColor; },
    togglePanels: () => $('app').classList.toggle('right-collapsed'), toggleRightPanel: () => $('app').classList.toggle('right-collapsed'),
    openUiCustom: () => { if (window._veloraSyncUi) window._veloraSyncUi(); openModal('modalUiCustom'); },
    openGuide: () => openModal('modalGuide'),
    openAbout: () => openModal('modalAbout')
  };

  // Intercept all browser shortcuts (except Ctrl+W and Alt+F4) and dispatch app shortcuts across any keyboard layout
  window.addEventListener('keydown', async (e) => {
    const k = (e.key || '').toLowerCase();
    const c = (e.code || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === 'w' || c === 'keyw')) return;
    if (e.altKey && (k === 'f4' || c === 'f4')) return;

    if (recordingActionKey) {
      e.preventDefault(); e.stopPropagation();
      const combo = eventToCombo(e);
      if (combo) {
        state.shortcuts[recordingActionKey].combo = combo;
        recordingActionKey = null;
        await Storage.setSetting('shortcuts', state.shortcuts);
        renderShortcutsModal();
        updateShortcutLabels();
      }
      return;
    }

    const inText = isTextEditingElement(document.activeElement);
    if (state.tool === 'text' && state.pendingTextPos && !inText) {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        $('textToolArea').value = ''; state.pendingTextPos = null;
        overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault(); e.stopPropagation();
        commitTextTool();
        return;
      }
      $('textToolArea')?.focus({ preventScroll: true });
      return;
    }

    const canonical = codeToCanonicalKey(e).toLowerCase();
    if (inText) {
      if ((e.ctrlKey || e.metaKey) && !['a', 'c', 'v', 'x', 'z', 'y'].includes(canonical)) {
        e.preventDefault();
      } else if (/^f([1-9]|1[0-2])$/i.test(e.key || '')) {
        e.preventDefault();
      } else {
        return;
      }
    } else {
      e.preventDefault();
    }

    if (!inText) {
      if (e.code === 'Space') { e.stopPropagation(); state.spacePressed = true; updateCursorAppearance(); return; }
      if (e.key === 'Enter' && state.transform.active) { e.stopPropagation(); applyFreeTransform(); return; }
      if (e.key === 'Escape') {
        if (state.transform.active) { e.stopPropagation(); cancelFreeTransform(); return; }
        const openModalEl = document.querySelector('.modal.open');
        if (openModalEl) { e.stopPropagation(); openModalEl.classList.remove('open'); return; }
        $('toolFlyout')?.classList.remove('open');
        document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.remove('open'));
      }
    }

    const combo = eventToCombo(e);
    if (!combo) return;
    const upper = combo.toUpperCase();
    for (const [act, cfg] of Object.entries(state.shortcuts)) {
      if (cfg.combo && cfg.combo.toUpperCase() === upper && ACTION_HANDLERS[act]) {
        e.stopPropagation();
        ACTION_HANDLERS[act]();
        return;
      }
    }
    if (upper === 'CTRL+Y' && ACTION_HANDLERS.redo) {
      e.stopPropagation();
      ACTION_HANDLERS.redo();
    }
  }, { capture: true });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') { state.spacePressed = false; updateCursorAppearance(); } });

  function wireUI() {
    document.querySelectorAll('.menu-trigger[data-menu]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation(); const tid = btn.dataset.menu, wasOpen = $(tid).classList.contains('open');
        document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.remove('open'));
        if (!wasOpen) $(tid).classList.add('open');
      });
    });
    document.addEventListener('click', () => {
      document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.remove('open'));
      $('toolFlyout').classList.remove('open');
    });
    document.querySelectorAll('[data-action]').forEach((el) => {
      el.addEventListener('click', () => { if (ACTION_HANDLERS[el.dataset.action]) ACTION_HANDLERS[el.dataset.action](); });
    });

    $('btnUndo').addEventListener('click', undo); $('btnRedo').addEventListener('click', redo);
    $('btnInsertImgTop')?.addEventListener('click', ACTION_HANDLERS.importAsLayer);
    $('btnProjectsTop').addEventListener('click', ACTION_HANDLERS.openProjects);
    $('btnSaveTop').addEventListener('click', ACTION_HANDLERS.saveNow);
    $('btnExportTop').addEventListener('click', ACTION_HANDLERS.exportImage);
    $('btnTogglePanel').addEventListener('click', ACTION_HANDLERS.togglePanels);
    $('btnShortcutsModal').addEventListener('click', () => { renderShortcutsModal(); openModal('modalShortcuts'); });
    $('projectTitleInput').addEventListener('change', (e) => { state.project.name = e.target.value.trim() || 'Без названия'; e.target.value = state.project.name; markDirty(); });

    // Toolbar clicks + right-click / long-press / corner-dot flyouts
    document.querySelectorAll('.tool-btn').forEach((btn) => {
      let pressTimer = null;
      btn.addEventListener('click', (e) => {
        if (e.target.classList.contains('tool-sub-dot')) { e.stopPropagation(); openToolFlyout(btn); return; }
        if (btn.dataset.tool === 'symmetry') e.stopPropagation();
        setTool(btn.dataset.tool);
      });
      btn.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); openToolFlyout(btn); });
      btn.addEventListener('pointerdown', () => { pressTimer = setTimeout(() => openToolFlyout(btn), 380); });
      btn.addEventListener('pointerup', () => clearTimeout(pressTimer));
      btn.addEventListener('pointerleave', () => clearTimeout(pressTimer));
    });

    $('miniFg').addEventListener('click', () => document.querySelector('[data-rtab="tabColor"]').click());
    $('miniBg').addEventListener('click', ACTION_HANDLERS.swapColors);
    $('btnSwapColors').addEventListener('click', ACTION_HANDLERS.swapColors);

    $('btnZoomIn').addEventListener('click', () => zoomAt(1.25)); $('btnZoomOut').addEventListener('click', () => zoomAt(0.8)); $('btnZoomReset').addEventListener('click', zoomToFit);
    $('btnSelInvert').addEventListener('click', invertSelection); $('btnSelClear').addEventListener('click', clearSelectedPixels); $('btnSelDeselect').addEventListener('click', clearSelection);
    $('btnApplyTransform').addEventListener('click', applyFreeTransform); $('btnCancelTransform').addEventListener('click', cancelFreeTransform);
    $('btnApplyCrop').addEventListener('click', applyCrop);
    $('btnCancelCrop').addEventListener('click', () => { state.crop.active = false; state.crop.rect = null; overlayCtx.clearRect(0, 0, state.project.width, state.project.height); updateOptionsBar(); });

    function cancelTextTool() {
      $('textToolArea').value = '';
      state.pendingTextPos = null;
      overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
    }
    $('textToolArea').addEventListener('input', () => renderLiveTextPreview());
    $('textToolArea').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitTextTool(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancelTextTool(); }
    });
    ['optFontSize', 'optFontBold', 'optFontItalic', 'optFontAlign'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('change', () => { saveEditorPrefs(); if (state.pendingTextPos) { renderLiveTextPreview(); $('textToolArea')?.focus({ preventScroll: true }); } });
      if (el && el.tagName === 'INPUT') el.addEventListener('input', () => { saveEditorPrefs(); if (state.pendingTextPos) { renderLiveTextPreview(); $('textToolArea')?.focus({ preventScroll: true }); } });
    });

    document.querySelectorAll('.panel-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.panel-tab').forEach(t => t.classList.remove('active')); tab.classList.add('active');
        ['tabColor', 'tabBrushes', 'tabBrushOpts'].forEach((id) => { $(id).style.display = id === tab.dataset.rtab ? 'block' : 'none'; });
      });
    });

    // Options bar & brush dynamics
    function setBrushSize(val) {
      const v = clamp(Math.round((parseFloat(val) || 0.1) * 10) / 10, 0.1, 300);
      state.brush.size = v;
      if ($('optSize')) $('optSize').value = v;
      if ($('optSizeNum')) $('optSizeNum').value = v;
      if ($('optSizeVal')) $('optSizeVal').textContent = v + 'px';
      updateCursorAppearance();
    }
    function bindPair(rngId, numId, valId, min, max, suffix, setter) {
      const r = $(rngId), n = $(numId), v = $(valId);
      const apply = (raw, fromNum) => {
        const parsed = parseFloat(raw);
        if (Number.isNaN(parsed)) return;
        const c = clamp(Math.round(parsed), min, max);
        setter(c);
        if (r && fromNum) r.value = c;
        if (n && !fromNum) n.value = c;
        if (v) v.textContent = c + suffix;
      };
      r?.addEventListener('input', (e) => apply(e.target.value, false));
      n?.addEventListener('input', (e) => apply(e.target.value, true));
      n?.addEventListener('change', (e) => { const c = clamp(Math.round(parseFloat(e.target.value) || min), min, max); n.value = c; apply(c, true); });
    }
    $('optSize').addEventListener('input', (e) => setBrushSize(e.target.value));
    $('optSizeNum')?.addEventListener('input', (e) => setBrushSize(e.target.value));
    bindPair('optOpacity', 'optOpacityNum', 'optOpacityVal', 1, 100, '%', (c) => { state.brush.opacity = c; });
    bindPair('optHardness', 'optHardnessNum', 'optHardnessVal', 0, 100, '%', (c) => { state.brush.hardness = c; });
    bindPair('optSmoothing', 'optSmoothingNum', 'optSmoothingVal', 0, 90, '%', (c) => { state.brush.smoothing = c; });
    bindPair('optStrength', 'optStrengthNum', 'optStrengthVal', 5, 100, '%', (c) => { state.strength = c; });
    bindPair('optTolerance', 'optToleranceNum', 'optToleranceVal', 0, 128, '', (c) => { state.fillTolerance = c; });
    $('optContiguous').addEventListener('change', (e) => { state.contiguous = e.target.checked; });
    $('optSampleMode').addEventListener('change', (e) => { state.sampleAllLayers = e.target.value === 'all'; });
    $('optPatchMode').addEventListener('change', (e) => { state.patchMode = e.target.value; });
    $('optSpongeMode').addEventListener('change', (e) => { state.spongeMode = e.target.value; });
    $('optCloneAligned').addEventListener('change', (e) => { state.cloneAligned = e.target.checked; });
    $('optSymAxes')?.addEventListener('input', (e) => { state.symmetry.axes = clamp(parseInt(e.target.value, 10) || 6, 1, 16); drawSymmetryOverlay(); });
    $('optSymAngle')?.addEventListener('input', (e) => { state.symmetry.angle = parseFloat(e.target.value) || 0; drawSymmetryOverlay(); });
    $('optSymMirror')?.addEventListener('change', (e) => { state.symmetry.mirror = e.target.checked; drawSymmetryOverlay(); });
    $('btnSymCenter')?.addEventListener('click', () => { state.symmetry.cx = 0.5; state.symmetry.cy = 0.5; drawSymmetryOverlay(); showToast('Центр симметрии сброшен'); });

    bindPair('rngSpacing', 'numSpacing', 'valSpacing', 3, 150, '%', (c) => { state.brush.spacing = c; });
    bindPair('rngScatter', 'numScatter', 'valScatter', 0, 180, '%', (c) => { state.brush.scatter = c; });
    bindPair('rngRoundness', 'numRoundness', 'valRoundness', 10, 100, '%', (c) => { state.brush.roundness = c / 100; });
    bindPair('rngSizeJitter', 'numSizeJitter', 'valSizeJitter', 0, 100, '%', (c) => { state.brush.sizeJitter = c; });
    bindPair('rngAngleJitter', 'numAngleJitter', 'valAngleJitter', 0, 360, '°', (c) => { state.brush.angleJitter = c; });
    $('chkFollowDir').addEventListener('change', (e) => { state.brush.followDirection = e.target.checked; });
    $('chkPressureSize').addEventListener('change', (e) => { state.brush.pressureSize = e.target.checked; });
    $('chkPressureOpacity').addEventListener('change', (e) => { state.brush.pressureOpacity = e.target.checked; });
    $('chkPenOnly').addEventListener('change', (e) => { state.brush.penOnly = e.target.checked; });

    $('brushSearchInput').addEventListener('input', (e) => { state.brushSearch = e.target.value; renderBrushPresets(); });
    $('brushCategorySelect').addEventListener('change', (e) => { state.brushFilterCat = e.target.value; renderBrushPresets(); });

    $('selLayerBlend').addEventListener('change', (e) => { const a = getActiveLayer(); if (a) { a.blendMode = e.target.value; scheduleComposite(); markDirty(); } });
    const applyLayerOpacity = (raw, fromNum) => {
      const a = getActiveLayer(); if (!a) return;
      const parsed = parseFloat(raw);
      if (Number.isNaN(parsed)) return;
      const v = clamp(Math.round(parsed), 0, 100);
      a.opacity = v / 100;
      if (!fromNum && $('numLayerOpacity')) $('numLayerOpacity').value = v;
      if (fromNum && $('rngLayerOpacity')) $('rngLayerOpacity').value = v;
      $('valLayerOpacity').textContent = v + '%';
      scheduleComposite(); renderLayersUI(); markDirty();
    };
    $('rngLayerOpacity').addEventListener('input', (e) => applyLayerOpacity(e.target.value, false));
    $('numLayerOpacity')?.addEventListener('input', (e) => applyLayerOpacity(e.target.value, true));
    $('btnLayerAdd').addEventListener('click', () => addLayer());
    $('btnLayerAddFolder')?.addEventListener('click', () => addFolder());
    $('btnLayerGroup')?.addEventListener('click', () => groupSelectedLayersIntoFolder());
    $('btnLayerDup').addEventListener('click', duplicateActiveLayer);
    $('btnLayerUp').addEventListener('click', () => moveActiveLayer(1));
    $('btnLayerDown').addEventListener('click', () => moveActiveLayer(-1));
    $('btnLayerMerge').addEventListener('click', mergeLayerDown);
    $('btnLayerExport').addEventListener('click', exportActiveLayerPng);
    $('btnLayerDelete').addEventListener('click', deleteActiveLayer);

    document.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => closeModal(btn.dataset.close)));
    document.querySelectorAll('.preset-chip').forEach((chip) => chip.addEventListener('click', () => {
      $('newProjW').value = chip.dataset.w; $('newProjH').value = chip.dataset.h; $('newProjDpi').value = chip.dataset.dpi;
    }));
    $('btnCreateProjectConfirm').addEventListener('click', async () => {
      await saveCurrentProjectToDB(true);
      createFreshProject($('newProjName').value.trim() || 'Без названия', clamp(parseInt($('newProjW').value, 10) || 1280, 64, 8192), clamp(parseInt($('newProjH').value, 10) || 720, 64, 8192), clamp(parseInt($('newProjDpi').value, 10) || 300, 72, 600), $('newProjBg').value);
      closeModal('modalNewProject');
    });
    $('btnNewProjFromMgr').addEventListener('click', () => { closeModal('modalProjects'); openModal('modalNewProject'); });
    $('btnPickDiskFolder')?.addEventListener('click', async () => { await DiskCache.pickRealFolder(); renderProjectsModal(); });
    $('btnResizeConfirm').addEventListener('click', () => {
      resizeCurrentCanvas(clamp(parseInt($('resizeW').value, 10) || state.project.width, 64, 8192), clamp(parseInt($('resizeH').value, 10) || state.project.height, 64, 8192), clamp(parseInt($('resizeDpi').value, 10) || state.project.dpi, 72, 600), $('resizeMode').value);
      closeModal('modalResize');
    });

    $('exportQuality').addEventListener('input', (e) => { $('exportQualityLabel').textContent = e.target.value + '%'; if ($('numExportQuality')) $('numExportQuality').value = e.target.value; });
    $('numExportQuality')?.addEventListener('input', (e) => { const c = clamp(Math.round(parseFloat(e.target.value) || 92), 10, 100); $('exportQuality').value = c; $('exportQualityLabel').textContent = c + '%'; });
    $('btnExportConfirm').addEventListener('click', async () => {
      compositeAll();
      const fmt = $('exportFormat').value, quality = parseInt($('exportQuality').value, 10) / 100;
      const ext = fmt === 'image/jpeg' ? 'jpg' : fmt === 'image/webp' ? 'webp' : 'png';
      const name = ($('exportFilename').value.trim() || state.project.name) + '.' + ext;
      let ec = displayCanvas;
      if (fmt === 'image/jpeg') {
        ec = document.createElement('canvas'); ec.width = state.project.width; ec.height = state.project.height;
        const ectx = ec.getContext('2d'); ectx.fillStyle = '#fff'; ectx.fillRect(0, 0, ec.width, ec.height); ectx.drawImage(displayCanvas, 0, 0);
      }
      downloadBlob(await canvasToBlob(ec, fmt, quality), name);
      closeModal('modalExport'); showToast(`Экспортировано: ${name}`);
    });

    const openCB = () => openModal('modalCustomBrush');
    $('btnNewBrushModal').addEventListener('click', openCB); $('btnCreateBrushInline').addEventListener('click', openCB);
    $('btnSaveCustomBrush').addEventListener('click', async () => {
      const b = {
        id: uid(), cat: 'Мои кисти', name: $('cbName').value.trim() || 'Моя кисть',
        shape: $('cbShape').value, spacing: clamp(parseInt($('cbSpacing').value, 10) || 15, 3, 200),
        scatter: clamp(parseInt($('cbScatter').value, 10) || 0, 0, 200), angle: clamp(parseInt($('cbAngle').value, 10) || 0, 0, 360),
        hardness: clamp(parseInt($('cbHardness').value, 10) || 80, 0, 100), roundness: 1, sizeJitter: 0, angleJitter: 0, followDirection: false
      };
      state.customBrushes.unshift(b);
      state.brushFilterCat = 'Мои кисти';
      await Storage.setSetting('customBrushes', state.customBrushes);
      populateBrushCategories();
      selectBrushPreset(b.id);
      closeModal('modalCustomBrush');
      showToast(`Кисть «${b.name}» создана`);
    });

    $('btnResetShortcuts').addEventListener('click', async () => {
      state.shortcuts = structuredClone(DEFAULT_SHORTCUTS); await Storage.setSetting('shortcuts', state.shortcuts);
      renderShortcutsModal(); updateShortcutLabels();
    });

    $('hiddenFileInput').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await openExternalFile(f, false); });
    $('hiddenLayerInput').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await openExternalFile(f, true); });
    $('btnImportAsNewProject').addEventListener('click', async () => { closeModal('modalImportChoice'); if (state.pendingImportFile) { await importImageAsNewProject(state.pendingImportFile); state.pendingImportFile = null; } });
    $('btnImportAsNewLayer').addEventListener('click', async () => { closeModal('modalImportChoice'); if (state.pendingImportFile) { await importImageAsNewLayer(state.pendingImportFile); state.pendingImportFile = null; } });

    const ws = $('workspace');
    ws.addEventListener('dragover', (e) => { e.preventDefault(); ws.classList.add('drag-over'); });
    ws.addEventListener('dragleave', () => ws.classList.remove('drag-over'));
    ws.addEventListener('drop', async (e) => { e.preventDefault(); ws.classList.remove('drag-over'); const f = e.dataTransfer?.files?.[0]; if (f) await openExternalFile(f, false); });

    window.addEventListener('paste', async (e) => {
      for (const item of (e.clipboardData?.items || [])) {
        if (item.type.startsWith('image/')) { const blob = item.getAsFile(); if (blob) await importImageAsNewLayer(new File([blob], 'Буфер обмена.png', { type: blob.type })); break; }
      }
    });

    setInterval(() => { if (state.isDirty) saveCurrentProjectToDB(true); }, 30000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && state.isDirty) saveCurrentProjectToDB(true);
      else if (document.visibilityState === 'visible') checkAndRecoverGpuWipe();
    });
    window.addEventListener('focus', () => checkAndRecoverGpuWipe());
    displayCanvas?.addEventListener('contextlost', (e) => { e.preventDefault(); setTimeout(checkAndRecoverGpuWipe, 300); });
    setInterval(checkAndRecoverGpuWipe, 3500);
    window.addEventListener('pagehide', () => { saveEditorPrefs(); if (state.isDirty) saveCurrentProjectToDB(true); });
    window.addEventListener('beforeunload', () => { saveEditorPrefs(); if (state.isDirty) saveCurrentProjectToDB(true); });
  }

  let deferredInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstallPrompt = e; const b = $('btnInstallPwa'); if (b) b.style.display = 'inline-flex'; });
  window.addEventListener('appinstalled', () => { deferredInstallPrompt = null; const b = $('btnInstallPwa'); if (b) b.style.display = 'none'; showToast('Velora установлено'); });


  function saveEditorPrefs() {
    const prefs = {
      fgColor: state.fgColor,
      bgColor: state.bgColor,
      tool: state.tool,
      brush: { ...state.brush },
      fontSize: parseInt($('optFontSize')?.value, 10) || 42,
      fontBold: !!$('optFontBold')?.checked,
      fontItalic: !!$('optFontItalic')?.checked,
      fontAlign: $('optFontAlign')?.value || 'left'
    };
    Storage.setSetting('editorPrefs', prefs);
  }

  async function restoreEditorPrefs() {
    const prefs = await Storage.getSetting('editorPrefs');
    if (!prefs) return;
    if (prefs.fgColor) state.fgColor = prefs.fgColor;
    if (prefs.bgColor) state.bgColor = prefs.bgColor;
    if (prefs.brush) state.brush = { ...state.brush, ...prefs.brush };
    if (prefs.fontSize && $('optFontSize')) $('optFontSize').value = prefs.fontSize;
    if (typeof prefs.fontBold === 'boolean' && $('optFontBold')) $('optFontBold').checked = prefs.fontBold;
    if (typeof prefs.fontItalic === 'boolean' && $('optFontItalic')) $('optFontItalic').checked = prefs.fontItalic;
    if (prefs.fontAlign && $('optFontAlign')) $('optFontAlign').value = prefs.fontAlign;
    if ($('fgSwatch')) $('fgSwatch').style.background = state.fgColor;
    if ($('bgSwatch')) $('bgSwatch').style.background = state.bgColor;
    if ($('hexInput')) $('hexInput').value = state.fgColor.toUpperCase();
    if (prefs.tool && typeof setTool === 'function') setTool(prefs.tool);
  }

  function renderLiveTextPreview() {
    if (!state.pendingTextPos) return;
    const ta = $('textToolArea');
    const txt = ta ? ta.value : '';
    const size = clamp(parseInt($('optFontSize').value, 10) || 42, 8, 400);
    const fontSpec = `${$('optFontItalic').checked ? 'italic ' : ''}${$('optFontBold').checked ? 'bold ' : ''}${size}px ${$('optFontFamily').value}`;
    const align = ($('optFontAlign')?.value) || 'left';
    overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
    overlayCtx.save();
    overlayCtx.font = fontSpec;
    overlayCtx.textBaseline = 'top';
    overlayCtx.textAlign = align;
    const lines = (txt || ' ').split('\n');
    let maxW = 80;
    lines.forEach((l) => { maxW = Math.max(maxW, overlayCtx.measureText(l).width + 16); });
    const totalH = Math.max(size * 1.25, lines.length * size * 1.2);
    const bx = align === 'center' ? state.pendingTextPos.x - maxW / 2 : align === 'right' ? state.pendingTextPos.x - maxW : state.pendingTextPos.x;

    // Subtle live bounding box
    overlayCtx.strokeStyle = 'rgba(124, 92, 255, 0.85)';
    overlayCtx.lineWidth = Math.max(1, 1.5 / state.view.zoom);
    overlayCtx.setLineDash([5 / state.view.zoom, 4 / state.view.zoom]);
    overlayCtx.strokeRect(bx - 4, state.pendingTextPos.y - 4, maxW + 8, totalH + 8);
    overlayCtx.setLineDash([]);

    // Live text render
    overlayCtx.globalAlpha = state.brush.opacity / 100;
    overlayCtx.fillStyle = state.fgColor;
    if (txt) {
      lines.forEach((line, idx) => overlayCtx.fillText(line, state.pendingTextPos.x, state.pendingTextPos.y + idx * size * 1.2));
    } else {
      overlayCtx.globalAlpha = 0.45;
      overlayCtx.fillText('Введите текст...', state.pendingTextPos.x, state.pendingTextPos.y);
    }

    // Caret indicator at end of last line
    const lastLine = txt.split('\n').pop() || '';
    const lw = overlayCtx.measureText(lastLine).width;
    const cx = align === 'center' ? state.pendingTextPos.x + lw / 2 : align === 'right' ? state.pendingTextPos.x : state.pendingTextPos.x + lw;
    const cy = state.pendingTextPos.y + (lines.length - 1) * size * 1.2;
    overlayCtx.globalAlpha = 0.9;
    overlayCtx.fillStyle = '#10b981';
    overlayCtx.fillRect(cx + 2, cy, Math.max(2, size * 0.05), size);
    overlayCtx.restore();
  }

  async function commitTextTool() {
    const ta = $('textToolArea');
    const txt = ta ? ta.value : '';
    overlayCtx.clearRect(0, 0, state.project.width, state.project.height);
    const pos = state.pendingTextPos;
    state.pendingTextPos = null;
    if (ta) ta.value = '';
    if (!txt || !txt.trim() || !pos) return;

    const size = clamp(parseInt($('optFontSize').value, 10) || 42, 8, 400);
    const fontSpec = `${$('optFontItalic').checked ? 'italic ' : ''}${$('optFontBold').checked ? 'bold ' : ''}${size}px ${$('optFontFamily').value}`;
    try { if (document.fonts && navigator.onLine) await Promise.race([document.fonts.load(fontSpec), new Promise(r => setTimeout(r, 400))]); } catch (_) {}

    // Create a brand new layer for the text
    const shortTitle = (txt.trim().split('\n')[0] || 'Слой').slice(0, 18);
    const newLayer = createLayerObject(`Текст: ${shortTitle}`, state.project.width, state.project.height);
    const insertIdx = Math.min(state.layers.length, Math.max(0, state.activeLayerIndex + 1));
    state.layers.splice(insertIdx, 0, newLayer);
    state.activeLayerIndex = insertIdx;

    newLayer.ctx.save();
    newLayer.ctx.globalAlpha = state.brush.opacity / 100;
    newLayer.ctx.fillStyle = state.fgColor;
    newLayer.ctx.font = fontSpec;
    newLayer.ctx.textBaseline = 'top';
    newLayer.ctx.textAlign = ($('optFontAlign')?.value) || 'left';
    txt.split('\n').forEach((line, idx) => newLayer.ctx.fillText(line, pos.x, pos.y + idx * size * 1.2));
    newLayer.ctx.restore();

    pushHistory('Текстовый слой');
    renderLayersUI();
    scheduleComposite();
    markDirty();
  }

  async function bootstrap() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js').catch(() => {});
    const installBtn = $('btnInstallPwa');
    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        const { outcome } = await deferredInstallPrompt.userChoice;
        if (outcome === 'accepted') installBtn.style.display = 'none';
        deferredInstallPrompt = null;
      });
    }

    await Storage.init();
    const savedShortcuts = await Storage.getSetting('shortcuts');
    if (savedShortcuts) state.shortcuts = { ...DEFAULT_SHORTCUTS, ...savedShortcuts };
    const savedRecent = await Storage.getSetting('recentColors');
    if (Array.isArray(savedRecent)) state.recentColors = savedRecent.slice(0, 10);
    const savedBrushes = await Storage.getSetting('customBrushes');
    if (Array.isArray(savedBrushes) && savedBrushes.length >= DEFAULT_BRUSHES.length) state.customBrushes = savedBrushes;

    initColorPicker();
    populateBrushCategories();
    renderBrushPresets();
    wireUI();
    await initUiCustomization();
    await initFontPicker();
    await restoreEditorPrefs();
    updateOptionsBar();
    updateCursorAppearance();
    updateShortcutLabels();

    const lastId = await Storage.getSetting('lastProjectId');
    let recovered = false;
    if (lastId) { const proj = await Storage.getProject(lastId); if (proj) { await loadProjectFromObj(proj); recovered = true; } }
    if (!recovered) { const [sw, sh] = (activeUiConfig.startupSize || '1280x720').split('x').map(Number); createFreshProject('Без названия', sw || 1280, sh || 720, 300, activeUiConfig.startupBg || 'transparent'); }

    if ('launchQueue' in window) {
      window.launchQueue.setConsumer(async (lp) => { if (lp.files?.length) { const f = await lp.files[0].getFile(); if (f) await openExternalFile(f, false); } });
    }
    window.addEventListener('resize', () => applyViewportTransform());
  }


  // ===== VELORA: 600 POPULAR FONTS & FONT PICKER =====
  const POPULAR_600_FONTS = [["Roboto", "sans"], ["Open Sans", "sans"], ["Inter", "sans"], ["Montserrat", "sans"], ["Lato", "sans"], ["Poppins", "sans"], ["Noto Sans", "sans"], ["Oswald", "sans"], ["Raleway", "sans"], ["Nunito", "sans"], ["Ubuntu", "sans"], ["Rubik", "sans"], ["Work Sans", "sans"], ["Nunito Sans", "sans"], ["Fira Sans", "sans"], ["Quicksand", "sans"], ["DM Sans", "sans"], ["Mulish", "sans"], ["Karla", "sans"], ["Manrope", "sans"], ["Barlow", "sans"], ["Heebo", "sans"], ["IBM Plex Sans", "sans"], ["Hind", "sans"], ["Titillium Web", "sans"], ["Josefin Sans", "sans"], ["Oxygen", "sans"], ["Dosis", "sans"], ["Cabin", "sans"], ["Arimo", "sans"], ["PT Sans", "sans"], ["Libre Franklin", "sans"], ["Nanum Gothic", "sans"], ["Source Sans 3", "sans"], ["Kanit", "sans"], ["Mukta", "sans"], ["Prompt", "sans"], ["Overpass", "sans"], ["Plus Jakarta Sans", "sans"], ["Space Grotesk", "sans"], ["Urbanist", "sans"], ["Outfit", "sans"], ["Sora", "sans"], ["Lexend", "sans"], ["Archivo", "sans"], ["Exo 2", "sans"], ["Asap", "sans"], ["Catamaran", "sans"], ["Maven Pro", "sans"], ["Varela Round", "sans"], ["Signika", "sans"], ["Cairo", "sans"], ["Questrial", "sans"], ["Didact Gothic", "sans"], ["Hind Siliguri", "sans"], ["Abel", "sans"], ["Chivo", "sans"], ["Assistant", "sans"], ["Jost", "sans"], ["Public Sans", "sans"], ["Figtree", "sans"], ["Be Vietnam Pro", "sans"], ["Red Hat Display", "sans"], ["Red Hat Text", "sans"], ["Epilogue", "sans"], ["Commissioner", "sans"], ["Saira", "sans"], ["Chakra Petch", "sans"], ["Play", "sans"], ["Tinos", "sans"], ["Yantramanav", "sans"], ["Rajdhani", "sans"], ["Khand", "sans"], ["Encode Sans", "sans"], ["Monda", "sans"], ["Istok Web", "sans"], ["Cuprum", "sans"], ["Gudea", "sans"], ["Cantarell", "sans"], ["Nobile", "sans"], ["Ropa Sans", "sans"], ["Armata", "sans"], ["Hammersmith One", "sans"], ["BenchNine", "sans"], ["Pontano Sans", "sans"], ["Actor", "sans"], ["Alegreya Sans", "sans"], ["Alegreya Sans SC", "sans"], ["Almarai", "sans"], ["Alata", "sans"], ["Amaranth", "sans"], ["Andika", "sans"], ["Antic", "sans"], ["Archivo Narrow", "sans"], ["Atkinson Hyperlegible", "sans"], ["Averia Sans Libre", "sans"], ["B612", "sans"], ["Bai Jamjuree", "sans"], ["Balsamiq Sans", "sans"], ["Blinker", "sans"], ["Cabin Condensed", "sans"], ["Cambay", "sans"], ["Candal", "sans"], ["Capriola", "sans"], ["Carme", "sans"], ["Changa", "sans"], ["Chathura", "sans"], ["Coda", "sans"], ["Contrail One", "sans"], ["Convergence", "sans"], ["Darker Grotesque", "sans"], ["Doppio One", "sans"], ["Dorsa", "sans"], ["Economica", "sans"], ["El Messiri", "sans"], ["Electrolize", "sans"], ["Encode Sans Condensed", "sans"], ["Expletus Sans", "sans"], ["Fahkwang", "sans"], ["Farro", "sans"], ["Federo", "sans"], ["Fira Sans Condensed", "sans"], ["Fira Sans Extra Condensed", "sans"], ["Fjalla One", "sans"], ["Francois One", "sans"], ["Gafata", "sans"], ["Galdeano", "sans"], ["Geologica", "sans"], ["Geo", "sans"], ["Gidugu", "sans"], ["Golos Text", "sans"], ["Gothic A1", "sans"], ["Hanken Grotesk", "sans"], ["Harmattan", "sans"], ["Hind Guntur", "sans"], ["Hind Madurai", "sans"], ["Hind Vadodara", "sans"], ["Imprima", "sans"], ["Instrument Sans", "sans"], ["Jaldi", "sans"], ["Jockey One", "sans"], ["Jura", "sans"], ["K2D", "sans"], ["Kantumruy Pro", "sans"], ["Kdam Thmor Pro", "sans"], ["Khula", "sans"], ["Kite One", "sans"], ["Kodchasan", "sans"], ["KoHo", "sans"], ["Kosugi", "sans"], ["Kosugi Maru", "sans"], ["Krona One", "sans"], ["Krub", "sans"], ["Kulim Park", "sans"], ["Laila", "sans"], ["League Spartan", "sans"], ["Lekton", "sans"], ["Lexend Deca", "sans"], ["Lexend Exa", "sans"], ["Lexend Giga", "sans"], ["Lexend Mega", "sans"], ["Lexend Tera", "sans"], ["Lexend Zetta", "sans"], ["Livvic", "sans"], ["M PLUS 1", "sans"], ["M PLUS 1p", "sans"], ["M PLUS 2", "sans"], ["M PLUS Rounded 1c", "sans"], ["Mada", "sans"], ["Magra", "sans"], ["Mako", "sans"], ["Mallanna", "sans"], ["Mandali", "sans"], ["Manjari", "sans"], ["Marvel", "sans"], ["Meera Inimai", "sans"], ["Merriweather Sans", "sans"], ["Metrophobic", "sans"], ["Michroma", "sans"], ["Mina", "sans"], ["Miriam Libre", "sans"], ["Mitr", "sans"], ["Mohave", "sans"], ["Molengo", "sans"], ["Montserrat Alternates", "sans"], ["Mukta Mahee", "sans"], ["Mukta Malar", "sans"], ["Mukta Vaani", "sans"], ["NTR", "sans"], ["News Cycle", "sans"], ["Niramit", "sans"], ["Nokora", "sans"], ["Noto Kufi Arabic", "sans"], ["Noto Sans Display", "sans"], ["Noto Sans JP", "sans"], ["Noto Sans KR", "sans"], ["Noto Sans SC", "sans"], ["Noto Sans TC", "sans"], ["Numans", "sans"], ["Onest", "sans"], ["Open Sans Condensed", "sans"], ["Orienta", "sans"], ["Overlock", "sans"], ["PT Sans Caption", "sans"], ["PT Sans Narrow", "sans"], ["Padauk", "sans"], ["Palanquin", "sans"], ["Palanquin Dark", "sans"], ["Pathway Extreme", "sans"], ["Pathway Gothic One", "sans"], ["Pavanam", "sans"], ["Phetsarath", "sans"], ["Port Lligat Sans", "sans"], ["Pragati Narrow", "sans"], ["Preahvihear", "sans"], ["Proza Libre", "sans"], ["Puritan", "sans"], ["Ramabhadra", "sans"], ["Rambla", "sans"], ["Rationale", "sans"], ["Readex Pro", "sans"], ["Reem Kufi", "sans"], ["Revalia", "sans"], ["Roboto Condensed", "sans"], ["Roboto Flex", "sans"], ["Rosario", "sans"], ["Ruda", "sans"], ["Ruluko", "sans"], ["Sansita", "sans"], ["Sarabun", "sans"], ["Sarala", "sans"], ["Sarpanch", "sans"], ["Scada", "sans"], ["Schibsted Grotesk", "sans"], ["Secular One", "sans"], ["Sen", "sans"], ["Shanti", "sans"], ["Share", "sans"], ["Signika Negative", "sans"], ["Sintony", "sans"], ["Sofia Sans", "sans"], ["Sofia Sans Condensed", "sans"], ["Spinnaker", "sans"], ["Spline Sans", "sans"], ["Strait", "sans"], ["Stylish", "sans"], ["Sulphur Point", "sans"], ["Sunflower", "sans"], ["Syne", "sans"], ["Tajawal", "sans"], ["Tauri", "sans"], ["Teko", "sans"], ["Telex", "sans"], ["Tenali Ramakrishna", "sans"], ["Tenor Sans", "sans"], ["Text Me One", "sans"], ["Thasadith", "sans"], ["Timmana", "sans"], ["Tomorrow", "sans"], ["Trispace", "sans"], ["Truculenta", "sans"], ["Tsukimi Rounded", "sans"], ["Tuffy", "sans"], ["Ubuntu Condensed", "sans"], ["Varela", "sans"], ["Varta", "sans"], ["Vazirmatn", "sans"], ["Viga", "sans"], ["Voces", "sans"], ["Voltaire", "sans"], ["Wix Madefor Display", "sans"], ["Wix Madefor Text", "sans"], ["Yanone Kaffeesatz", "sans"], ["Ysabeau", "sans"], ["Zain", "sans"], ["Zen Kaku Gothic New", "sans"], ["Zen Maru Gothic", "sans"], ["Arial", "sans"], ["Helvetica", "sans"], ["Verdana", "sans"], ["Tahoma", "sans"], ["Trebuchet MS", "sans"], ["Segoe UI", "sans"], ["system-ui", "sans"], ["sans-serif", "sans"], ["Playfair Display", "serif"], ["Merriweather", "serif"], ["Lora", "serif"], ["PT Serif", "serif"], ["Libre Baskerville", "serif"], ["EB Garamond", "serif"], ["Crimson Text", "serif"], ["Cormorant Garamond", "serif"], ["Bitter", "serif"], ["Noto Serif", "serif"], ["Source Serif 4", "serif"], ["Arvo", "serif"], ["Bree Serif", "serif"], ["Cinzel", "serif"], ["Domine", "serif"], ["Vollkorn", "serif"], ["Cardo", "serif"], ["Spectral", "serif"], ["Zilla Slab", "serif"], ["Old Standard TT", "serif"], ["Alegreya", "serif"], ["Amiri", "serif"], ["Antic Slab", "serif"], ["BioRhyme", "serif"], ["Bodoni Moda", "serif"], ["Brawler", "serif"], ["Caladea", "serif"], ["Cambo", "serif"], ["Caudex", "serif"], ["Cinzel Decorative", "serif"], ["Copse", "serif"], ["Cormorant", "serif"], ["Cormorant Infant", "serif"], ["Cormorant SC", "serif"], ["Cormorant Unicase", "serif"], ["Coustard", "serif"], ["Crete Round", "serif"], ["Crimson Pro", "serif"], ["Cutive", "serif"], ["David Libre", "serif"], ["Della Respira", "serif"], ["Donegal One", "serif"], ["Eczar", "serif"], ["Elsie", "serif"], ["Enriqueta", "serif"], ["Esteban", "serif"], ["Fauna One", "serif"], ["Faustina", "serif"], ["Fenix", "serif"], ["Fjord One", "serif"], ["Fraunces", "serif"], ["Frank Ruhl Libre", "serif"], ["Gabriela", "serif"], ["Gelasio", "serif"], ["Gentium Book Plus", "serif"], ["Gentium Plus", "serif"], ["Gilda Display", "serif"], ["Glegoo", "serif"], ["Goudy Bookletter 1911", "serif"], ["Habibi", "serif"], ["Halant", "serif"], ["Headland One", "serif"], ["Hepta Slab", "serif"], ["Holtwood One SC", "serif"], ["IM Fell DW Pica", "serif"], ["IM Fell English", "serif"], ["IM Fell French Canon", "serif"], ["IM Fell Great Primer", "serif"], ["Inika", "serif"], ["Inknut Antiqua", "serif"], ["Instrument Serif", "serif"], ["Italiana", "serif"], ["Jacques Francois", "serif"], ["Joan", "serif"], ["Josefin Slab", "serif"], ["Judson", "serif"], ["Junge", "serif"], ["Kadwa", "serif"], ["Karma", "serif"], ["Kotta One", "serif"], ["Kreon", "serif"], ["Kurale", "serif"], ["Lancelot", "serif"], ["Ledger", "serif"], ["Libre Bodoni", "serif"], ["Libre Caslon Display", "serif"], ["Libre Caslon Text", "serif"], ["Linden Hill", "serif"], ["Literata", "serif"], ["Lusitana", "serif"], ["Lustria", "serif"], ["Maitree", "serif"], ["Manuale", "serif"], ["Marcellus", "serif"], ["Marcellus SC", "serif"], ["Markazi Text", "serif"], ["Martel", "serif"], ["Mate", "serif"], ["Mate SC", "serif"], ["Montaga", "serif"], ["Newsreader", "serif"], ["Noticia Text", "serif"], ["Noto Serif Display", "serif"], ["Noto Serif JP", "serif"], ["Noto Serif KR", "serif"], ["Noto Serif SC", "serif"], ["Oranienbaum", "serif"], ["Ovo", "serif"], ["PT Serif Caption", "serif"], ["Peddana", "serif"], ["Petrona", "serif"], ["Philosopher", "serif"], ["Playfair Display SC", "serif"], ["Podkova", "serif"], ["Poly", "serif"], ["Port Lligat Slab", "serif"], ["Prata", "serif"], ["Pridi", "serif"], ["Prociono", "serif"], ["Quando", "serif"], ["Quattrocento", "serif"], ["Radley", "serif"], ["Ramaraja", "serif"], ["Rasa", "serif"], ["Rhodium Libre", "serif"], ["Roboto Slab", "serif"], ["Rokkitt", "serif"], ["Rosarivo", "serif"], ["Rozha One", "serif"], ["Rufina", "serif"], ["Sanchez", "serif"], ["Scheherazade New", "serif"], ["Scope One", "serif"], ["Shippori Mincho", "serif"], ["Slabo 13px", "serif"], ["Slabo 27px", "serif"], ["Sorts Mill Goudy", "serif"], ["Spectral SC", "serif"], ["Stint Ultra Condensed", "serif"], ["Stint Ultra Expanded", "serif"], ["Stoke", "serif"], ["Suez One", "serif"], ["Sumana", "serif"], ["Sura", "serif"], ["Taviraj", "serif"], ["Tienne", "serif"], ["Trirong", "serif"], ["Ultra", "serif"], ["Unna", "serif"], ["Vesper Libre", "serif"], ["Vidaloka", "serif"], ["Volkhov", "serif"], ["Vollkorn SC", "serif"], ["Yrsa", "serif"], ["ZCOOL XiaoWei", "serif"], ["Georgia", "serif"], ["Times New Roman", "serif"], ["Palatino", "serif"], ["Garamond", "serif"], ["Bookman", "serif"], ["serif", "serif"], ["Bebas Neue", "display"], ["Anton", "display"], ["Lobster", "display"], ["Righteous", "display"], ["Abril Fatface", "display"], ["Alfa Slab One", "display"], ["Bangers", "display"], ["Fredoka", "display"], ["Patua One", "display"], ["Staatliches", "display"], ["Titan One", "display"], ["Russo One", "display"], ["Black Ops One", "display"], ["Orbitron", "display"], ["Audiowide", "display"], ["Bungee", "display"], ["Creepster", "display"], ["Press Start 2P", "display"], ["Silkscreen", "display"], ["VT323", "display"], ["Monoton", "display"], ["Bungee Shade", "display"], ["Rubik Mono One", "display"], ["Unbounded", "display"], ["Climate Crisis", "display"], ["Nabla", "display"], ["Bricolage Grotesque", "display"], ["Dela Gothic One", "display"], ["Rampart One", "display"], ["Archivo Black", "display"], ["Fugaz One", "display"], ["Passion One", "display"], ["Bowlby One SC", "display"], ["Carter One", "display"], ["Changa One", "display"], ["Chewy", "display"], ["Coiny", "display"], ["Concert One", "display"], ["Diplomata", "display"], ["Faster One", "display"], ["Flavors", "display"], ["Fontdiner Swanky", "display"], ["Freckle Face", "display"], ["Fredericka the Great", "display"], ["Frijole", "display"], ["Galindo", "display"], ["Goblin One", "display"], ["Gochi Hand", "display"], ["Graduate", "display"], ["Grandstander", "display"], ["Gruppo", "display"], ["Henny Penny", "display"], ["Iceberg", "display"], ["Iceland", "display"], ["Irish Grover", "display"], ["Jolly Lodger", "display"], ["Kelly Slab", "display"], ["Knewave", "display"], ["Koulen", "display"], ["Lalezar", "display"], ["Lemon", "display"], ["Lilita One", "display"], ["Limelight", "display"], ["Luckiest Guy", "display"], ["Macondo", "display"], ["Megrim", "display"], ["Metal Mania", "display"], ["Modak", "display"], ["Mountains of Christmas", "display"], ["Mystery Quest", "display"], ["New Rocker", "display"], ["Nosifer", "display"], ["Nova Square", "display"], ["Oleo Script", "display"], ["Overlock SC", "display"], ["Paytone One", "display"], ["Permanent Marker", "display"], ["Piedra", "display"], ["Pirata One", "display"], ["Plaster", "display"], ["Playball", "display"], ["Poiret One", "display"], ["Poller One", "display"], ["Potta One", "display"], ["Racing Sans One", "display"], ["Rammetto One", "display"], ["Ravi Prakash", "display"], ["Ribeye", "display"], ["Risque", "display"], ["Rowdies", "display"], ["Rye", "display"], ["Sancreek", "display"], ["Seaweed Script", "display"], ["Shrikhand", "display"], ["Sigmar", "display"], ["Sigmar One", "display"], ["Six Caps", "display"], ["Smokum", "display"], ["Special Elite", "display"], ["Spicy Rice", "display"], ["Squada One", "display"], ["Stardos Stencil", "display"], ["Syncopate", "display"], ["Trade Winds", "display"], ["Train One", "display"], ["Trochut", "display"], ["Tulpen One", "display"], ["Uncial Antiqua", "display"], ["Wallpoet", "display"], ["Warnes", "display"], ["Yeseva One", "display"], ["ZCOOL KuaiLe", "display"], ["Impact", "display"], ["Comic Sans MS", "display"], ["Dancing Script", "handwriting"], ["Pacifico", "handwriting"], ["Caveat", "handwriting"], ["Satisfy", "handwriting"], ["Great Vibes", "handwriting"], ["Indie Flower", "handwriting"], ["Shadows Into Light", "handwriting"], ["Amatic SC", "handwriting"], ["Patrick Hand", "handwriting"], ["Courgette", "handwriting"], ["Sacramento", "handwriting"], ["Kalam", "handwriting"], ["Cookie", "handwriting"], ["Kaushan Script", "handwriting"], ["Handlee", "handwriting"], ["Yellowtail", "handwriting"], ["Tangerine", "handwriting"], ["Allura", "handwriting"], ["Alex Brush", "handwriting"], ["Parisienne", "handwriting"], ["Architects Daughter", "handwriting"], ["Bad Script", "handwriting"], ["Berkshire Swash", "handwriting"], ["Bilbo", "handwriting"], ["Bilbo Swash Caps", "handwriting"], ["Calligraffitti", "handwriting"], ["Caveat Brush", "handwriting"], ["Cedarville Cute", "handwriting"], ["Covered By Your Grace", "handwriting"], ["Damion", "handwriting"], ["Dawning of a New Day", "handwriting"], ["Delius", "handwriting"], ["Devonshire", "handwriting"], ["Dr Sugiyama", "handwriting"], ["Engagement", "handwriting"], ["Euphoria Script", "handwriting"], ["Fondamento", "handwriting"], ["Gloria Hallelujah", "handwriting"], ["Grand Hotel", "handwriting"], ["Herr Von Muellerhoff", "handwriting"]];
  const SYSTEM_FONTS = new Set(['Arial','Helvetica','Verdana','Tahoma','Trebuchet MS','Segoe UI','system-ui','sans-serif','Georgia','Times New Roman','Palatino','Garamond','Bookman','serif','Impact','Comic Sans MS','Courier New','Consolas','Monaco','monospace']);
  const loadedFontSet = new Set();

  const CYRILLIC_FONTS = new Set([
    'Roboto','Open Sans','Inter','Montserrat','Lato','Noto Sans','Noto Serif','Oswald','Raleway','Nunito',
    'Ubuntu','Rubik','Work Sans','Nunito Sans','Fira Sans','DM Sans','Mulish','Manrope','IBM Plex Sans',
    'PT Sans','PT Serif','Playfair Display','Merriweather','Lora','Cormorant Garamond','Bitter','EB Garamond',
    'Arimo','Tinos','Comfortaa','Caveat','Pacifico','Lobster','Bad Script','Marck Script','Poiret One',
    'Russo One','Press Start 2P','JetBrains Mono','Fira Code','Roboto Mono','Ubuntu Mono','Anonymous Pro',
    'Kelly Slab','Neucha','Pangolin','Yeseva One','Forum','Oranienbaum','Gabriela','Kurale','Balsamiq Sans',
    'Jura','Cuprum','El Messiri','Philosopher','Play','Amatic SC','Didact Gothic','Exo 2','Fira Sans Condensed',
    'Golos Text','M PLUS 1p','M PLUS Rounded 1c','Overpass','Plus Jakarta Sans','Podkova','Prata',
    'Roboto Condensed','Roboto Slab','Scada','Seymour One','Sofia Sans','Source Sans 3','Source Serif 4',
    'Space Grotesk','Spectral','Tenor Sans','Vollkorn','Yanone Kaffeesatz','Cormorant','Fira Sans Extra Condensed',
    'Noto Sans Display','Noto Serif Display','PT Mono','PT Sans Caption','PT Sans Narrow','PT Serif Caption',
    'Arsenal','Bellota','Bellota Text','Bona Nova','Brygada 1918','Cormorant Infant','Cormorant SC',
    'Dela Gothic One','DotGothic16','Geologica','Hachi Maru Pop','IBM Plex Mono','Inconsolata','Istok Web',
    'Ledger','Literata','Marmelad','Montserrat Alternates','Old Standard TT','Pattaya','Piazzolla','Reggae One',
    'Rubik Mono One','Ruda','Shanti','Source Code Pro','Stalinist One','Stick','Train One','Unbounded',
    'Arial','Helvetica','Verdana','Tahoma','Trebuchet MS','Segoe UI','system-ui','sans-serif',
    'Georgia','Times New Roman','Palatino','Garamond','Bookman','serif','Impact','Comic Sans MS',
    'Courier New','Consolas','Monaco','monospace'
  ]);

  function loadGoogleFont(name) {
    if (!name || SYSTEM_FONTS.has(name) || loadedFontSet.has(name) || !navigator.onLine) return;
    loadedFontSet.add(name);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name).replace(/%20/g, '+') + ':ital,wght@0,400;0,700;1,400&display=swap';
    link.onload = () => {
      if (document.fonts) {
        document.fonts.load('16px "' + name + '"').then(() => { if (state.pendingTextPos) { renderLiveTextPreview(); $('textToolArea')?.focus({ preventScroll: true }); } }).catch(() => {});
      }
      if (state.pendingTextPos) { renderLiveTextPreview(); $('textToolArea')?.focus({ preventScroll: true }); }
    };
    document.head.appendChild(link);
  }

  function fontStackFor(name, cat) {
    if (SYSTEM_FONTS.has(name)) {
      if (name === 'Impact') return 'Impact, "Arial Black", sans-serif';
      if (name === 'Comic Sans MS') return '"Comic Sans MS", cursive, sans-serif';
      return name;
    }
    const fb = cat === 'serif' ? 'Georgia, "Times New Roman", serif'
      : cat === 'mono' ? '"Courier New", Consolas, monospace'
      : cat === 'handwriting' ? '"Comic Sans MS", "Segoe Print", cursive'
      : cat === 'display' ? 'Impact, "Arial Black", sans-serif'
      : 'system-ui, Arial, sans-serif';
    return `"${name}", ${fb}`;
  }

  async function initFontPicker() {
    const btn = $('btnFontPicker');
    const pop = $('fontPickerPopover');
    const search = $('fontSearchInput');
    const listEl = $('fontPickerList');
    const labelEl = $('fontPickerLabel');
    const hiddenInput = $('optFontFamily');
    if (!btn || !pop) return;

    let currentFont = (await Storage.getSetting('selectedFont')) || 'Roboto';
    let favFonts = new Set((await Storage.getSetting('favFonts')) || ['Roboto', 'Montserrat', 'Playfair Display', 'Bebas Neue', 'JetBrains Mono']);
    let activeCat = 'all';

    function selectFont(name, cat) {
      currentFont = name;
      loadGoogleFont(name);
      const stack = fontStackFor(name, cat);
      hiddenInput.value = stack;
      labelEl.textContent = name;
      labelEl.style.fontFamily = stack;
      Storage.setSetting('selectedFont', name);
      if ($('textToolArea')) $('textToolArea').style.fontFamily = stack;
      if (state.pendingTextPos) { renderLiveTextPreview(); $('textToolArea')?.focus({ preventScroll: true }); }
    }

    const initialObj = POPULAR_600_FONTS.find(f => f[0] === currentFont) || POPULAR_600_FONTS[0];
    selectFont(initialObj[0], initialObj[1]);

    function renderFonts() {
      const q = (search.value || '').trim().toLowerCase();
      const filtered = POPULAR_600_FONTS.filter(([name, cat]) => {
        if (activeCat === 'fav' && !favFonts.has(name)) return false;
        if (activeCat === 'cyr' && !CYRILLIC_FONTS.has(name)) return false;
        if (activeCat !== 'all' && activeCat !== 'fav' && activeCat !== 'cyr' && cat !== activeCat) return false;
        if (q && !name.toLowerCase().includes(q)) return false;
        return true;
      });
      const cap = q ? filtered : filtered.slice(0, 150);
      listEl.innerHTML = '';
      if (!cap.length) {
        listEl.innerHTML = '<div style="padding:14px;text-align:center;color:var(--text-muted);font-size:11px;">Шрифты не найдены</div>';
        return;
      }
      const frag = document.createDocumentFragment();
      cap.forEach(([name, cat], idx) => {
        if (idx < 25) loadGoogleFont(name);
        const row = document.createElement('div');
        row.className = 'font-item' + (name === currentFont ? ' active' : '');
        const stack = fontStackFor(name, cat);
        row.innerHTML = `
          <div class="font-item-main">
            <span class="font-item-name" style="font-family:${stack};">${name}</span>
            <span class="font-item-preview" style="font-family:${stack};">Аа Бб · Hello 123</span>
            <span class="font-item-cat">${cat}${CYRILLIC_FONTS.has(name) ? ' · Все языки' : ''}</span>
          </div>
          <button type="button" class="font-fav-btn ${favFonts.has(name) ? 'fav' : ''}" title="В избранное">★</button>
        `;
        row.addEventListener('mouseenter', () => loadGoogleFont(name));
        row.addEventListener('click', (e) => {
          if (e.target.closest('.font-fav-btn')) {
            if (favFonts.has(name)) favFonts.delete(name); else favFonts.add(name);
            Storage.setSetting('favFonts', Array.from(favFonts));
            renderFonts();
            return;
          }
          selectFont(name, cat);
          pop.classList.remove('open');
        });
        frag.appendChild(row);
      });
      if (filtered.length > cap.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'pro-btn';
        more.style.margin = '6px';
        more.textContent = `Показать все (${filtered.length})`;
        more.addEventListener('click', () => {
          listEl.innerHTML = '';
          const f2 = document.createDocumentFragment();
          filtered.forEach(([name, cat]) => {
            const row = document.createElement('div');
            row.className = 'font-item' + (name === currentFont ? ' active' : '');
            const stack = fontStackFor(name, cat);
            row.innerHTML = `<div class="font-item-main"><span class="font-item-name" style="font-family:${stack};">${name}</span><span class="font-item-preview" style="font-family:${stack};">Аа Бб · Hello 123</span><span class="font-item-cat">${cat}${CYRILLIC_FONTS.has(name) ? ' · Все языки' : ''}</span></div><button type="button" class="font-fav-btn ${favFonts.has(name) ? 'fav' : ''}">★</button>`;
            row.addEventListener('mouseenter', () => loadGoogleFont(name));
            row.addEventListener('click', (e) => {
              if (e.target.closest('.font-fav-btn')) {
                if (favFonts.has(name)) favFonts.delete(name); else favFonts.add(name);
                Storage.setSetting('favFonts', Array.from(favFonts));
                renderFonts();
                return;
              }
              loadGoogleFont(name);
              selectFont(name, cat);
              pop.classList.remove('open');
            });
            f2.appendChild(row);
          });
          listEl.appendChild(f2);
        });
        frag.appendChild(more);
      }
      listEl.appendChild(frag);
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const rect = btn.getBoundingClientRect();
      pop.style.left = Math.min(rect.left, window.innerWidth - 332) + 'px';
      pop.style.top = (rect.bottom + 4) + 'px';
      pop.classList.toggle('open');
      if (pop.classList.contains('open')) { renderFonts(); search.focus(); }
    });
    search.addEventListener('input', renderFonts);
    $('fontCatPills').querySelectorAll('.font-cat-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        $('fontCatPills').querySelectorAll('.font-cat-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        activeCat = pill.dataset.fcat;
        renderFonts();
      });
    });
    document.addEventListener('pointerdown', (e) => {
      if (pop.classList.contains('open') && !pop.contains(e.target) && !btn.contains(e.target)) pop.classList.remove('open');
    });
  }

  // ===== VELORA: UI CUSTOMIZATION (50 PRESETS + FULL FREEDOM) =====
  const UI_PRESETS = [{"id": "velora-default", "name": "Velora Studio (По умолчанию)", "cat": "Профессиональные", "vars": {"--bg-void": "#0c0c0e", "--bg-panel": "#151518", "--bg-surface": "#1c1c21", "--bg-elevated": "#24242b", "--border": "#2a2a32", "--text-main": "#e6e6ec", "--text-muted": "#9393a3", "--purple": "#7c5cff", "--green": "#10b981", "--radius": "4px"}}, {"id": "ps-dark", "name": "Photoshop Dark", "cat": "Профессиональные", "vars": {"--bg-void": "#1e1e1e", "--bg-panel": "#2b2b2b", "--bg-surface": "#323232", "--bg-elevated": "#3d3d3d", "--border": "#454545", "--text-main": "#e8e8e8", "--text-muted": "#a0a0a0", "--purple": "#2680eb", "--green": "#2d9d78", "--radius": "3px"}}, {"id": "ps-midnight", "name": "Photoshop Midnight", "cat": "Профессиональные", "vars": {"--bg-void": "#121316", "--bg-panel": "#1a1b20", "--bg-surface": "#22242b", "--bg-elevated": "#2c2f38", "--border": "#353945", "--text-main": "#e4e7ef", "--text-muted": "#8f96a8", "--purple": "#3b82f6", "--green": "#10b981", "--radius": "3px"}}, {"id": "krita-dark", "name": "Krita Dark", "cat": "Профессиональные", "vars": {"--bg-void": "#222222", "--bg-panel": "#313131", "--bg-surface": "#3a3a3a", "--bg-elevated": "#454545", "--border": "#505050", "--text-main": "#e6e6e6", "--text-muted": "#9f9f9f", "--purple": "#3daee9", "--green": "#27ae60", "--radius": "2px"}}, {"id": "krita-neutral", "name": "Krita Neutral Gray", "cat": "Профессиональные", "vars": {"--bg-void": "#3c3c3c", "--bg-panel": "#474747", "--bg-surface": "#525252", "--bg-elevated": "#5e5e5e", "--border": "#686868", "--text-main": "#f2f2f2", "--text-muted": "#c8c8c8", "--purple": "#4da6ff", "--green": "#2ecc71", "--radius": "2px"}}, {"id": "blender-dark", "name": "Blender Studio", "cat": "Профессиональные", "vars": {"--bg-void": "#1d1d1d", "--bg-panel": "#282828", "--bg-surface": "#303030", "--bg-elevated": "#3d3d3d", "--border": "#474747", "--text-main": "#e5e5e5", "--text-muted": "#9d9d9d", "--purple": "#4772b3", "--green": "#5680c2", "--radius": "4px"}}, {"id": "csp-slate", "name": "Clip Studio Slate", "cat": "Профессиональные", "vars": {"--bg-void": "#1c1e22", "--bg-panel": "#26292e", "--bg-surface": "#2f333a", "--bg-elevated": "#3a3f47", "--border": "#444a54", "--text-main": "#eceff4", "--text-muted": "#9aa2b1", "--purple": "#5e81ac", "--green": "#88c0d0", "--radius": "3px"}}, {"id": "figma-charcoal", "name": "Figma Charcoal", "cat": "Профессиональные", "vars": {"--bg-void": "#181818", "--bg-panel": "#222222", "--bg-surface": "#2c2c2c", "--bg-elevated": "#383838", "--border": "#404040", "--text-main": "#ffffff", "--text-muted": "#a3a3a3", "--purple": "#0d99ff", "--green": "#14ae5c", "--radius": "6px"}}, {"id": "davinci-carbon", "name": "DaVinci Carbon", "cat": "Профессиональные", "vars": {"--bg-void": "#141416", "--bg-panel": "#1d1d21", "--bg-surface": "#25252b", "--bg-elevated": "#2f2f37", "--border": "#383842", "--text-main": "#e2e2e8", "--text-muted": "#8e8e9c", "--purple": "#e67e22", "--green": "#2ecc71", "--radius": "3px"}}, {"id": "affinity-graphite", "name": "Affinity Graphite", "cat": "Профессиональные", "vars": {"--bg-void": "#19191b", "--bg-panel": "#232326", "--bg-surface": "#2c2c30", "--bg-elevated": "#36363b", "--border": "#404047", "--text-main": "#e8e8ed", "--text-muted": "#9898a6", "--purple": "#8b5cf6", "--green": "#06b6d4", "--radius": "4px"}}, {"id": "amoled-black", "name": "AMOLED Pure Black", "cat": "Тёмные", "vars": {"--bg-void": "#000000", "--bg-panel": "#08080a", "--bg-surface": "#111115", "--bg-elevated": "#191920", "--border": "#22222c", "--text-main": "#f2f2f7", "--text-muted": "#8a8a9e", "--purple": "#7c5cff", "--green": "#10b981", "--radius": "4px"}}, {"id": "obsidian-violet", "name": "Obsidian Violet", "cat": "Тёмные", "vars": {"--bg-void": "#0e0c14", "--bg-panel": "#15121e", "--bg-surface": "#1d1929", "--bg-elevated": "#272236", "--border": "#322b45", "--text-main": "#ede9fe", "--text-muted": "#a78bfa", "--purple": "#9333ea", "--green": "#10b981", "--radius": "6px"}}, {"id": "emerald-night", "name": "Emerald Night", "cat": "Тёмные", "vars": {"--bg-void": "#09100d", "--bg-panel": "#0f1a15", "--bg-surface": "#15241d", "--bg-elevated": "#1d3128", "--border": "#264034", "--text-main": "#ecfdf5", "--text-muted": "#86efac", "--purple": "#10b981", "--green": "#34d399", "--radius": "5px"}}, {"id": "deep-ocean", "name": "Deep Ocean", "cat": "Тёмные", "vars": {"--bg-void": "#09111a", "--bg-panel": "#0f1b29", "--bg-surface": "#152436", "--bg-elevated": "#1d3147", "--border": "#263f5c", "--text-main": "#e0f2fe", "--text-muted": "#7dd3fc", "--purple": "#0284c7", "--green": "#14b8a6", "--radius": "5px"}}, {"id": "nord-dark", "name": "Nordic Frost", "cat": "Тёмные", "vars": {"--bg-void": "#242933", "--bg-panel": "#2e3440", "--bg-surface": "#3b4252", "--bg-elevated": "#434c5e", "--border": "#4c566a", "--text-main": "#eceff4", "--text-muted": "#d8dee9", "--purple": "#88c0d0", "--green": "#a3be8c", "--radius": "4px"}}, {"id": "dracula", "name": "Dracula Studio", "cat": "Тёмные", "vars": {"--bg-void": "#1e1f29", "--bg-panel": "#282a36", "--bg-surface": "#313444", "--bg-elevated": "#3d4054", "--border": "#44475a", "--text-main": "#f8f8f2", "--text-muted": "#bd93f9", "--purple": "#ff79c6", "--green": "#50fa7b", "--radius": "5px"}}, {"id": "tokyo-night", "name": "Tokyo Night", "cat": "Тёмные", "vars": {"--bg-void": "#16161e", "--bg-panel": "#1a1b26", "--bg-surface": "#24283b", "--bg-elevated": "#2f354d", "--border": "#3b4261", "--text-main": "#c0caf5", "--text-muted": "#7aa2f7", "--purple": "#bb9af7", "--green": "#9ece6a", "--radius": "5px"}}, {"id": "catppuccin-mocha", "name": "Catppuccin Mocha", "cat": "Тёмные", "vars": {"--bg-void": "#181825", "--bg-panel": "#1e1e2e", "--bg-surface": "#27273a", "--bg-elevated": "#313244", "--border": "#45475a", "--text-main": "#cdd6f4", "--text-muted": "#a6adc8", "--purple": "#cba6f7", "--green": "#a6e3a1", "--radius": "6px"}}, {"id": "monokai-pro", "name": "Monokai Pro", "cat": "Тёмные", "vars": {"--bg-void": "#19181a", "--bg-panel": "#221f22", "--bg-surface": "#2d2a2e", "--bg-elevated": "#383539", "--border": "#464247", "--text-main": "#fcfcfa", "--text-muted": "#939293", "--purple": "#ab9df2", "--green": "#a9dc76", "--radius": "4px"}}, {"id": "gruvbox-dark", "name": "Gruvbox Warm", "cat": "Тёмные", "vars": {"--bg-void": "#1d2021", "--bg-panel": "#282828", "--bg-surface": "#32302f", "--bg-elevated": "#3c3836", "--border": "#504945", "--text-main": "#ebdbb2", "--text-muted": "#a89984", "--purple": "#d3869b", "--green": "#b8bb26", "--radius": "3px"}}, {"id": "one-dark", "name": "One Dark Pro", "cat": "Тёмные", "vars": {"--bg-void": "#1e2127", "--bg-panel": "#23272e", "--bg-surface": "#282c34", "--bg-elevated": "#323842", "--border": "#3e4451", "--text-main": "#abb2bf", "--text-muted": "#7f848e", "--purple": "#c678dd", "--green": "#98c379", "--radius": "4px"}}, {"id": "solarized-dark", "name": "Solarized Dark", "cat": "Тёмные", "vars": {"--bg-void": "#00212b", "--bg-panel": "#002b36", "--bg-surface": "#073642", "--bg-elevated": "#0d4352", "--border": "#175263", "--text-main": "#eee8d5", "--text-muted": "#93a1a1", "--purple": "#268bd2", "--green": "#2aa198", "--radius": "3px"}}, {"id": "cyberpunk", "name": "Cyberpunk 2077", "cat": "Неон и Кибер", "vars": {"--bg-void": "#0d0914", "--bg-panel": "#150e20", "--bg-surface": "#1e142e", "--bg-elevated": "#291b3e", "--border": "#3c2459", "--text-main": "#fef08a", "--text-muted": "#c084fc", "--purple": "#f43f5e", "--green": "#22d3ee", "--radius": "2px"}}, {"id": "synthwave-84", "name": "Synthwave 84", "cat": "Неон и Кибер", "vars": {"--bg-void": "#171126", "--bg-panel": "#211836", "--bg-surface": "#2a1f45", "--bg-elevated": "#362759", "--border": "#4a3378", "--text-main": "#f8e8ff", "--text-muted": "#ff7edb", "--purple": "#ff4ecd", "--green": "#36f9f6", "--radius": "6px"}}, {"id": "matrix-term", "name": "Matrix Terminal", "cat": "Неон и Кибер", "vars": {"--bg-void": "#030a04", "--bg-panel": "#061408", "--bg-surface": "#0a1f0d", "--bg-elevated": "#102b14", "--border": "#18401e", "--text-main": "#bbf7d0", "--text-muted": "#4ade80", "--purple": "#22c55e", "--green": "#10b981", "--radius": "2px"}}, {"id": "laser-magenta", "name": "Laser Magenta", "cat": "Неон и Кибер", "vars": {"--bg-void": "#120814", "--bg-panel": "#1b0d20", "--bg-surface": "#25122c", "--bg-elevated": "#32183b", "--border": "#452152", "--text-main": "#fae8ff", "--text-muted": "#e879f9", "--purple": "#ec4899", "--green": "#06b6d4", "--radius": "6px"}}, {"id": "electric-cyan", "name": "Electric Cyan", "cat": "Неон и Кибер", "vars": {"--bg-void": "#061016", "--bg-panel": "#0b1a24", "--bg-surface": "#102533", "--bg-elevated": "#163245", "--border": "#1f445e", "--text-main": "#ecfeff", "--text-muted": "#67e8f9", "--purple": "#06b6d4", "--green": "#10b981", "--radius": "4px"}}, {"id": "ultraviolet", "name": "Ultraviolet Glow", "cat": "Неон и Кибер", "vars": {"--bg-void": "#090714", "--bg-panel": "#100d21", "--bg-surface": "#181330", "--bg-elevated": "#221b42", "--border": "#31275c", "--text-main": "#f3e8ff", "--text-muted": "#a855f7", "--purple": "#8b5cf6", "--green": "#38bdf8", "--radius": "8px"}}, {"id": "toxic-lime", "name": "Toxic Lime", "cat": "Неон и Кибер", "vars": {"--bg-void": "#0b0e08", "--bg-panel": "#12170d", "--bg-surface": "#1a2113", "--bg-elevated": "#232d19", "--border": "#303d22", "--text-main": "#ecfccb", "--text-muted": "#a3e635", "--purple": "#84cc16", "--green": "#22c55e", "--radius": "4px"}}, {"id": "crimson-pulse", "name": "Crimson Pulse", "cat": "Неон и Кибер", "vars": {"--bg-void": "#14080a", "--bg-panel": "#1f0d10", "--bg-surface": "#2b1216", "--bg-elevated": "#38181d", "--border": "#4a2026", "--text-main": "#ffe4e6", "--text-muted": "#fda4af", "--purple": "#ef4444", "--green": "#f59e0b", "--radius": "4px"}}, {"id": "arcade-sunset", "name": "Arcade Sunset", "cat": "Неон и Кибер", "vars": {"--bg-void": "#180d14", "--bg-panel": "#24141d", "--bg-surface": "#301b27", "--bg-elevated": "#3d2332", "--border": "#522e42", "--text-main": "#fff1f2", "--text-muted": "#fb7185", "--purple": "#f97316", "--green": "#eab308", "--radius": "6px"}}, {"id": "vaporwave", "name": "Vaporwave Night", "cat": "Неон и Кибер", "vars": {"--bg-void": "#130f26", "--bg-panel": "#1c1638", "--bg-surface": "#251e4a", "--bg-elevated": "#30275e", "--border": "#40347a", "--text-main": "#fdf2f8", "--text-muted": "#f472b6", "--purple": "#c084fc", "--green": "#2dd4bf", "--radius": "8px"}}, {"id": "light-studio", "name": "Light Studio", "cat": "Светлые", "vars": {"--bg-void": "#e4e4e9", "--bg-panel": "#f4f4f6", "--bg-surface": "#ffffff", "--bg-elevated": "#ebebf0", "--border": "#d4d4dc", "--text-main": "#18181b", "--text-muted": "#52525b", "--purple": "#6d28d9", "--green": "#059669", "--radius": "4px"}}, {"id": "paper-white", "name": "Paper White", "cat": "Светлые", "vars": {"--bg-void": "#eae7e1", "--bg-panel": "#f6f4f0", "--bg-surface": "#ffffff", "--bg-elevated": "#efece6", "--border": "#dcd7ce", "--text-main": "#1f1d1a", "--text-muted": "#666159", "--purple": "#7c5cff", "--green": "#10b981", "--radius": "5px"}}, {"id": "warm-parchment", "name": "Warm Parchment", "cat": "Светлые", "vars": {"--bg-void": "#e8dfd1", "--bg-panel": "#f3ede2", "--bg-surface": "#faf6ef", "--bg-elevated": "#ece3d5", "--border": "#d6cab8", "--text-main": "#2c241b", "--text-muted": "#736352", "--purple": "#b45309", "--green": "#0d9488", "--radius": "4px"}}, {"id": "apple-light", "name": "macOS Light", "cat": "Светлые", "vars": {"--bg-void": "#e5e5ea", "--bg-panel": "#f2f2f7", "--bg-surface": "#ffffff", "--bg-elevated": "#e9e9ef", "--border": "#d1d1d6", "--text-main": "#1c1c1e", "--text-muted": "#636366", "--purple": "#007aff", "--green": "#34c759", "--radius": "8px"}}, {"id": "nord-light", "name": "Nord Light", "cat": "Светлые", "vars": {"--bg-void": "#d8dee9", "--bg-panel": "#e5e9f0", "--bg-surface": "#eceff4", "--bg-elevated": "#dde3ec", "--border": "#c4cddb", "--text-main": "#2e3440", "--text-muted": "#4c566a", "--purple": "#5e81ac", "--green": "#a3be8c", "--radius": "4px"}}, {"id": "solarized-light", "name": "Solarized Light", "cat": "Светлые", "vars": {"--bg-void": "#eee8d5", "--bg-panel": "#fdf6e3", "--bg-surface": "#f5efdc", "--bg-elevated": "#e8e1cd", "--border": "#d3cbb7", "--text-main": "#073642", "--text-muted": "#586e75", "--purple": "#268bd2", "--green": "#2aa198", "--radius": "3px"}}, {"id": "catppuccin-latte", "name": "Catppuccin Latte", "cat": "Светлые", "vars": {"--bg-void": "#dce0e8", "--bg-panel": "#e6e9ef", "--bg-surface": "#eff1f5", "--bg-elevated": "#ccd0da", "--border": "#bcc0cc", "--text-main": "#4c4f69", "--text-muted": "#6c6f85", "--purple": "#8839ef", "--green": "#40a02b", "--radius": "6px"}}, {"id": "mint-daylight", "name": "Mint Daylight", "cat": "Светлые", "vars": {"--bg-void": "#dcfce7", "--bg-panel": "#ecfdf5", "--bg-surface": "#ffffff", "--bg-elevated": "#d1fae5", "--border": "#a7f3d0", "--text-main": "#064e3b", "--text-muted": "#047857", "--purple": "#059669", "--green": "#0284c7", "--radius": "6px"}}, {"id": "lavender-mist", "name": "Lavender Mist", "cat": "Светлые", "vars": {"--bg-void": "#ede9fe", "--bg-panel": "#f5f3ff", "--bg-surface": "#ffffff", "--bg-elevated": "#e4ddff", "--border": "#c4b5fd", "--text-main": "#2e1065", "--text-muted": "#6d28d9", "--purple": "#7c3aed", "--green": "#10b981", "--radius": "8px"}}, {"id": "sketchbook-cream", "name": "Sketchbook Cream", "cat": "Светлые", "vars": {"--bg-void": "#e5e0d8", "--bg-panel": "#f0ece4", "--bg-surface": "#faf8f4", "--bg-elevated": "#e8e2d8", "--border": "#cfc8bc", "--text-main": "#26231f", "--text-muted": "#6b655c", "--purple": "#4f46e5", "--green": "#16a34a", "--radius": "5px"}}, {"id": "sakura", "name": "Sakura Blossom", "cat": "Арт и Монохром", "vars": {"--bg-void": "#1a1016", "--bg-panel": "#24161e", "--bg-surface": "#2e1d27", "--bg-elevated": "#3b2532", "--border": "#4d3142", "--text-main": "#fce7f3", "--text-muted": "#f9a8d4", "--purple": "#ec4899", "--green": "#34d399", "--radius": "8px"}}, {"id": "matcha", "name": "Matcha Tea", "cat": "Арт и Монохром", "vars": {"--bg-void": "#121712", "--bg-panel": "#1a211a", "--bg-surface": "#222b22", "--bg-elevated": "#2c382c", "--border": "#394739", "--text-main": "#ecfdf5", "--text-muted": "#a7f3d0", "--purple": "#84cc16", "--green": "#10b981", "--radius": "6px"}}, {"id": "terracotta", "name": "Terracotta Clay", "cat": "Арт и Монохром", "vars": {"--bg-void": "#1a110e", "--bg-panel": "#241814", "--bg-surface": "#2e1f1a", "--bg-elevated": "#3b2822", "--border": "#4d352d", "--text-main": "#ffedd5", "--text-muted": "#fdba74", "--purple": "#ea580c", "--green": "#14b8a6", "--radius": "5px"}}, {"id": "midnight-gold", "name": "Midnight Gold", "cat": "Арт и Монохром", "vars": {"--bg-void": "#0d0c0a", "--bg-panel": "#171510", "--bg-surface": "#211e17", "--bg-elevated": "#2b271e", "--border": "#3b3528", "--text-main": "#fef3c7", "--text-muted": "#fcd34d", "--purple": "#d97706", "--green": "#10b981", "--radius": "4px"}}, {"id": "copper-bronze", "name": "Copper Bronze", "cat": "Арт и Монохром", "vars": {"--bg-void": "#14100e", "--bg-panel": "#1e1815", "--bg-surface": "#28201c", "--bg-elevated": "#332924", "--border": "#453730", "--text-main": "#fde6d8", "--text-muted": "#dba588", "--purple": "#c2410c", "--green": "#2dd4bf", "--radius": "4px"}}, {"id": "ink-mono", "name": "Ink Monochrome", "cat": "Арт и Монохром", "vars": {"--bg-void": "#0d0d0d", "--bg-panel": "#171717", "--bg-surface": "#212121", "--bg-elevated": "#2b2b2b", "--border": "#383838", "--text-main": "#f5f5f5", "--text-muted": "#a3a3a3", "--purple": "#d4d4d4", "--green": "#737373", "--radius": "2px"}}, {"id": "blueprint-cad", "name": "Blueprint CAD", "cat": "Арт и Монохром", "vars": {"--bg-void": "#071426", "--bg-panel": "#0b1e38", "--bg-surface": "#10294a", "--bg-elevated": "#163661", "--border": "#214b82", "--text-main": "#e0f2fe", "--text-muted": "#7dd3fc", "--purple": "#38bdf8", "--green": "#22d3ee", "--radius": "2px"}}, {"id": "high-contrast", "name": "High Contrast", "cat": "Арт и Монохром", "vars": {"--bg-void": "#000000", "--bg-panel": "#0a0a0a", "--bg-surface": "#141414", "--bg-elevated": "#242424", "--border": "#ffffff", "--text-main": "#ffffff", "--text-muted": "#e5e5e5", "--purple": "#facc15", "--green": "#22c55e", "--radius": "0px"}}];
  const DEFAULT_UI_CONFIG = {
    presetId: 'velora-default',
    vars: { ...UI_PRESETS[0].vars, '--rightbar-w': '276px', '--font': 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
    fontSize: 12,
    toolbarSide: 'left',
    panelsSide: 'right',
    toolbar2Col: false,
    swapPanels: false,
    density: 'standard',
    canvasBackdrop: 'checker',
    showMenubar: true,
    showOptionsbar: true,
    showStatusbar: true,
    showZoomHud: true,
    glassPanels: false,
    customCss: '',
    startupBg: 'transparent',
    startupSize: '1280x720'
  };

  function hexToRgba(hex, alpha) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    if (!m) return `rgba(124,92,255,${alpha})`;
    return `rgba(${parseInt(m[1],16)},${parseInt(m[2],16)},${parseInt(m[3],16)},${alpha})`;
  }

  function adjustHex(hex, amt) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    if (!m) return hex;
    const f = (v) => clamp(parseInt(v, 16) + amt, 0, 255).toString(16).padStart(2, '0');
    return '#' + f(m[1]) + f(m[2]) + f(m[3]);
  }

  let activeUiConfig = JSON.parse(JSON.stringify(DEFAULT_UI_CONFIG));
  let userUiPresets = [];

  function applyUiConfig(cfg) {
    activeUiConfig = cfg;
    const root = document.documentElement;
    const v = cfg.vars || {};
    Object.entries(v).forEach(([k, val]) => root.style.setProperty(k, val));
    if (v['--bg-elevated']) root.style.setProperty('--bg-hover', adjustHex(v['--bg-elevated'], 12));
    if (v['--border']) root.style.setProperty('--border-strong', adjustHex(v['--border'], 16));
    if (v['--purple']) {
      root.style.setProperty('--purple-hover', adjustHex(v['--purple'], -18));
      root.style.setProperty('--purple-soft', hexToRgba(v['--purple'], 0.16));
    }
    if (v['--green']) root.style.setProperty('--green-soft', hexToRgba(v['--green'], 0.15));
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme && v['--bg-void']) metaTheme.setAttribute('content', v['--bg-void']);
    document.body.style.fontSize = (cfg.fontSize || 12) + 'px';

    const app = $('app');
    app.classList.remove('panels-left', 'toolbar-right', 'swap-sides', 'right-collapsed', 'toolbar-2col', 'panels-swapped', 'hide-menubar', 'hide-optionsbar', 'hide-statusbar', 'hide-toolbar', 'hide-zoomhud', 'density-compact', 'density-spacious', 'glass-panels');
    if (cfg.toolbarSide === 'right' && cfg.panelsSide === 'left') app.classList.add('swap-sides');
    else if (cfg.toolbarSide === 'right') app.classList.add('toolbar-right');
    else if (cfg.panelsSide === 'left') app.classList.add('panels-left');

    if (cfg.toolbarSide === 'hidden') app.classList.add('hide-toolbar');
    if (cfg.panelsSide === 'hidden') app.classList.add('right-collapsed');
    if (cfg.toolbar2Col && cfg.toolbarSide !== 'hidden') app.classList.add('toolbar-2col');
    if (cfg.swapPanels) app.classList.add('panels-swapped');
    if (!cfg.showMenubar) app.classList.add('hide-menubar');
    if (!cfg.showOptionsbar) app.classList.add('hide-optionsbar');
    if (!cfg.showStatusbar) app.classList.add('hide-statusbar');
    if (!cfg.showZoomHud) app.classList.add('hide-zoomhud');
    if (cfg.density === 'compact') app.classList.add('density-compact');
    if (cfg.density === 'spacious') app.classList.add('density-spacious');
    if (cfg.glassPanels) app.classList.add('glass-panels');

    const stage = $('canvasStage');
    if (stage) {
      if (cfg.canvasBackdrop === 'dark') stage.style.background = '#141418';
      else if (cfg.canvasBackdrop === 'light') stage.style.background = '#f0f0f4';
      else stage.style.background = '';
    }

    let styleEl = document.getElementById('veloraCustomCss');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'veloraCustomCss';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = cfg.customCss || '';

    Storage.setSetting('uiConfig', cfg);
    try { localStorage.setItem('velora_ui_config', JSON.stringify(cfg)); } catch (_) {}
    requestAnimationFrame(() => applyViewportTransform());
  }

  async function initUiCustomization() {
    let saved = null;
    try { const raw = localStorage.getItem('velora_ui_config'); if (raw) saved = JSON.parse(raw); } catch (_) {}
    if (!saved) saved = await Storage.getSetting('uiConfig');
    if (saved) activeUiConfig = { ...DEFAULT_UI_CONFIG, ...saved, vars: { ...DEFAULT_UI_CONFIG.vars, ...(saved.vars || {}) } };
    userUiPresets = (await Storage.getSetting('userUiPresets')) || [];
    applyUiConfig(activeUiConfig);

    const modalBtn = $('btnUiCustomModal');
    if (modalBtn) modalBtn.addEventListener('click', () => { syncUiCustomControls(); renderUiPresets(); openModal('modalUiCustom'); });
    const guideFromAbout = $('btnOpenGuideFromAbout');
    if (guideFromAbout) guideFromAbout.addEventListener('click', () => { closeModal('modalAbout'); openModal('modalGuide'); renderGuideLesson(); });
    const uiFromAbout = $('btnOpenUiFromAbout');
    if (uiFromAbout) uiFromAbout.addEventListener('click', () => { closeModal('modalAbout'); if (window._veloraSyncUi) window._veloraSyncUi(); openModal('modalUiCustom'); });

    // Interactive Learning Center & UI Spotlight Tour
    const GUIDE_STORAGE_KEY = 'velora_guide_done_v1';
    let currentLessonIdx = 0;
    let doneLessons = new Set();
    try { doneLessons = new Set(JSON.parse(localStorage.getItem(GUIDE_STORAGE_KEY) || '[]')); } catch {}

    const LESSONS = [
      {
        title: '1. Холст, фон и первый слой',
        html: `
          <strong style="color:var(--purple);font-size:13px;">Быстрый старт работы с холстом</strong>
          <div>При создании нового проекта Velora автоматически создаёт два слоя: нижний слой <b>«Фон»</b> (с выбранным в настройках цветом) и пустой <b>«Слой 1»</b> поверх него, чтобы вы сразу рисовали на отдельном слое.</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;">
            <span class="preset-chip"><b>Пробел + перетаскивание</b> — двигать холст</span>
            <span class="preset-chip"><b>Колесо мыши</b> — масштаб</span>
            <span class="preset-chip"><b>Ctrl+0</b> — вписать в экран</span>
          </div>
          <div style="display:flex;gap:6px;margin-top:6px;">
            <button class="pro-btn" id="guideActUiStartup">Настроить стартовый фон и размер</button>
          </div>
        `,
        onMount: () => {
          $('guideActUiStartup')?.addEventListener('click', () => {
            closeModal('modalGuide');
            if (window._veloraSyncUi) window._veloraSyncUi();
            openModal('modalUiCustom');
          });
        }
      },
      {
        title: '2. Слои, папки и перетаскивание',
        html: `
          <strong style="color:var(--purple);font-size:13px;">Полный контроль над слоями</strong>
          <div>• <b>Перетаскивание мышкой:</b> зажмите любой слой и перетяните вверх/вниз или прямо на папку, чтобы вложить внутрь.<br/>
          • <b>Групповое выделение:</b> удерживайте <b>Shift</b> для диапазона или <b>Ctrl</b> для выбора отдельных слоёв.<br/>
          • <b>Папки и группы:</b> нажмите <b>Ctrl+G</b> или иконку папки внизу панели слоёв.<br/>
          • <b>Переименование:</b> двойной клик по названию, иконка карандаша или клавиша <b>F2</b>.</div>
          <div style="display:flex;gap:6px;margin-top:6px;">
            <button class="pro-btn primary" id="guideActDemoLayer">Создать тестовый слой</button>
            <button class="pro-btn" id="guideActDemoFolder">Создать папку</button>
          </div>
        `,
        onMount: () => {
          $('guideActDemoLayer')?.addEventListener('click', () => { addLayer(); showToast('Тестовый слой создан в панели справа'); });
          $('guideActDemoFolder')?.addEventListener('click', () => { addFolder(); showToast('Папка создана — перетащите в неё слои'); });
        }
      },
      {
        title: '3. Кисти, стилус и точные числа',
        html: `
          <strong style="color:var(--purple);font-size:13px;">200 кистей, нажим пера и числовой ввод</strong>
          <div>Все параметры (размер от <b>0.1 px</b>, непрозрачность, жёсткость, сглаживание, интервал, разброс, непрозрачность слоя) теперь можно менять не только ползунками, но и <b>быстрым вводом точного числа</b> рядом.</div>
          <div>Поддерживаются стилусы с нажимом пера, симметрия до 16 осей и история последних 10 цветов в палитре.</div>
        `
      },
      {
        title: '4. Выделение, трансформация и текст',
        html: `
          <strong style="color:var(--purple);font-size:13px;">Удобное редактирование</strong>
          <div>• <b>Ctrl+T</b> включает свободную трансформацию с корректировочной линией угла при вращении (<b>Shift</b> фиксирует шаг 15°).<br/>
          • <b>Текст (T)</b> поддерживает 600 шрифтов с живым предпросмотром прямо в списке.<br/>
          • Нажмите на точку в углу кнопки инструмента или ПКМ, чтобы открыть скрытые инструменты (Лассо, Заплатка, Штамп, Микс-кисть).</div>
        `
      },
      {
        title: '5. Мини-песочница (попробуйте кисть прямо здесь)',
        html: `
          <strong style="color:var(--purple);font-size:13px;">Интерактивная тренировка</strong>
          <div class="guide-practice-wrap">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <label style="font-size:11px;color:var(--text-muted);">Цвет: <input type="color" id="guideMiniColor" value="#7c5cff" style="width:28px;height:22px;padding:0;border:none;background:transparent;" /></label>
              <label style="font-size:11px;color:var(--text-muted);">Размер: <input type="number" id="guideMiniSize" class="param-num" min="1" max="40" value="6" /> px</label>
              <button class="pro-btn" id="guideMiniClear" style="margin-left:auto;">Очистить</button>
            </div>
            <canvas id="guideMiniCanvas" class="guide-practice-canvas" width="560" height="150"></canvas>
          </div>
        `,
        onMount: () => {
          const mc = $('guideMiniCanvas');
          if (!mc) return;
          const mctx = mc.getContext('2d');
          let drawing = false, lx = 0, ly = 0;
          const getPt = (e) => {
            const r = mc.getBoundingClientRect();
            return { x: (e.clientX - r.left) * (mc.width / r.width), y: (e.clientY - r.top) * (mc.height / r.height) };
          };
          mc.addEventListener('pointerdown', (e) => {
            drawing = true; const p = getPt(e); lx = p.x; ly = p.y;
            mctx.fillStyle = $('guideMiniColor')?.value || '#7c5cff';
            const sz = clamp(parseFloat($('guideMiniSize')?.value || 6), 1, 40);
            mctx.beginPath(); mctx.arc(p.x, p.y, sz / 2, 0, Math.PI * 2); mctx.fill();
          });
          mc.addEventListener('pointermove', (e) => {
            if (!drawing) return;
            const p = getPt(e);
            mctx.strokeStyle = $('guideMiniColor')?.value || '#7c5cff';
            mctx.lineWidth = clamp(parseFloat($('guideMiniSize')?.value || 6), 1, 40);
            mctx.lineCap = 'round';
            mctx.beginPath(); mctx.moveTo(lx, ly); mctx.lineTo(p.x, p.y); mctx.stroke();
            lx = p.x; ly = p.y;
          });
          window.addEventListener('pointerup', () => { drawing = false; });
          $('guideMiniClear')?.addEventListener('click', () => mctx.clearRect(0, 0, mc.width, mc.height));
        }
      }
    ];

    function renderGuideLesson() {
      const lesson = LESSONS[currentLessonIdx];
      const body = $('guideLessonBody');
      if (!lesson || !body) return;
      body.innerHTML = lesson.html;
      if (lesson.onMount) lesson.onMount();

      document.querySelectorAll('#guideTabs .guide-tab-btn').forEach((b, idx) => {
        b.classList.toggle('active', idx === currentLessonIdx);
        b.classList.toggle('done', doneLessons.has(idx));
      });
      const pct = Math.round((doneLessons.size / LESSONS.length) * 100);
      if ($('guideProgressText')) $('guideProgressText').textContent = `Пройдено уроков: ${doneLessons.size} / ${LESSONS.length}`;
      if ($('guideProgressFill')) $('guideProgressFill').style.width = pct + '%';
      if ($('btnGuidePrev')) $('btnGuidePrev').disabled = currentLessonIdx === 0;
      if ($('btnGuideNext')) $('btnGuideNext').textContent = currentLessonIdx === LESSONS.length - 1 ? 'Готово' : 'Далее';
      if ($('btnGuideMarkDone')) $('btnGuideMarkDone').textContent = doneLessons.has(currentLessonIdx) ? 'Урок пройден' : 'Отметить урок пройденным';
    }

    document.querySelectorAll('#guideTabs .guide-tab-btn').forEach((b) => {
      b.addEventListener('click', () => { currentLessonIdx = parseInt(b.dataset.lesson, 10) || 0; renderGuideLesson(); });
    });
    $('btnGuidePrev')?.addEventListener('click', () => { if (currentLessonIdx > 0) { currentLessonIdx--; renderGuideLesson(); } });
    $('btnGuideNext')?.addEventListener('click', () => {
      doneLessons.add(currentLessonIdx);
      try { localStorage.setItem(GUIDE_STORAGE_KEY, JSON.stringify([...doneLessons])); } catch {}
      if (currentLessonIdx < LESSONS.length - 1) { currentLessonIdx++; renderGuideLesson(); }
      else closeModal('modalGuide');
    });
    $('btnGuideMarkDone')?.addEventListener('click', () => {
      if (doneLessons.has(currentLessonIdx)) doneLessons.delete(currentLessonIdx);
      else doneLessons.add(currentLessonIdx);
      try { localStorage.setItem(GUIDE_STORAGE_KEY, JSON.stringify([...doneLessons])); } catch {}
      renderGuideLesson();
    });
    document.querySelector('[data-action="openGuide"]')?.addEventListener('click', () => setTimeout(renderGuideLesson, 20));
    renderGuideLesson();

    // Spotlight UI Tour
    const TOUR_STEPS = [
      { sel: '.toolbar', title: 'Шаг 1/5 — Панель инструментов', desc: 'Здесь находятся все инструменты: Кисть (B), Ластик (E), Выделение (M), Лассо (L), Текст (T), Фигуры (U) и Симметрия. Нажмите ПКМ на иконку с точкой для скрытых инструментов.' },
      { sel: '#optionsBar', title: 'Шаг 2/5 — Параметры инструмента', desc: 'Верхняя панель подстраивается под выбранный инструмент. Все значения (размер от 0.1 px, прозрачность, жёсткость) можно менять как ползунком, так и точным числом.' },
      { sel: '#canvasViewport', title: 'Шаг 3/5 — Рабочий холст', desc: 'Рисуйте мышкой или стилусом. Пробел + перетаскивание двигает холст, колесо мыши меняет масштаб, Ctrl+T запускает трансформацию.' },
      { sel: '#layersList', title: 'Шаг 4/5 — Слои и папки', desc: 'Перетаскивайте слои мышкой, выделяйте группой (Shift / Ctrl), объединяйте в папки (Ctrl+G) и переименовывайте кнопкой карандаша или F2.' },
      { sel: '.rightbar', title: 'Шаг 5/5 — Палитра и 200 кистей', desc: 'Выбирайте цвета (палитра запоминает последние 10), переключайтесь между 200 кистями с иконками и настраивайте динамику пера.' }
    ];
    let tourIdx = 0;
    const clearTourHighlight = () => document.querySelectorAll('.tour-highlight').forEach((el) => el.classList.remove('tour-highlight'));
    const showTourStep = () => {
      clearTourHighlight();
      const step = TOUR_STEPS[tourIdx];
      if (!step) return;
      document.querySelector(step.sel)?.classList.add('tour-highlight');
      if ($('tourTitle')) $('tourTitle').textContent = step.title;
      if ($('tourDesc')) $('tourDesc').textContent = step.desc;
      if ($('btnTourPrev')) $('btnTourPrev').disabled = tourIdx === 0;
      if ($('btnTourNext')) $('btnTourNext').textContent = tourIdx === TOUR_STEPS.length - 1 ? 'Завершить' : 'Далее';
      $('tourPopover')?.classList.add('open');
    };
    const endTour = () => { clearTourHighlight(); $('tourPopover')?.classList.remove('open'); };
    $('btnStartUiTour')?.addEventListener('click', () => { closeModal('modalGuide'); tourIdx = 0; showTourStep(); });
    $('btnTourClose')?.addEventListener('click', endTour);
    $('btnTourPrev')?.addEventListener('click', () => { if (tourIdx > 0) { tourIdx--; showTourStep(); } });
    $('btnTourNext')?.addEventListener('click', () => { if (tourIdx < TOUR_STEPS.length - 1) { tourIdx++; showTourStep(); } else endTour(); });
    const restoreBtn = $('btnRestoreMenubar');
    if (restoreBtn) restoreBtn.addEventListener('click', () => { activeUiConfig.showMenubar = true; applyUiConfig(activeUiConfig); syncUiCustomControls(); });

    $('uiCustomTabs').querySelectorAll('.ui-tab-btn').forEach((tb) => {
      tb.addEventListener('click', () => {
        $('uiCustomTabs').querySelectorAll('.ui-tab-btn').forEach(b => b.classList.remove('active'));
        tb.classList.add('active');
        document.querySelectorAll('.ui-tab-pane').forEach(p => p.classList.toggle('active', p.dataset.uipane === tb.dataset.uitab));
      });
    });

    function renderUiPresets() {
      const grid = $('uiPresetsGrid');
      const q = ($('uiPresetSearch').value || '').trim().toLowerCase();
      const cat = $('uiPresetCatSelect').value;
      const all = [...UI_PRESETS, ...userUiPresets];
      const filtered = all.filter(pr => {
        if (cat !== 'all' && pr.cat !== cat) return false;
        if (q && !pr.name.toLowerCase().includes(q)) return false;
        return true;
      });
      grid.innerHTML = '';
      filtered.forEach((pr) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'ui-preset-card' + (activeUiConfig.presetId === pr.id ? ' active' : '');
        const v = pr.vars;
        card.innerHTML = `
          <div class="ui-preset-swatches">
            <span style="background:${v['--bg-void']}"></span>
            <span style="background:${v['--bg-panel']}"></span>
            <span style="background:${v['--purple']}"></span>
            <span style="background:${v['--green']}"></span>
          </div>
          <div class="ui-preset-name">${pr.name}</div>
          <div class="ui-preset-cat">${pr.cat}</div>
        `;
        card.addEventListener('click', () => {
          activeUiConfig.presetId = pr.id;
          activeUiConfig.vars = { ...activeUiConfig.vars, ...pr.vars };
          if (pr.layout) Object.assign(activeUiConfig, pr.layout);
          applyUiConfig(activeUiConfig);
          syncUiCustomControls();
          renderUiPresets();
        });
        grid.appendChild(card);
      });
    }

    function syncUiCustomControls() {
      document.querySelectorAll('#modalUiCustom input[data-uivar]').forEach((inp) => {
        const val = activeUiConfig.vars[inp.dataset.uivar];
        if (val && /^#[0-9a-f]{6}$/i.test(val)) inp.value = val;
      });
      const rad = parseInt(activeUiConfig.vars['--radius'], 10) || 4;
      $('uiRangeRadius').value = rad; if ($('numUiRadius')) $('numUiRadius').value = rad; $('valUiRadius').textContent = rad + 'px';
      const rw = parseInt(activeUiConfig.vars['--rightbar-w'], 10) || 276;
      $('uiRangeRightW').value = rw; if ($('numUiRightW')) $('numUiRightW').value = rw; $('valUiRightW').textContent = rw + 'px';
      const fs = activeUiConfig.fontSize || 12;
      $('uiRangeFontSize').value = fs; if ($('numUiFontSize')) $('numUiFontSize').value = fs; $('valUiFontSize').textContent = fs + 'px';
      $('uiFontFamilySelect').value = activeUiConfig.vars['--font'] || DEFAULT_UI_CONFIG.vars['--font'];
      $('uiChkGlass').checked = !!activeUiConfig.glassPanels;
      $('uiToolbarSide').value = activeUiConfig.toolbarSide;
      $('uiPanelsSide').value = activeUiConfig.panelsSide;
      $('uiDensity').value = activeUiConfig.density;
      $('uiCanvasBackdrop').value = activeUiConfig.canvasBackdrop;
      $('uiChkToolbar2Col').checked = !!activeUiConfig.toolbar2Col;
      $('uiChkSwapPanels').checked = !!activeUiConfig.swapPanels;
      $('uiChkShowMenubar').checked = !!activeUiConfig.showMenubar;
      $('uiChkShowOptionsbar').checked = !!activeUiConfig.showOptionsbar;
      $('uiChkShowStatusbar').checked = !!activeUiConfig.showStatusbar;
      $('uiChkShowZoomHud').checked = !!activeUiConfig.showZoomHud;
      $('uiCustomCss').value = activeUiConfig.customCss || '';
      if ($('uiStartupBg')) $('uiStartupBg').value = activeUiConfig.startupBg || 'transparent';
      if ($('uiStartupSize')) $('uiStartupSize').value = activeUiConfig.startupSize || '1280x720';
    }

    $('uiPresetSearch').addEventListener('input', renderUiPresets);
    $('uiPresetCatSelect').addEventListener('change', renderUiPresets);

    document.querySelectorAll('#modalUiCustom input[data-uivar]').forEach((inp) => {
      inp.addEventListener('input', () => {
        activeUiConfig.presetId = 'custom';
        activeUiConfig.vars[inp.dataset.uivar] = inp.value;
        applyUiConfig(activeUiConfig);
      });
    });

    const bindUiPair = (rngId, numId, valId, min, max, setter) => {
      const apply = (raw, fromNum) => {
        const p = parseFloat(raw); if (Number.isNaN(p)) return;
        const c = clamp(Math.round(p), min, max);
        setter(c);
        if (!fromNum && $(numId)) $(numId).value = c;
        if (fromNum && $(rngId)) $(rngId).value = c;
        $(valId).textContent = c + 'px';
        applyUiConfig(activeUiConfig);
      };
      $(rngId)?.addEventListener('input', (e) => apply(e.target.value, false));
      $(numId)?.addEventListener('input', (e) => apply(e.target.value, true));
    };
    bindUiPair('uiRangeRadius', 'numUiRadius', 'valUiRadius', 0, 16, (c) => { activeUiConfig.vars['--radius'] = c + 'px'; });
    bindUiPair('uiRangeRightW', 'numUiRightW', 'valUiRightW', 220, 420, (c) => { activeUiConfig.vars['--rightbar-w'] = c + 'px'; });
    bindUiPair('uiRangeFontSize', 'numUiFontSize', 'valUiFontSize', 10, 15, (c) => { activeUiConfig.fontSize = c; });
    $('uiFontFamilySelect').addEventListener('change', (e) => {
      activeUiConfig.vars['--font'] = e.target.value;
      applyUiConfig(activeUiConfig);
    });
    $('uiChkGlass').addEventListener('change', (e) => { activeUiConfig.glassPanels = e.target.checked; applyUiConfig(activeUiConfig); });
    $('uiToolbarSide').addEventListener('change', (e) => { activeUiConfig.toolbarSide = e.target.value; applyUiConfig(activeUiConfig); });
    $('uiPanelsSide').addEventListener('change', (e) => { activeUiConfig.panelsSide = e.target.value; applyUiConfig(activeUiConfig); });
    $('uiDensity').addEventListener('change', (e) => { activeUiConfig.density = e.target.value; applyUiConfig(activeUiConfig); });
    $('uiCanvasBackdrop').addEventListener('change', (e) => { activeUiConfig.canvasBackdrop = e.target.value; applyUiConfig(activeUiConfig); });
    $('uiChkToolbar2Col').addEventListener('change', (e) => { activeUiConfig.toolbar2Col = e.target.checked; applyUiConfig(activeUiConfig); });
    $('uiChkSwapPanels').addEventListener('change', (e) => { activeUiConfig.swapPanels = e.target.checked; applyUiConfig(activeUiConfig); });
    $('uiChkShowMenubar').addEventListener('change', (e) => { activeUiConfig.showMenubar = e.target.checked; applyUiConfig(activeUiConfig); });
    $('uiChkShowOptionsbar').addEventListener('change', (e) => { activeUiConfig.showOptionsbar = e.target.checked; applyUiConfig(activeUiConfig); });
    $('uiChkShowStatusbar').addEventListener('change', (e) => { activeUiConfig.showStatusbar = e.target.checked; applyUiConfig(activeUiConfig); });
    $('uiChkShowZoomHud').addEventListener('change', (e) => { activeUiConfig.showZoomHud = e.target.checked; applyUiConfig(activeUiConfig); });
    $('uiCustomCss').addEventListener('input', (e) => { activeUiConfig.customCss = e.target.value; applyUiConfig(activeUiConfig); });
    if ($('uiStartupBg')) $('uiStartupBg').addEventListener('change', (e) => { activeUiConfig.startupBg = e.target.value; applyUiConfig(activeUiConfig); });
    if ($('uiStartupSize')) $('uiStartupSize').addEventListener('change', (e) => { activeUiConfig.startupSize = e.target.value; applyUiConfig(activeUiConfig); });

    $('btnSaveUserPreset').addEventListener('click', () => {
      const name = ($('uiSavePresetName').value || '').trim() || `Мой пресет ${userUiPresets.length + 1}`;
      const pr = {
        id: 'user-' + Date.now(),
        name,
        cat: 'Мои пресеты',
        vars: { ...activeUiConfig.vars },
        layout: {
          toolbarSide: activeUiConfig.toolbarSide, panelsSide: activeUiConfig.panelsSide,
          toolbar2Col: activeUiConfig.toolbar2Col, swapPanels: activeUiConfig.swapPanels,
          density: activeUiConfig.density, glassPanels: activeUiConfig.glassPanels,
          canvasBackdrop: activeUiConfig.canvasBackdrop, customCss: activeUiConfig.customCss
        }
      };
      userUiPresets.push(pr);
      Storage.setSetting('userUiPresets', userUiPresets);
      activeUiConfig.presetId = pr.id;
      $('uiSavePresetName').value = '';
      renderUiPresets();
      showToast(`Пресет «${name}» сохранён`);
    });

    $('btnExportTheme').addEventListener('click', () => {
      downloadBlob(new Blob([JSON.stringify(activeUiConfig, null, 2)], { type: 'application/json' }), 'velora-theme.json');
      showToast('Тема экспортирована (.json)');
    });
    $('btnImportTheme').addEventListener('click', () => $('importThemeInput').click());
    $('importThemeInput').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        activeUiConfig = { ...DEFAULT_UI_CONFIG, ...parsed, vars: { ...DEFAULT_UI_CONFIG.vars, ...(parsed.vars || {}) } };
        applyUiConfig(activeUiConfig);
        syncUiCustomControls();
        showToast('Тема импортирована');
      } catch (_) { showToast('Ошибка чтения файла темы'); }
      e.target.value = '';
    });
    $('btnResetUiCustom').addEventListener('click', () => {
      activeUiConfig = JSON.parse(JSON.stringify(DEFAULT_UI_CONFIG));
      applyUiConfig(activeUiConfig);
      syncUiCustomControls();
      renderUiPresets();
      showToast('Интерфейс сброшен');
    });

    window._veloraSyncUi = () => { syncUiCustomControls(); renderUiPresets(); };
    $('btnApplyStartupBgNow')?.addEventListener('click', () => {
      const bg = $('uiStartupBg')?.value || 'transparent';
      activeUiConfig.startupBg = bg;
      applyUiConfig(activeUiConfig);
      const base = state.layers[0];
      if (base) {
        base.ctx.clearRect(0, 0, state.project.width, state.project.height);
        if (bg !== 'transparent') {
          base.ctx.fillStyle = bg;
          base.ctx.fillRect(0, 0, state.project.width, state.project.height);
        }
        pushHistory('Фон холста'); renderLayersUI(); scheduleComposite(); markDirty();
        showToast('Фон применён к текущему холсту');
      }
    });
    renderUiPresets();
    syncUiCustomControls();
  }

  window.addEventListener('DOMContentLoaded', bootstrap);
})();
