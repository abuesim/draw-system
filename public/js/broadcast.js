/* =====================================================
   broadcast.js
   حركة: بطيء → يتسارع → يتباطأ حتى التوقف
   الأرقام تصعد من الأعلى — بدون مستطيل
   ===================================================== */

const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${wsProto}://${location.host}`);

const root          = document.getElementById('broadcast-root');
const digitsEl      = document.getElementById('digits-container');
const progressWrap  = document.getElementById('progress-wrap');
const progressFill  = document.getElementById('progress-fill');
const winnerInfo    = document.getElementById('winner-info');
const winnerNameEl  = document.getElementById('winner-name-display');
const winnerExtraEl = document.getElementById('winner-extra-display');
const topTextEl     = document.getElementById('topTextEl');
const bottomTextEl  = document.getElementById('bottomTextEl');
const logoImg       = document.getElementById('logoImg');

let settings = {
  digits: 4, duration: 20,
  template: 'neon-vegas',
  background: 'transparent',
  digitWidth: 120, digitHeight: 180,
  digitGap: 16,
  topText: '', bottomText: '',
  topTextY: 44, bottomTextY: 44,
  showProgress: true,
};

let reels = [];
let progressInterval = null;

/* ─── WebSocket ─────────────────────────────────────── */
ws.addEventListener('open', () => {
  ws.send(JSON.stringify({ type: 'identify', role: 'broadcast' }));
});

ws.addEventListener('message', ({ data }) => {
  const msg = JSON.parse(data);
  switch (msg.type) {
    case 'state':
      settings = { ...settings, ...msg.state.settings };
      applySettings();
      if (msg.state.phase === 'winner' && msg.state.winner) showWinner(msg.state.winner);
      break;
    case 'settings_updated':
      settings = { ...settings, ...msg.settings };
      applySettings();
      break;
    case 'start_draw':
      settings = { ...settings, ...msg.settings };
      applySettings();
      startDraw();
      break;
    case 'winner':
      showWinner(msg.winner);
      break;
    case 'reset':
      resetView();
      break;
  }
});

ws.addEventListener('close', () => setTimeout(() => location.reload(), 3000));

/* ─── إعدادات ───────────────────────────────────────── */
function applySettings() {
  root.className = `tpl-${settings.template}`;

  const bg = settings.background;
  if      (bg === 'transparent')                          root.style.background = 'transparent';
  else if (bg === 'black')                                root.style.background = '#000';
  else if (bg === 'custom-color' && settings.bgColor)     root.style.background = settings.bgColor;
  else if (bg === 'image'        && settings.bgImageUrl)  root.style.background = `url("${settings.bgImageUrl}") center/cover no-repeat`;
  else                                                    root.style.background = 'transparent';

  topTextEl.textContent    = settings.topText    || '';
  bottomTextEl.textContent = settings.bottomText || '';
  if (settings.logoUrl) { logoImg.src = settings.logoUrl; logoImg.style.display = 'block'; }

  // Gap between digit boxes
  digitsEl.style.gap = `${settings.digitGap ?? 16}px`;

  // Text vertical positions
  topTextEl.style.top    = `${settings.topTextY    ?? 44}px`;
  bottomTextEl.style.bottom = `${settings.bottomTextY ?? 44}px`;

  buildReels();
}

/* =====================================================
   SlotReel — خانة واحدة — أنيميشن سلس بـ rAF
   ▸ الشريط: 3 صور [incoming][visible][below]
   ▸ الشريط يتحرك باستمرار دون قطع → ناعم جداً
   ▸ تسارع ease-in تربيعي، تباطؤ ease-out تكعيبي
   ===================================================== */
class SlotReel {
  constructor(container, dW, dH) {
    this.container   = container;
    this.dH          = dH;
    this.current     = 0;
    this._pos        = 0;       // موضع التمرير داخل الخانة الحالية (0..dH)
    this._rafId      = null;
    this._delayTimer = null;
    this._build(dW, dH);
  }

  _build(dW, dH) {
    this.container.style.position = 'relative';
    this.container.style.overflow = 'hidden';

    this.strip = document.createElement('div');
    this.strip.className = 'reel-strip';
    this.strip.style.height = `${dH * 3}px`;

    this.imgs = [];
    for (let i = 0; i < 3; i++) {
      const img = document.createElement('img');
      img.style.height   = `${dH}px`;
      img.draggable      = false;
      this.strip.appendChild(img);
      this.imgs.push(img);
    }
    this.container.appendChild(this.strip);
    this._show(0);
  }

  /* ضبط الشريط على رقم بدون أنيميشن */
  _show(d) {
    this.current = d;
    this._pos    = 0;
    this.imgs[0].src = `/img/0${(d + 1) % 10}.png`; // فوق (القادم التالي)
    this.imgs[1].src = `/img/0${d}.png`;              // مرئي
    this.imgs[2].src = `/img/0${(d + 9) % 10}.png`; // تحت
    this.strip.style.transition = 'none';
    this.strip.style.transform  = `translateY(-${this.dH}px)`;
  }

