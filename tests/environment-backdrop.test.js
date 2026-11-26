import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { SeededRNG } from '../src/js/utils/SeededRNG.js';
import { makeFakeCtx } from './helpers/fake-ctx.js';

let lastCtx = null;
before(() => {
  globalThis.document = {
    createElement: () => {
      const ctx = makeFakeCtx();
      lastCtx = ctx;
      return { width: 0, height: 0, getContext: () => ctx, _ctx: ctx };
    },
  };
});

function fills(ctx) {
  // fill() の直前の set:fillStyle を色として拾う
  const out = [];
  let cur = null;
  for (const c of ctx.calls) {
    if (c.name === 'set:fillStyle') cur = c.args[0];
    if (c.name === 'fill' || c.name === 'fillRect') out.push(cur);
  }
  return out;
}

test('machine backdrop keeps the rock bands and adds machinery colours', async () => {
  const { CaveBackdrop, backdropColors } = await import('../src/js/world/CaveBackdrop.js');
  const fill = '#483D8B';
  const rock = backdropColors(fill, 'machine');
  new CaveBackdrop(2400, 1200, fill, new SeededRNG(7), 'machine');
  const used = new Set(fills(lastCtx));
  assert.ok(used.has(rock.rockDark), 'rock bands must remain (it was a cave)');
  // 機械の色（配管・ランプ）は岩の3階調のどれでもない
  const extra = [...used].filter((c) => c !== rock.voidColor && c !== rock.rockDark && c !== rock.rockLight);
  assert.ok(extra.length >= 2, `expected machinery colours, got ${[...used].join(',')}`);
});

test('cave backdrop includes all three rock tones plus 2026 HD-2D atmospheric layers', async () => {
  const { CaveBackdrop, backdropColors } = await import('../src/js/world/CaveBackdrop.js');
  const fill = '#8B4513';
  const rock = backdropColors(fill, 'cave');
  new CaveBackdrop(2400, 1200, fill, new SeededRNG(7), 'cave');
  const used = new Set(fills(lastCtx));
  assert.ok(used.has(rock.voidColor), 'voidColor が含まれていない');
  assert.ok(used.has(rock.rockDark), 'rockDark が含まれていない');
  assert.ok(used.has(rock.rockLight), 'rockLight が含まれていない');
  const hasGradient = [...used].some((c) => typeof c === 'object' && c !== null && c.type);
  assert.ok(hasGradient, '2026年版の大気グラデーションが含まれていない');
});

test('Map passes the stage backdrop to CaveBackdrop', async () => {
  const { Map } = await import('../src/js/world/Map.js');
  const map = new Map({ rng: new SeededRNG(3) }, 6); // 7面
  assert.equal(map.backdrop.backdrop, 'machine');
});

test('backdrop decoration colours never compete with their own stage foreground (≤ 0.45 × palette luminance)', async () => {
  const { CaveBackdrop } = await import('../src/js/world/CaveBackdrop.js');
  const { STAGE_PALETTES, STAGE_ENVIRONMENTS } = await import('../src/js/utils/Constants.js');
  const lum = (hex) => { const s = hex.replace('#', ''); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)).reduce((a, b, i) => a + b * [0.2126, 0.7152, 0.0722][i], 0); };
  // fix round 1: 当初は ENV_BACKDROPS × STAGE_PALETTES の総当たり(35通り)で縛っていたが、
  // backdrop はゲーム内では常に自分の面のパレットとしか組まない
  // （STAGE_ENVIRONMENTS[i].backdrop は STAGE_PALETTES[i]専用）。
  // 実際には起きない組み合わせ（例: 雪backdrop×Cafe Noirパレット）まで縛ると、
  // 遠景の装飾が実機で見えないほど暗くなってしまう（過剰制約）。
  // 面ごとの実際のペアリングだけを検証する。
  STAGE_ENVIRONMENTS.forEach((row, i) => {
    const palette = STAGE_PALETTES[i];
    new CaveBackdrop(2400, 1200, palette.fill, new SeededRNG(3), row.backdrop);
    const used = new Set(fills(lastCtx).filter((c) => typeof c === 'string' && c.startsWith('#')));
    for (const c of used) {
      assert.ok(lum(c) <= lum(palette.fill) * 0.45, `stage${i + 1}(${row.backdrop}/${palette.fill}): ${c} (${lum(c).toFixed(1)}) too bright`);
    }
  });
});
