import './style.css';
import pkg from '../package.json';
import { builtinProps, catSkins, createPet, type PetController } from '../src/index';
import { getAffectionHearts, renderPixelHeartsMarkup } from '../src/render/pixel-hearts';

type Lang = 'en' | 'zh';
type MeterKey = 'energy' | 'hunger' | 'boredom' | 'grooming' | 'social' | 'arousal';

const DEFAULT_SKIN = 'tuxedo';
const SKIN_IDS = Object.keys(catSkins);
const MAX_CATS = SKIN_IDS.length; // 7 built-in cat skins
const PROP_IDS = builtinProps.map(p => p.id);

const SKIN_NAMES: Record<Lang, Record<string, string>> = {
  en: {
    tuxedo: 'Tuxedo',
    orange: 'Orange',
    calico: 'Calico',
    'siamese-seal': 'Siamese',
    black: 'Black',
    silver: 'Silver',
    ragdoll: 'Ragdoll',
  },
  zh: {
    tuxedo: '奶牛猫',
    orange: '橘猫',
    calico: '三花猫',
    'siamese-seal': '暹罗猫',
    black: '黑猫',
    silver: '银渐层',
    ragdoll: '布偶猫',
  },
};

const METER_META: Record<Lang, ReadonlyArray<{ key: MeterKey; label: string; hint: string }>> = {
  en: [
    { key: 'energy', label: 'Energy', hint: 'Drains while awake and recovers during sleep; naps when low' },
    { key: 'hunger', label: 'Hunger', hint: 'Rises over time; relieved by dried fish. Meows when hungry' },
    { key: 'boredom', label: 'Boredom', hint: 'Rises when idle; relieved by zoomies, hunting, and props' },
    { key: 'grooming', label: 'Groom', hint: 'Rises after eating, stumbling, or being held; cleared by grooming' },
    { key: 'social', label: 'Social', hint: 'Rises when ignored; relieved by petting and head-bunts' },
    { key: 'arousal', label: 'Focus', hint: 'Spikes when tracking cursor or props (dilates pupils)' },
  ],
  zh: [
    { key: 'energy', label: '精力', hint: '清醒时慢慢消耗，睡觉恢复；太低会打瞌睡' },
    { key: 'hunger', label: '饥饿', hint: '随时间上涨，只有小鱼干能降下来；饿了会喵喵讨食' },
    { key: 'boredom', label: '无聊', hint: '没得玩就上涨；跑酷、抓虫、玩道具会降下来' },
    { key: 'grooming', label: '想理毛', hint: '吃完、摔跤、被拎起后上涨；舔毛洗脸后清零' },
    { key: 'social', label: '想陪伴', hint: '没人理就上涨；撸毛、蹭蹭后降下来' },
    { key: 'arousal', label: '兴奋', hint: '被光标/道具吸引时飙升，几秒内回落（瞳孔会放大）' },
  ],
};

