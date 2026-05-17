// ===== التحقق من الجلسة =====
const token = localStorage.getItem('drawToken');
if (!token) { window.location.href = '/'; }

document.getElementById('userName').textContent = localStorage.getItem('drawUser') || '';

function logout() {
  localStorage.removeItem('drawToken');
  localStorage.removeItem('drawUser');
  window.location.href = '/';
}

function openBroadcast() {
  window.open('/broadcast.html', '_blank');
}

// ===== WebSocket =====
const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
let ws;
let wsReady = false;

function connectWS() {
  ws = new WebSocket(`${wsProto}://${location.host}`);
  ws.addEventListener('open', () => {
    wsReady = true;
    ws.send(JSON.stringify({ type: 'identify', role: 'control' }));
    setStatus('connected', 'متصل');
  });
  ws.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.type === 'history')  renderHistory(msg.history);
    if (msg.type === 'winner')   onWinner(msg.winner);
    if (msg.type === 'reset')    onReset();
  });
  ws.addEventListener('close', () => {
    wsReady = false;
    setStatus('error', 'انقطع الاتصال — إعادة المحاولة...');
    setTimeout(connectWS, 3000);
  });
  ws.addEventListener('error', () => {
    wsReady = false;
    setStatus('error', 'خطأ في الاتصال');
  });
}
connectWS();

function send(obj) {
  if (wsReady && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function setStatus(cls, text) {
  const el = document.getElementById('connStatus');
  el.className = `connection-status ${cls}`;
  el.innerHTML = `<span class="dot"></span> ${text}`;
}

// ===== التنقل بين التبويبات =====
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    if (btn.dataset.tab === 'history') loadHistory();
  });
});

// ===== حالة السحب =====
let drawState = 'idle'; // idle | drawing | winner
let lastWinner = null;
let excludedNumbers = new Set();
let excelData = null;
let currentSource = 'range';
let selectedDigits = 4;
let selectedDuration = 20;
let drawAnimFrame = null;
let drawStartTime = null;

// ===== مصدر الأرقام =====
function setSource(src) {
  currentSource = src;
  document.getElementById('srcRange').classList.toggle('active', src === 'range');
  document.getElementById('srcExcel').classList.toggle('active', src === 'excel');
  document.getElementById('rangeInputs').classList.toggle('hidden', src !== 'range');
  document.getElementById('excelPanel').classList.toggle('hidden', src !== 'excel');
}

// ===== عدد الخانات =====
document.querySelectorAll('.digit-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.digit-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedDigits = parseInt(btn.dataset.n);
    buildPreviewDigits();
    applyDesign();
  });
});
// تفعيل 4 افتراضياً
document.querySelector('[data-n="4"]')?.classList.add('active');

// ===== مدة السحب =====
document.querySelectorAll('.dur-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.dur-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const custom = document.getElementById('customDuration');
    if (btn.dataset.s === 'custom') {
      custom.classList.remove('hidden');
      selectedDuration = parseInt(custom.value) || 20;
    } else {
      custom.classList.add('hidden');
      selectedDuration = parseInt(btn.dataset.s);
    }
  });
});
document.getElementById('customDuration').addEventListener('input', e => {
  selectedDuration = Math.max(3, Math.min(60, parseInt(e.target.value) || 20));
});

// ===== القوالب =====
document.querySelectorAll('.template-card').forEach(card => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.template-card').forEach(c => c.classList.remove('active'));
    card.classList.add('active');
    applyDesign();
  });
});

// ===== أحجام الخانات =====
document.querySelectorAll('.size-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.size-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('digitWidth').value  = btn.dataset.w;
    document.getElementById('digitHeight').value = btn.dataset.h;
    applyDesign();
  });
});

// ===== المسافة بين الخانات =====
document.querySelectorAll('.gap-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.gap-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('digitGap').value = btn.dataset.g;
    applyDesign();
  });
});

// ===== الخلفية =====
document.querySelectorAll('.bg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.bg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const bg = btn.dataset.bg;
    document.getElementById('bgColor').style.display = bg === 'custom-color' ? 'block' : 'none';
    document.getElementById('bgImage').style.display = bg === 'image' ? 'block' : 'none';
    applyDesign();
  });
});

