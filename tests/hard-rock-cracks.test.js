// 硬い岩（BLOCK_HARD）の被弾クラックが、発光シアン／白などの明色ではなく
// 暗い亀裂色（低輝度）で描かれ、被弾数に応じて増えることを検証するテスト。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MapRender, HARD_ROCK_CRACK_STYLES } from '../src/js/world/mapRender.js';
import { BLOCK_HARD, HARD_BLOCK_HP } from '../src/js/utils/Constants.js';
import { makeFakeCtx } from './helpers/fake-ctx.js';

function makeRockyHost(hp) {
  return {
    rows: 3,
    cols: 3,
    grid: Array.from({ length: 3 }, () => [BLOCK_HARD, BLOCK_HARD, BLOCK_HARD]),
    blockHP: Array.from({ length: 3 }, () => [hp, hp, hp]),
    blockStyles: { [BLOCK_HARD]: { fill: '#555555', border: '#3a3a3a' } },
    envKind: 'none',
    tileShapeRule: 'square',
    ...MapRender,
  };
}

function strokesWithColor(calls) {
  const out = [];
  let color = '';
  for (const c of calls) {
    if (c.name === 'set:strokeStyle') color = String(c.args[0]);
    else if (c.name === 'stroke') out.push(color);
  }
  return out;
}

function parseRgb(rgbaStr) {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(rgbaStr);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

test('硬い岩のダメージクラックは被弾数に応じて増え、すべて暗い色（RGB <= 32）で描かれる', () => {
  const ctx0 = makeFakeCtx();
  makeRockyHost(HARD_BLOCK_HP)._drawRockyBlock(ctx0, 1, 1, BLOCK_HARD);
  const s0 = strokesWithColor(ctx0.calls);

  const ctx1 = makeFakeCtx();
  makeRockyHost(HARD_BLOCK_HP - 1)._drawRockyBlock(ctx1, 1, 1, BLOCK_HARD);
  const s1 = strokesWithColor(ctx1.calls);

  const ctx2 = makeFakeCtx();
  makeRockyHost(HARD_BLOCK_HP - 2)._drawRockyBlock(ctx2, 1, 1, BLOCK_HARD);
  const s2 = strokesWithColor(ctx2.calls);

  // 1発被弾で2本（影+芯=4ストローク）、2発被弾で4本（8ストローク）増える
  assert.equal(s1.length - s0.length, 4, '1発被弾のクラック増分が4ストロークでない');
  assert.equal(s2.length - s0.length, 8, '2発被弾のクラック増分が8ストロークでない');

  // 追加されたクラック色はすべて暗い色（旧シアン/オレンジ/白のような明色でない）
  const added = s2.slice(s0.length);
  for (const color of added) {
    const rgb = parseRgb(color);
    assert.ok(rgb, `クラック色が rgba 形式でない: ${color}`);
    const maxCh = Math.max(...rgb);
    assert.ok(maxCh <= 32, `クラック色が明るすぎる: ${color}`);
  }

  // 定数側もすべて暗色であること
  for (const st of HARD_ROCK_CRACK_STYLES) {
    assert.ok(Math.max(...parseRgb(st.shadow)) <= 32);
    assert.ok(Math.max(...parseRgb(st.core)) <= 32);
  }
});
