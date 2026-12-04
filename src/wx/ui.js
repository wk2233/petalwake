// Canvas 2D UI & Touch Joystick for WeChat Mini Game (also testable in browser with ?wxui).
import * as THREE from '../../vendor/three-wx/three.module.js';

const PRESETS = [
  { id: 'low', label: '低画质' },
  { id: 'medium', label: '中画质' },
  { id: 'original', label: '原版观感' },
  { id: 'high', label: '高画质' },
];

export class WxUI {
  constructor(game, opts = {}) {
    this.game = game;
    this.onStart = opts.onStart || (() => {});
    this.onQuality = opts.onQuality || (() => {});

    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.generateMipmaps = false;

    this.w = 375;
    this.h = 667;
    this.dpr = 2;
    this.settingsOpen = false;
    this.loadFrac = 0.04;
    this.loadMsg = '正在准备小岛…';
    this.errorMsg = '';
    this.toastMsg = '';
    this.toastTimer = 0;

    // Touch stick state
    this.stick = { active: false, id: null, ox: 0, oy: 0, dx: 0, dy: 0, r: 72 };
    this._rects = { start: null, settings: null, close: null, opts: [] };
    this._dirty = true;
    this._lastDraw = 0;

    this.resize(window.innerWidth || 375, window.innerHeight || 667, Math.min(window.devicePixelRatio || 1, 2));
    this._bindTouch();
  }

  resize(w, h, dpr = 2) {
    this.w = Math.max(240, w);
    this.h = Math.max(320, h);
    this.dpr = Math.min(2, Math.max(1, dpr));
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.stick.r = Math.min(82, Math.round(this.w * 0.21));
    this._dirty = true;
  }

  setLoad(frac, msg) {
    this.loadFrac = Math.max(this.loadFrac, Math.min(1, frac));
    if (msg) this.loadMsg = msg;
    this._dirty = true;
  }

  setError(msg) {
    this.errorMsg = msg || '';
    this._dirty = true;
  }

  toast(msg) {
    this.toastMsg = msg;
    this.toastTimer = 2.4;
    this._dirty = true;
  }

  _bindTouch() {
    const pid = (t) => (t.identifier != null ? t.identifier : (t.pointerId != null ? t.pointerId : 'm'));
    const hit = (r, x, y) => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

    const handle = (type, e) => {
      const touches = e.changedTouches || [e];
      if (!touches.length) return;

      if (type === 'touchstart') {
        for (const t of touches) {
          const x = t.clientX, y = t.clientY;
          if (this.settingsOpen) {
            if (hit(this._rects.close, x, y)) { this.settingsOpen = false; this._dirty = true; return; }
            for (const o of this._rects.opts) {
              if (hit(o, x, y)) { this.onQuality(o.id); this._dirty = true; return; }
            }
            return;
          }
          if (hit(this._rects.settings, x, y)) {
            this.settingsOpen = true;
            this._dirty = true;
            return;
          }
          if (this.game.state === 'title' && this.game.ready && hit(this._rects.start, x, y)) {
            this.onStart();
            this._dirty = true;
            return;
          }
          if (this.game.state === 'play' && this.game.input?.enabled && !this.stick.active) {
            const cx = this.w * 0.5;
            const cy = this.h - Math.max(28, 28) - this.stick.r;
            if (Math.hypot(x - cx, y - cy) <= this.stick.r * 1.45 || y > this.h * 0.48) {
              this.stick.active = true;
              this.stick.id = pid(t);
              this.stick.ox = x;
              this.stick.oy = y;
              this.stick.dx = 0;
              this.stick.dy = 0;
              this._syncInput(false);
              this._dirty = true;
            }
          }
        }
      } else if (type === 'touchmove' && this.stick.active) {
        for (const t of touches) {
          if (pid(t) !== this.stick.id) continue;
          const dx = t.clientX - this.stick.ox;
          const dy = t.clientY - this.stick.oy;
          const len = Math.hypot(dx, dy) || 1;
          const k = Math.min(1, this.stick.r / len);
          this.stick.dx = dx * k;
          this.stick.dy = dy * k;
          this._syncInput(false);
          this._dirty = true;
          break;
        }
      } else if ((type === 'touchend' || type === 'touchcancel') && this.stick.active) {
        for (const t of touches) {
          if (pid(t) !== this.stick.id) continue;
          this.stick.active = false;
          this.stick.id = null;
          this.stick.dx = 0;
          this.stick.dy = 0;
          this._syncInput(true);
          this._dirty = true;
          break;
        }
      }
    };

    window.__wxOnTouch = handle;
    if (!window.__WX__) {
      const c = this.game.renderer?.domElement;
      if (c) {
        c.addEventListener('touchstart', (e) => { e.preventDefault(); handle('touchstart', e); }, { passive: false });
        window.addEventListener('touchmove', (e) => handle('touchmove', e), { passive: false });
        window.addEventListener('touchend', (e) => handle('touchend', e), { passive: false });
        window.addEventListener('touchcancel', (e) => handle('touchcancel', e), { passive: false });
        c.addEventListener('mousedown', (e) => handle('touchstart', e));
        window.addEventListener('mousemove', (e) => handle('touchmove', e));
        window.addEventListener('mouseup', (e) => handle('touchend', e));
      }
    }
  }

