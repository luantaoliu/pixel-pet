import './style.css';
import { catSkins, createPet, type PetController } from '../src/index';
import { getAffectionHearts, renderPixelHeartsMarkup } from '../src/render/pixel-hearts';
// 暂先优先打磨小猫，小狗保留在源码中待后续开放
// import { dog, dogSkins } from '../src/species/dog';

let selectedSkin = 'tuxedo';
let soundEnabled = true;
// 'auto' follows the OS "reduce motion" setting; the 动效 switch overrides it either way
let motionMode: 'auto' | 'always' | 'never' = 'auto';
let leftShelfEnabled = true;
let rightShelfEnabled = true;
let codeOpen = false;

const preferencesKey = 'pixel-pet:playground:preferences';
try {
  const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? 'null');
  if (saved && Object.values(catSkins).some(skin => skin.id === saved.skin)) selectedSkin = saved.skin;
  if (typeof saved?.sound === 'boolean') soundEnabled = saved.sound;
  if (saved?.motion === 'always' || saved?.motion === 'never') motionMode = saved.motion;
  if (typeof saved?.leftShelf === 'boolean') leftShelfEnabled = saved.leftShelf;
  if (typeof saved?.rightShelf === 'boolean') rightShelfEnabled = saved.rightShelf;
} catch { /* The playground also runs without local storage. */ }

function savePreferences(): void {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify({
      skin: selectedSkin,
      sound: soundEnabled,
      motion: motionMode,
      leftShelf: leftShelfEnabled,
      rightShelf: rightShelfEnabled,
    }));
  } catch { /* Storage is optional. */ }
}

