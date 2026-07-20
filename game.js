/* =========================================================
   成语题库见 puzzles.js（全局 PUZZLES），本文件只放游戏逻辑。
   ========================================================= */

/* ============ 难度配置 ============ */
const DIFFICULTIES = {
  easy:   { key:'easy',   name:'轻松模式', emoji:'🌱', lives:5, levels:6,  baseCoin:20, hintCost:3, color:'#a3ff5a',
            desc:'5 条生命 · 6 关 · 提示便宜', tip:'适合初学、低年级热身' },
  normal: { key:'normal', name:'标准模式', emoji:'⚔️', lives:3, levels:8,  baseCoin:10, hintCost:5, color:'#6ee7ff',
            desc:'3 条生命 · 8 关 · 均衡挑战', tip:'推荐大多数同学' },
  hard:   { key:'hard',   name:'高手模式', emoji:'🔥', lives:2, levels:10, baseCoin:8,  hintCost:8, color:'#ff7a45',
            desc:'2 条生命 · 10 关 · 硬核闯关', tip:'成语达人来挑战' },
  endless:{ key:'endless', name:'无尽模式', emoji:'♾️', lives:1, levels:0, baseCoin:10, hintCost:5, color:'#c084fc',
            endless:true, desc:'1 条生命 · 全部题库 · 一错即止', tip:'答错一次就结束，冲最高连对' },
};
let currentDiff = DIFFICULTIES.normal;   // 当前难度，开始前可切换
let playerName = '';                     // 无尽模式玩家名（用于排行榜）

/* ============ 游戏状态 ============ */
let state = {};

function newGame() {
  const d = currentDiff;
  const shuffled = [...PUZZLES].sort(() => Math.random() - 0.5);
  // 无尽模式：抽取全部题库；其它模式：按难度取前 N 题
  const pool = d.endless ? shuffled : shuffled.slice(0, d.levels);
  state = {
    lives: d.lives,
    maxLives: d.lives,
    totalLevels: pool.length,
    endless: !!d.endless,
    coins: 10,
    combo: 0,
    level: 0,
    correct: 0,
    puzzles: pool,
    hintUsedThisLevel: false,
    doorOpen: 0,      // 0~1 开门动画进度
    guardSalute: 0,   // 0~1 守卫敬礼抬手进度
    guardStep: 0,     // 0~1 守卫侧身让开进度
    flash: 0,         // 0~1 过场白光强度
    locked: false,
  };
}

/* ============ DOM ============ */
const $ = (id) => document.getElementById(id);
const canvas = $('game-canvas');
const ctx = canvas.getContext('2d');

/* ============ 音效（Web Audio 合成，无需音频文件）============ */
const SFX_KEY = 'chengyu_sound_on';
let soundOn = true;
try { soundOn = localStorage.getItem(SFX_KEY) !== '0'; } catch (e) {}
let audioCtx = null;

// 首次用户交互后才允许创建 AudioContext（浏览器自动播放策略）
function ensureAudio() {
  if (!soundOn) return null;
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  } catch (e) { return null; }
}