// ===== الاتجاه =====
document.querySelectorAll('.dir-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.dir-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    applyDesign();
  });
});

// ===== جمع الإعدادات الحالية =====
function getSettings() {
  const template = document.querySelector('.template-card.active')?.dataset.t || 'neon-vegas';
  const bg = document.querySelector('.bg-btn.active')?.dataset.bg || 'transparent';
  const direction = document.querySelector('.dir-btn.active')?.dataset.d || 'landscape';

  return {
    digits:       selectedDigits,
    duration:     selectedDuration,
    template,
    background:   bg,
    bgColor:      document.getElementById('bgColor').value,
    direction,
    digitWidth:   parseInt(document.getElementById('digitWidth').value)  || 120,
    digitHeight:  parseInt(document.getElementById('digitHeight').value) || 180,
    digitGap:     parseInt(document.getElementById('digitGap').value)    ?? 16,
    topText:      document.getElementById('topText').value,
    bottomText:   document.getElementById('bottomText').value,
    topTextY:     parseInt(document.getElementById('topTextY').value)    ?? 44,
    bottomTextY:  parseInt(document.getElementById('bottomTextY').value) ?? 44,
    showProgress: document.getElementById('showProgress').checked,
    easing:       document.getElementById('easingOn').checked,
  };
}

function applyDesign() {
  const s = getSettings();
  send({ type: 'update_settings', settings: s });
  buildPreviewDigits();
}

// ===== معاينة الأرقام =====
function buildPreviewDigits() {
  const el = document.getElementById('previewDigits');
  const template = document.querySelector('.template-card.active')?.dataset.t || 'neon-vegas';
  el.innerHTML = '';
  for (let i = 0; i < selectedDigits; i++) {
    const box = document.createElement('div');
    box.className = 'preview-digit-box';
    box.id = `prev-digit-${i}`;
    if (template === 'classic') {
      box.style.borderColor = '#c8a84b';
      box.style.boxShadow = '0 0 10px rgba(200,168,75,0.3)';
      box.style.color = '#c8a84b';
      box.style.textShadow = 'none';
    } else if (template === 'heritage') {
      box.style.borderColor = '#4488ff';
    } else if (template === 'transparent') {
      box.style.borderColor = 'rgba(255,255,255,0.3)';
      box.style.boxShadow = 'none';
      box.style.background = 'rgba(255,255,255,0.08)';
    }
    box.textContent = '0';
    el.appendChild(box);
  }
}
buildPreviewDigits();

// ===== توليد رقم عشوائي =====
function generateNumber() {
  if (currentSource === 'excel' && excelData) {
    const drawCol = document.getElementById('drawColumn').value;
    if (!drawCol) { alert('اختر عمود السحب الرئيسي أولاً'); return null; }

    const noRepeat  = document.getElementById('noRepeat').checked;
    const weightCol = Object.keys(excelData.colRoles || {})
                            .find(c => excelData.colRoles[c] === 'weight');

    // pool: كل صف كاملاً مع قيمة السحب كنص
    let pool = excelData.rows
      .map((row, idx) => ({
        row,                                           // الصف الكامل ← مهم
        num: String(row[drawCol] ?? '').trim(),        // قيمة السحب كنص
        idx,
      }))
      .filter(r => r.num !== '');                      // استبعاد الفارغ

    if (!pool.length) { alert('عمود السحب فارغ'); return null; }

    if (noRepeat) pool = pool.filter(r => !excludedNumbers.has(r.num));
    if (!pool.length) { alert('جميع الأرقام فازت! امسح السجل أو أعِد رفع الملف.'); return null; }

    // السحب الموزون
    let picked;
    if (weightCol) {
      const total = pool.reduce((s, r) => s + (parseFloat(r.row[weightCol]) || 1), 0);
      let rand = Math.random() * total;
      for (const item of pool) {
        rand -= (parseFloat(item.row[weightCol]) || 1);
        if (rand <= 0) { picked = item; break; }
      }
      picked = picked || pool[pool.length - 1];
    } else {
      picked = pool[Math.floor(Math.random() * pool.length)];
    }

    const nameCol1 = document.getElementById('nameCol1').value;
    const nameCol2 = document.getElementById('nameCol2').value;
    const extraCol = document.getElementById('extraColumn').value;

    // ← الإصلاح: استخدام picked.row (الصف الكامل) وليس picked.val
    const part1    = nameCol1 ? String(picked.row[nameCol1] ?? '').trim() : '';
    const part2    = nameCol2 ? String(picked.row[nameCol2] ?? '').trim() : '';
    const fullName = [part1, part2].filter(Boolean).join(' ');

    return {
      number: picked.num,                                          // نص نظيف دائماً
      name:   fullName,
      extra:  extraCol ? String(picked.row[extraCol] ?? '').trim() : '',
      rowIdx: picked.idx,
    };
  } else {
    // نطاق عددي
    const from     = parseInt(document.getElementById('rangeFrom').value) || 1;
    const to       = parseInt(document.getElementById('rangeTo').value)   || 9999;
    const noRepeat = document.getElementById('noRepeat').checked;

    let attempts = 0, num;
    do {
      num = Math.floor(Math.random() * (to - from + 1)) + from;
      attempts++;
    } while (noRepeat && excludedNumbers.has(String(num)) && attempts < 1000);

    return { number: String(num), name: '', extra: '' };
  }
}