let primaryPet: PetController | null = null;

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="pg-room">
    <header class="pg-hud" data-pet-ignore>
      <div class="pg-hud-left">
        <span class="pg-logo">PIXEL-PET</span>
        <span class="pg-ver">v0.1.2</span>
        <div class="pg-live" aria-live="polite">
          <span class="pg-dot"></span>
          <span id="status-text">奶牛猫</span>
          <span class="pp-hearts pg-hearts" id="status-hearts"></span>
        </div>
      </div>

      <div class="pg-hud-right">
        <button type="button" class="pg-pill" id="copy-install">
          <code>npm i pixel-pet</code>
          <span id="copy-install-label">复制</span>
        </button>
        <button type="button" class="pg-pill" id="toggle-code">代码</button>
        <a class="pg-pill pg-link" href="https://github.com/luantaoliu/pixel-pet" target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
    </header>

    <div class="pg-stage-platforms">
      <div class="pg-ledge pg-ledge-left" id="shelf-left" data-pet-platform="左搁板">
        <span class="pg-ledge-title">左搁板</span>
        <button type="button" class="pg-ledge-btn" id="toggle-left-shelf" title="开关踏板">×</button>
      </div>
      <div class="pg-ledge pg-ledge-right" id="shelf-right" data-pet-platform="右搁板">
        <span class="pg-ledge-title">右搁板</span>
        <button type="button" class="pg-ledge-btn" id="toggle-right-shelf" title="开关踏板">×</button>
      </div>
    </div>

    <main class="pg-deck" id="main-card" data-pet-platform="控制台">
      <div class="pg-row pg-row-top">
        <div class="pg-segment" id="species-row"></div>
        <div class="pg-swatches" id="skin-pills"></div>
        <div class="pg-switches">
          <button type="button" class="pg-switch is-on" id="toggle-motion" aria-pressed="true">动效</button>
          <button type="button" class="pg-switch is-on" id="toggle-sound" aria-pressed="true">音效</button>
        </div>
      </div>

      <div class="pg-notice" id="motion-notice" hidden>
        系统开启了「减少动态效果」，小猫暂时保持静止。点右上角「动效」可以让它照常活动。
      </div>

      <div class="pg-hotbar">
        <button type="button" class="pg-slot pg-slot-accent" data-prop="wand"><span class="pg-ico">🪵</span><span>木棒</span></button>
        <button type="button" class="pg-slot" data-prop="yarn"><span class="pg-ico">🧶</span><span>毛线球</span></button>
        <button type="button" class="pg-slot" data-prop="paper"><span class="pg-ico">📄</span><span>纸团</span></button>
        <button type="button" class="pg-slot" data-prop="fish"><span class="pg-ico">🐟</span><span>小鱼干</span></button>
        <button type="button" class="pg-slot" data-prop="box"><span class="pg-ico">📦</span><span>纸箱</span></button>
        <button type="button" class="pg-slot" data-prop="cup"><span class="pg-ico">🥛</span><span>水杯</span></button>
        <button type="button" class="pg-slot" id="btn-celebrate"><span class="pg-ico">🎉</span><span>庆祝</span></button>
        <button type="button" class="pg-slot" id="btn-signature"><span class="pg-ico">⚡</span><span id="signature-label">跑酷</span></button>
      </div>

      <div class="pg-behaviors">
        <span class="pg-behaviors-label">动作</span>
        <button type="button" class="pg-act-btn" data-behavior="groom">舔毛</button>
        <button type="button" class="pg-act-btn" data-behavior="head-bunt">蹭蹭</button>
        <button type="button" class="pg-act-btn" data-behavior="hungry-meow">讨食</button>
        <button type="button" class="pg-act-btn" data-behavior="knead">踩奶</button>
        <button type="button" class="pg-act-btn" data-behavior="shake-off">甩毛</button>
        <button type="button" class="pg-act-btn" data-behavior="sneeze">打喷嚏</button>
        <button type="button" class="pg-act-btn" data-behavior="scratch-ear">挠耳</button>
        <button type="button" class="pg-act-btn" data-behavior="belly-trap">翻肚皮</button>
        <button type="button" class="pg-act-btn" data-behavior="stretch">伸懒腰</button>
        <button type="button" class="pg-act-btn" data-behavior="yawn">打哈欠</button>
        <button type="button" class="pg-act-btn" data-behavior="sunbathe">晒猫饼</button>
        <button type="button" class="pg-act-btn" data-behavior="curl-ball">蜷毛球</button>
        <button type="button" class="pg-act-btn" data-behavior="nod-off">打盹</button>
      </div>

      <section class="pg-mind" aria-label="猫的内心状态">
        <div class="pg-mind-head">
          <span class="pg-behaviors-label">内心</span>
          <span class="pg-mind-now" id="mind-now">…</span>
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
              placeholder="打字看宠物反应…"
            />
            <span class="pg-input-mirror" id="smooth-mirror" aria-hidden="true"></span>
            <span class="pg-animated-caret" id="smooth-caret" aria-hidden="true"></span>
          </div>
          <button type="button" class="pg-clear-input is-empty" id="smooth-clear" aria-label="清空输入">×</button>
        </div>
      </div>
    </main>

    <section class="pg-drawer" id="code-drawer" data-pet-ignore hidden>
      <div class="pg-drawer-head">
        <span>快速接入</span>
        <button type="button" class="pg-pill" id="copy-code">复制代码</button>
      </div>
      <pre><code id="live-code"></code></pre>
    </section>
  </div>
`;

const statusTextEl = document.getElementById('status-text')!;
const statusHeartsEl = document.getElementById('status-hearts')!;
let lastRenderedHearts = -1;
const speciesRowEl = document.getElementById('species-row')!;
const skinPillsEl = document.getElementById('skin-pills')!;
const liveCodeEl = document.getElementById('live-code')!;
const signatureLabelEl = document.getElementById('signature-label')!;
const btnSignatureEl = document.getElementById('btn-signature')!;
const leftShelfEl = document.getElementById('shelf-left')!;
const rightShelfEl = document.getElementById('shelf-right')!;
const toggleLeftShelfBtn = document.getElementById('toggle-left-shelf')!;
const toggleRightShelfBtn = document.getElementById('toggle-right-shelf')!;
const toggleSoundBtn = document.getElementById('toggle-sound')!;
const toggleMotionBtn = document.getElementById('toggle-motion')!;
const motionNoticeEl = document.getElementById('motion-notice')!;
const codeDrawerEl = document.getElementById('code-drawer')!;
const toggleCodeBtn = document.getElementById('toggle-code')!;

// Smooth animated caret input (ported from jiawei-admin smooth-input, 100ms spring caret)
(() => {
  const root = document.getElementById('smooth-input')!;
  const clip = document.getElementById('smooth-clip')!;
  const field = document.getElementById('smooth-field') as HTMLInputElement;
  const mirror = document.getElementById('smooth-mirror')!;
  const caret = document.getElementById('smooth-caret')!;
  const clearBtn = document.getElementById('smooth-clear')!;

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

function buildSnippet(): string {
  return `import { createPet } from 'pixel-pet';

