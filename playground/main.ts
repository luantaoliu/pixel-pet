import '../src/style.css';
import './style.css';
import { catSkins, createPet, type PetController } from '../src/index';
import { dog, dogSkins } from '../src/species/dog';

type SpeciesKey = 'cat' | 'dog';

const activityLabels: Record<string, string> = {
  rest: '趴着',
  'idle-stand': '张望',
  sit: '发呆',
  'nod-off': '打盹',
  sleep: '呼呼睡',
  wander: '散步',
  jump: '跳跃',
  fall: '下落',
  held: '悬空蹬腿',
  boing: '打招呼',
  celebrate: '庆祝',
  'happy-spin': '转圈',
  purr: '呼噜',
  'belly-trap': '翻肚皮',
  angry: '炸毛',
  sulk: '生闷气',
  startle: '吓一跳',
  dizzy: '摔懵',
  bonk: '被砸头',
  groom: '舔爪',
  stretch: '伸懒腰',
  zoomies: '跑酷',
  'phantom-hunt': '抓虫',
  'ledge-peek': '探头',
  'poke-cursor': '戳光标',
  'tail-chase': '追尾巴',
  'peer-greet': '双宠互动',
  'seek-attention': '求关注',
  'chase-prop': '追道具',
  'pounce-prop': '飞扑',
  'crouch-prop': '蓄力',
  'bat-prop': '轻拨',
  'swat-prop': '拍飞',
  'fetch-prop': '叼球',
  'eat-prop': '啃鱼干',
};

let selectedSpecies: SpeciesKey = 'cat';
let selectedSkin = 'tuxedo';
let soundEnabled = true;
let multiPet = false;
let leftShelfEnabled = true;
let rightShelfEnabled = true;
let codeOpen = false;

let primaryPet: PetController | null = null;
let companionPet: PetController | null = null;

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="pg-room">
    <header class="pg-hud" data-pet-ignore>
      <div class="pg-hud-left">
        <span class="pg-logo">PIXEL-PET</span>
        <span class="pg-ver">v0.1.2</span>
        <div class="pg-live" aria-live="polite">
          <span class="pg-dot"></span>
          <span id="status-text">奶牛猫 · 就绪</span>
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
          <button type="button" class="pg-switch" id="toggle-multi" aria-pressed="false">双宠</button>
          <button type="button" class="pg-switch is-on" id="toggle-sound" aria-pressed="true">音效</button>
        </div>
      </div>

      <div class="pg-hotbar">
        <button type="button" class="pg-slot pg-slot-accent" data-prop="wand"><span class="pg-ico">🪵</span><span>木棒</span></button>
        <button type="button" class="pg-slot" data-prop="yarn"><span class="pg-ico">🧶</span><span>毛线球</span></button>
        <button type="button" class="pg-slot" data-prop="paper"><span class="pg-ico">📄</span><span>纸团</span></button>
        <button type="button" class="pg-slot" data-prop="fish"><span class="pg-ico">🐟</span><span>小鱼干</span></button>
        <button type="button" class="pg-slot" id="btn-celebrate"><span class="pg-ico">🎉</span><span>庆祝</span></button>
        <button type="button" class="pg-slot" id="btn-signature"><span class="pg-ico">⚡</span><span id="signature-label">跑酷</span></button>
      </div>

      <div class="pg-foot">
        <input class="pg-input" type="text" placeholder="打字看宠物反应…" />
        <span class="pg-hint">撸背 · 拎起甩 · 狂戳 · 右键菜单</span>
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
const speciesRowEl = document.getElementById('species-row')!;
const skinPillsEl = document.getElementById('skin-pills')!;
const liveCodeEl = document.getElementById('live-code')!;
const signatureLabelEl = document.getElementById('signature-label')!;
const btnSignatureEl = document.getElementById('btn-signature')!;
const leftShelfEl = document.getElementById('shelf-left')!;
const rightShelfEl = document.getElementById('shelf-right')!;
const toggleLeftShelfBtn = document.getElementById('toggle-left-shelf')!;
const toggleRightShelfBtn = document.getElementById('toggle-right-shelf')!;
const toggleMultiBtn = document.getElementById('toggle-multi')!;
const toggleSoundBtn = document.getElementById('toggle-sound')!;
const codeDrawerEl = document.getElementById('code-drawer')!;
const toggleCodeBtn = document.getElementById('toggle-code')!;

function buildSnippet(): string {
  const isDog = selectedSpecies === 'dog';
  if (multiPet) {
    return `import { createPet } from 'pixel-pet';
import { dog } from 'pixel-pet/species/dog';
import 'pixel-pet/style.css';

createPet({ species: 'cat', skin: '${isDog ? 'tuxedo' : selectedSkin}', sound: ${soundEnabled} });
createPet({ species: dog, skin: '${isDog ? selectedSkin : 'golden'}', sound: ${soundEnabled} });`;
  }

  if (isDog) {
    return `import { createPet } from 'pixel-pet';
import { dog } from 'pixel-pet/species/dog';
import 'pixel-pet/style.css';

createPet({ species: dog, skin: '${selectedSkin}'${soundEnabled ? ', sound: true' : ''} });`;
  }

  return `import { createPet } from 'pixel-pet';
import 'pixel-pet/style.css';

createPet({ species: 'cat', skin: '${selectedSkin}'${soundEnabled ? ', sound: true' : ''} });`;
}