// ===== بدء السحب =====
let pendingWinner = null;

function startDraw() {
  if (drawState === 'drawing') return;

  const winner = generateNumber();
  if (!winner) return;
  pendingWinner = winner;

  drawState = 'drawing';
  document.getElementById('btnStart').disabled = true;
  document.getElementById('btnReset').disabled = false;
  document.getElementById('btnRedo').style.display = 'none';
  document.getElementById('winnerOverlay').style.display = 'none';

  const s = getSettings();
  send({ type: 'start_draw', settings: s });

  // بدء أنيميشن المعاينة
  const duration = selectedDuration * 1000;
  drawStartTime = Date.now();
  animatePreview(winner, duration);

  // شريط التقدم
  if (s.showProgress) {
    const wrap = document.getElementById('progressWrap');
    const fill = document.getElementById('progressBar');
    wrap.style.display = 'block';
    fill.style.width = '0%';
    const prog = setInterval(() => {
      const p = Math.min((Date.now() - drawStartTime) / duration, 1);
      fill.style.width = `${p * 100}%`;
      if (p >= 1) clearInterval(prog);
    }, 100);
  }

  // إرسال الفائز عند انتهاء المدة
  setTimeout(() => {
    sendWinner(winner);
  }, duration);
}

function animatePreview(winner, duration) {
  const startTime = Date.now();
  let speed = 60;

  function tick() {
    const elapsed = Date.now() - startTime;
    const progress = Math.min(elapsed / duration, 1);

    if (document.getElementById('easingOn').checked && progress > 0.7) {
      speed = Math.round(60 + ((progress - 0.7) / 0.3) * 440);
    }

    for (let i = 0; i < selectedDigits; i++) {
      const el = document.getElementById(`prev-digit-${i}`);
      if (el) el.textContent = Math.floor(Math.random() * 10);
    }

    if (progress < 1) {
      drawAnimFrame = setTimeout(tick, speed);
    } else {
      // عرض الرقم الفائز في المعاينة
      const numStr = String(winner.number).padStart(selectedDigits, '0');
      for (let i = 0; i < selectedDigits; i++) {
        const el = document.getElementById(`prev-digit-${i}`);
        if (el) el.textContent = numStr[i] ?? '0';
      }
    }
  }
  drawAnimFrame = setTimeout(tick, speed);
}

function sendWinner(winner) {
  if (document.getElementById('noRepeat').checked) {
    excludedNumbers.add(String(winner.number));
  }
  send({ type: 'set_winner', winner });
}

function onWinner(winner) {
  drawState = 'winner';
  lastWinner = winner;
  document.getElementById('btnStart').disabled = false;
  document.getElementById('btnRedo').style.display = 'inline-flex';

  // تلوين صف الفائز في جدول Excel
  if (winner.rowIdx !== undefined) {
    _winnerRowIdx = winner.rowIdx;
    renderExcelTable();
  }

  const overlay = document.getElementById('winnerOverlay');
  const numStr  = String(winner.number ?? '').padStart(selectedDigits, '0');

  // تحديث المعاينة
  for (let i = 0; i < selectedDigits; i++) {
    const el = document.getElementById(`prev-digit-${i}`);
    if (el) el.textContent = numStr[i] ?? '0';
  }

  document.getElementById('winnerNumber').textContent = numStr;
  document.getElementById('winnerNameDisp').textContent  = winner.name  || '';
  document.getElementById('winnerExtraDisp').textContent = winner.extra || '';
  overlay.style.display = 'flex';

  loadHistory();
}