createPet({ species: 'cat', skin: '${selectedSkin}'${soundEnabled ? ', sound: true' : ''} });`;
}

function renderSpeciesAndSkins(): void {
  speciesRowEl.innerHTML = '';
  const btnCat = document.createElement('button');
  btnCat.type = 'button';
  btnCat.className = 'pg-seg-btn is-active';
  btnCat.textContent = '🐱 小猫';
  speciesRowEl.appendChild(btnCat);

  skinPillsEl.innerHTML = '';
  for (const sk of Object.values(catSkins)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pg-swatch-btn${selectedSkin === sk.id ? ' is-active' : ''}`;
    btn.title = sk.name;
    const accent = sk.palette.m ?? sk.palette.c;
    btn.innerHTML = `<span class="pg-swatch-dot" style="background:${sk.palette.l};border-color:${accent}"></span><span>${sk.name}</span>`;
    btn.addEventListener('click', () => {
      selectedSkin = sk.id;
      primaryPet?.setSkin(sk.id);
      savePreferences();
      renderSpeciesAndSkins();
    });
    skinPillsEl.appendChild(btn);
  }

  signatureLabelEl.textContent = '跑酷';
  liveCodeEl.textContent = buildSnippet();
}

function renderShelf(element: HTMLElement, button: HTMLElement, label: string, enabled: boolean): void {
  if (enabled) element.dataset.petPlatform = label;
  else element.removeAttribute('data-pet-platform');
  element.classList.toggle('is-off', !enabled);
  button.textContent = enabled ? '×' : '+';
}

// Restore the room before the pet looks up its saved perch.
renderShelf(leftShelfEl, toggleLeftShelfBtn, '左搁板', leftShelfEnabled);
renderShelf(rightShelfEl, toggleRightShelfBtn, '右搁板', rightShelfEnabled);
toggleSoundBtn.classList.toggle('is-on', soundEnabled);
toggleSoundBtn.setAttribute('aria-pressed', String(soundEnabled));

primaryPet = createPet({
  petId: 'playground-cat',
  species: 'cat',
  skin: selectedSkin,
  sound: soundEnabled,
  reducedMotion: motionMode,
  contextMenu: true,
  propDrop: { enabled: true, interval: [22000, 38000] },
});

function renderMotionSwitch(): void {
  const still = !!primaryPet?.getState().reducedMotion;
  toggleMotionBtn.classList.toggle('is-on', !still);
  toggleMotionBtn.setAttribute('aria-pressed', String(!still));
  // Only explain when the stillness comes from the OS setting, not from the user's own click
  motionNoticeEl.hidden = !(still && motionMode === 'auto');
}
renderMotionSwitch();
window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', renderMotionSwitch);

toggleMotionBtn.addEventListener('click', () => {
  motionMode = primaryPet?.getState().reducedMotion ? 'never' : 'always';
  primaryPet?.setReducedMotion(motionMode);
  savePreferences();
  renderMotionSwitch();
});

renderSpeciesAndSkins();

// Handy for poking at the pet from the devtools console: `pixelPet.triggerBehavior('groom')`
(window as unknown as { pixelPet?: PetController }).pixelPet = primaryPet;

document.querySelectorAll<HTMLButtonElement>('[data-prop]').forEach(btn => {
  btn.addEventListener('click', () => primaryPet?.dropProp(btn.dataset.prop));
});

document.querySelectorAll<HTMLButtonElement>('[data-behavior]').forEach(btn => {
  btn.addEventListener('click', () => {
    const id = btn.dataset.behavior;
    if (id) primaryPet?.triggerBehavior(id);
  });
});