  _syncInput(released) {
    const inp = this.game.input;
    if (!inp) return;
    const r = Math.max(36, this.stick.r);
    inp.touchStick.active = this.stick.active;
    inp.touchStick.x = this.stick.dx / r;
    inp.touchStick.y = this.stick.dy / r;
    if (released && typeof inp._tapBrake === 'function') {
      inp._tapBrake(performance.now());
    }
  }

  _roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  draw(dt = 0) {
    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
      if (this.toastTimer === 0) { this.toastMsg = ''; this._dirty = true; }
    }
    const now = performance.now();
    // Redraw at ~20 fps during flight for crisp compass/speed, or immediately when dirty
    if (!this._dirty && now - this._lastDraw < 50) return;
    this._dirty = false;
    this._lastDraw = now;

    const c = this.ctx;
    const W = this.w, H = this.h;
    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, W, H);

    if (this.game.state === 'title') {
      this._drawTitle(c, W, H);
    } else if (this.game.state === 'play') {
      this._drawHUD(c, W, H);
      this._drawStick(c, W, H);
    }
    if (this.game.ready) this._drawSettingsBtn(c, W);
    if (this.settingsOpen) this._drawSettingsModal(c, W, H);

    c.restore();
    this.tex.needsUpdate = true;
  }

  _drawTitle(c, W, H) {
    const g = c.createRadialGradient(W * 0.5, H * 0.4, 20, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
    if (!this.game.ready) {
      c.fillStyle = '#0b1522';
      c.fillRect(0, 0, W, H);
    } else {
      g.addColorStop(0, 'rgba(9, 22, 40, 0.12)');
      g.addColorStop(1, 'rgba(6, 14, 28, 0.65)');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }

    const cy = H * 0.44;
    c.textAlign = 'center';
    c.fillStyle = 'rgba(255, 248, 236, 0.78)';
    c.font = '500 11px sans-serif';
    c.fillText('A BROOM, AN ISLAND, A GOOD WIND', W * 0.5, cy - 62);

    c.fillStyle = '#fff8ec';
    c.font = 'italic 300 54px Georgia, serif';
    c.fillText('Petalwake', W * 0.5, cy);

    if (!this.game.ready) {
      const bw = Math.min(260, W * 0.7);
      const bx = (W - bw) * 0.5, by = cy + 32;
      this._roundRect(c, bx, by, bw, 6, 3);
      c.fillStyle = 'rgba(255,255,255,0.22)';
      c.fill();
      const fw = Math.max(8, bw * this.loadFrac);
      const grad = c.createLinearGradient(bx, 0, bx + bw, 0);
      grad.addColorStop(0, '#ff9ec4');
      grad.addColorStop(1, '#ffd36b');
      this._roundRect(c, bx, by, fw, 6, 3);
      c.fillStyle = grad;
      c.fill();

      c.fillStyle = 'rgba(255, 248, 236, 0.86)';
      c.font = '13px sans-serif';
      c.fillText(this.loadMsg, W * 0.5, by + 28);

      if (this.errorMsg) {
        c.fillStyle = '#ff9ec4';
        c.font = '12px sans-serif';
        c.fillText(this.errorMsg.slice(0, 42), W * 0.5, by + 56);
      }
      this._rects.start = null;
    } else {
      const bw = 176, bh = 46;
      const bx = (W - bw) * 0.5, by = cy + 34;
      const grad = c.createLinearGradient(0, by, 0, by + bh);
      grad.addColorStop(0, '#fff3e2');
      grad.addColorStop(1, '#ffd9e6');
      this._roundRect(c, bx, by, bw, bh, 23);
      c.fillStyle = grad;
      c.fill();
      c.fillStyle = '#2a1730';
      c.font = 'bold 14px sans-serif';
      c.fillText('TAKE OFF · 起飞', W * 0.5, by + 28);
      this._rects.start = { x: bx, y: by, w: bw, h: bh };

      c.fillStyle = 'rgba(255, 248, 236, 0.84)';
      c.font = '12px sans-serif';
      c.fillText('摇杆方向：上仰 · 下俯 · 左右转', W * 0.5, by + 76);
      c.fillText('推多远：中心刹车 · 中圈匀速 · 外圈加速', W * 0.5, by + 98);
      c.fillText('松手双击 · 着陆交货', W * 0.5, by + 120);
    }
  }

  _drawSettingsBtn(c, W) {
    const bw = 64, bh = 30;
    // Leave room for WeChat's top-right menu capsule when running in Mini Game
    const bx = window.__WX__ ? W - bw - 108 : W - bw - 14;
    const by = window.__WX__ ? 18 : 14;
    this._roundRect(c, bx, by, bw, bh, 15);
    c.fillStyle = 'rgba(255, 248, 236, 0.14)';
    c.fill();
    c.strokeStyle = 'rgba(255, 248, 236, 0.4)';
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = '#fff8ec';
    c.textAlign = 'center';
    c.font = 'bold 12px sans-serif';
    c.fillText('设置', bx + bw * 0.5, by + 19);
    this._rects.settings = { x: bx, y: by, w: bw, h: bh };
  }

  _drawSettingsModal(c, W, H) {
    c.fillStyle = 'rgba(6, 14, 28, 0.72)';
    c.fillRect(0, 0, W, H);
    const cw = Math.min(310, W * 0.88), ch = 310;
    const cx = (W - cw) * 0.5, cy = (H - ch) * 0.5;
    this._roundRect(c, cx, cy, cw, ch, 18);
    c.fillStyle = 'rgba(14, 24, 40, 0.96)';
    c.fill();
    c.strokeStyle = 'rgba(255, 248, 236, 0.25)';
    c.stroke();

    c.textAlign = 'center';
    c.fillStyle = '#fff8ec';
    c.font = 'italic 20px Georgia, serif';
    c.fillText('画质设置', W * 0.5, cy + 34);

    this._rects.opts = [];
    let oy = cy + 54;
    for (const p of PRESETS) {
      const ow = cw - 36, oh = 40, ox = cx + 18;
      const active = this.game.quality === p.id;
      this._roundRect(c, ox, oy, ow, oh, 10);
      c.fillStyle = active ? 'rgba(255, 211, 107, 0.28)' : 'rgba(255, 248, 236, 0.08)';
      c.fill();
      c.strokeStyle = active ? 'rgba(255, 211, 107, 0.8)' : 'rgba(255, 248, 236, 0.25)';
      c.stroke();
      c.fillStyle = '#fff8ec';
      c.font = 'bold 13px sans-serif';
      c.fillText(p.label, W * 0.5, oy + 25);
      this._rects.opts.push({ id: p.id, x: ox, y: oy, w: ow, h: oh });
      oy += 48;
    }

    const clw = 104, clh = 34, clx = (W - clw) * 0.5, cly = cy + ch - 48;
    const grad = c.createLinearGradient(0, cly, 0, cly + clh);
    grad.addColorStop(0, '#fff3e2');
    grad.addColorStop(1, '#ffd9e6');
    this._roundRect(c, clx, cly, clw, clh, 17);
    c.fillStyle = grad;
    c.fill();
    c.fillStyle = '#2a1730';
    c.font = 'bold 12px sans-serif';
    c.fillText('关闭', W * 0.5, cly + 21);
    this._rects.close = { x: clx, y: cly, w: clw, h: clh };
  }

  _drawHUD(c, W, H) {
    const g = this.game;
    const f = g.flight;
    c.shadowColor = 'rgba(0, 20, 50, 0.55)';
    c.shadowBlur = 8;

    // Top-left: Seeds
    const seeds = g.seeds;
    c.textAlign = 'left';
    c.fillStyle = '#ffd36b';
    c.beginPath();
    c.arc(22, 26, 6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff8ec';
    c.font = 'italic 22px Georgia, serif';
    const sc = seeds ? `${seeds.count}` : '0';
    c.fillText(sc, 34, 34);
    c.font = '12px sans-serif';
    c.fillStyle = 'rgba(255,248,236,0.75)';
    c.fillText(`/ ${seeds ? seeds.total : 0}`, 36 + c.measureText(sc).width * 1.45, 33);

    // Top-right (below settings button): Parcel target
    const target = g.gameplay?.courier?.target;
    if (target && f) {
      const dx = target.pos.x - f.pos.x, dz = target.pos.z - f.pos.z;
      const dist = Math.hypot(dx, dz);
      const distStr = dist >= 950 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist / 10) * 10} m`;
      c.textAlign = 'right';
      c.fillStyle = 'rgba(255,248,236,0.78)';
      c.font = '10px sans-serif';
      c.fillText('PARCEL FOR', W - 14, 62);
      c.fillStyle = '#fff8ec';
      c.font = 'italic 16px Georgia, serif';
      c.fillText(target.name || '', W - 14, 82);
      c.fillStyle = 'rgba(255,211,107,0.95)';
      c.font = '12px sans-serif';
      c.fillText(`${distStr} · ${g.gameplay.courier.count} delivered`, W - 14, 100);
    }

    // Bottom-left: Gust
    const stickTop = H - 28 - this.stick.r * 2;
    const barY = Math.min(H - 220, stickTop - 26);
    c.textAlign = 'left';
    this._roundRect(c, 16, barY, 130, 4, 2);
    c.fillStyle = 'rgba(255,255,255,0.22)';
    c.fill();
    this._roundRect(c, 16, barY, 130 * (f ? f.gust : 0), 4, 2);
    c.fillStyle = '#ff9ec4';
    c.fill();
    c.fillStyle = 'rgba(255,248,236,0.72)';
    c.font = '10px sans-serif';
    c.fillText('GUST', 16, barY + 18);

    // Bottom-right: Speed
    c.textAlign = 'right';
    c.fillStyle = '#fff8ec';
    c.font = 'italic 28px Georgia, serif';
    const kmh = f ? Math.round(f.speed * 3.6) : 0;
    c.fillText(`${kmh}`, W - 46, barY + 14);
    c.fillStyle = 'rgba(255,248,236,0.72)';
    c.font = '10px sans-serif';
    c.fillText('KM/H', W - 14, barY + 14);

    // Toast
    if (this.toastMsg) {
      c.textAlign = 'center';
      c.fillStyle = '#fff8ec';
      c.font = 'italic 18px Georgia, serif';
      c.fillText(this.toastMsg, W * 0.5, H * 0.22);
    }
    c.shadowBlur = 0;
  }

  _drawStick(c, W, H) {
    const r = this.stick.r;
    const cx = W * 0.5;
    const cy = H - 28 - r;

    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = this.stick.active ? 'rgba(255, 248, 236, 0.16)' : 'rgba(255, 248, 236, 0.10)';
    c.fill();
    c.strokeStyle = this.stick.active ? 'rgba(255, 211, 107, 0.65)' : 'rgba(255, 248, 236, 0.34)';
    c.lineWidth = 1;
    c.stroke();

    c.beginPath();
    c.arc(cx, cy, r * 0.68, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(255, 248, 236, 0.18)';
    c.stroke();

    c.beginPath();
    c.arc(cx, cy, r * 0.18, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255, 248, 236, 0.10)';
    c.fill();

    const kx = cx + this.stick.dx;
    const ky = cy + this.stick.dy;
    const kr = r * 0.36;
    const grad = c.createRadialGradient(kx - kr * 0.25, ky - kr * 0.25, 2, kx, ky, kr);
    grad.addColorStop(0, '#fff8ec');
    grad.addColorStop(1, 'rgba(255, 158, 196, 0.88)');
    c.beginPath();
    c.arc(kx, ky, kr, 0, Math.PI * 2);
    c.fillStyle = grad;
    c.fill();

    c.textAlign = 'center';
    c.fillStyle = 'rgba(255, 248, 236, 0.72)';
    c.font = '10px sans-serif';
    c.fillText('方向姿态 · 远近快慢', cx, cy + r + 16);
  }
}