function onReset() {
  drawState = 'idle';
  document.getElementById('winnerOverlay').style.display = 'none';
  document.getElementById('progressWrap').style.display = 'none';
  document.getElementById('progressBar').style.width = '0%';
  buildPreviewDigits();
}

function resetDraw() {
  if (drawAnimFrame) { clearTimeout(drawAnimFrame); drawAnimFrame = null; }
  drawState = 'idle';
  document.getElementById('btnStart').disabled = false;
  document.getElementById('btnReset').disabled = true;
  document.getElementById('btnRedo').style.display = 'none';
  document.getElementById('progressWrap').style.display = 'none';
  send({ type: 'reset' });
  onReset();
}

function redrawLast() {
  if (lastWinner) {
    excludedNumbers.delete(String(lastWinner.number));
  }
  resetDraw();
  setTimeout(startDraw, 300);
}

// ===== Excel =====
let excelRows = [];
let excelCols = [];

function loadExcel(input) {
  const file = input.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = e => {
    const wb = XLSX.read(e.target.result, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const json  = XLSX.utils.sheet_to_json(sheet, { defval: '' });

    if (!json.length) { alert('الملف فارغ أو لا يحتوي على بيانات'); return; }

    excelRows = json.slice(0, 10000);
    excelCols = Object.keys(json[0]);

    excelData = { rows: excelRows, columns: excelCols, colRoles: {} };

    document.getElementById('excelPreviewCard').classList.remove('hidden');
    document.getElementById('colMappingCard').style.display = 'block';
    document.getElementById('excelInfo').textContent =
      `✓ تم رفع الملف — ${excelRows.length} صف، ${excelCols.length} عمود`;

    renderExcelTable();
    renderColMapping();
    updateExcelSelects();

    // تحديث حالة تبويب السحب
    const statusEl = document.getElementById('excelStatus');
    const colSel   = document.getElementById('excelColSelect');
    statusEl.classList.add('hidden');
    colSel.classList.remove('hidden');
    updateExcelSelectsInDraw();

    document.getElementById('validationReport').style.display = 'none';
  };
  reader.readAsArrayBuffer(file);
}

let _winnerRowIdx = null; // لتلوين صف الفائز

function renderExcelTable(drawColOverride) {
  const wrap    = document.getElementById('excelTable');
  const drawCol = drawColOverride || document.getElementById('drawColumn')?.value || '';
  const preview = excelRows.slice(0, 15);

  // احسب أقصى طول للخانات في عمود السحب
  let maxLen = 0;
  if (drawCol) {
    maxLen = Math.max(0, ...excelRows.map(r =>
      String(r[drawCol] ?? '').replace(/\D/g, '').length
    ));
  }

  let html = '<table><thead><tr>';
  excelCols.forEach(c => { html += `<th>${c}</th>`; });
  html += '</tr></thead><tbody>';

  preview.forEach((row, i) => {
    const numVal  = drawCol ? String(row[drawCol] ?? '').replace(/\D/g, '') : '';
    const isWinner = i === _winnerRowIdx;
    const isShort  = drawCol && maxLen > 0 && numVal.length > 0 && numVal.length < maxLen;
    const isEmpty  = drawCol && String(row[drawCol] ?? '').trim() === '';

    let rowStyle = '';
    if (isWinner)    rowStyle = 'background:rgba(0,230,118,0.18);border-right:3px solid #00e676';
    else if (isEmpty) rowStyle = 'background:rgba(255,68,68,0.08);border-right:3px solid #ff4444';
    else if (isShort) rowStyle = 'background:rgba(255,180,0,0.10);border-right:3px solid #ffb800';

    html += `<tr style="${rowStyle}" data-row="${i}">`;
    excelCols.forEach(c => {
      const isDrawCell = c === drawCol;
      html += `<td style="${isDrawCell ? 'font-weight:700;direction:ltr;text-align:left' : ''}">${row[c] ?? ''}</td>`;
    });
    html += '</tr>';
  });

  if (excelRows.length > 15) {
    html += `<tr><td colspan="${excelCols.length}" style="text-align:center;color:var(--text-muted);font-size:12px;padding:10px">
      ... و${(excelRows.length - 15).toLocaleString('ar')} صف إضافي (إجمالي ${excelRows.length.toLocaleString('ar')})
    </td></tr>`;
  }

  html += '</tbody></table>';
  wrap.innerHTML = html;
}

function renderColMapping() {
  const wrap = document.getElementById('colMappingTable');
  wrap.innerHTML = '';
  const roles = ['draw','name','last_name','extra','hidden','weight'];
  const roleLabels = {
    draw:      'عمود السحب الرئيسي',
    name:      'الاسم الأول',
    last_name: 'اسم العائلة',
    extra:     'بيانات إضافية',
    hidden:    'مخفي عن البث',
    weight:    'وزن السحب (عدد التذاكر)',
  };

  excelCols.forEach(col => {
    const row = document.createElement('div');
    row.className = 'col-row';
    row.innerHTML = `
      <span class="col-name">${col}</span>
      <div class="col-role">
        <select onchange="excelData.colRoles['${col}']=this.value; updateExcelSelectsInDraw(); if(this.value==='draw') onDrawColChange('${col}')">
          <option value="">— بدون دور —</option>
          ${roles.map(r => `<option value="${r}">${roleLabels[r]}</option>`).join('')}
        </select>
      </div>
    `;
    wrap.appendChild(row);
  });
}

function updateExcelSelects() {
  const optionalSelects = ['nameCol1','nameCol2','extraColumn'];
  optionalSelects.forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '<option value="">— لا يوجد —</option>';
    excelCols.forEach(c => {
      sel.innerHTML += `<option value="${c}" ${c === prev ? 'selected' : ''}>${c}</option>`;
    });
  });
  // عمود السحب (بدون خيار فارغ)
  const drawSel = document.getElementById('drawColumn');
  if (!drawSel) return;
  const prevDraw = drawSel.value;
  drawSel.innerHTML = '';
  excelCols.forEach(c => {
    drawSel.innerHTML += `<option value="${c}" ${c === prevDraw ? 'selected' : ''}>${c}</option>`;
  });
}