  /* تقديم الشريط خطوة واحدة (يُستدعى عند تجاوز dH) */
  _advance() {
    this.current = (this.current + 1) % 10;
    this.imgs[0].src = `/img/0${(this.current + 1) % 10}.png`;
    this.imgs[1].src = `/img/0${this.current}.png`;
    this.imgs[2].src = `/img/0${(this.current + 9) % 10}.png`;
  }

  _cancelAll() {
    if (this._rafId)      { cancelAnimationFrame(this._rafId); this._rafId = null; }
    if (this._delayTimer) { clearTimeout(this._delayTimer);    this._delayTimer = null; }
  }

  _stop() {
    this._cancelAll();
    this._show(this.current);
  }

  /* ─────────────────────────────────────────────────
     startSpinning(totalDurationMs)
     تسارع ease-in تكعيبي — يبدأ شبه ساكن ثم يتسارع
       0.05 px/ms → 2.2 px/ms  خلال 40% من المدة
  ──────────────────────────────────────────────────── */
  startSpinning(totalDurationMs) {
    this._cancelAll();
    const SLOW     = 0.05;  // px/ms — شبه ساكن في البداية
    const FAST     = 2.2;   // px/ms — السرعة القصوى
    const ACCEL_MS = Math.min(totalDurationMs * 0.40, 5000);

    let lastStamp = null;
    const t0 = performance.now();
    this.strip.style.transition = 'none';

    const loop = (stamp) => {
      if (lastStamp === null) lastStamp = stamp;
      const dt      = Math.min(stamp - lastStamp, 50);
      lastStamp     = stamp;

      const elapsed = stamp - t0;
      const p       = Math.min(elapsed / ACCEL_MS, 1);
      const speed   = SLOW + (FAST - SLOW) * (p * p * p); // ease-in تكعيبي = بداية أبطأ

      this._pos += speed * dt;
      while (this._pos >= this.dH) {
        this._pos -= this.dH;
        this._advance();
      }
      this.strip.style.transform = `translateY(${this._pos - this.dH}px)`;
      this._rafId = requestAnimationFrame(loop);
    };

    this._rafId = requestAnimationFrame(loop);
  }

  /* ─────────────────────────────────────────────────
     decelerateTo(targetDigit, decelMs, delayMs)
     ▸ خلال فترة التأخير: تواصل الدوران بدون تجميد
     ▸ بعدها: تباطؤ ease-out تكعيبي حتى الهدف
  ──────────────────────────────────────────────────── */
  decelerateTo(targetDigit, decelMs, delayMs, onDone) {
    this._cancelAll(); // أوقف الدوران السابق

    const FAST = 2.2; // px/ms — مطابق للذروة في startSpinning

    /* ── مرحلة التباطؤ ─────────────────────────────── */
    const startDecel = () => {
      const naturalDist = (FAST * decelMs) / 3; // مسافة ease-out تكعيبي الطبيعية

      const slotsBase  = ((targetDigit - this.current + 10) % 10) || 10;
      let   totalSlots = slotsBase;
      while (totalSlots * this.dH < naturalDist * 0.7) totalSlots += 10;
      const totalDist  = totalSlots * this.dH;

      const t0 = performance.now();
      let prevScrolled = 0;
      this.strip.style.transition = 'none';

      const loop = (stamp) => {
        const elapsed  = Math.min(stamp - t0, decelMs);
        const p        = elapsed / decelMs;
        const eased    = 1 - Math.pow(1 - p, 3); // ease-out تكعيبي
        const scrolled = eased * totalDist;
        const delta    = scrolled - prevScrolled;
        prevScrolled   = scrolled;

        this._pos += delta;
        while (this._pos >= this.dH) {
          this._pos -= this.dH;
          this._advance();
        }
        this.strip.style.transform = `translateY(${this._pos - this.dH}px)`;

        if (elapsed < decelMs) {
          this._rafId = requestAnimationFrame(loop);
        } else {
          this._show(targetDigit);
          if (onDone) onDone();
        }
      };

      this._rafId = requestAnimationFrame(loop);
    };

    /* ── فترة الانتظار: استمر في الدوران بسرعة ثابتة ── */
    if (delayMs > 0) {
      let lastStamp = null;
      const t0 = performance.now();
      this.strip.style.transition = 'none';

      const spinLoop = (stamp) => {
        if (lastStamp === null) lastStamp = stamp;
        const dt      = Math.min(stamp - lastStamp, 50);
        lastStamp     = stamp;

        this._pos += FAST * dt;
        while (this._pos >= this.dH) {
          this._pos -= this.dH;
          this._advance();
        }
        this.strip.style.transform = `translateY(${this._pos - this.dH}px)`;

        if (stamp - t0 < delayMs) {
          this._rafId = requestAnimationFrame(spinLoop);
        } else {
          startDecel();
        }
      };

      this._rafId = requestAnimationFrame(spinLoop);
    } else {
      startDecel();
    }
  }
}