document.getElementById('btn-celebrate')!.addEventListener('click', () => {
  primaryPet?.react('celebrate');
});

btnSignatureEl.addEventListener('click', () => {
  primaryPet?.triggerBehavior('zoomies');
});

toggleSoundBtn.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  savePreferences();
  toggleSoundBtn.classList.toggle('is-on', soundEnabled);
  toggleSoundBtn.setAttribute('aria-pressed', String(soundEnabled));
  primaryPet?.setSound(soundEnabled);
  liveCodeEl.textContent = buildSnippet();
});

toggleLeftShelfBtn.addEventListener('click', () => {
  leftShelfEnabled = !leftShelfEnabled;
  renderShelf(leftShelfEl, toggleLeftShelfBtn, '左搁板', leftShelfEnabled);
  savePreferences();
});

toggleRightShelfBtn.addEventListener('click', () => {
  rightShelfEnabled = !rightShelfEnabled;
  renderShelf(rightShelfEl, toggleRightShelfBtn, '右搁板', rightShelfEnabled);
  savePreferences();
});

toggleCodeBtn.addEventListener('click', () => {
  codeOpen = !codeOpen;
  codeDrawerEl.hidden = !codeOpen;
  toggleCodeBtn.classList.toggle('is-on', codeOpen);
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
  const label = document.getElementById('copy-install-label')!;
  label.textContent = '已复制';
  setTimeout(() => (label.textContent = '复制'), 1500);
});

document.getElementById('copy-code')!.addEventListener('click', async () => {
  await copyText(buildSnippet());
  const btn = document.getElementById('copy-code')!;
  btn.textContent = '已复制!';
  primaryPet?.react('celebrate');
  setTimeout(() => (btn.textContent = '复制代码'), 1500);
});

// "Inner state" panel: live needs, what holds its attention, and why it picked its last behavior
const METERS: ReadonlyArray<{ key: 'energy' | 'hunger' | 'boredom' | 'grooming' | 'social' | 'arousal'; label: string; hint: string }> = [
  { key: 'energy', label: '精力', hint: '清醒时慢慢消耗，睡觉恢复；太低会打瞌睡' },
  { key: 'hunger', label: '饥饿', hint: '随时间上涨，只有小鱼干能降下来；饿了会喵喵讨食' },
  { key: 'boredom', label: '无聊', hint: '没得玩就上涨；跑酷、抓虫、玩道具会降下来' },
  { key: 'grooming', label: '想理毛', hint: '吃完、摔跤、被拎起后上涨；舔毛洗脸后清零' },
  { key: 'social', label: '想陪伴', hint: '没人理就上涨；撸毛、蹭蹭后降下来' },
  { key: 'arousal', label: '兴奋', hint: '被光标/道具吸引时飙升，几秒内回落（瞳孔会放大）' },
];
const ACTIVITY_LABELS: Record<string, string> = {
  rest: '揣手趴着', 'idle-stand': '站着发呆', sit: '端坐', 'nod-off': '打瞌睡', sleep: '睡觉', wander: '闲逛',
  jump: '跳跃', fall: '下落', held: '被拎起', boing: '被戳弹起', celebrate: '庆祝', purr: '呼噜', 'belly-trap': '翻肚皮',
  angry: '炸毛', sulk: '冷战', startle: '受惊', dizzy: '眩晕', bonk: '被砸头', groom: '舔毛洗脸', stretch: '伸懒腰',
  knead: '踩奶', 'shake-off': '甩毛', 'scratch-ear': '挠耳朵', yawn: '打哈欠', sunbathe: '晒猫饼', sneeze: '打喷嚏',
  'curl-ball': '蜷成毛球', 'box-hide': '钻纸箱', 'push-prop': '推杯子', zoomies: '跑酷', 'phantom-hunt': '抓隐形虫',
  'ledge-peek': '边缘探头', 'poke-cursor': '试探光标', 'head-bunt': '蹭蹭', 'hungry-meow': '喵喵讨食', chatter: '对空咔咔',
  'peer-greet': '打招呼', 'seek-attention': '求关注', 'chase-prop': '追道具', 'pounce-prop': '飞扑', 'crouch-prop': '蓄力',
  'bat-prop': '拍道具', 'swat-prop': '拍飞', 'eat-prop': '吃小鱼干',
};
const ATTENTION_LABELS: Record<string, string> = { cursor: '盯着光标', prop: '盯着道具', peer: '看同伴', typing: '看你打字', point: '凝视' };
const URGE_LABELS: Record<string, string> = { hunger: '饿了', boredom: '无聊', grooming: '想理毛', social: '想要陪伴', sleep: '困了' };
// Relationship stage behind the hearts: earned slowly, by meeting needs at the right moment
const BOND_STAGES: ReadonlyArray<readonly [number, string]> = [
  [0.9, '家人'],
  [0.7, '亲近'],
  [0.5, '熟悉'],
  [0.3, '认识'],
  [0, '生疏'],
];