function updateExcelSelectsInDraw() {
  updateExcelSelects();
  const roles = excelData?.colRoles || {};
  const drawCol  = excelCols.find(c => roles[c] === 'draw');
  const name1Col = excelCols.find(c => roles[c] === 'name');
  const name2Col = excelCols.find(c => roles[c] === 'last_name');
  const extraCol = excelCols.find(c => roles[c] === 'extra');

  if (drawCol)  { document.getElementById('drawColumn').value  = drawCol;  onDrawColChange(drawCol); }
  if (name1Col) { document.getElementById('nameCol1').value    = name1Col; }
  if (name2Col) { document.getElementById('nameCol2').value    = name2Col; }
  if (extraCol) { document.getElementById('extraColumn').value = extraCol; }
}

/* قراءة عدد الخانات تلقائياً من عمود السحب */
function onDrawColChange(colName) {
  if (!excelData || !colName) return;
  const vals = excelData.rows
    .map(r => String(r[colName] ?? '').trim())
    .filter(v => v.length > 0);
  if (!vals.length) return;

  const maxLen = Math.max(...vals.map(v => v.replace(/\D/g, '').length || v.length));
  const clamped = Math.max(3, Math.min(10, maxLen));

  // تحديث أزرار عدد الخانات
  selectedDigits = clamped;
  document.querySelectorAll('.digit-btn').forEach(btn => {
    btn.classList.toggle('active', parseInt(btn.dataset.n) === clamped);
  });
  buildPreviewDigits();
  applyDesign();

  // إظهار شارة التأكيد
  const badge   = document.getElementById('digitsAutoBadge');
  const numSpan = document.getElementById('digitsAutoNum');
  if (badge && numSpan) {
    numSpan.textContent = clamped;
    badge.classList.remove('hidden');
  }
}

