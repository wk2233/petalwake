// src/wx/adapter.js
var isWX = typeof wx !== "undefined" && typeof wx.createCanvas === "function";
if (isWX) {
  let patchCanvas2 = function(c, w, h) {
    if (!c.style) c.style = {};
    if (w && h) {
      c.width = w;
      c.height = h;
    }
    if (!c.addEventListener) {
      c._listeners = {};
      c.addEventListener = (type, fn) => {
        (c._listeners[type] || (c._listeners[type] = [])).push(fn);
      };
      c.removeEventListener = (type, fn) => {
        const a = c._listeners[type];
        if (!a) return;
        const i = a.indexOf(fn);
        if (i >= 0) a.splice(i, 1);
      };
      c.dispatchEvent = (ev) => {
        const a = c._listeners[ev.type];
        if (a) for (const fn of a.slice()) fn(ev);
      };
    }
    if (!c.getBoundingClientRect) {
      c.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: g.innerWidth || winInfo.windowWidth,
        height: g.innerHeight || winInfo.windowHeight,
        right: g.innerWidth || winInfo.windowWidth,
        bottom: g.innerHeight || winInfo.windowHeight
      });
    }
    if (!c.focus) c.focus = () => {
    };
    return c;
  }, makeStub2 = function(tag = "div", depth = 0) {
    const classes = /* @__PURE__ */ new Set();
    let _firstChild = null;
    const el = {
      tagName: tag.toUpperCase(),
      style: {},
      dataset: {},
      hidden: false,
      textContent: "",
      innerHTML: "",
      children: [],
      className: "",
      get firstElementChild() {
        if (!_firstChild) _firstChild = depth < 2 ? makeStub2("span", depth + 1) : el;
        return _firstChild;
      },
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (x, force) => force === void 0 ? classes.has(x) ? (classes.delete(x), false) : (classes.add(x), true) : force ? (classes.add(x), true) : (classes.delete(x), false),
        contains: (x) => classes.has(x)
      },
      appendChild: (ch) => {
        el.children.push(ch);
        return ch;
      },
      removeChild: (ch) => {
        const i = el.children.indexOf(ch);
        if (i >= 0) el.children.splice(i, 1);
      },
      addEventListener: () => {
      },
      removeEventListener: () => {
      },
      querySelector: () => makeStub2("div"),
      querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 140, height: 140, right: 140, bottom: 140 }),
      setAttribute: () => {
      },
      getAttribute: () => null
    };
    return el;
  }, patchImage2 = function(img) {
    if (!img._pwPatched) {
      img._pwPatched = true;
      img.complete = false;
      const listeners = {};
      img.addEventListener = (type, fn) => {
        (listeners[type] || (listeners[type] = [])).push(fn);
      };
      img.removeEventListener = (type, fn) => {
        const a = listeners[type];
        if (!a) return;
        const i = a.indexOf(fn);
        if (i >= 0) a.splice(i, 1);
      };
      const fire = (type, ev) => {
        const a = listeners[type];
        if (a) for (const fn of a.slice()) fn.call(img, ev);
      };
      let userOnload = null;
      let userOnerror = null;
      const onDone = (ev) => {
        img.complete = true;
        if (userOnload) userOnload.call(img, ev);
        fire("load", ev || { type: "load", target: img });
      };
      const onFail = (ev) => {
        if (userOnerror) userOnerror.call(img, ev);
        fire("error", ev || { type: "error", target: img });
      };
      img.onload = onDone;
      img.onerror = onFail;
      const descLoad = Object.getOwnPropertyDescriptor(img, "onload") || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(img), "onload");
      const descErr = Object.getOwnPropertyDescriptor(img, "onerror") || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(img), "onerror");
      if ((descLoad == null ? void 0 : descLoad.configurable) !== false) {
        Object.defineProperty(img, "onload", {
          configurable: true,
          get: () => userOnload,
          set: (fn) => {
            userOnload = fn;
            if (descLoad == null ? void 0 : descLoad.set) descLoad.set.call(img, onDone);
          }
        });
      }
      if ((descErr == null ? void 0 : descErr.configurable) !== false) {
        Object.defineProperty(img, "onerror", {
          configurable: true,
          get: () => userOnerror,
          set: (fn) => {
            userOnerror = fn;
            if (descErr == null ? void 0 : descErr.set) descErr.set.call(img, onFail);
          }
        });
      }
    }
    return img;
  }, downloadCached2 = function(rawUrl, onProgress) {
    const url = resolveAssetUrl(rawUrl);
    const local = cachePathFor(url);
    try {
      fs.accessSync(local);
      onProgress == null ? void 0 : onProgress(1, 1, 1);
      return Promise.resolve(local);
    } catch (e) {
    }
    return new Promise((resolve, reject) => {
      dlQueue.push(() => new Promise((done) => {
        const task = wx.downloadFile({
          url,
          success: (res) => {
            if (res.statusCode >= 200 && res.statusCode < 300) {
              try {
                fs.copyFileSync(res.tempFilePath, local);
              } catch (e) {
              }
              onProgress == null ? void 0 : onProgress(1, 1, 1);
              resolve(localExists2(local) ? local : res.tempFilePath);
            } else {
              reject(new Error(`HTTP ${res.statusCode} for ${url}`));
            }
            done();
          },
          fail: (err) => {
            reject(new Error((err == null ? void 0 : err.errMsg) || `downloadFile failed: ${url}`));
            done();
          }
        });
        if (onProgress && task && typeof task.onProgressUpdate === "function") {
          task.onProgressUpdate((p) => {
            const frac = p.totalBytesExpectedToWrite > 0 ? p.totalBytesWritten / p.totalBytesExpectedToWrite : (p.progress || 0) / 100;
            onProgress(Math.min(0.99, frac), p.totalBytesWritten || 0, p.totalBytesExpectedToWrite || 0);
          });
        }
      }));
      runNextDl();
    });
  }, localExists2 = function(p) {
    try {
      fs.accessSync(p);
      return true;
    } catch (e) {
      return false;
    }
  }, readFileAB2 = function(filePath) {
    return new Promise((resolve, reject) => {
      fs.readFile({
        filePath,
        success: (r) => resolve(r.data),
        fail: (e) => reject(new Error((e == null ? void 0 : e.errMsg) || `readFile failed: ${filePath}`))
      });
    });
  };
  patchCanvas = patchCanvas2, makeStub = makeStub2, patchImage = patchImage2, downloadCached = downloadCached2, localExists = localExists2, readFileAB = readFileAB2;
  const g = typeof GameGlobal !== "undefined" ? GameGlobal : typeof globalThis !== "undefined" ? globalThis : window;
  g.__WX__ = true;
  g.__PW_ASSET_BASE__ = g.__PW_ASSET_BASE__ || "https://wk2233.github.io/petalwake/assets";
  if (typeof wx.onError === "function") {
    wx.onError((err) => {
      const msg = (err == null ? void 0 : err.message) || String(err);
      console.error("[PW wx.onError]", msg);
      if (g.__PW_SHOW_ERR__) g.__PW_SHOW_ERR__(msg);
    });
  }
  if (typeof wx.onUnhandledRejection === "function") {
    wx.onUnhandledRejection((res) => {
      var _a;
      const msg = ((_a = res == null ? void 0 : res.reason) == null ? void 0 : _a.message) || String((res == null ? void 0 : res.reason) || res);
      console.error("[PW unhandledRejection]", msg);
      if (g.__PW_SHOW_ERR__) g.__PW_SHOW_ERR__(msg);
    });
  }
  const winInfo = typeof wx.getWindowInfo === "function" ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const fs = wx.getFileSystemManager();
  const CACHE_DIR = `${wx.env.USER_DATA_PATH}/pw_cache`;
  try {
    fs.mkdirSync(CACHE_DIR, true);
  } catch (e) {
  }
  const mainCanvas = wx.createCanvas();
  g.__wxMainCanvas = mainCanvas;
  const dpr = winInfo.pixelRatio || 1;
  const W = winInfo.windowWidth || 375;
  const H = winInfo.windowHeight || 667;
  patchCanvas2(mainCanvas, Math.round(W * dpr), Math.round(H * dpr));
  const stubCache = /* @__PURE__ */ new Map();
  const getStub = (id) => {
    if (id === "view") return mainCanvas;
    if (!stubCache.has(id)) stubCache.set(id, makeStub2("div"));
    return stubCache.get(id);
  };
  const roots = [];
  for (const r of [
    typeof GameGlobal !== "undefined" ? GameGlobal : null,
    typeof globalThis !== "undefined" ? globalThis : null,
    typeof window !== "undefined" ? window : null,
    typeof self !== "undefined" ? self : null
  ]) {
    if (r && !roots.includes(r)) roots.push(r);
  }
  const setProp = (obj, k, v) => {
    try {
      obj[k] = v;
      return true;
    } catch (e) {
    }
    try {
      Object.defineProperty(obj, k, { value: v, configurable: true, writable: true });
      return true;
    } catch (e) {
    }
    return false;
  };
  const setGlobal = (k, v) => {
    for (const r of roots) setProp(r, k, v);
  };
  const winListeners = {};
  setGlobal("__WX__", true);
  setGlobal("__PW_ASSET_BASE__", g.__PW_ASSET_BASE__);
  setGlobal("__wxMainCanvas", mainCanvas);
  if (typeof window === "undefined") setGlobal("window", g);
  if (typeof self === "undefined") setGlobal("self", g);
  setGlobal("innerWidth", W);
  setGlobal("innerHeight", H);
  setGlobal("devicePixelRatio", dpr);
  setGlobal("ontouchstart", null);
  if (!g.navigator) {
    setGlobal("navigator", {
      userAgent: "WeChatMiniGame",
      platform: winInfo.platform || "iOS",
      maxTouchPoints: 5,
      language: "zh-CN"
    });
  } else {
    try {
      if (!g.navigator.maxTouchPoints) setProp(g.navigator, "maxTouchPoints", 5);
    } catch (e) {
    }
  }
  if (typeof location === "undefined" && !g.location) {
    setGlobal("location", {
      protocol: "https:",
      hostname: "wk2233.github.io",
      host: "wk2233.github.io",
      pathname: "/petalwake/",
      search: "?mobile",
      href: "https://wk2233.github.io/petalwake/?mobile"
    });
  }
  const addWinListener = (type, fn) => {
    (winListeners[type] || (winListeners[type] = [])).push(fn);
  };
  const removeWinListener = (type, fn) => {
    const a = winListeners[type];
    if (!a) return;
    const i = a.indexOf(fn);
    if (i >= 0) a.splice(i, 1);
  };
  const dispatchWin = (ev) => {
    const a = winListeners[ev.type];
    if (a) for (const fn of a.slice()) fn(ev);
  };
  setGlobal("addEventListener", addWinListener);
  setGlobal("removeEventListener", removeWinListener);
  const createWxImage = () => patchImage2(wx.createImage());
  const createEl = (tag) => {
    const t = String(tag).toLowerCase();
    if (t === "canvas") return patchCanvas2(wx.createCanvas(), 256, 256);
    if (t === "img" || t === "image") return createWxImage();
    return makeStub2(t);
  };
  const doc = {
    hidden: false,
    visibilityState: "visible",
    pointerLockElement: null,
    head: makeStub2("head"),
    body: makeStub2("body"),
    documentElement: makeStub2("html"),
    getElementById: getStub,
    querySelector: (sel) => sel === "#view" ? mainCanvas : makeStub2("div"),
    querySelectorAll: () => [],
    createElement: createEl,
    createElementNS: (_ns, tag) => createEl(tag),
    addEventListener: addWinListener,
    removeEventListener: removeWinListener,
    exitPointerLock: () => {
    }
  };
  setGlobal("__PW_DOC__", doc);
  setGlobal("__PW_WIN__", g);
  setGlobal("document", doc);
  const WxImage = function() {
    return createWxImage();
  };
  setGlobal("__PW_IMG__", WxImage);
  setGlobal("Image", WxImage);
  setGlobal("HTMLCanvasElement", mainCanvas.constructor || function() {
  });
  setGlobal("HTMLElement", function() {
  });
  setGlobal("HTMLImageElement", function() {
  });
  if (!g.requestAnimationFrame) {
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb) => setTimeout(() => cb(Date.now()), 16);
    setGlobal("requestAnimationFrame", raf);
  }
  if (!g.cancelAnimationFrame) {
    const caf = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout;
    setGlobal("cancelAnimationFrame", caf);
  }
  if (!g.performance) setGlobal("performance", (typeof performance !== "undefined" ? performance : null) || { now: () => Date.now() });
  const WxUSP = typeof g.URLSearchParams === "function" && g.URLSearchParams || typeof URLSearchParams === "function" && URLSearchParams || class URLSearchParams {
    constructor(init = "") {
      this._m = /* @__PURE__ */ new Map();
      const s = String(init).replace(/^\?/, "");
      if (!s) return;
      for (const part of s.split("&")) {
        if (!part) continue;
        const idx = part.indexOf("=");
        const k = decodeURIComponent(idx < 0 ? part : part.slice(0, idx));
        const v = idx < 0 ? "" : decodeURIComponent(part.slice(idx + 1));
        this._m.set(k, v);
      }
    }
    has(k) {
      return this._m.has(k);
    }
    get(k) {
      return this._m.has(k) ? this._m.get(k) : null;
    }
    set(k, v) {
      this._m.set(k, String(v));
    }
  };
  setGlobal("__PW_USP__", WxUSP);
  setGlobal("URLSearchParams", WxUSP);
  const WxTD = typeof g.TextDecoder === "function" && g.TextDecoder || typeof TextDecoder === "function" && TextDecoder || class TextDecoder {
    decode(input) {
      const u8 = input instanceof ArrayBuffer ? new Uint8Array(input) : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : new Uint8Array(0);
      let out = "";
      for (let i = 0; i < u8.length; ) {
        const b0 = u8[i++];
        if (b0 < 128) {
          out += String.fromCharCode(b0);
        } else if ((b0 & 224) === 192) {
          out += String.fromCharCode((b0 & 31) << 6 | u8[i++] & 63);
        } else if ((b0 & 240) === 224) {
          out += String.fromCharCode((b0 & 15) << 12 | (u8[i++] & 63) << 6 | u8[i++] & 63);
        } else {
          const cp = ((b0 & 7) << 18 | (u8[i++] & 63) << 12 | (u8[i++] & 63) << 6 | u8[i++] & 63) - 65536;
          out += String.fromCharCode(55296 + (cp >> 10), 56320 + (cp & 1023));
        }
      }
      return out;
    }
  };
  setGlobal("__PW_TD__", WxTD);
  setGlobal("TextDecoder", WxTD);
  const WxAbortController = typeof g.AbortController === "function" && g.AbortController || typeof AbortController === "function" && AbortController || class AbortController {
    constructor() {
      this.signal = { aborted: false, addEventListener() {
      }, removeEventListener() {
      } };
    }
    abort() {
      this.signal.aborted = true;
    }
  };
  setGlobal("__PW_ACTRL__", WxAbortController);
  setGlobal("AbortController", WxAbortController);
  const WxRequest = typeof g.Request === "function" && g.Request || typeof Request === "function" && Request || class Request {
    constructor(input, init = {}) {
      this.url = typeof input === "string" ? input : (input == null ? void 0 : input.url) || "";
      this.method = init.method || "GET";
      this.headers = init.headers || {};
    }
  };
  setGlobal("__PW_REQ__", WxRequest);
  setGlobal("Request", WxRequest);
  const wxLS = {
    getItem: (k) => {
      try {
        const v = wx.getStorageSync(k);
        return v === "" || v === void 0 ? null : String(v);
      } catch (e) {
        return null;
      }
    },
    setItem: (k, v) => {
      try {
        wx.setStorageSync(k, String(v));
      } catch (e) {
      }
    },
    removeItem: (k) => {
      try {
        wx.removeStorageSync(k);
      } catch (e) {
      }
    }
  };
  setGlobal("__PW_LS__", wxLS);
  setGlobal("localStorage", wxLS);
  if (typeof wx.createWebAudioContext === "function") {
    const WxAC = function() {
      return wx.createWebAudioContext();
    };
    setGlobal("__PW_AC__", WxAC);
    setGlobal("AudioContext", WxAC);
    setGlobal("webkitAudioContext", WxAC);
  }
  const wrapTouch = (type, e) => {
    var _a;
    const ev = {
      type,
      touches: e.touches || [],
      changedTouches: e.changedTouches || [],
      targetTouches: e.touches || [],
      preventDefault: () => {
      },
      stopPropagation: () => {
      }
    };
    if (g.__wxOnTouch) g.__wxOnTouch(type, ev);
    if ((_a = mainCanvas._listeners) == null ? void 0 : _a[type]) {
      for (const fn of mainCanvas._listeners[type].slice()) fn(ev);
    }
    dispatchWin(ev);
  };
  wx.onTouchStart((e) => wrapTouch("touchstart", e));
  wx.onTouchMove((e) => wrapTouch("touchmove", e));
  wx.onTouchEnd((e) => wrapTouch("touchend", e));
  wx.onTouchCancel((e) => wrapTouch("touchcancel", e));
  if (typeof wx.onWindowResize === "function") {
    wx.onWindowResize((res) => {
      g.innerWidth = res.windowWidth;
      g.innerHeight = res.windowHeight;
      dispatchWin({ type: "resize" });
    });
  }
  let blobSeq = 0;
  class WxBlob {
    constructor(parts = [], opts = {}) {
      this.parts = parts;
      this.type = opts.type || "";
    }
    async arrayBuffer() {
      const chunks = [];
      let total = 0;
      for (const p of this.parts) {
        let u8;
        if (p instanceof ArrayBuffer) u8 = new Uint8Array(p);
        else if (ArrayBuffer.isView(p)) u8 = new Uint8Array(p.buffer, p.byteOffset, p.byteLength);
        else u8 = new Uint8Array(0);
        chunks.push(u8);
        total += u8.byteLength;
      }
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        out.set(c, off);
        off += c.byteLength;
      }
      return out.buffer;
    }
  }
  setGlobal("__PW_BLOB__", WxBlob);
  setGlobal("Blob", WxBlob);
  const urlObj = {
    createObjectURL: (blob) => {
      const ext = ((blob == null ? void 0 : blob.type) || "").includes("webp") ? "webp" : ((blob == null ? void 0 : blob.type) || "").includes("jpeg") ? "jpg" : "png";
      const path = `${wx.env.USER_DATA_PATH}/pw_tmp_${++blobSeq}.${ext}`;
      const chunks = [];
      let total = 0;
      for (const p of blob.parts || []) {
        const u8 = p instanceof ArrayBuffer ? new Uint8Array(p) : ArrayBuffer.isView(p) ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : new Uint8Array(0);
        chunks.push(u8);
        total += u8.byteLength;
      }
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        out.set(c, off);
        off += c.byteLength;
      }
      fs.writeFileSync(path, out.buffer);
      return path;
    },
    revokeObjectURL: (path) => {
      if (typeof path === "string" && path.includes("pw_tmp_")) {
        try {
          fs.unlink({ filePath: path });
        } catch (e) {
        }
      }
    }
  };
  setGlobal("__PW_URL__", urlObj);
  setGlobal("URL", urlObj);
  const resolveAssetUrl = (url) => {
    const s = String(url);
    if (s.startsWith("http://") || s.startsWith("https://")) return s;
    const clean = s.replace(/^\.\//, "").replace(/^\//, "");
    if (clean.startsWith("assets/")) return `${g.__PW_ASSET_BASE__}/${clean.slice(7)}`;
    return s;
  };
  g.__wxResolveUrl = resolveAssetUrl;
  const cachePathFor = (url) => {
    const clean = url.replace(/^https?:\/\//, "").replace(/[^a-zA-Z0-9._-]/g, "_");
    return `${CACHE_DIR}/${clean.slice(-110)}`;
  };
  const MAX_DL = 6;
  let activeDl = 0;
  const dlQueue = [];
  const runNextDl = () => {
    while (activeDl < MAX_DL && dlQueue.length) {
      const job = dlQueue.shift();
      activeDl++;
      job().finally(() => {
        activeDl--;
        runNextDl();
      });
    }
  };
  setGlobal("__wxDownloadWithProgress", async (url, onProgress) => {
    const path = await downloadCached2(url, onProgress);
    return readFileAB2(path);
  });
  setGlobal("__wxLoadImage", async (url) => {
    const path = await downloadCached2(url);
    return new Promise((resolve, reject) => {
      const img = createWxImage();
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(new Error(`Image load failed: ${url} (${(e == null ? void 0 : e.errMsg) || ""})`));
      img.src = path;
    });
  });
  const wxFetch = async (input) => {
    const raw = typeof input === "string" ? input : input.url;
    const url = resolveAssetUrl(raw);
    const isJson = /\.json($|\?)/i.test(url);
    const isText = /\.(txt|html|css|svg)($|\?)/i.test(url);
    if (url.includes("/assets/") && !isJson && !isText) {
      const ab = await g.__wxDownloadWithProgress(url);
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        arrayBuffer: async () => ab,
        blob: async () => new WxBlob([ab]),
        text: async () => "",
        json: async () => JSON.parse("null")
      };
    }
    return new Promise((resolve, reject) => {
      wx.request({
        url,
        method: "GET",
        responseType: isJson || isText ? "text" : "arraybuffer",
        success: (res) => {
          const ok = res.statusCode >= 200 && res.statusCode < 300;
          resolve({
            ok,
            status: res.statusCode,
            headers: { get: () => null },
            arrayBuffer: async () => res.data instanceof ArrayBuffer ? res.data : new ArrayBuffer(0),
            text: async () => typeof res.data === "string" ? res.data : JSON.stringify(res.data),
            json: async () => typeof res.data === "string" ? JSON.parse(res.data) : res.data,
            blob: async () => new WxBlob([res.data])
          });
        },
        fail: (err) => reject(new Error((err == null ? void 0 : err.errMsg) || `wx.request failed: ${url}`))
      });
    });
  };
  setGlobal("__PW_FETCH__", wxFetch);
  setGlobal("fetch", wxFetch);
}
var patchCanvas;
var makeStub;
var patchImage;
var downloadCached;
var localExists;
var readFileAB;