/* ─── بناء الخانات ──────────────────────────────────── */
function buildReels() {
  reels.forEach(r => r._stop());
  reels = [];
  digitsEl.innerHTML = '';

  const dW = settings.digitWidth  || 120;
  const dH = settings.digitHeight || 180;

  for (let i = 0; i < settings.digits; i++) {
    const box = document.createElement('div');
    box.className = 'digit-box';
    box.style.cssText = `width:${dW}px; height:${dH}px;`;
    digitsEl.appendChild(box);

    reels.push(new SlotReel(box, dW, dH));
  }
}

/* ─── بدء السحب ─────────────────────────────────────── */
function startDraw() {
  winnerInfo.style.display = 'none';
  stopConfetti();
  clearInterval(progressInterval);

  const totalMs = (settings.duration || 20) * 1000;

  reels.forEach(r => {
    r._show(0);
    r.startSpinning(totalMs);
  });

  if (settings.showProgress) {
    progressWrap.style.opacity = '1';
    progressFill.style.width   = '0%';
    const t0 = Date.now();
    progressInterval = setInterval(() => {
      const p = Math.min((Date.now() - t0) / totalMs, 1);
      progressFill.style.width = `${p * 100}%`;
      if (p >= 1) clearInterval(progressInterval);
    }, 120);
  }
}

/* ─── عرض الفائز ────────────────────────────────────── */
function showWinner(winner) {
  if (!winner) return;
  clearInterval(progressInterval);

  // تنظيف آمن: تحويل لنص ثم pad، ثم استخراج أرقام فقط
  const raw    = String(winner.number ?? '').replace(/[^\d]/g, '');
  const numStr = (raw || '0').padStart(settings.digits, '0');
  const digits = numStr.slice(-settings.digits).split('')
                       .map(d => { const n = parseInt(d, 10); return isNaN(n) ? 0 : n; });

  const DECEL_MS   = 3000; // مدة التباطؤ
  const STAGGER_MS = 300;  // تأخير بين كل خانة والتالية

  /* decelerateTo تلغي الدوران السابق داخلياً — لا حاجة لـ _stop هنا */
  let done = 0;
  reels.forEach((reel, i) => {
    reel.decelerateTo(digits[i], DECEL_MS, i * STAGGER_MS, () => {
      done++;
      if (done === reels.length) _onAllDone(winner);
    });
  });
}

function _onAllDone(winner) {
  if (settings.showProgress) {
    progressFill.style.width  = '100%';
    setTimeout(() => { progressWrap.style.opacity = '0'; }, 1200);
  }
  if (winner.name || winner.extra) {
    winnerNameEl.textContent  = winner.name  || '';
    winnerExtraEl.textContent = winner.extra || '';
    winnerInfo.style.display  = 'block';
  }
  launchConfetti();
}

/* ─── إعادة تعيين ───────────────────────────────────── */
function resetView() {
  clearInterval(progressInterval);
  reels.forEach(r => r._stop());
  winnerInfo.style.display   = 'none';
  progressWrap.style.opacity = '0';
  progressFill.style.width   = '0%';
  stopConfetti();
  reels.forEach(r => r._show(0));
}

/* ─── كونفيتي ───────────────────────────────────────── */
const canvas = document.getElementById('confetti-canvas');
const ctx    = canvas.getContext('2d');
let pieces   = [];
let cfRaf    = null;

function launchConfetti() {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
  pieces = [];
  const pal = ['#00c8ff','#ff00cc','#ffee00','#00ff88','#ff6600','#bb00ff','#ff3366'];
  for (let i = 0; i < 200; i++) {
    pieces.push({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 180,
      w: Math.random() * 12 + 4,
      h: Math.random() * 7  + 3,
      c: pal[i % pal.length],
      vx: (Math.random() - 0.5) * 5,
      vy: Math.random() * 4 + 2,
      r: Math.random() * 360,
      rs: (Math.random() - 0.5) * 8,
    });
  }
  if (cfRaf) cancelAnimationFrame(cfRaf);
  _cf();
}

function _cf() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  pieces.forEach(p => {
    p.x += p.vx; p.y += p.vy; p.vy += 0.06; p.r += p.rs;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.r * Math.PI / 180);
    ctx.fillStyle = p.c;
    ctx.fillRect(-p.w/2, -p.h/2, p.w, p.h);
    ctx.restore();
  });
  pieces = pieces.filter(p => p.y < canvas.height + 40);
  cfRaf  = pieces.length ? requestAnimationFrame(_cf) : null;
  if (!cfRaf) ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function stopConfetti() {
  if (cfRaf) { cancelAnimationFrame(cfRaf); cfRaf = null; }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  pieces = [];
}

window.addEventListener('resize', () => {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
});

buildReels();