const ACTIVITY_LABELS: Record<Lang, Record<string, string>> = {
  en: {
    rest: 'Loafing', 'idle-stand': 'Standing', sit: 'Sitting', 'nod-off': 'Dozing', sleep: 'Sleeping', wander: 'Wandering',
    jump: 'Jumping', fall: 'Falling', held: 'Held', boing: 'Bouncing', celebrate: 'Celebrating', purr: 'Purring', 'belly-trap': 'Belly up',
    angry: 'Puffed up', sulk: 'Sulking', startle: 'Startled', dizzy: 'Dizzy', bonk: 'Bonked', groom: 'Grooming', stretch: 'Stretching',
    knead: 'Kneading', 'shake-off': 'Shaking off', 'scratch-ear': 'Scratching ear', yawn: 'Yawning', sunbathe: 'Sunbathing', sneeze: 'Sneezing',
    'curl-ball': 'Curled up', 'box-hide': 'In a box', 'push-prop': 'Pushing cup', zoomies: 'Zoomies', 'phantom-hunt': 'Hunting greebles',
    'ledge-peek': 'Peeking over edge', 'poke-cursor': 'Poking cursor', 'head-bunt': 'Head-bunting', 'hungry-meow': 'Begging for food', chatter: 'Chattering',
    'peer-greet': 'Greeting friend', 'seek-attention': 'Seeking attention', 'chase-prop': 'Chasing prop', 'pounce-prop': 'Pouncing', 'crouch-prop': 'Crouching',
    'bat-prop': 'Batting prop', 'swat-prop': 'Swatting prop', 'eat-prop': 'Eating fish',
  },
  zh: {
    rest: '揣手趴着', 'idle-stand': '站着发呆', sit: '端坐', 'nod-off': '打瞌睡', sleep: '睡觉', wander: '闲逛',
    jump: '跳跃', fall: '下落', held: '被拎起', boing: '被戳弹起', celebrate: '庆祝', purr: '呼噜', 'belly-trap': '翻肚皮',
    angry: '炸毛', sulk: '冷战', startle: '受惊', dizzy: '眩晕', bonk: '被砸头', groom: '舔毛洗脸', stretch: '伸懒腰',
    knead: '踩奶', 'shake-off': '甩毛', 'scratch-ear': '挠耳朵', yawn: '打哈欠', sunbathe: '晒猫饼', sneeze: '打喷嚏',
    'curl-ball': '蜷成毛球', 'box-hide': '钻纸箱', 'push-prop': '推杯子', zoomies: '跑酷', 'phantom-hunt': '抓隐形虫',
    'ledge-peek': '边缘探头', 'poke-cursor': '试探光标', 'head-bunt': '蹭蹭', 'hungry-meow': '喵喵讨食', chatter: '对空咔咔',
    'peer-greet': '打招呼', 'seek-attention': '求关注', 'chase-prop': '追道具', 'pounce-prop': '飞扑', 'crouch-prop': '蓄力',
    'bat-prop': '拍道具', 'swat-prop': '拍飞', 'eat-prop': '吃小鱼干',
  },
};

const URGE_LABELS: Record<Lang, Record<string, string>> = {
  en: { hunger: 'hungry', boredom: 'bored', grooming: 'needs groom', social: 'wants company', sleep: 'sleepy' },
  zh: { hunger: '饿了', boredom: '无聊', grooming: '想理毛', social: '想要陪伴', sleep: '困了' },
};

const BOND_STAGES: Record<Lang, ReadonlyArray<readonly [number, string]>> = {
  en: [[0.9, 'Family'], [0.7, 'Close'], [0.5, 'Familiar'], [0.3, 'Friendly'], [0, 'Shy']],
  zh: [[0.9, '家人'], [0.7, '亲近'], [0.5, '熟悉'], [0.3, '认识'], [0, '生疏']],
};