const mindNowEl = document.getElementById('mind-now')!;
const mindWhyEl = document.getElementById('mind-why')!;
const mindMetersEl = document.getElementById('mind-meters')!;
const meterFills = new Map<string, HTMLElement>();
for (const meter of METERS) {
  const row = document.createElement('div');
  row.className = 'pg-meter';
  row.title = meter.hint;
  row.innerHTML = `<span class="pg-meter-label">${meter.label}</span><span class="pg-meter-track"><span class="pg-meter-fill" data-meter="${meter.key}"></span></span>`;
  mindMetersEl.appendChild(row);
  meterFills.set(meter.key, row.querySelector<HTMLElement>('.pg-meter-fill')!);
}
let lastThoughtKey = '(unset)';

setInterval(() => {
  const s = primaryPet?.getState();
  if (!s) return;
  for (const meter of METERS) {
    const level = s.mood[meter.key];
    const fill = meterFills.get(meter.key)!;
    fill.style.width = `${Math.round(level * 100)}%`;
    // Energy is good when full; every other meter is a need that gets urgent as it fills
    fill.classList.toggle('is-urgent', meter.key === 'energy' ? level < 0.42 : meter.key !== 'arousal' && level >= 0.6);
  }
  const attention = s.attention && s.attention !== 'none' ? ` · ${ATTENTION_LABELS[s.attention] ?? ''}` : '';
  const stage = BOND_STAGES.find(([min]) => s.mood.affection >= min)![1];
  mindNowEl.textContent = `${ACTIVITY_LABELS[s.activity] ?? s.activity}${attention} · 关系：${stage}`;
  statusHeartsEl.title = `好感 ${Math.round(s.mood.affection * 100)}%（${stage}）：在它饿的时候喂、无聊的时候陪玩、想被摸的时候摸，才涨得快；反复刷同一种互动收益递减，撸过头还会被嫌弃`;
  const thought = s.thought;
  const thoughtKey = thought ? `${thought.chosenId}:${thought.candidates.map(c => c.id).join(',')}` : '';
  if (thoughtKey !== lastThoughtKey) {
    lastThoughtKey = thoughtKey;
    if (!thought) {
      mindWhyEl.textContent = '还没自己拿过主意…';
    } else {
      const odds = thought.candidates
        .slice(0, 4)
        .map(c => `${c.label} ${Math.round(c.score * 100)}%`)
        .join(' · ');
      const urge = thought.urge ? ` ｜ 当时最惦记：${URGE_LABELS[thought.urge]}` : '';
      mindWhyEl.textContent = `上次决定：${thought.chosenLabel}${odds ? ` ← 候选 ${odds}` : ''}${urge}`;
    }
  }
  if (s.propScores) {
    statusTextEl.title = `精力 ${Math.round(s.mood.energy * 100)}% · 玩道具 ${s.propScores.play.toFixed(2)} / 自由活动 ${s.propScores.leave.toFixed(2)}`;
  }
  statusTextEl.textContent = s.skinName;
  const heartCount = getAffectionHearts(s.mood.affection);
  if (heartCount !== lastRenderedHearts) {
    lastRenderedHearts = heartCount;
    statusHeartsEl.innerHTML = renderPixelHeartsMarkup(s.mood.affection);
  }
}, 240);