function validateFile() {
  if (!excelData) return;
  const report  = document.getElementById('validationReport');
  const drawCol = document.getElementById('drawColumn').value;
  const issues  = [];
  let   needPad = false;
  let   maxLen  = 0;

  if (!drawCol) {
    issues.push({ t: 'err', m: '❌ لم يتم تحديد عمود السحب الرئيسي' });
  } else {
    const rawVals = excelData.rows.map(r => String(r[drawCol] ?? '').trim());
    const numVals = rawVals.map(v => v.replace(/\D/g, ''));

    // ١. خانات فارغة
    const emptyCount = rawVals.filter(v => v === '').length;
    if (emptyCount)
      issues.push({ t: 'warn', m: `⚠️ ${emptyCount} خانة فارغة في عمود السحب` });

    // ٢. تكرار
    const nonEmpty = rawVals.filter(v => v !== '');
    const dupes = nonEmpty.filter((v, i) => nonEmpty.indexOf(v) !== i);
    if (dupes.length)
      issues.push({ t: 'warn', m: `⚠️ ${dupes.length} قيمة مكررة في عمود السحب` });

    // ٣. عدم تساوي الخانات ← الميزة الجديدة
    const lens = numVals.filter(v => v.length > 0).map(v => v.length);
    if (lens.length) {
      maxLen = Math.max(...lens);
      const minLen = Math.min(...lens);
      if (maxLen !== minLen) {
        const shortCount = lens.filter(l => l < maxLen).length;
        needPad = true;
        issues.push({
          t: 'warn',
          m: `⚠️ ${shortCount} رقم أقل من الحد الأقصى (${maxLen} خانة) — يمكن إضافة أصفار بادئة`
        });
      }
    }

    // تحديث عدد الخانات تلقائياً
    onDrawColChange(drawCol);
    // إعادة رسم الجدول بالألوان
    renderExcelTable(drawCol);
  }

  report.style.display = 'block';
  const hasErr = issues.some(i => i.t === 'err');

  if (!issues.length) {
    report.className = 'validation-report val-ok';
    report.innerHTML = `✅ الملف سليم — ${excelData.rows.length.toLocaleString('ar')} صف جاهز للسحب`;
    return;
  }

  report.className = `validation-report ${hasErr ? 'val-err' : 'val-warn'}`;
  report.innerHTML  = issues.map(i => `<div>${i.m}</div>`).join('');

  if (needPad) {
    report.innerHTML += `
      <div style="margin-top:12px">
        <button class="btn-main btn-primary"
          onclick="padNumbers(${maxLen})"
          style="padding:8px 18px;font-size:13px">
          ✓ إضافة أصفار بادئة — توحيد جميع الأرقام إلى ${maxLen} خانات
        </button>
      </div>`;
  }
}

/* إضافة أصفار بادئة لجميع أرقام السحب */
function padNumbers(maxLen) {
  const drawCol = document.getElementById('drawColumn').value;
  if (!excelData || !drawCol || !maxLen) return;

  let count = 0;
  excelData.rows.forEach(row => {
    const raw = String(row[drawCol] ?? '').trim();
    const num = raw.replace(/\D/g, '');
    if (num.length > 0 && num.length < maxLen) {
      row[drawCol] = num.padStart(maxLen, '0');
      count++;
    }
  });
  excelRows = excelData.rows;

  renderExcelTable(drawCol);
  validateFile(); // إعادة الفحص

  const badge = document.getElementById('digitsAutoBadge');
  const numSp = document.getElementById('digitsAutoNum');
  if (badge && numSp) {
    numSp.textContent = maxLen;
    badge.classList.remove('hidden');
    badge.querySelector('strong').textContent = maxLen;
  }
  // رسالة نجاح في تقرير الفحص
  const report = document.getElementById('validationReport');
  report.className = 'validation-report val-ok';
  report.innerHTML = `✅ تم توحيد ${count} رقم إلى ${maxLen} خانات — الملف جاهز للسحب`;
}

function downloadTemplate() {
  const ws2 = XLSX.utils.aoa_to_sheet([
    ['الرقم', 'الاسم', 'المدينة', 'الجوال', 'عدد التذاكر'],
    ['1001', 'أحمد محمد', 'الرياض', '05xxxxxxxx', '3'],
    ['1002', 'سارة علي',  'جدة',    '05xxxxxxxx', '1'],
  ]);
  const wb2 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb2, ws2, 'المشاركون');
  XLSX.writeFile(wb2, 'نموذج_المشاركين.xlsx');
}