const UI_TEXT = {
  en: {
    pageTitle: 'pixel-pet — Live Playground',
    copy: 'Copy',
    copied: 'Copied',
    code: 'Code',
    langSwitch: '中文',
    leftPlatform: 'Left Platform',
    rightPlatform: 'Right Platform',
    togglePlatform: 'Toggle platform',
    consolePlatform: 'Console',
    motion: 'Motion',
    sound: 'Sound',
    motionNotice: 'Your OS has "Reduce Motion" enabled, so pets stay still. Click "Motion" above to play animations anyway.',
    randomProp: 'Random Prop',
    addCat: 'Add Cat',
    catsLeave: 'Cats Leave',
    celebrate: 'Celebrate',
    mindLabel: 'Mind',
    mindIdle: 'Waiting for its first autonomous decision…',
    mindDecision: (chosen: string, odds: string, urge: string) =>
      `Last choice: ${chosen}${odds ? ` ← ${odds}` : ''}${urge ? ` | Urge: ${urge}` : ''}`,
    bondPrefix: 'Bond',
    bondTitle: (pct: number, stage: string) =>
      `Bond ${pct}% (${stage}): grows fastest when you meet a real need (feed when hungry, play when bored, pet when lonely).`,
    statusTitle: (energy: number, play: string, leave: string) =>
      `Energy ${energy}% · Prop interest ${play} / Roam ${leave}`,
    inputPlaceholder: 'Type something to see the pet react…',
    clearInput: 'Clear input',
    quickStart: 'Quick Start',
    copyCode: 'Copy Code',
    copiedCode: 'Copied!',
  },
  zh: {
    pageTitle: 'pixel-pet — 在线试玩',
    copy: '复制',
    copied: '已复制',
    code: '代码',
    langSwitch: 'EN',
    leftPlatform: '左踏板',
    rightPlatform: '右踏板',
    togglePlatform: '开关踏板',
    consolePlatform: '控制台',
    motion: '动效',
    sound: '音效',
    motionNotice: '系统开启了「减少动态效果」，小猫暂时保持静止。点右上角「动效」可以让它照常活动。',
    randomProp: '随机道具',
    addCat: '添加猫咪',
    catsLeave: '猫咪离开',
    celebrate: '庆祝',
    mindLabel: '内心',
    mindIdle: '还没自己拿过主意…',
    mindDecision: (chosen: string, odds: string, urge: string) =>
      `上次决定：${chosen}${odds ? ` ← 候选 ${odds}` : ''}${urge ? ` ｜ 当时最惦记：${urge}` : ''}`,
    bondPrefix: '关系',
    bondTitle: (pct: number, stage: string) =>
      `好感 ${pct}%（${stage}）：在它饿的时候喂、无聊的时候陪玩、想被摸的时候摸，才涨得快；反复刷同一种互动收益递减，撸过头还会被嫌弃`,
    statusTitle: (energy: number, play: string, leave: string) =>
      `精力 ${energy}% · 玩道具 ${play} / 自由活动 ${leave}`,
    inputPlaceholder: '打字看宠物反应…',
    clearInput: '清空输入',
    quickStart: '快速接入',
    copyCode: '复制代码',
    copiedCode: '已复制!',
  },
} as const;

let lang: Lang = 'en';
let soundEnabled = true;
let motionMode: 'auto' | 'always' | 'never' = 'auto';
let leftShelfEnabled = true;
let rightShelfEnabled = true;
let codeOpen = false;
let lastRandomProp = '';

const preferencesKey = 'pixel-pet:playground:preferences';
const urlLang = new URLSearchParams(window.location.search).get('lang');
try {
  const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? 'null');
  if (saved?.lang === 'en' || saved?.lang === 'zh') lang = saved.lang;
  if (typeof saved?.sound === 'boolean') soundEnabled = saved.sound;
  if (saved?.motion === 'always' || saved?.motion === 'never') motionMode = saved.motion;
  if (typeof saved?.leftShelf === 'boolean') leftShelfEnabled = saved.leftShelf;
  if (typeof saved?.rightShelf === 'boolean') rightShelfEnabled = saved.rightShelf;
} catch { /* Storage is optional. */ }
if (urlLang === 'en' || urlLang === 'zh') lang = urlLang;

function savePreferences(): void {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify({
      lang,
      sound: soundEnabled,
      motion: motionMode,
      leftShelf: leftShelfEnabled,
      rightShelf: rightShelfEnabled,
    }));
  } catch { /* Storage is optional. */ }
}

