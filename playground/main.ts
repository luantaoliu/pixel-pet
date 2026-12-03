import './style.css';
import { catSkins, createPet, type PetController } from '../src/index';
import { getAffectionHearts, renderPixelHeartsMarkup } from '../src/render/pixel-hearts';
// 暂先优先打磨小猫，小狗保留在源码中待后续开放
// import { dog, dogSkins } from '../src/species/dog';

let selectedSkin = 'tuxedo';
let soundEnabled = true;
let leftShelfEnabled = true;
let rightShelfEnabled = true;
let codeOpen = false;

const preferencesKey = 'pixel-pet:playground:preferences';
try {
  const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? 'null');
  if (saved && Object.values(catSkins).some(skin => skin.id === saved.skin)) selectedSkin = saved.skin;
  if (typeof saved?.sound === 'boolean') soundEnabled = saved.sound;
  if (typeof saved?.leftShelf === 'boolean') leftShelfEnabled = saved.leftShelf;
  if (typeof saved?.rightShelf === 'boolean') rightShelfEnabled = saved.rightShelf;
} catch { /* The playground also runs without local storage. */ }

function savePreferences(): void {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify({
      skin: selectedSkin,
      sound: soundEnabled,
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
          <button type="button" class="pg-switch is-on" id="toggle-sound" aria-pressed="true">音效</button>
        </div>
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
  contextMenu: true,
  propDrop: { enabled: true, interval: [22000, 38000] },
});

renderSpeciesAndSkins();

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

setInterval(() => {
  const s = primaryPet?.getState();
  if (!s) return;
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