// ===== التصميم - رفع الصور =====
function loadBgImage(input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    if (excelData) excelData.bgImageUrl = e.target.result;
    send({ type: 'update_settings', settings: { ...getSettings(), bgImageUrl: e.target.result, background: 'image' } });
  };
  reader.readAsDataURL(file);
}

function loadLogo(input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    send({ type: 'update_settings', settings: { ...getSettings(), logoUrl: e.target.result } });
  };
  reader.readAsDataURL(file);
}

// ===== السجل =====
function loadHistory() {
  send({ type: 'get_history' });
}

function renderHistory(history) {
  const el = document.getElementById('historyTable');
  if (!history.length) {
    el.innerHTML = '<p class="empty-msg">لا يوجد سجل بعد</p>';
    return;
  }
  let html = `<table class="history-table">
    <thead><tr><th>#</th><th>الرقم الفائز</th><th>الاسم</th><th>البيانات الإضافية</th><th>الوقت</th></tr></thead><tbody>`;
  history.forEach((item, i) => {
    html += `<tr>
      <td>${i + 1}</td>
      <td style="font-weight:700;color:var(--accent);direction:ltr">${item.winner?.number ?? ''}</td>
      <td>${item.winner?.name ?? ''}</td>
      <td>${item.winner?.extra ?? ''}</td>
      <td style="font-size:11px;color:var(--text-muted)">${item.timestamp}</td>
    </tr>`;
  });
  html += '</tbody></table>';
  el.innerHTML = html;
}

function clearHistory() {
  if (!confirm('هل تريد مسح سجل الفائزين؟')) return;
  excludedNumbers.clear();
  send({ type: 'clear_history' });
  renderHistory([]);
}

function exportHistory(format) {
  send({ type: 'get_history' });
  // ربط مؤقت لتصدير البيانات بعد استلامها
  const orig = ws.onmessage;
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'history') {
      if (format === 'excel') exportHistoryExcel(msg.history);
      else exportHistoryPDF(msg.history);
      ws.onmessage = orig;
    } else {
      if (orig) orig(e);
    }
  };
}

function exportHistoryExcel(history) {
  const rows = history.map((item, i) => ({
    '#': i + 1,
    'الرقم الفائز': item.winner?.number ?? '',
    'الاسم': item.winner?.name ?? '',
    'البيانات الإضافية': item.winner?.extra ?? '',
    'الوقت': item.timestamp,
  }));
  const ws2 = XLSX.utils.json_to_sheet(rows);
  const wb2 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb2, ws2, 'الفائزون');
  XLSX.writeFile(wb2, 'سجل_الفائزين.xlsx');
}

function exportHistoryPDF(history) {
  // طباعة بسيطة كـ PDF
  const win = window.open('', '_blank');
  win.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl">
    <head><meta charset="UTF-8"><title>سجل الفائزين</title>
    <style>body{font-family:Arial;direction:rtl}table{width:100%;border-collapse:collapse}
    th,td{border:1px solid #ccc;padding:8px;text-align:right}th{background:#f0f0f0}</style></head>
    <body><h2>سجل الفائزين</h2>
    <table><thead><tr><th>#</th><th>الرقم</th><th>الاسم</th><th>بيانات إضافية</th><th>الوقت</th></tr></thead><tbody>
    ${history.map((item, i) => `<tr>
      <td>${i+1}</td><td>${item.winner?.number??''}</td>
      <td>${item.winner?.name??''}</td><td>${item.winner?.extra??''}</td>
      <td>${item.timestamp}</td></tr>`).join('')}
    </tbody></table></body></html>`);
  win.document.close();
  win.print();
}

// ===== رفع المنطقة بالسحب =====
const uploadZone = document.getElementById('uploadZone');
if (uploadZone) {
  uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.style.borderColor = 'var(--accent)'; });
  uploadZone.addEventListener('dragleave', () => { uploadZone.style.borderColor = ''; });
  uploadZone.addEventListener('drop', e => {
    e.preventDefault();
    uploadZone.style.borderColor = '';
    const file = e.dataTransfer.files[0];
    if (file) {
      const dt = new DataTransfer();
      dt.items.add(file);
      const input = document.getElementById('fileInput');
      input.files = dt.files;
      loadExcel(input);
    }
  });
}