let primaryPet: PetController | null = null;
const extraCats: PetController[] = [];

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="pg-room">
    <header class="pg-hud" data-pet-ignore>
      <div class="pg-hud-left">
        <span class="pg-logo-wrap">
          <img class="pg-logo-icon" src="/favicon.svg" alt="" width="24" height="24" />
          <span class="pg-logo">PIXEL-PET</span>
        </span>
        <span class="pg-ver">v${pkg.version}</span>
        <div class="pg-live" aria-live="polite">
          <span class="pg-dot"></span>
          <span id="status-text"></span>
          <span class="pp-hearts pg-hearts" id="status-hearts"></span>
        </div>
      </div>

      <div class="pg-hud-right">
        <button type="button" class="pg-pill" id="copy-install">
          <code>npm i pixel-pet</code>
          <span id="copy-install-label"></span>
        </button>
        <button type="button" class="pg-pill" id="toggle-code"></button>
        <button type="button" class="pg-pill" id="toggle-lang"></button>
        <a class="pg-pill pg-link" href="https://github.com/luantaoliu/pixel-pet" target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
    </header>

    <div class="pg-stage-platforms">
      <div class="pg-ledge pg-ledge-left" id="shelf-left">
        <span class="pg-ledge-title" id="left-shelf-title"></span>
        <button type="button" class="pg-ledge-btn" id="toggle-left-shelf">×</button>
      </div>
      <div class="pg-ledge pg-ledge-right" id="shelf-right">
        <span class="pg-ledge-title" id="right-shelf-title"></span>
        <button type="button" class="pg-ledge-btn" id="toggle-right-shelf">×</button>
      </div>
    </div>

    <main class="pg-deck" id="main-card">
      <div class="pg-row pg-row-top">
        <div class="pg-cat-controls">
          <button type="button" class="pg-slot" id="btn-add-cat">
            <span class="pg-ico">🐱</span>
            <span id="add-cat-label"></span>
            <span class="pg-slot-badge" id="cat-count-badge">1/${MAX_CATS}</span>
          </button>
          <button type="button" class="pg-slot pg-slot-muted" id="btn-clear-cats" hidden></button>
        </div>
        <div class="pg-switches">
          <button type="button" class="pg-switch is-on" id="toggle-motion" aria-pressed="true"></button>
          <button type="button" class="pg-switch is-on" id="toggle-sound" aria-pressed="true"></button>
        </div>
      </div>

      <div class="pg-notice" id="motion-notice" hidden></div>

      <div class="pg-actions">
        <button type="button" class="pg-slot pg-slot-accent" id="btn-random-prop">
          <span class="pg-ico">🎲</span>
          <span id="random-prop-label"></span>
        </button>
        <button type="button" class="pg-slot" id="btn-celebrate">
          <span class="pg-ico">🎉</span>
          <span id="celebrate-label"></span>
        </button>
      </div>

      <section class="pg-mind" id="mind-section">
        <div class="pg-mind-head">
          <span class="pg-behaviors-label" id="mind-label"></span>
          <div class="pg-mind-tags">
            <span class="pg-mind-tag pg-mind-tag-act" id="mind-act">…</span>
            <span class="pg-mind-tag pg-mind-tag-bond" id="mind-bond"></span>
          </div>
        </div>
        <div class="pg-meters" id="mind-meters"></div>
        <div class="pg-mind-why" id="mind-why"></div>
      </section>

      <div class="pg-foot">
        <div class="pg-smooth-input" id="smooth-input">
          <div class="pg-input-clip" id="smooth-clip">
            <input
              id="smooth-field"
              class="pg-input-field"
              type="text"
              autocomplete="off"
            />
            <span class="pg-input-mirror" id="smooth-mirror" aria-hidden="true"></span>
            <span class="pg-animated-caret" id="smooth-caret" aria-hidden="true"></span>
          </div>
          <button type="button" class="pg-clear-input is-empty" id="smooth-clear">×</button>
        </div>
      </div>
    </main>

    <section class="pg-drawer" id="code-drawer" data-pet-ignore hidden>
      <div class="pg-drawer-head">
        <span id="drawer-title"></span>
        <button type="button" class="pg-pill" id="copy-code"></button>
      </div>
      <pre><code id="live-code"></code></pre>
    </section>
  </div>