function renderSpeciesAndSkins(): void {
  speciesRowEl.innerHTML = '';
  const options: Array<{ id: SpeciesKey; label: string }> = [
    { id: 'cat', label: '🐱 小猫' },
    { id: 'dog', label: '🐶 小狗' },
  ];
  for (const sp of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pg-seg-btn${selectedSpecies === sp.id ? ' is-active' : ''}`;
    btn.textContent = sp.label;
    btn.addEventListener('click', () => {
      if (selectedSpecies === sp.id) return;
      selectedSpecies = sp.id;
      selectedSkin = sp.id === 'dog' ? 'golden' : 'tuxedo';
      primaryPet?.setSpecies(sp.id === 'dog' ? dog : 'cat', selectedSkin);
      syncCompanion();
      renderSpeciesAndSkins();
    });
    speciesRowEl.appendChild(btn);
  }

  skinPillsEl.innerHTML = '';
  const skins = selectedSpecies === 'dog' ? dogSkins : catSkins;
  for (const sk of Object.values(skins)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pg-swatch-btn${selectedSkin === sk.id ? ' is-active' : ''}`;
    btn.title = sk.name;
    const accent = sk.palette.m ?? sk.palette.c;
    btn.innerHTML = `<span class="pg-swatch-dot" style="background:${sk.palette.l};border-color:${accent}"></span><span>${sk.name}</span>`;
    btn.addEventListener('click', () => {
      selectedSkin = sk.id;
      primaryPet?.setSkin(sk.id);
      renderSpeciesAndSkins();
    });
    skinPillsEl.appendChild(btn);
  }

  signatureLabelEl.textContent = selectedSpecies === 'dog' ? '追尾巴' : '跑酷';
  liveCodeEl.textContent = buildSnippet();
}

function syncCompanion(): void {
  if (!multiPet) {
    companionPet?.destroy();
    companionPet = null;
    return;
  }
  const companionSpecies = selectedSpecies === 'dog' ? 'cat' : dog;
  const companionSkin = selectedSpecies === 'dog' ? 'tuxedo' : 'golden';
  if (!companionPet) {
    companionPet = createPet({
      species: companionSpecies,
      skin: companionSkin,
      sound: soundEnabled,
      propDrop: { enabled: false },
    });
  } else {
    companionPet.setSpecies(companionSpecies, companionSkin);
    companionPet.setSound(soundEnabled);
  }
}

primaryPet = createPet({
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

document.getElementById('btn-celebrate')!.addEventListener('click', () => {
  primaryPet?.react('celebrate');
  companionPet?.react('celebrate');
});

btnSignatureEl.addEventListener('click', () => {
  primaryPet?.triggerBehavior(selectedSpecies === 'dog' ? 'tail-chase' : 'zoomies');
});

toggleSoundBtn.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  toggleSoundBtn.classList.toggle('is-on', soundEnabled);
  toggleSoundBtn.setAttribute('aria-pressed', String(soundEnabled));
  primaryPet?.setSound(soundEnabled);
  companionPet?.setSound(soundEnabled);
  liveCodeEl.textContent = buildSnippet();
});

toggleMultiBtn.addEventListener('click', () => {
  multiPet = !multiPet;
  toggleMultiBtn.classList.toggle('is-on', multiPet);
  toggleMultiBtn.setAttribute('aria-pressed', String(multiPet));
  syncCompanion();
  liveCodeEl.textContent = buildSnippet();
});

toggleLeftShelfBtn.addEventListener('click', () => {
  leftShelfEnabled = !leftShelfEnabled;
  if (leftShelfEnabled) {
    leftShelfEl.setAttribute('data-pet-platform', '左搁板');
  } else {
    leftShelfEl.removeAttribute('data-pet-platform');
  }
  leftShelfEl.classList.toggle('is-off', !leftShelfEnabled);
  toggleLeftShelfBtn.textContent = leftShelfEnabled ? '×' : '+';
});

toggleRightShelfBtn.addEventListener('click', () => {
  rightShelfEnabled = !rightShelfEnabled;
  if (rightShelfEnabled) {
    rightShelfEl.setAttribute('data-pet-platform', '右搁板');
  } else {
    rightShelfEl.removeAttribute('data-pet-platform');
  }
  rightShelfEl.classList.toggle('is-off', !rightShelfEnabled);
  toggleRightShelfBtn.textContent = rightShelfEnabled ? '×' : '+';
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
  const act = activityLabels[s.activity] ?? s.activity;
  statusTextEl.textContent = `${s.skinName} · ${act}`;
}, 240);