// 播放一个音符：频率、时长、波形、音量
function beep(freq, dur, type = 'square', vol = 0.2, delay = 0) {
  const ac = ensureAudio();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  // 简单的淡入淡出包络，避免爆音
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// 各事件对应的音效
function sfx(name) {
  if (!soundOn) return;
  switch (name) {
    case 'correct':   // 上行三连音，欢快
      beep(523, 0.12, 'square', 0.18, 0);
      beep(659, 0.12, 'square', 0.18, 0.10);
      beep(784, 0.18, 'square', 0.20, 0.20);
      break;
    case 'coin':      // 金币叮的一声
      beep(988, 0.06, 'square', 0.15, 0);
      beep(1319, 0.12, 'square', 0.15, 0.06);
      break;
    case 'wrong':     // 下行低音，提示错误
      beep(311, 0.16, 'sawtooth', 0.16, 0);
      beep(233, 0.24, 'sawtooth', 0.16, 0.14);
      break;
    case 'door':      // 石门开启，低沉上扬
      beep(147, 0.5, 'triangle', 0.22, 0);
      beep(196, 0.5, 'triangle', 0.18, 0.12);
      break;
    case 'win':       // 通关小号角
      beep(523, 0.14, 'square', 0.2, 0);
      beep(659, 0.14, 'square', 0.2, 0.14);
      beep(784, 0.14, 'square', 0.2, 0.28);
      beep(1047, 0.3, 'square', 0.22, 0.42);
      break;
    case 'lose':      // 失败低落下行
      beep(392, 0.2, 'sawtooth', 0.18, 0);
      beep(311, 0.2, 'sawtooth', 0.18, 0.18);
      beep(196, 0.4, 'sawtooth', 0.2, 0.36);
      break;
    case 'click':     // 界面轻点
      beep(660, 0.05, 'square', 0.1, 0);
      break;
  }
}

function updateSoundBtn() {
  const btn = $('btn-sound');
  if (btn) btn.textContent = soundOn ? '🔊 音效' : '🔇 静音';
}

function toggleSound() {
  soundOn = !soundOn;
  try { localStorage.setItem(SFX_KEY, soundOn ? '1' : '0'); } catch (e) {}
  updateSoundBtn();
  if (soundOn) { ensureAudio(); sfx('click'); }   // 重新开启时给个反馈音
}

/* ============ 渲染 UI ============ */
function renderStats(opts = {}) {
  // 生命
  const hearts = $('hearts');
  hearts.innerHTML = '';
  for (let i = 0; i < state.maxLives; i++) {
    const s = document.createElement('span');
    s.className = 'heart' + (i >= state.lives ? ' lost' : '');
    s.innerHTML = heartSVG();
    if (opts.pulseHeart && i === state.lives) s.classList.add('pulse');
    hearts.appendChild(s);
  }
  $('coins').textContent = state.coins;
  $('combo').textContent = state.combo;
  $('level-num').textContent = Math.min(state.level + 1, state.totalLevels);
  $('level-total').textContent = state.totalLevels;

  // 进度显示：无尽模式题量大，用文字进度；其它模式用石阶点
  const dots = $('stage-dots');
  dots.innerHTML = '';
  if (state.endless) {
    const txt = document.createElement('span');
    txt.className = 'text-xs pixel-font';
    txt.style.color = '#c084fc';
    txt.textContent = `♾️ ${Math.min(state.level + 1, state.totalLevels)}/${state.totalLevels}`;
    dots.appendChild(txt);
  } else {
    for (let i = 0; i < state.totalLevels; i++) {
      const d = document.createElement('span');
      d.className = 'stage-dot rounded-sm' +
        (i < state.level ? ' done' : i === state.level ? ' current' : '');
      dots.appendChild(d);
    }
  }
}

function heartSVG() {
  return `<svg viewBox="0 0 32 32" width="34" height="34">
    <path d="M16 28 L4 16 A6 6 0 0 1 16 8 A6 6 0 0 1 28 16 Z"
      fill="#ff4d6d" stroke="#0b0620" stroke-width="2"/>
    <rect x="10" y="12" width="4" height="4" fill="#ffd1dc"/>
  </svg>`;
}

/* ============ 打字机对话 ============ */
let typeTimer = null;
function typeDialog(text, cb) {
  const el = $('dialog');
  el.classList.add('cursor');
  el.textContent = '';
  clearInterval(typeTimer);
  let i = 0;
  typeTimer = setInterval(() => {
    el.textContent = text.slice(0, ++i);
    if (i >= text.length) {
      clearInterval(typeTimer);
      el.classList.remove('cursor');
      cb && cb();
    }
  }, 28);
}

/* ============ 关卡流程 ============ */
function loadLevel() {
  const p = state.puzzles[state.level];
  state.hintUsedThisLevel = false;
  state.locked = false;
  $('answer').value = '';
  $('feedback').textContent = '';
  $('feedback').style.color = '';
  $('answer').focus();
  const intro = `【${p.type}】${p.q}`;
  typeDialog(intro);
  renderStats();
}

function submitAnswer() {
  if (state.locked) return;
  const p = state.puzzles[state.level];
  const val = $('answer').value.trim();
  if (!val) {
    flashFeedback('先输入一个成语哦～', '#ffd54a');
    shake($('answer-zone'));
    return;
  }
  if (val === p.answer) {
    onCorrect(p);
  } else {
    onWrong(p);
  }
}

function onCorrect(p) {
  state.locked = true;
  state.correct++;
  state.combo++;
  // 金币：基础(难度决定) + 连击奖励，用过提示则减半
  let gain = currentDiff.baseCoin + (state.combo - 1) * 2;
  if (state.hintUsedThisLevel) gain = Math.ceil(gain / 2);
  state.coins += gain;

  sfx('correct');
  sfx('coin');
  flashFeedback(`✔ 正确！「${p.answer}」 +${gain}🪙`, '#6ee7ff');
  floatBadge(`+${gain} 🪙`);
  launchFireworks();
  renderStats();

  // 先弹释义卡学一学，点“继续”再播放过关动画
  showLearn(p, true, runPassAnimation);
}

function onWrong(p) {
  state.combo = 0;
  state.lives--;
  state.locked = true;
  sfx('wrong');
  addWrong(p);   // 记入错题本，供“复习错题”回顾
  renderStats({ pulseHeart: true });
  shake($('stage-wrap'));
  flashFeedback(`✘ 不对，正确答案是「${p.answer}」`, '#ff6b6b');

  const dead = state.lives <= 0;
  // 讲解卡揭晓答案+释义，点“继续”后：生命耗尽则结算，否则留在本关重抽新题
  showLearn(p, false, () => {
    if (dead) endGame(false, p);
    else retryCurrentLevel();
  });
}

/* 过关动画：守卫敬礼 → 侧身让开 → 石门开启 → 白光过场 → 下一层 */
function runPassAnimation() {
  tween(v => state.guardSalute = v, 0, 1, 420, 'outBack', () => {
    tween(v => state.guardStep = v, 0, 1, 520, 'inOutQuad', () => {
      sfx('door');
      openDoorThen(() => {
        tween(v => state.flash = v, 0, 1, 300, 'inQuad', flashToNext);
      });
    });
  });
}

/* 答错后（还有生命）：不前进，替当前关换一道新随机题，白光一闪后重载 */
function retryCurrentLevel() {
  swapCurrentPuzzle();
  tween(v => state.flash = v, 0, 1, 220, 'inQuad', () => {
    state.doorOpen = 0;
    state.guardSalute = 0;
    state.guardStep = 0;
    tween(v => state.flash = v, 1, 0, 320, 'outQuad', loadLevel);
  });
}

/* 给当前关位替换一道新题：优先选本局还没出现过的，避开刚答错的那道 */
function swapCurrentPuzzle() {
  const used = new Set(state.puzzles.map(p => p.answer));
  const cur = state.puzzles[state.level];
  let pool = PUZZLES.filter(p => !used.has(p.answer));
  // 题库都用过了（无尽模式后期）：退而求其次，只要不是刚答错的那道即可
  if (pool.length === 0) pool = PUZZLES.filter(p => p.answer !== cur.answer);
  if (pool.length === 0) return;   // 极端情况：题库只有一道，保持原题
  state.puzzles[state.level] = pool[(Math.random() * pool.length) | 0];
}

/* 白光已渐入 → 推进关卡 → 白光渐出（通关则结算） */
function flashToNext() {
  state.level++;
  renderStats();
  if (state.level >= state.totalLevels) {
    tween(v => state.flash = v, 1, 0, 400, 'outQuad');
    endGame(true);
  } else {
    // 门关上、守卫复位，再淡出白光进入下一关
    state.doorOpen = 0;
    state.guardSalute = 0;
    state.guardStep = 0;
    tween(v => state.flash = v, 1, 0, 450, 'outQuad', loadLevel);
  }
}

/* ============ 成语释义 / 讲解卡 ============ */
// 释义表（puzzles.js 里的 IDIOM_INFO），按成语查精准释义 + 例句
const INFO = (typeof IDIOM_INFO !== 'undefined') ? IDIOM_INFO : {};
// 取释义：优先题目自带 def → 释义表 → “看解释”题干本身即释义 → hint 作线索释义
function idiomDef(p) {
  if (p.def) return p.def;
  const info = INFO[p.answer];
  if (info && info.def) return info.def;
  if (p.type === '看解释') return p.q;
  return p.hint || p.q;
}
// 取例句：优先题目自带 eg → 释义表；都没有则返回空
function idiomEg(p) {
  if (p.eg) return p.eg;
  const info = INFO[p.answer];
  return info && info.eg ? info.eg : '';
}

let learnCb = null;   // “继续”按钮的后续回调
function showLearn(p, isCorrect, cb) {
  learnCb = cb;
  $('learn-emoji').textContent = isCorrect ? '🎉' : '📖';
  $('learn-tag').textContent = isCorrect ? '答对啦，一起认识这个成语' : '记住它，下次就会啦';
  $('learn-idiom').textContent = p.answer;
  $('learn-idiom').style.color = isCorrect ? 'var(--gold)' : '#ff9db0';
  $('learn-def').textContent = idiomDef(p);
  const eg = idiomEg(p);
  const egRow = $('learn-eg-row');
  if (eg) { $('learn-eg').textContent = eg; egRow.style.display = ''; }
  else egRow.style.display = 'none';
  $('overlay-learn').style.display = 'flex';
}

function useHint() {
  if (state.locked) return;
  const p = state.puzzles[state.level];
  const cost = currentDiff.hintCost;
  if (!state.hintUsedThisLevel && state.coins < cost) {
    flashFeedback('金币不足，先答对几关攒金币吧～', '#ffd54a');
    return;
  }
  if (!state.hintUsedThisLevel) {
    state.coins -= cost;
    state.hintUsedThisLevel = true;
    renderStats();
  }
  // 提示文字 + 遮罩答案（默认模糊，鼠标悬浮才显示）
  const el = $('feedback');
  el.style.color = '#c9b8ff';
  el.innerHTML =
    `💡 提示：${p.hint}（本关金币减半） ` +
    `答案：<span class="spoiler" title="移到这里看答案">${p.answer}</span>`;
}

function flashFeedback(text, color) {
  const el = $('feedback');
  el.textContent = text;
  el.style.color = color || '#f0e9ff';
}

function floatBadge(text) {
  const layer = $('float-layer');
  const b = document.createElement('div');
  b.className = 'float-badge pixel-font text-2xl';
  b.style.color = '#ffd54a';
  b.style.textShadow = '2px 2px 0 #0b0620';
  b.textContent = text;
  layer.appendChild(b);
  setTimeout(() => b.remove(), 1200);
}

function shake(el) {
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

/* ============ 结束 ============ */
function endGame(win, failedPuzzle) {
  clearInterval(typeTimer);
  $('end-coins').textContent = state.coins;
  $('end-correct').textContent = state.correct;
  // 无尽模式（无论通关或阵亡）都记录成绩到排行榜
  let rankMsg = '';
  if (state.endless && playerName) {
    const idx = addRankEntry({
      name: playerName,
      correct: state.correct,
      total: state.totalLevels,
      coins: state.coins,
      date: Date.now(),
    });
    rankMsg = idx >= 0
      ? `<br><span style="color:var(--gold);font-size:.9em;">🏆 成绩已上榜，当前第 ${idx + 1} 名！</span>`
      : `<br><span style="color:#8b7fb8;font-size:.85em;">成绩已记录，继续加油冲榜～</span>`;
  }

  sfx(win ? 'win' : 'lose');

  // 无尽模式：统计栏的“关”改成“连对”，突出连对成绩
  $('end-correct-unit').textContent = state.endless ? '连对' : '关';

  if (state.endless) {
    // 无尽模式 1 命：答错即止，成绩看连对数
    const streak = state.correct;
    const cleared = win;   // win 为真表示答完了全部题库（几乎不可能，作彩蛋保留）
    if (cleared) {
      $('end-emoji').textContent = '🏆';
      $('end-title').textContent = '题库通关，成语传说！';
      $('end-title').style.color = '#c084fc';
      $('end-text').innerHTML =
        `你竟然一命连对全部 <b style="color:var(--gold)">${streak}</b> 道成语，闯过整座城堡，堪称<span style="color:#c084fc">成语传说</span>！${rankMsg}`;
      bigFireworks();
    } else {
      const praise = streak >= 20 ? '成语高手' : streak >= 10 ? '相当厉害' : streak >= 5 ? '渐入佳境' : '再接再厉';
      $('end-emoji').textContent = streak >= 10 ? '🔥' : '♾️';
      $('end-title').textContent = `本局连对 ${streak} 题！`;
      $('end-title').style.color = '#c084fc';
      const ans = failedPuzzle ? `这次栽在「${failedPuzzle.answer}」上，` : '';
      $('end-text').innerHTML =
        `${ans}<span style="color:var(--gold)">${praise}</span>！无尽模式一错即止，多读多记，下次冲更长的连对～${rankMsg}`;
      if (streak >= 10) bigFireworks();
    }
  } else if (win) {
    $('end-emoji').textContent = '👑';
    $('end-title').textContent = '恭喜通关！';
    $('end-title').style.color = 'var(--gold)';
    $('end-text').innerHTML = '你闯过了全部石门，成为真正的<span style="color:var(--gold)">成语小勇士</span>！';
    bigFireworks();
  } else {
    $('end-emoji').textContent = '💔';
    $('end-title').textContent = '生命耗尽…';
    $('end-title').style.color = '#ff6b6b';
    const ans = failedPuzzle ? `正确答案是「${failedPuzzle.answer}」。` : '';
    $('end-text').innerHTML = `别灰心，${ans}多读多记，下次一定行！${rankMsg}`;
  }
  $('overlay-end').style.display = 'flex';
}

/* =========================================================
   Canvas 像素城堡场景 + 石门动画 + 烟花
   ========================================================= */
const W = canvas.width, H = canvas.height;
let t = 0;                 // 全局帧计数
let particles = [];        // 烟花粒子

// 星星（背景）
const stars = Array.from({ length: 60 }, () => ({
  x: Math.random() * W, y: Math.random() * H * 0.6,
  r: Math.random() * 1.6 + 0.4, ph: Math.random() * 6.28,
}));

// 火把火焰随机种子
function rand(a, b) { return a + Math.random() * (b - a); }

/* 近景装饰的静态种子（草丛、碎石、地砖），只生成一次避免抖动 */
const grassTufts = Array.from({ length: 26 }, () => ({
  x: Math.random() * W,
  h: rand(6, 14),
  ph: Math.random() * 6.28,
  c: ['#3a5a2a', '#4a6b32', '#2f4a22'][(Math.random() * 3) | 0],
}));
const pebbles = Array.from({ length: 22 }, () => ({
  x: Math.random() * W,
  y: H - 50 + Math.random() * 44,
  r: rand(1.5, 4),
  c: ['#3a3550', '#2b2440', '#4a4560'][(Math.random() * 3) | 0],
}));
// 飘动的雾气团
const fogs = Array.from({ length: 5 }, (_, i) => ({
  x: Math.random() * W, y: H - 90 - Math.random() * 40,
  r: rand(70, 130), sp: rand(0.12, 0.32), a: rand(0.04, 0.1),
}));

function drawScene() {
  ctx.clearRect(0, 0, W, H);

  // ---- 天空渐变（暗夜奇幻紫）----
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#1c0f3d');
  sky.addColorStop(0.45, '#3a1d6e');
  sky.addColorStop(0.8, '#2a1550');
  sky.addColorStop(1, '#160a2e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  drawMoon();

  // ---- 星星闪烁 ----
  stars.forEach(s => {
    const a = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.03 + s.ph));
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.fillRect(s.x, s.y, s.r, s.r);
  });

  // ---- 远景：远山 + 多层城堡剪影（视差分层）----
  drawFarMountains();
  drawCastleSilhouette();

  // ---- 月光柱：从天空斜洒到门前 ----
  drawMoonBeam();

  // ---- 地面 ----
  drawGround();

  // ---- 中景：石门（含装饰柱、门楣、台阶）----
  drawGate();

  // ---- 门前敌人：守卫/骷髅兵/弓箭手/魔王，按关卡轮换 ----
  drawEnemy();

  // ---- 两侧火把（挪到门柱上方，呼应门体）----
  drawTorch(W / 2 - 108, H - 214);
  drawTorch(W / 2 + 108, H - 214);

  // ---- 近景：草丛、雾气（压在最前）----
  drawGrass();
  drawFog();

  // ---- 烟花粒子 ----
  updateParticles();

  // ---- 过场白光 ----
  if (state.flash > 0.001) {
    ctx.fillStyle = `rgba(255,255,255,${state.flash})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawMoon() {
  // 光晕
  const halo = ctx.createRadialGradient(W - 88, 70, 6, W - 88, 70, 70);
  halo.addColorStop(0, 'rgba(255,233,168,0.35)');
  halo.addColorStop(1, 'rgba(255,233,168,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(W - 178, -20, 180, 180);
  // 月体
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.arc(W - 88, 70, 26, 0, 6.28);
  ctx.fill();
  // 阴影缺口
  ctx.fillStyle = '#2a1550';
  ctx.beginPath();
  ctx.arc(W - 78, 62, 22, 0, 6.28);
  ctx.fill();
}

function drawFarMountains() {
  // 两层远山，颜色越远越淡
  const layers = [
    { base: H - 90, amp: 46, col: 'rgba(30,18,58,0.75)', step: 90, off: 0 },
    { base: H - 78, amp: 30, col: 'rgba(40,24,74,0.85)', step: 70, off: 40 },
  ];
  layers.forEach(L => {
    ctx.fillStyle = L.col;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = -L.off; x <= W + L.step; x += L.step) {
      ctx.lineTo(x, L.base - L.amp);
      ctx.lineTo(x + L.step / 2, L.base);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  });
}

function drawCastleSilhouette() {
  ctx.fillStyle = 'rgba(24,14,48,0.9)';
  // 几座高低错落的塔
  const towers = [
    [10, 140, 56], [70, 100, 46], [130, 160, 40],
    [W - 70, 120, 56], [W - 130, 90, 44], [W - 180, 150, 38],
  ];
  towers.forEach(([x, top, w]) => {
    ctx.fillRect(x, top, w, H - top - 60);
    // 城垛
    for (let i = 0; i < w; i += 14) ctx.fillRect(x + i, top - 10, 8, 10);
    // 尖顶
    ctx.beginPath();
    ctx.moveTo(x - 6, top);
    ctx.lineTo(x + w / 2, top - 34);
    ctx.lineTo(x + w + 6, top);
    ctx.closePath();
    ctx.fill();
    // 窗户微光
    ctx.fillStyle = 'rgba(255,180,90,0.5)';
    ctx.fillRect(x + w / 2 - 3, top + 18, 6, 9);
    ctx.fillStyle = 'rgba(24,14,48,0.9)';
  });
}

function drawMoonBeam() {
  ctx.save();
  const beam = ctx.createLinearGradient(W - 88, 70, W / 2, H - 60);
  beam.addColorStop(0, 'rgba(255,233,168,0.12)');
  beam.addColorStop(1, 'rgba(255,233,168,0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(W - 108, 70);
  ctx.lineTo(W - 68, 70);
  ctx.lineTo(W / 2 + 70, H - 56);
  ctx.lineTo(W / 2 - 70, H - 56);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawGround() {
  // 主地面
  ctx.fillStyle = '#241a3a';
  ctx.fillRect(0, H - 60, W, 60);
  // 近地暗渐变
  const gg = ctx.createLinearGradient(0, H - 60, 0, H);
  gg.addColorStop(0, 'rgba(0,0,0,0)');
  gg.addColorStop(1, 'rgba(0,0,0,0.4)');
  ctx.fillStyle = gg;
  ctx.fillRect(0, H - 60, W, 60);
  // 地砖缝
  ctx.fillStyle = '#1a1230';
  for (let x = 0; x < W; x += 32) {
    ctx.fillRect(x, H - 60, 30, 3);
    ctx.fillRect(x + 16, H - 44, 30, 3);
    ctx.fillRect(x, H - 28, 30, 3);
  }
  // 碎石点缀
  pebbles.forEach(p => {
    ctx.fillStyle = p.c;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, 6.28);
    ctx.fill();
  });
}

function drawGrass() {
  grassTufts.forEach(g => {
    const sway = Math.sin(t * 0.06 + g.ph) * 2.5;
    ctx.strokeStyle = g.c;
    ctx.lineWidth = 2;
    // 一丛三片草叶
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(g.x + k * 3, H - 8);
      ctx.quadraticCurveTo(g.x + k * 3 + sway, H - 8 - g.h * 0.6, g.x + k * 3 + sway * 1.6, H - 8 - g.h);
      ctx.stroke();
    }
  });
}

function drawFog() {
  fogs.forEach(f => {
    f.x += f.sp;
    if (f.x - f.r > W) f.x = -f.r;
    const fg = ctx.createRadialGradient(f.x, f.y, 4, f.x, f.y, f.r);
    fg.addColorStop(0, `rgba(180,160,220,${f.a})`);
    fg.addColorStop(1, 'rgba(180,160,220,0)');
    ctx.fillStyle = fg;
    ctx.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
  });
}

// 石门尺寸（多处复用，抽成常量）
const GATE = { x: W / 2 - 70, y: H - 240, w: 140, h: 180 };

function drawGate() {
  const gx = GATE.x, gy = GATE.y, gw = GATE.w, gh = GATE.h;

  // ---- 台阶（门前三级石阶）----
  for (let i = 0; i < 3; i++) {
    const sw = gw + 60 + i * 34;
    const sh = 9;
    const sy = H - 60 + i * 9;
    ctx.fillStyle = ['#4a4560', '#413c58', '#39344e'][i];
    ctx.fillRect(W / 2 - sw / 2, sy, sw, sh);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(W / 2 - sw / 2, sy, sw, 2);
  }

  // ---- 两侧装饰石柱 ----
  drawPillar(gx - 30, gy - 6);
  drawPillar(gx + gw + 12, gy - 6);

  // ---- 门框石墙 ----
  ctx.fillStyle = '#4a4560';
  ctx.fillRect(gx - 14, gy - 14, gw + 28, gh + 14);
  // 砖纹
  ctx.fillStyle = '#3a3550';
  for (let y = gy - 14; y < gy + gh; y += 20) {
    for (let x = gx - 14; x < gx + gw + 14; x += 28) {
      ctx.fillRect(x + ((y / 20) % 2 ? 14 : 0), y, 26, 2);
    }
  }

  // ---- 门楣浮雕（拱顶上的装饰石与宝石）----
  drawLintel(gx, gy);

  // ---- 拱门洞（黑暗，开门后透出内部微光）----
  const open = state.doorOpen || 0;
  ctx.fillStyle = '#0a0618';
  roundTop(gx, gy, gw, gh);
  if (open > 0.05) {
    // 门内暖光，随开门程度增强
    ctx.save();
    roundTopClip(gx, gy, gw, gh);
    const inner = ctx.createLinearGradient(0, gy, 0, gy + gh);
    inner.addColorStop(0, `rgba(255,220,150,${0.5 * open})`);
    inner.addColorStop(1, `rgba(255,180,90,${0.15 * open})`);
    ctx.fillStyle = inner;
    ctx.fillRect(gx, gy, gw, gh);
    ctx.restore();
  }

  // ---- 两扇门板，随 doorOpen 向两侧滑开 ----
  const half = gw / 2;
  const shift = open * (half + 4);
  drawDoorPanel(gx - shift, gy, half, gh, true);         // 左门
  drawDoorPanel(gx + half + shift, gy, half, gh, false); // 右门

  // 门上刻的符文光（未开时发光）
  if (open < 0.05) {
    const glow = 0.5 + 0.5 * Math.sin(t * 0.08);
    ctx.fillStyle = `rgba(110,231,255,${0.15 + glow * 0.25})`;
    ctx.fillRect(gx + gw / 2 - 3, gy + 30, 6, gh - 60);
    ctx.fillRect(gx + 20, gy + gh / 2 - 3, gw - 40, 6);
  }
}

function drawPillar(x, top) {
  const pw = 18, ph = H - 60 - top;
  // 柱身
  const g = ctx.createLinearGradient(x, 0, x + pw, 0);
  g.addColorStop(0, '#5a5470');
  g.addColorStop(0.5, '#6b6486');
  g.addColorStop(1, '#4a4560');
  ctx.fillStyle = g;
  ctx.fillRect(x, top, pw, ph);
  // 柱身凹槽
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1.5;
  for (let i = 1; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(x + (pw / 3) * i, top + 8);
    ctx.lineTo(x + (pw / 3) * i, top + ph);
    ctx.stroke();
  }
  // 柱头 & 柱础
  ctx.fillStyle = '#6b6486';
  ctx.fillRect(x - 5, top, pw + 10, 10);
  ctx.fillRect(x - 5, top + ph - 8, pw + 10, 8);
}

function drawLintel(gx, gy) {
  const cx = gx + GATE.w / 2;
  // 拱顶装饰石块
  ctx.fillStyle = '#5a5470';
  ctx.fillRect(gx - 20, gy - 26, GATE.w + 40, 16);
  ctx.fillStyle = '#413c58';
  for (let x = gx - 20; x < gx + GATE.w + 20; x += 22) {
    ctx.fillRect(x, gy - 26, 2, 16);
  }
  // 中央宝石（呼吸发光）
  const pulse = 0.5 + 0.5 * Math.sin(t * 0.07);
  const gemGlow = ctx.createRadialGradient(cx, gy - 18, 2, cx, gy - 18, 16);
  gemGlow.addColorStop(0, `rgba(110,231,255,${0.5 + pulse * 0.4})`);
  gemGlow.addColorStop(1, 'rgba(110,231,255,0)');
  ctx.fillStyle = gemGlow;
  ctx.fillRect(cx - 18, gy - 36, 36, 36);
  ctx.fillStyle = '#6ee7ff';
  ctx.beginPath();
  ctx.moveTo(cx, gy - 24);
  ctx.lineTo(cx + 6, gy - 18);
  ctx.lineTo(cx, gy - 12);
  ctx.lineTo(cx - 6, gy - 18);
  ctx.closePath();
  ctx.fill();
}

// 拱顶裁剪路径（供门内光使用）
function roundTopClip(x, y, w, h) {
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + w / 2);
  ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.clip();
}

function roundTop(x, y, w, h) {
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + w / 2);
  ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
}

function drawDoorPanel(x, y, w, h, left) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y - 10, w, h + 10);
  ctx.clip();

  // 木门渐变
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, left ? '#5a3a1a' : '#6b4522');
  g.addColorStop(1, left ? '#6b4522' : '#5a3a1a');
  ctx.fillStyle = g;
  ctx.fillRect(x, y - 10, w, h + 10);

  // 木纹竖线
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(x + (w / 4) * i, y - 10);
    ctx.lineTo(x + (w / 4) * i, y + h);
    ctx.stroke();
  }
  // 铁铆钉
  ctx.fillStyle = '#2b2130';
  for (let yy = y + 20; yy < y + h; yy += 40) {
    ctx.fillRect(left ? x + w - 12 : x + 6, yy, 6, 6);
  }
  ctx.restore();
}

function drawTorch(x, y) {
  // 支架
  ctx.fillStyle = '#2b2130';
  ctx.fillRect(x - 4, y, 8, 40);
  // 火盆
  ctx.fillStyle = '#3a2a20';
  ctx.fillRect(x - 10, y - 6, 20, 8);
  // 火焰（跳动）
  for (let i = 0; i < 3; i++) {
    const fh = 22 + Math.sin(t * 0.3 + i) * 6;
    const fw = 14 - i * 3;
    ctx.fillStyle = ['#ff6b1c', '#ffb03a', '#ffe066'][i];
    ctx.beginPath();
    ctx.moveTo(x - fw / 2, y - 6);
    ctx.quadraticCurveTo(x, y - 6 - fh, x + fw / 2, y - 6);
    ctx.closePath();
    ctx.fill();
  }
  // 光晕
  const gl = ctx.createRadialGradient(x, y - 10, 4, x, y - 10, 60);
  gl.addColorStop(0, 'rgba(255,170,60,0.25)');
  gl.addColorStop(1, 'rgba(255,170,60,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(x - 60, y - 70, 120, 120);
}

/* ---------- 守卫配色主题（每关轮换，营造"闯过一层"的推进感） ---------- */
const GUARD_THEMES = [
  { name:'银蓝卫',  aDark:'#5b6b8c', aMid:'#8b9bc0', aLight:'#9babd0', nose:'#6b7a9c',
    cape:'#7a1f3d', plume:'#e03a5a', trim:'#ffd54a', shield:'#6b5430', spear:'#6b4522' },
  { name:'赤焰卫',  aDark:'#8c4433', aMid:'#c0684a', aLight:'#d98a6b', nose:'#7a3826',
    cape:'#2a2a6b', plume:'#ffd54a', trim:'#ffe066', shield:'#7a3a2a', spear:'#5a2f1a' },
  { name:'翠木卫',  aDark:'#3a6b52', aMid:'#5a9b6e', aLight:'#7abb90', nose:'#2f5641',
    cape:'#6b3a1f', plume:'#ffe066', trim:'#d4ff8a', shield:'#4a5a2a', spear:'#4a3418' },
  { name:'紫金卫',  aDark:'#6b4a8c', aMid:'#9b6bc0', aLight:'#b98bd0', nose:'#553a70',
    cape:'#2a2a4a', plume:'#ffd54a', trim:'#ffd54a', shield:'#6b5a30', spear:'#5a4522' },
  { name:'玄铁卫',  aDark:'#3a3a48', aMid:'#5b5b6b', aLight:'#7b7b8b', nose:'#2a2a36',
    cape:'#8c1f2f', plume:'#6ee7ff', trim:'#c9d4e8', shield:'#3a3a44', spear:'#2b2b34' },
];
/* 敌人花名册：守卫 / 骷髅兵 / 弓箭手 循环出现，逢第4关与最后一关是魔王 */
const ENEMY_NAMES = { skeleton: '骷髅兵', archer: '弓箭手' };
const ENEMY_EMOJI = { guard: '🫡', skeleton: '🫡', archer: '🙌', demon: '😤' };
function currentEnemy() {
  const lv = state && typeof state.level === 'number' ? state.level : 0;
  const total = state && state.totalLevels ? state.totalLevels : 8;
  const isBoss = (!state.endless && lv === total - 1) || (lv > 0 && lv % 4 === 3);
  if (isBoss) return { type: 'demon', name: '魔王', emoji: ENEMY_EMOJI.demon };
  const cycle = ['guard', 'skeleton', 'archer'];
  const type = cycle[lv % cycle.length];
  const theme = GUARD_THEMES[lv % GUARD_THEMES.length];
  const name = type === 'guard' ? theme.name : ENEMY_NAMES[type];
  return { type, name, theme, emoji: ENEMY_EMOJI[type] };
}

// 场景调用的统一入口：按本关敌人类型分发绘制
function drawEnemy() {
  const e = currentEnemy();
  if (e.type === 'guard') drawGuard(e);
  else if (e.type === 'skeleton') drawSkeleton(e);
  else if (e.type === 'archer') drawArcher(e);
  else drawDemon(e);
}

// 圆角矩形路径（名牌用）
function roundRectPath(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 头顶称号名牌：更新 DOM 浮层（浏览器原生渲染文字，清晰不受 Canvas 像素化影响）
// cx/topY 为 Canvas 坐标，按百分比换算到容器；accent 可选强调色（魔王用红）
function drawNameplate(cx, topY, name, alpha, step, accent) {
  const el = $('nameplate');
  if (!el) return;
  const vis = alpha * Math.max(0, 1 - step * 1.4);
  if (vis <= 0.01) { el.style.display = 'none'; return; }
  el.style.display = 'block';
  el.textContent = name;
  el.style.left = (cx / W * 100) + '%';
  el.style.top = (topY / H * 100) + '%';
  el.style.opacity = vis;
  if (accent) {
    el.classList.add('boss');
  } else {
    el.classList.remove('boss');
  }
}

/* ---------- 守卫（站在门前台阶，答对后敬礼 + 侧身让开） ---------- */
function drawGuard(e) {
  const salute = state.guardSalute || 0;   // 0~1 抬手敬礼
  const step   = state.guardStep || 0;     // 0~1 侧身让开
  const breathe = Math.sin(t * 0.06) * 1.5;  // 待机呼吸
  const th = e.theme;                      // 本关配色

  // 让开：整体向左平移 + 轻微淡出（只平移，不缩放，保证比例不变）
  const offX = -step * 96;
  const cx = W / 2 + offX;
  const groundY = H - 58;                  // 脚底所在
  const alpha = 1 - step * 0.15;

  ctx.save();
  ctx.globalAlpha = alpha;

  // 影子（随让开略微缩短，但人物本体比例保持不变）
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 2, 26 - step * 6, 6, 0, 0, 6.28);
  ctx.fill();

  const bodyTop = groundY - 74 + breathe;

  // ---- 腿 ----
  ctx.fillStyle = '#2f2a44';
  ctx.fillRect(cx - 12, groundY - 26, 9, 26);
  ctx.fillStyle = '#3a3452';
  ctx.fillRect(cx + 3, groundY - 26, 9, 26);
  // 靴子
  ctx.fillStyle = '#1a1526';
  ctx.fillRect(cx - 14, groundY - 6, 13, 6);
  ctx.fillRect(cx + 3, groundY - 6, 13, 6);

  // ---- 披风（身后，随呼吸摆动）----
  ctx.fillStyle = th.cape;
  ctx.beginPath();
  ctx.moveTo(cx - 14, bodyTop + 4);
  ctx.quadraticCurveTo(cx - 22 - breathe, bodyTop + 34, cx - 12, groundY - 20);
  ctx.lineTo(cx + 12, groundY - 20);
  ctx.quadraticCurveTo(cx + 22 + breathe, bodyTop + 34, cx + 14, bodyTop + 4);
  ctx.closePath();
  ctx.fill();

  // ---- 护甲躯干 ----
  const armor = ctx.createLinearGradient(cx - 16, 0, cx + 16, 0);
  armor.addColorStop(0, th.aDark);
  armor.addColorStop(0.5, th.aMid);
  armor.addColorStop(1, th.aDark);
  ctx.fillStyle = armor;
  ctx.fillRect(cx - 16, bodyTop + 4, 32, 40);
  // 胸甲纹路
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, bodyTop + 6);
  ctx.lineTo(cx, bodyTop + 42);
  ctx.stroke();
  // 腰带
  ctx.fillStyle = '#3a3452';
  ctx.fillRect(cx - 16, bodyTop + 40, 32, 6);
  ctx.fillStyle = th.trim;
  ctx.fillRect(cx - 4, bodyTop + 40, 8, 6);

  // 肩甲
  ctx.fillStyle = th.aLight;
  ctx.fillRect(cx - 22, bodyTop + 4, 10, 10);
  ctx.fillRect(cx + 12, bodyTop + 4, 10, 10);

  // ---- 左臂（持盾，让开时下垂）----
  ctx.fillStyle = th.aDark;
  ctx.fillRect(cx - 22, bodyTop + 14, 8, 22);
  // 盾牌
  ctx.save();
  ctx.fillStyle = th.shield;
  ctx.beginPath();
  ctx.moveTo(cx - 34, bodyTop + 16);
  ctx.lineTo(cx - 14, bodyTop + 16);
  ctx.lineTo(cx - 14, bodyTop + 34);
  ctx.lineTo(cx - 24, bodyTop + 42);
  ctx.lineTo(cx - 34, bodyTop + 34);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = th.trim;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = th.trim;
  ctx.beginPath();
  ctx.arc(cx - 24, bodyTop + 27, 3, 0, 6.28);
  ctx.fill();
  ctx.restore();

  // ---- 右臂 + 长矛：敬礼时抬起到额前 ----
  const shoulderX = cx + 16, shoulderY = bodyTop + 16;
  // 敬礼抬手角度：从自然下垂(约 0.5π 向下)转到额前
  const restAng = 1.15;   // 下垂
  const saluteAng = -0.35; // 抬到头侧
  const ang = restAng + (saluteAng - restAng) * salute;
  const upperLen = 20;
  const elbowX = shoulderX + Math.cos(ang) * upperLen;
  const elbowY = shoulderY + Math.sin(ang) * upperLen;
  // 上臂
  ctx.strokeStyle = th.aDark;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.lineTo(elbowX, elbowY);
  ctx.stroke();
  // 前臂：敬礼时收向额头
  const foreAng = salute > 0 ? -1.9 : ang - 0.2;
  const handX = elbowX + Math.cos(foreAng) * 16 * (1 - salute * 0.3);
  const handY = elbowY + Math.sin(foreAng) * 16 * (1 - salute * 0.3);
  ctx.beginPath();
  ctx.moveTo(elbowX, elbowY);
  ctx.lineTo(handX, handY);
  ctx.stroke();

  // 长矛（未敬礼时竖握；敬礼时略微立正）
  if (salute < 0.5) {
    ctx.strokeStyle = th.spear;
    ctx.lineWidth = 4;
    const spearX = cx + 30;
    ctx.beginPath();
    ctx.moveTo(spearX, bodyTop - 24);
    ctx.lineTo(spearX, groundY - 2);
    ctx.stroke();
    // 矛尖
    ctx.fillStyle = '#c9d4e8';
    ctx.beginPath();
    ctx.moveTo(spearX, bodyTop - 36);
    ctx.lineTo(spearX + 5, bodyTop - 24);
    ctx.lineTo(spearX - 5, bodyTop - 24);
    ctx.closePath();
    ctx.fill();
  }

  // ---- 头 + 头盔 ----
  const headY = bodyTop - 8;
  // 脖子
  ctx.fillStyle = '#e0b890';
  ctx.fillRect(cx - 5, headY + 6, 10, 8);
  // 脸
  ctx.fillStyle = '#f0c8a0';
  ctx.fillRect(cx - 9, headY - 8, 18, 16);
  // 眼睛
  ctx.fillStyle = '#2a1a3a';
  ctx.fillRect(cx - 5, headY - 2, 3, 3);
  ctx.fillRect(cx + 2, headY - 2, 3, 3);
  // 头盔
  ctx.fillStyle = th.aMid;
  ctx.beginPath();
  ctx.arc(cx, headY - 6, 11, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(cx - 11, headY - 8, 22, 4);
  // 头盔护鼻
  ctx.fillStyle = th.nose;
  ctx.fillRect(cx - 2, headY - 8, 4, 10);
  // 盔顶缨
  ctx.fillStyle = th.plume;
  for (let i = 0; i < 3; i++) {
    const pw = 3, px = cx - 3 + i * 3;
    ctx.fillRect(px, headY - 22 + Math.sin(t * 0.2 + i) * 1.5, pw, 12);
  }

  // 敬礼时头顶冒出友好符号
  if (salute > 0.6 && step < 0.3) {
    ctx.globalAlpha = alpha * (salute - 0.6) / 0.4;
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(e.emoji, cx + 26, headY - 20);
    ctx.globalAlpha = alpha;
  }

  ctx.restore();

  // 头顶称号名牌
  drawNameplate(cx, bodyTop - 34, e.name, alpha, step);
}

/* ---------- 骷髅兵（持锈剑，答对后拱手作揖 + 让开） ---------- */
function drawSkeleton(e) {
  const salute = state.guardSalute || 0;
  const step   = state.guardStep || 0;
  const breathe = Math.sin(t * 0.06) * 1.5;

  const offX = -step * 96;
  const cx = W / 2 + offX;
  const groundY = H - 58;
  const alpha = 1 - step * 0.15;
  const bone = '#e8e4d4', boneShade = '#b8b2a0', boneDark = '#8a8474';

  ctx.save();
  ctx.globalAlpha = alpha;

  // 影子
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 2, 24 - step * 6, 6, 0, 0, 6.28);
  ctx.fill();

  const bodyTop = groundY - 72 + breathe;

  // ---- 腿骨 ----
  ctx.fillStyle = bone;
  ctx.fillRect(cx - 9, groundY - 24, 5, 24);
  ctx.fillRect(cx + 4, groundY - 24, 5, 24);
  ctx.fillStyle = boneShade;
  ctx.fillRect(cx - 11, groundY - 4, 9, 4);
  ctx.fillRect(cx + 2, groundY - 4, 9, 4);

  // ---- 破披风（暗绿褴褛）----
  ctx.fillStyle = '#3a4a32';
  ctx.beginPath();
  ctx.moveTo(cx - 13, bodyTop + 4);
  ctx.quadraticCurveTo(cx - 20 - breathe, bodyTop + 30, cx - 14, groundY - 18);
  ctx.lineTo(cx - 8, groundY - 22);
  ctx.lineTo(cx - 4, groundY - 16);
  ctx.lineTo(cx + 2, groundY - 22);
  ctx.lineTo(cx + 8, groundY - 16);
  ctx.quadraticCurveTo(cx + 18 + breathe, bodyTop + 30, cx + 13, bodyTop + 4);
  ctx.closePath();
  ctx.fill();

  // ---- 肋骨胸腔 ----
  ctx.fillStyle = bone;
  ctx.fillRect(cx - 12, bodyTop + 4, 24, 8);          // 锁骨
  ctx.strokeStyle = boneShade;
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const ry = bodyTop + 14 + i * 7;
    ctx.beginPath();
    ctx.moveTo(cx - 10, ry);
    ctx.quadraticCurveTo(cx, ry + 4, cx + 10, ry);
    ctx.stroke();
  }
  // 脊柱
  ctx.fillStyle = boneShade;
  ctx.fillRect(cx - 1.5, bodyTop + 10, 3, 30);
  // 骨盆
  ctx.fillStyle = bone;
  ctx.fillRect(cx - 10, bodyTop + 40, 20, 7);

  // ---- 左臂（持锈盾/破木盾）----
  ctx.strokeStyle = bone;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 11, bodyTop + 8);
  ctx.lineTo(cx - 20, bodyTop + 28);
  ctx.stroke();
  ctx.fillStyle = '#5a4a30';
  ctx.beginPath();
  ctx.arc(cx - 24, bodyTop + 30, 9, 0, 6.28);
  ctx.fill();
  ctx.strokeStyle = '#3a2f1a';
  ctx.lineWidth = 2;
  ctx.stroke();

  // ---- 右臂 + 锈剑：答对时抬手作揖 ----
  const shoulderX = cx + 11, shoulderY = bodyTop + 8;
  const restAng = 1.0, saluteAng = -0.5;
  const ang = restAng + (saluteAng - restAng) * salute;
  const elbowX = shoulderX + Math.cos(ang) * 18;
  const elbowY = shoulderY + Math.sin(ang) * 18;
  ctx.strokeStyle = bone;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.lineTo(elbowX, elbowY);
  ctx.stroke();
  const foreAng = salute > 0 ? -1.6 : ang - 0.1;
  const handX = elbowX + Math.cos(foreAng) * 14;
  const handY = elbowY + Math.sin(foreAng) * 14;
  ctx.beginPath();
  ctx.moveTo(elbowX, elbowY);
  ctx.lineTo(handX, handY);
  ctx.stroke();
  // 锈剑（收剑时斜握）
  if (salute < 0.5) {
    ctx.strokeStyle = '#8a7a5a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(handX + 4, handY - 34);
    ctx.stroke();
    ctx.strokeStyle = '#5a4a30';   // 护手
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(handX - 4, handY - 4);
    ctx.lineTo(handX + 8, handY - 4);
    ctx.stroke();
  }

  // ---- 头骨 ----
  const headY = bodyTop - 6;
  ctx.fillStyle = bone;
  ctx.beginPath();
  ctx.arc(cx, headY - 4, 11, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(cx - 11, headY - 4, 22, 12);
  // 下颌
  ctx.fillStyle = boneShade;
  ctx.fillRect(cx - 7, headY + 8, 14, 4);
  // 眼窝（发红光）
  const eyeGlow = 0.5 + 0.5 * Math.sin(t * 0.15);
  ctx.fillStyle = `rgba(120,220,120,${0.6 + eyeGlow * 0.4})`;
  ctx.beginPath(); ctx.arc(cx - 5, headY + 1, 2.6, 0, 6.28); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + 5, headY + 1, 2.6, 0, 6.28); ctx.fill();
  // 鼻孔 + 牙缝
  ctx.fillStyle = boneDark;
  ctx.fillRect(cx - 1, headY + 4, 2, 3);
  for (let i = -2; i <= 2; i++) ctx.fillRect(cx + i * 3 - 0.5, headY + 8, 1, 4);

  // 作揖时头顶符号
  if (salute > 0.6 && step < 0.3) {
    ctx.globalAlpha = alpha * (salute - 0.6) / 0.4;
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(e.emoji, cx + 24, headY - 18);
    ctx.globalAlpha = alpha;
  }

  ctx.restore();
  drawNameplate(cx, bodyTop - 30, e.name, alpha, step);
}

/* ---------- 弓箭手（持弓，答对后收弓抱拳 + 让开） ---------- */
function drawArcher(e) {
  const salute = state.guardSalute || 0;
  const step   = state.guardStep || 0;
  const breathe = Math.sin(t * 0.06) * 1.5;

  const offX = -step * 96;
  const cx = W / 2 + offX;
  const groundY = H - 58;
  const alpha = 1 - step * 0.15;
  const cloth = '#3a6b4a', clothDark = '#2a5238', clothLight = '#4e8a60';
  const leather = '#6b4a2a', skin = '#e8b890';

  ctx.save();
  ctx.globalAlpha = alpha;

  // 影子
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 2, 24 - step * 6, 6, 0, 0, 6.28);
  ctx.fill();

  const bodyTop = groundY - 72 + breathe;

  // ---- 腿（绑腿）----
  ctx.fillStyle = '#4a3a26';
  ctx.fillRect(cx - 11, groundY - 26, 8, 26);
  ctx.fillStyle = '#5a4630';
  ctx.fillRect(cx + 3, groundY - 26, 8, 26);
  ctx.strokeStyle = '#2a2016';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(cx - 11, groundY - 20 + i * 7); ctx.lineTo(cx - 3, groundY - 20 + i * 7);
    ctx.moveTo(cx + 3, groundY - 20 + i * 7);  ctx.lineTo(cx + 11, groundY - 20 + i * 7);
    ctx.stroke();
  }
  // 靴
  ctx.fillStyle = '#2a2016';
  ctx.fillRect(cx - 13, groundY - 4, 11, 4);
  ctx.fillRect(cx + 3, groundY - 4, 11, 4);

  // ---- 斗篷兜帽披风 ----
  ctx.fillStyle = clothDark;
  ctx.beginPath();
  ctx.moveTo(cx - 13, bodyTop + 2);
  ctx.quadraticCurveTo(cx - 20 - breathe, bodyTop + 32, cx - 12, groundY - 20);
  ctx.lineTo(cx + 12, groundY - 20);
  ctx.quadraticCurveTo(cx + 20 + breathe, bodyTop + 32, cx + 13, bodyTop + 2);
  ctx.closePath();
  ctx.fill();

  // ---- 皮甲躯干 ----
  const jerkin = ctx.createLinearGradient(cx - 14, 0, cx + 14, 0);
  jerkin.addColorStop(0, clothDark);
  jerkin.addColorStop(0.5, cloth);
  jerkin.addColorStop(1, clothDark);
  ctx.fillStyle = jerkin;
  ctx.fillRect(cx - 14, bodyTop + 4, 28, 38);
  // 皮带 + 胸口交叉带
  ctx.strokeStyle = leather;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - 12, bodyTop + 6); ctx.lineTo(cx + 12, bodyTop + 30);
  ctx.stroke();
  ctx.fillStyle = leather;
  ctx.fillRect(cx - 14, bodyTop + 38, 28, 5);

  // ---- 背后箭袋 + 箭羽 ----
  ctx.fillStyle = leather;
  ctx.fillRect(cx + 8, bodyTop + 2, 8, 22);
  ctx.fillStyle = clothLight;
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(cx + 9 + i * 3, bodyTop - 4, 2, 8);
  }

  // 肩
  ctx.fillStyle = clothLight;
  ctx.fillRect(cx - 18, bodyTop + 4, 9, 9);
  ctx.fillRect(cx + 9, bodyTop + 4, 9, 9);

  // ---- 右臂抱拳（答对时）/ 搭箭（待机）----
  const shoulderX = cx + 13, shoulderY = bodyTop + 12;
  // ---- 左手持弓 ----
  const bowX = cx - 20 + salute * 8;   // 收弓时略收回
  const bowTopY = bodyTop - 6, bowBotY = bodyTop + 40;
  ctx.strokeStyle = '#7a5a2a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(bowX, bowTopY);
  ctx.quadraticCurveTo(bowX - 14 + salute * 10, (bowTopY + bowBotY) / 2, bowX, bowBotY);
  ctx.stroke();
  // 弓弦
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bowX, bowTopY);
  ctx.lineTo(bowX, bowBotY);
  ctx.stroke();
  // 左臂连到弓
  ctx.strokeStyle = skin;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 12, bodyTop + 14);
  ctx.lineTo(bowX, (bowTopY + bowBotY) / 2);
  ctx.stroke();

  // 右臂：待机搭弦，答对时抬起抱拳
  const restAng = 0.4, saluteAng = -0.7;
  const ang = restAng + (saluteAng - restAng) * salute;
  const elbowX = shoulderX + Math.cos(ang) * 16;
  const elbowY = shoulderY + Math.sin(ang) * 16;
  ctx.strokeStyle = skin;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.lineTo(elbowX, elbowY);
  ctx.stroke();
  const foreAng = salute > 0 ? -2.1 : (bowX < elbowX ? Math.PI : 0);
  const reach = salute > 0 ? 12 : Math.abs(bowX - elbowX);
  const handX = salute > 0 ? elbowX + Math.cos(foreAng) * reach : bowX;
  const handY = salute > 0 ? elbowY + Math.sin(foreAng) * reach : (bowTopY + bowBotY) / 2;
  ctx.beginPath();
  ctx.moveTo(elbowX, elbowY);
  ctx.lineTo(handX, handY);
  ctx.stroke();

  // ---- 头 + 兜帽 ----
  const headY = bodyTop - 8;
  // 脸
  ctx.fillStyle = skin;
  ctx.fillRect(cx - 8, headY - 6, 16, 15);
  // 眼
  ctx.fillStyle = '#2a1a3a';
  ctx.fillRect(cx - 4, headY, 3, 3);
  ctx.fillRect(cx + 2, headY, 3, 3);
  // 兜帽（尖顶罩住头，露出脸）
  ctx.fillStyle = cloth;
  ctx.beginPath();
  ctx.moveTo(cx - 11, headY + 6);
  ctx.lineTo(cx - 10, headY - 8);
  ctx.quadraticCurveTo(cx, headY - 20, cx + 12, headY - 6);
  ctx.lineTo(cx + 11, headY + 6);
  ctx.lineTo(cx + 8, headY - 4);
  ctx.quadraticCurveTo(cx, headY - 12, cx - 8, headY - 4);
  ctx.closePath();
  ctx.fill();
  // 兜帽尖
  ctx.fillStyle = clothDark;
  ctx.beginPath();
  ctx.moveTo(cx - 2, headY - 16);
  ctx.lineTo(cx + 6, headY - 10);
  ctx.lineTo(cx - 1, headY - 8);
  ctx.closePath();
  ctx.fill();

  // 抱拳时头顶符号
  if (salute > 0.6 && step < 0.3) {
    ctx.globalAlpha = alpha * (salute - 0.6) / 0.4;
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(e.emoji, cx + 24, headY - 18);
    ctx.globalAlpha = alpha;
  }

  ctx.restore();
  drawNameplate(cx, bodyTop - 26, e.name, alpha, step);
}

/* ---------- 魔王（关底 Boss，答对后不甘退场，向门内沉降消失） ---------- */
function drawDemon(e) {
  const salute = state.guardSalute || 0;   // 复用：0~1 表示"被击退/俯首"
  const step   = state.guardStep || 0;     // 0~1 退场（下沉 + 淡出）
  const breathe = Math.sin(t * 0.05) * 2.2;
  const float = Math.sin(t * 0.04) * 4;    // 悬浮起伏

  const cx = W / 2;
  const groundY = H - 56;
  // 退场：整体下沉 + 淡出（不缩放，保持比例）
  const sink = step * 60;
  const alpha = 1 - step * 0.9;

  ctx.save();
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.translate(0, sink);

  const bodyTop = groundY - 96 + breathe + float;

  // 脚下暗红魔法阵
  const ringA = 0.35 * (1 - step) * (0.6 + 0.4 * Math.sin(t * 0.08));
  ctx.strokeStyle = `rgba(226,58,90,${ringA})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(cx, groundY, 46, 12, 0, 0, 6.28);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, groundY, 30, 8, 0, 0, 6.28);
  ctx.stroke();

  // ---- 披风/身躯（暗紫黑，带尖角轮廓）----
  ctx.fillStyle = '#2a1440';
  ctx.beginPath();
  ctx.moveTo(cx - 30, bodyTop + 20);
  ctx.lineTo(cx - 20, bodyTop + 6);
  ctx.lineTo(cx, bodyTop);
  ctx.lineTo(cx + 20, bodyTop + 6);
  ctx.lineTo(cx + 30, bodyTop + 20);
  ctx.lineTo(cx + 24, groundY - 4);
  ctx.lineTo(cx + 14, groundY - 10);
  ctx.lineTo(cx, groundY - 2);
  ctx.lineTo(cx - 14, groundY - 10);
  ctx.lineTo(cx - 24, groundY - 4);
  ctx.closePath();
  ctx.fill();

  // 躯干护甲（深红）
  const torso = ctx.createLinearGradient(cx - 20, 0, cx + 20, 0);
  torso.addColorStop(0, '#5a1020');
  torso.addColorStop(0.5, '#a01f38');
  torso.addColorStop(1, '#5a1020');
  ctx.fillStyle = torso;
  ctx.fillRect(cx - 20, bodyTop + 12, 40, 46);
  // 胸口裂纹发光
  const crackA = 0.5 + 0.5 * Math.sin(t * 0.12);
  ctx.strokeStyle = `rgba(255,120,60,${0.5 + crackA * 0.4})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, bodyTop + 16);
  ctx.lineTo(cx - 5, bodyTop + 30);
  ctx.lineTo(cx + 4, bodyTop + 40);
  ctx.lineTo(cx - 3, bodyTop + 54);
  ctx.stroke();

  // ---- 双臂（利爪，退场时垂下）----
  const armDrop = salute * 0.5;
  [-1, 1].forEach(side => {
    const sx = cx + side * 20, sy = bodyTop + 16;
    const ex = sx + side * (16 - armDrop * 6);
    const ey = sy + 20 + armDrop * 10;
    ctx.strokeStyle = '#7a1830';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    // 爪
    ctx.strokeStyle = '#e8d0c0';
    ctx.lineWidth = 2;
    for (let c = -1; c <= 1; c++) {
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex + side * 4 + c * 3, ey + 8);
      ctx.stroke();
    }
  });

  // ---- 头（利齿 + 双角 + 发光眼）----
  const headY = bodyTop - 2;
  ctx.fillStyle = '#7a1830';
  ctx.beginPath();
  ctx.arc(cx, headY, 16, 0, 6.28);
  ctx.fill();
  // 双角
  ctx.fillStyle = '#e8d0c0';
  ctx.beginPath();
  ctx.moveTo(cx - 14, headY - 8);
  ctx.lineTo(cx - 24, headY - 26);
  ctx.lineTo(cx - 8, headY - 14);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + 14, headY - 8);
  ctx.lineTo(cx + 24, headY - 26);
  ctx.lineTo(cx + 8, headY - 14);
  ctx.closePath();
  ctx.fill();
  // 眼睛（怒目发光，退场时垂下变弱）
  const eyeA = (0.6 + 0.4 * Math.sin(t * 0.2)) * (1 - step * 0.6);
  ctx.fillStyle = `rgba(255,210,74,${eyeA})`;
  ctx.beginPath();
  ctx.moveTo(cx - 9, headY - 3); ctx.lineTo(cx - 2, headY - 1); ctx.lineTo(cx - 9, headY + 3);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + 9, headY - 3); ctx.lineTo(cx + 2, headY - 1); ctx.lineTo(cx + 9, headY + 3);
  ctx.closePath(); ctx.fill();
  // 獠牙
  ctx.fillStyle = '#f0e8d8';
  ctx.fillRect(cx - 6, headY + 8, 2, 5);
  ctx.fillRect(cx + 4, headY + 8, 2, 5);

  // 退场时头顶符号（不甘）
  if (salute > 0.5 && step < 0.4) {
    ctx.globalAlpha = Math.max(0, alpha) * (salute - 0.5) / 0.5;
    ctx.font = '18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(e.emoji, cx + 30, headY - 22);
    ctx.globalAlpha = Math.max(0, alpha);
  }

  ctx.restore();
  // 名牌（魔王用红字，退场随之淡出）
  drawNameplate(cx, bodyTop - 30 + sink, e.name, Math.max(0, alpha), step, '#ff5a6e');
}

/* ---------- 通用补间 tween（供过关动画序列使用） ---------- */
const EASINGS = {
  linear:    k => k,
  inQuad:    k => k * k,
  outQuad:   k => 1 - (1 - k) * (1 - k),
  inOutQuad: k => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2,
  outBack:   k => { const c = 1.70158; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); },
};
function tween(setter, from, to, dur, easeName, cb) {
  const ease = EASINGS[easeName] || EASINGS.linear;
  const t0 = performance.now();
  function step(now) {
    const k = Math.min((now - t0) / dur, 1);
    setter(from + (to - from) * ease(k));
    if (k < 1) requestAnimationFrame(step);
    else { setter(to); cb && cb(); }
  }
  requestAnimationFrame(step);
}

/* ---------- 石门开/关动画 ---------- */
function openDoorThen(cb) {
  animateDoor(1, cb);
}
function closeDoorThen(cb) {
  animateDoor(0, cb);
}
function animateDoor(target, cb) {
  const start = state.doorOpen;
  const dur = 700;
  const t0 = performance.now();
  function step(now) {
    const k = Math.min((now - t0) / dur, 1);
    const ease = target > start ? 1 - Math.pow(1 - k, 3) : Math.pow(k, 2);
    state.doorOpen = start + (target - start) * ease;
    if (k < 1) requestAnimationFrame(step);
    else { state.doorOpen = target; cb && cb(); }
  }
  requestAnimationFrame(step);
}

/* ---------- 烟花 ---------- */
function launchFireworks() {
  const colors = ['#ffd54a', '#ff6b9d', '#6ee7ff', '#a3ff5a', '#ff8c42'];
  for (let b = 0; b < 3; b++) {
    const cx = rand(W * 0.25, W * 0.75);
    const cy = rand(H * 0.2, H * 0.5);
    const col = colors[(Math.random() * colors.length) | 0];
    const n = 26;
    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / n;
      const sp = rand(1.5, 3.2);
      particles.push({
        x: cx, y: cy,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
        life: rand(40, 70), age: 0, col, r: rand(1.5, 3),
      });
    }
  }
}

function bigFireworks() {
  // 通关连续放烟花
  let bursts = 0;
  const iv = setInterval(() => {
    launchFireworks();
    if (++bursts > 6) clearInterval(iv);
  }, 350);
}

function updateParticles() {
  particles = particles.filter(p => p.age < p.life);
  particles.forEach(p => {
    p.age++;
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.04;      // 重力
    p.vx *= 0.99;
    const a = 1 - p.age / p.life;
    ctx.fillStyle = p.col;
    ctx.globalAlpha = a;
    ctx.fillRect(p.x, p.y, p.r, p.r);
  });
  ctx.globalAlpha = 1;
}

/* ---------- 主循环 ---------- */
function loop() {
  t++;
  drawScene();
  requestAnimationFrame(loop);
}

/* =========================================================
   主界面：难度卡片渲染 + 选择
   ========================================================= */
function renderDifficultyCards() {
  const wrap = $('diff-cards');
  if (!wrap) return;
  wrap.innerHTML = '';
  Object.values(DIFFICULTIES).forEach(d => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'diff-card' + (d.key === currentDiff.key ? ' selected' : '');
    card.style.setProperty('--accent', d.color);
    card.innerHTML = `
      <div class="text-3xl mb-1">${d.emoji}</div>
      <div class="diff-name">${d.name}</div>
      <div class="diff-desc">${d.desc}</div>
      <div class="diff-tip">${d.tip}</div>`;
    card.addEventListener('click', () => {
      currentDiff = d;
      renderDifficultyCards();
      updateHintLabel();
    });
    wrap.appendChild(card);
  });
}

function updateHintLabel() {
  const b = $('btn-hint');
  if (b) b.textContent = `💡 提示 (-${currentDiff.hintCost}🪙)`;
}

/* =========================================================
   界面切换：主界面 <-> 游戏
   ========================================================= */
function showHome() {
  $('home-screen').style.display = 'block';
  $('game-screen').style.display = 'none';
  $('overlay-end').style.display = 'none';
  $('overlay-confirm').style.display = 'none';
  $('overlay-name').style.display = 'none';
  $('overlay-rank').style.display = 'none';
  $('overlay-wrong').style.display = 'none';
  updateWrongBtn();   // 回主界面时刷新错题数
}

// 从主界面点"开始冒险"：无尽模式先要求输入姓名（用于排行榜），其它模式直接开
function beginAdventure() {
  // 可能从结算弹层的"再玩一次"进来，先收掉结算层，避免弹层叠弹层
  $('overlay-end').style.display = 'none';
  if (currentDiff.endless) {
    const inp = $('player-name');
    inp.value = playerName || '';
    $('overlay-name').style.display = 'flex';
    setTimeout(() => inp.focus(), 50);
    return;
  }
  playerName = '';
  startGame();
}

function startGame() {
  newGame();
  state.doorOpen = 0;
  $('home-screen').style.display = 'none';
  $('game-screen').style.display = 'block';
  $('overlay-end').style.display = 'none';
  $('overlay-name').style.display = 'none';
  updateHintLabel();
  renderStats();
  loadLevel();
}

/* =========================================================
   排行榜：仅记录无尽模式成绩，存本地 localStorage
   一条记录：{ name, correct, total, coins, date }
   ========================================================= */
const RANK_KEY = 'chengyu_endless_rank';

function loadRank() {
  try {
    const raw = localStorage.getItem(RANK_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (err) {
    return [];   // localStorage 不可用或数据损坏时，返回空榜而非崩溃
  }
}

function saveRank(list) {
  try {
    localStorage.setItem(RANK_KEY, JSON.stringify(list));
  } catch (err) {
    // 隐私模式等场景可能写入失败，忽略即可
  }
}

// 写入一条无尽模式成绩，按通关数(其次金币)降序，只留前 20
function addRankEntry(entry) {
  const list = loadRank();
  list.push(entry);
  list.sort((a, b) => b.correct - a.correct || b.coins - a.coins || a.date - b.date);
  const top = list.slice(0, 20);
  saveRank(top);
  return top.indexOf(entry);   // 本次成绩的排名下标（-1 表示未进前 20）
}

// 渲染排行榜列表；highlightIdx 高亮本次刚上榜的那条
function renderRank(highlightIdx = -1) {
  const wrap = $('rank-list');
  if (!wrap) return;
  const list = loadRank();
  wrap.innerHTML = '';
  if (!list.length) {
    wrap.innerHTML =
      `<p class="text-center py-8" style="color:#8b7fb8;">还没有记录～<br>去无尽模式闯出第一个传说吧！</p>`;
    return;
  }
  const medals = ['🥇', '🥈', '🥉'];
  const topCls = ['top1', 'top2', 'top3'];
  list.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'rank-row' +
      (topCls[i] ? ' ' + topCls[i] : '') +
      (i === highlightIdx ? ' just-now' : '');
    const rankMark = medals[i] || `${i + 1}`;
    const dateStr = r.date ? new Date(r.date).toLocaleDateString('zh-CN') : '';
    row.innerHTML = `
      <span class="rank-pos">${rankMark}</span>
      <span class="rank-name">${escapeHTML(r.name)}</span>
      <span class="rank-score">✅ ${r.correct}<span class="rank-sub">/${r.total}</span></span>
      <span class="rank-coins">🪙 ${r.coins}</span>
      <span class="rank-date">${dateStr}</span>`;
    wrap.appendChild(row);
  });
}

// 防止玩家名里的特殊字符破坏 HTML
function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function openLeaderboard() {
  renderRank();
  $('overlay-rank').style.display = 'flex';
}

/* =========================================================
   错题本：记录答错过的成语，供“复习错题”回顾（存本地 localStorage）
   一条记录：{ answer, type, q, wrongTimes, lastDate }
   ========================================================= */
const WRONG_KEY = 'chengyu_wrongbook';

function loadWrong() {
  try {
    const raw = localStorage.getItem(WRONG_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (err) {
    return [];
  }
}

function saveWrong(list) {
  try {
    localStorage.setItem(WRONG_KEY, JSON.stringify(list));
  } catch (err) {
    // 隐私模式等写入失败，忽略
  }
}

// 答错时调用：同一成语累加错误次数并更新题面/时间；最多保留 100 条（按最近答错优先）
function addWrong(p) {
  const list = loadWrong();
  const hit = list.find(w => w.answer === p.answer);
  if (hit) {
    hit.wrongTimes = (hit.wrongTimes || 1) + 1;
    hit.type = p.type;
    hit.q = p.q;
    hit.lastDate = Date.now();
  } else {
    list.push({ answer: p.answer, type: p.type, q: p.q, wrongTimes: 1, lastDate: Date.now() });
  }
  list.sort((a, b) => (b.lastDate || 0) - (a.lastDate || 0));
  saveWrong(list.slice(0, 100));
}

// 复习掌握：从错题本移除某个成语
function removeWrong(answer) {
  const list = loadWrong().filter(w => w.answer !== answer);
  saveWrong(list);
}

function renderWrong() {
  const wrap = $('wrong-list');
  if (!wrap) return;
  const list = loadWrong();
  wrap.innerHTML = '';
  if (!list.length) {
    wrap.innerHTML =
      `<p class="text-center py-8" style="color:#8b7fb8;">还没有错题～<br>先去闯关，答错的成语会自动收进这里。</p>`;
    return;
  }
  list.forEach(w => {
    const def = idiomDef({ answer: w.answer, type: w.type, q: w.q });
    const eg = idiomEg({ answer: w.answer });
    const row = document.createElement('div');
    row.className = 'wrong-row';
    row.innerHTML = `
      <div class="wrong-main">
        <div class="wrong-head">
          <span class="wrong-idiom">${escapeHTML(w.answer)}</span>
          <span class="wrong-badge">错 ${w.wrongTimes} 次</span>
        </div>
        <p class="wrong-def">📖 ${escapeHTML(def)}</p>
        ${eg ? `<p class="wrong-eg">✏️ ${escapeHTML(eg)}</p>` : ''}
      </div>
      <button class="wrong-del btn ghost" data-ans="${escapeHTML(w.answer)}" title="标记已掌握，从错题本移除">✓ 已掌握</button>`;
    wrap.appendChild(row);
  });
  // 逐条绑定“已掌握”
  wrap.querySelectorAll('.wrong-del').forEach(btn => {
    btn.addEventListener('click', () => {
      sfx('click');
      removeWrong(btn.getAttribute('data-ans'));
      renderWrong();
      updateWrongBtn();
    });
  });
}

// 主界面“复习错题”按钮：显示错题数，无错题则禁用观感
function updateWrongBtn() {
  const btn = $('btn-wrongbook');
  if (!btn) return;
  const n = loadWrong().length;
  btn.textContent = n ? `📕 复习错题 (${n})` : '📕 复习错题';
}

function openWrongbook() {
  renderWrong();
  $('overlay-wrong').style.display = 'flex';
}

/* =========================================================
   语音输入：浏览器原生 Web Speech API（免费、无需后端）
   - 仅在支持的浏览器（Chrome/Edge）显示麦克风按钮
   - 需运行在 localhost 或 https 下，file:// 无法调用麦克风
   ========================================================= */
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let listening = false;

function initSpeech() {
  const mic = $('btn-mic');
  if (!mic) return;
  // 不支持语音识别：隐藏按钮，不影响打字
  if (!SpeechRec) {
    mic.style.display = 'none';
    return;
  }
  recognition = new SpeechRec();
  recognition.lang = 'zh-CN';
  recognition.interimResults = true;    // 实时返回中间结果，边说边出字
  recognition.maxAlternatives = 1;
  recognition.continuous = false;

  recognition.onstart = () => {
    listening = true;
    mic.classList.add('recording');
    mic.textContent = '🔴';
    flashFeedback('🎤 正在聆听，边说边出字…', '#6ee7ff');
  };

  recognition.onresult = (e) => {
    // 把所有片段拼起来（已确定的 + 正在识别中的），实时刷新输入框
    let raw = '';
    let hasFinal = false;
    for (let i = 0; i < e.results.length; i++) {
      raw += e.results[i][0].transcript || '';
      if (e.results[i].isFinal) hasFinal = true;
    }
    // 只保留汉字，过滤标点/空格/语气词间隔
    const zh = raw.replace(/[^一-龥]/g, '').slice(0, 8);
    $('answer').value = zh;   // 每次识别更新都实时写入
    if (hasFinal) {
      if (zh) flashFeedback(`听到「${zh}」，确认无误就点「开门」`, '#a3ff5a');
      else flashFeedback('没听清，再说一次试试～', '#ffd54a');
    }
  };

  recognition.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      // 反复弹窗多半是来源不安全（file:// 或换地址），引导用户处理
      if (location.protocol === 'file:') {
        flashFeedback('麦克风被拦截：请用 localhost 打开（如 http://localhost:8000），别双击网页文件', '#ff6b6b');
      } else {
        flashFeedback('麦克风被拦截：点地址栏🔒→麦克风→设为“允许”，就不会反复询问了', '#ff6b6b');
      }
    } else if (e.error === 'no-speech') {
      flashFeedback('没听到声音，点🎤再说一次～', '#ffd54a');
    } else {
      flashFeedback('语音识别出了点小问题，先用键盘输入吧', '#ffd54a');
    }
  };

  recognition.onend = () => {
    listening = false;
    mic.classList.remove('recording');
    mic.textContent = '🎤';
  };

  mic.addEventListener('click', () => {
    if (state.locked) return;
    if (listening) { recognition.stop(); return; }
    // file:// 打开时浏览器不记忆授权，会反复弹窗——提前提醒改用 localhost
    if (location.protocol === 'file:') {
      flashFeedback('用文件方式打开会反复弹权限。请用 localhost 打开（如 http://localhost:8000）', '#ffd54a');
    }
    try {
      $('answer').value = '';
      recognition.start();
    } catch (err) {
      // 连续快速点击可能抛 InvalidStateError，忽略即可
    }
  });
}

/* =========================================================
   事件绑定
   ========================================================= */
// 开始冒险：无尽模式先弹姓名输入，其它模式直接开
$('btn-start').addEventListener('click', beginAdventure);
$('btn-restart').addEventListener('click', beginAdventure);
// 游戏中点主页：先二次确认（进度不保存）
$('btn-home').addEventListener('click', () => {
  $('overlay-confirm').style.display = 'flex';
});

// ---- 无尽模式姓名输入弹层 ----
$('btn-name-go').addEventListener('click', () => {
  const name = $('player-name').value.trim();
  if (!name) {
    $('player-name').focus();
    $('player-name').classList.add('answer-input');
    shake($('player-name'));
    return;
  }
  playerName = name.slice(0, 10);
  $('overlay-name').style.display = 'none';
  startGame();
});
$('btn-name-cancel').addEventListener('click', () => {
  $('overlay-name').style.display = 'none';
});
$('player-name').addEventListener('keydown', e => {
  if (e.key === 'Enter') $('btn-name-go').click();
});

// ---- 排行榜 ----
$('btn-leaderboard').addEventListener('click', openLeaderboard);
$('btn-rank-close').addEventListener('click', () => {
  $('overlay-rank').style.display = 'none';
});
$('btn-rank-clear').addEventListener('click', () => {
  if (confirm('确定清空所有排行榜记录吗？此操作无法撤销。')) {
    saveRank([]);
    renderRank();
  }
});
// ---- 错题本 ----
$('btn-wrongbook').addEventListener('click', openWrongbook);
$('btn-wrong-close').addEventListener('click', () => {
  $('overlay-wrong').style.display = 'none';
});
$('btn-wrong-clear').addEventListener('click', () => {
  if (confirm('确定清空所有错题吗？此操作无法撤销。')) {
    saveWrong([]);
    renderWrong();
    updateWrongBtn();
  }
});
$('btn-confirm-home').addEventListener('click', () => {
  $('overlay-confirm').style.display = 'none';
  showHome();
});
$('btn-cancel-home').addEventListener('click', () => {
  $('overlay-confirm').style.display = 'none';
});
// 讲解卡“继续”：关卡片，执行后续（过关动画 / 下一关 / 结算）
$('btn-learn-next').addEventListener('click', () => {
  sfx('click');
  $('overlay-learn').style.display = 'none';
  const cb = learnCb;
  learnCb = null;
  if (cb) cb();
});
// 音效开关
$('btn-sound').addEventListener('click', toggleSound);
// 结算弹层的主页：游戏已结束，直接返回
$('btn-home-end').addEventListener('click', showHome);
$('btn-submit').addEventListener('click', submitAnswer);
$('btn-hint').addEventListener('click', useHint);
$('answer').addEventListener('keydown', e => {
  if (e.key === 'Enter') submitAnswer();
});

/* 启动渲染循环（场景一直在动，即使还没开始） */
newGame();       // 先初始化状态，避免首帧读到 undefined
initSpeech();    // 初始化语音输入（不支持则自动隐藏麦克风）
renderDifficultyCards();
updateHintLabel();
updateSoundBtn();
updateWrongBtn();
renderStats();
loop();