`;

const mainCardEl = document.getElementById('main-card')!;
const statusTextEl = document.getElementById('status-text')!;
const statusHeartsEl = document.getElementById('status-hearts')!;
const liveCodeEl = document.getElementById('live-code')!;
const leftShelfEl = document.getElementById('shelf-left')!;
const rightShelfEl = document.getElementById('shelf-right')!;
const leftShelfTitleEl = document.getElementById('left-shelf-title')!;
const rightShelfTitleEl = document.getElementById('right-shelf-title')!;
const toggleLeftShelfBtn = document.getElementById('toggle-left-shelf')!;
const toggleRightShelfBtn = document.getElementById('toggle-right-shelf')!;
const toggleSoundBtn = document.getElementById('toggle-sound')!;
const toggleMotionBtn = document.getElementById('toggle-motion')!;
const motionNoticeEl = document.getElementById('motion-notice')!;
const codeDrawerEl = document.getElementById('code-drawer')!;
const toggleCodeBtn = document.getElementById('toggle-code')!;
const toggleLangBtn = document.getElementById('toggle-lang')!;
const copyInstallLabelEl = document.getElementById('copy-install-label')!;
const drawerTitleEl = document.getElementById('drawer-title')!;
const copyCodeBtn = document.getElementById('copy-code')!;
const randomPropBtn = document.getElementById('btn-random-prop')!;
const randomPropLabelEl = document.getElementById('random-prop-label')!;
const addCatBtn = document.getElementById('btn-add-cat') as HTMLButtonElement;
const addCatLabelEl = document.getElementById('add-cat-label')!;
const catCountBadgeEl = document.getElementById('cat-count-badge')!;
const clearCatsBtn = document.getElementById('btn-clear-cats')!;
const celebrateLabelEl = document.getElementById('celebrate-label')!;
const mindLabelEl = document.getElementById('mind-label')!;
const mindActEl = document.getElementById('mind-act')!;
const mindBondEl = document.getElementById('mind-bond')!;
const mindWhyEl = document.getElementById('mind-why')!;
const mindMetersEl = document.getElementById('mind-meters')!;
const smoothFieldEl = document.getElementById('smooth-field') as HTMLInputElement;
const smoothClearBtn = document.getElementById('smooth-clear')!;

let lastRenderedHearts = -1;
let lastThoughtKey = '(unset)';

// Smooth animated caret input (100ms spring caret)
(() => {
  const root = document.getElementById('smooth-input')!;
  const clip = document.getElementById('smooth-clip')!;
  const field = smoothFieldEl;
  const mirror = document.getElementById('smooth-mirror')!;
  const caret = document.getElementById('smooth-caret')!;
  const clearBtn = smoothClearBtn;

  let composing = false;
  let blinkTimer: ReturnType<typeof setTimeout> | undefined;

  const syncEmpty = () => {
    clearBtn.classList.toggle('is-empty', !field.value);
  };

  const placeCaret = () => {
    const offset = field.selectionEnd;
    if (document.activeElement !== field || composing || offset === null || offset !== field.selectionStart) {
      root.classList.remove('is-active');
      return;
    }
    mirror.textContent = field.value.slice(0, offset);
    const position = mirror.offsetLeft + mirror.getBoundingClientRect().width - field.scrollLeft;
    const rightEdge = clip.clientWidth - caret.offsetWidth - 1;
    const dpr = window.devicePixelRatio || 1;
    const x = Math.max(1, Math.min(rightEdge, Math.round(position * dpr) / dpr));
    caret.style.transform = `translate3d(${x}px, 0px, 0px)`;
    root.classList.add('is-active');
  };

  const resetBlink = () => {
    root.classList.add('is-typing');
    if (blinkTimer) clearTimeout(blinkTimer);
    blinkTimer = setTimeout(() => root.classList.remove('is-typing'), 400);
  };

  const edited = () => {
    syncEmpty();
    resetBlink();
    placeCaret();
  };

  field.addEventListener('focus', edited);
  field.addEventListener('blur', () => root.classList.remove('is-active'));
  field.addEventListener('input', edited);
  field.addEventListener('click', edited);
  field.addEventListener('keyup', edited);
  field.addEventListener('select', placeCaret);
  field.addEventListener('scroll', placeCaret);
  document.addEventListener('selectionchange', () => {
    if (document.activeElement === field) placeCaret();
  });
  field.addEventListener('compositionstart', () => {
    composing = true;
    root.classList.remove('is-active');
  });
  field.addEventListener('compositionend', () => {
    composing = false;
    edited();
  });

  clearBtn.addEventListener('click', () => {
    field.value = '';
    field.focus();
    edited();
  });

  new ResizeObserver(placeCaret).observe(clip);
})();

function getSkinLabel(id: string): string {
  return SKIN_NAMES[lang][id] ?? catSkins[id as keyof typeof catSkins]?.name ?? id;
}

function buildSnippet(): string {
  const lines = [
    `import { createPet } from 'pixel-pet';`,
    '',
    `createPet({ species: 'cat', skin: '${DEFAULT_SKIN}'${soundEnabled ? ', sound: true' : ''} });`,
  ];
  if (extraCats.length > 0) {
    lines.push(
      ...extraCats.map(cat => {
        const skin = cat.getState().skinId ?? DEFAULT_SKIN;
        return `createPet({ species: 'cat', skin: '${skin}'${soundEnabled ? ', sound: true' : ''} });`;
      })
    );
  }
  return lines.join('\n');
}

function renderShelf(element: HTMLElement, button: HTMLElement, label: string, enabled: boolean): void {
  if (enabled) element.dataset.petPlatform = label;
  else element.removeAttribute('data-pet-platform');
  element.classList.toggle('is-off', !enabled);
  button.textContent = enabled ? '×' : '+';
}

function renderCatCounter(): void {
  const total = 1 + extraCats.length;
  catCountBadgeEl.textContent = `${total}/${MAX_CATS}`;
  addCatBtn.disabled = total >= MAX_CATS;
  clearCatsBtn.hidden = extraCats.length === 0;
  liveCodeEl.textContent = buildSnippet();
}

const meterFills = new Map<string, HTMLElement>();
function renderMeterRows(): void {
  mindMetersEl.innerHTML = '';
  meterFills.clear();
  for (const meter of METER_META[lang]) {
    const row = document.createElement('div');
    row.className = 'pg-meter';
    row.title = meter.hint;
    row.innerHTML = `<span class="pg-meter-label">${meter.label}</span><span class="pg-meter-track"><span class="pg-meter-fill" data-meter="${meter.key}"></span></span>`;
    mindMetersEl.appendChild(row);
    meterFills.set(meter.key, row.querySelector<HTMLElement>('.pg-meter-fill')!);
  }
}

function applyLocale(): void {
  const t = UI_TEXT[lang];
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = t.pageTitle;

  copyInstallLabelEl.textContent = t.copy;
  toggleCodeBtn.textContent = t.code;
  toggleLangBtn.textContent = t.langSwitch;

  leftShelfTitleEl.textContent = t.leftPlatform;
  rightShelfTitleEl.textContent = t.rightPlatform;
  toggleLeftShelfBtn.title = t.togglePlatform;
  toggleRightShelfBtn.title = t.togglePlatform;
  mainCardEl.dataset.petPlatform = t.consolePlatform;

  renderShelf(leftShelfEl, toggleLeftShelfBtn, t.leftPlatform, leftShelfEnabled);
  renderShelf(rightShelfEl, toggleRightShelfBtn, t.rightPlatform, rightShelfEnabled);

  toggleMotionBtn.textContent = t.motion;
  toggleSoundBtn.textContent = t.sound;
  motionNoticeEl.textContent = t.motionNotice;

  randomPropLabelEl.textContent = t.randomProp;
  addCatLabelEl.textContent = t.addCat;
  clearCatsBtn.textContent = t.catsLeave;
  celebrateLabelEl.textContent = t.celebrate;

  mindLabelEl.textContent = t.mindLabel;
  smoothFieldEl.placeholder = t.inputPlaceholder;
  smoothClearBtn.setAttribute('aria-label', t.clearInput);
  drawerTitleEl.textContent = t.quickStart;
  copyCodeBtn.textContent = t.copyCode;

  renderMeterRows();
  renderCatCounter();
  lastThoughtKey = '(unset)';
  syncMindPanel();
}

// Restore platforms before creating the pet so it can find saved perches
applyLocale();
toggleSoundBtn.classList.toggle('is-on', soundEnabled);
toggleSoundBtn.setAttribute('aria-pressed', String(soundEnabled));

primaryPet = createPet({
  petId: 'playground-cat',
  species: 'cat',
  skin: DEFAULT_SKIN,
  sound: soundEnabled,
  reducedMotion: motionMode,
  contextMenu: true,
  propDrop: { enabled: true, interval: [22000, 38000] },
});

function allPets(): PetController[] {
  return primaryPet ? [primaryPet, ...extraCats] : [...extraCats];
}

function renderMotionSwitch(): void {
  const still = !!primaryPet?.getState().reducedMotion;
  toggleMotionBtn.classList.toggle('is-on', !still);
  toggleMotionBtn.setAttribute('aria-pressed', String(!still));
  motionNoticeEl.hidden = !(still && motionMode === 'auto');
}
renderMotionSwitch();
window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', renderMotionSwitch);

toggleMotionBtn.addEventListener('click', () => {
  motionMode = primaryPet?.getState().reducedMotion ? 'never' : 'always';
  for (const pet of allPets()) pet.setReducedMotion(motionMode);
  savePreferences();
  renderMotionSwitch();
});

// Handy for poking at the pet from devtools: `pixelPet.triggerBehavior('groom')`
(window as unknown as { pixelPet?: PetController }).pixelPet = primaryPet;

randomPropBtn.addEventListener('click', () => {
  const pool = PROP_IDS.filter(id => id !== lastRandomProp);
  const picked = pool[Math.floor(Math.random() * pool.length)] ?? PROP_IDS[0];
  lastRandomProp = picked;
  primaryPet?.dropProp(picked);
});

addCatBtn.addEventListener('click', () => {
  if (1 + extraCats.length >= MAX_CATS) return;
  const activeSkins = new Set(allPets().map(p => p.getState().skinId ?? DEFAULT_SKIN));
  const candidates = SKIN_IDS.filter(id => !activeSkins.has(id));
  const pool = candidates.length > 0 ? candidates : SKIN_IDS;
  const skin = pool[Math.floor(Math.random() * pool.length)];
  const extra = createPet({
    species: 'cat',
    skin,
    sound: soundEnabled,
    reducedMotion: motionMode,
    contextMenu: true,
    propDrop: { enabled: false },
  });
  extraCats.push(extra);
  renderCatCounter();
});

clearCatsBtn.addEventListener('click', () => {
  while (extraCats.length > 0) {
    extraCats.pop()?.destroy();
  }
  renderCatCounter();
});

document.getElementById('btn-celebrate')!.addEventListener('click', () => {
  for (const pet of allPets()) pet.react('celebrate');
});

toggleSoundBtn.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  savePreferences();
  toggleSoundBtn.classList.toggle('is-on', soundEnabled);
  toggleSoundBtn.setAttribute('aria-pressed', String(soundEnabled));
  for (const pet of allPets()) pet.setSound(soundEnabled);
  liveCodeEl.textContent = buildSnippet();
});

toggleLeftShelfBtn.addEventListener('click', () => {
  leftShelfEnabled = !leftShelfEnabled;
  renderShelf(leftShelfEl, toggleLeftShelfBtn, UI_TEXT[lang].leftPlatform, leftShelfEnabled);
  savePreferences();
});

toggleRightShelfBtn.addEventListener('click', () => {
  rightShelfEnabled = !rightShelfEnabled;
  renderShelf(rightShelfEl, toggleRightShelfBtn, UI_TEXT[lang].rightPlatform, rightShelfEnabled);
  savePreferences();
});

toggleCodeBtn.addEventListener('click', () => {
  codeOpen = !codeOpen;
  codeDrawerEl.hidden = !codeOpen;
  toggleCodeBtn.classList.toggle('is-on', codeOpen);
});

toggleLangBtn.addEventListener('click', () => {
  lang = lang === 'en' ? 'zh' : 'en';
  savePreferences();
  applyLocale();
});

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Ignore clipboard restriction
  }
}

document.getElementById('copy-install')!.addEventListener('click', async () => {
  await copyText('npm i pixel-pet');
  copyInstallLabelEl.textContent = UI_TEXT[lang].copied;
  setTimeout(() => {
    copyInstallLabelEl.textContent = UI_TEXT[lang].copy;
  }, 1500);
});

copyCodeBtn.addEventListener('click', async () => {
  await copyText(buildSnippet());
  copyCodeBtn.textContent = UI_TEXT[lang].copiedCode;
  primaryPet?.react('celebrate');
  setTimeout(() => {
    copyCodeBtn.textContent = UI_TEXT[lang].copyCode;
  }, 1500);
});

function syncMindPanel(): void {
  const s = primaryPet?.getState();
  if (!s) return;
  const t = UI_TEXT[lang];
  for (const meter of METER_META[lang]) {
    const level = s.mood[meter.key];
    const fill = meterFills.get(meter.key);
    if (!fill) continue;
    fill.style.width = `${Math.round(level * 100)}%`;
    fill.classList.toggle('is-urgent', meter.key === 'energy' ? level < 0.42 : meter.key !== 'arousal' && level >= 0.6);
  }

  const stage = BOND_STAGES[lang].find(([min]) => s.mood.affection >= min)![1];
  mindActEl.textContent = ACTIVITY_LABELS[lang][s.activity] ?? s.activity;
  mindBondEl.innerHTML = `<em>${t.bondPrefix}</em>${stage}`;
  statusHeartsEl.title = t.bondTitle(Math.round(s.mood.affection * 100), stage);

  const thought = s.thought;
  const thoughtKey = thought ? `${lang}:${thought.chosenId}:${thought.candidates.map(c => c.id).join(',')}` : `${lang}:none`;
  if (thoughtKey !== lastThoughtKey) {
    lastThoughtKey = thoughtKey;
    if (!thought) {
      mindWhyEl.textContent = t.mindIdle;
    } else {
      const chosen = ACTIVITY_LABELS[lang][thought.chosenId] ?? thought.chosenLabel;
      const odds = thought.candidates
        .slice(0, 4)
        .map(c => `${ACTIVITY_LABELS[lang][c.id] ?? c.label} ${Math.round(c.score * 100)}%`)
        .join(' · ');
      const urge = thought.urge ? (URGE_LABELS[lang][thought.urge] ?? thought.urge) : '';
      mindWhyEl.textContent = t.mindDecision(chosen, odds, urge);
    }
  }
  if (s.propScores) {
    statusTextEl.title = t.statusTitle(
      Math.round(s.mood.energy * 100),
      s.propScores.play.toFixed(2),
      s.propScores.leave.toFixed(2)
    );
  }
  statusTextEl.textContent = getSkinLabel(s.skinId ?? DEFAULT_SKIN);
  const heartCount = getAffectionHearts(s.mood.affection);
  if (heartCount !== lastRenderedHearts) {
    lastRenderedHearts = heartCount;
    statusHeartsEl.innerHTML = renderPixelHeartsMarkup(s.mood.affection);
  }
}

setInterval(syncMindPanel, 240);
syncMindPanel();
