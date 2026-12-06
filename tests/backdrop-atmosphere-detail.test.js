// 全7ステージの「自然岩窟（1〜2面）→ 拡大しながらギーガー調生体機械回廊（3〜7面）」
// 遠景（CaveBackdrop: 0.25x）と中景（LightingPass: 0.50x 縦横等速）を検証するテスト。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CaveBackdrop, resolveStageTheme } from '../src/js/world/CaveBackdrop.js';
import { STAGE_VAULT_SPECS } from '../src/js/world/backdrop/stageThemes.js';
import { LightingPass, MIDGROUND_PARALLAX, ATMOSPHERE_PRESETS } from '../src/js/world/LightingPass.js';
import { SeededRNG } from '../src/js/utils/SeededRNG.js';
import { STAGE_PALETTES, STAGE_ENVIRONMENTS } from '../src/js/utils/Constants.js';
import { makeFakeCtx } from './helpers/fake-ctx.js';

function withFakeCanvas(fn) {
  const saved = globalThis.document;
  let lastCtx = null;
  globalThis.document = {
    createElement: () => {
      const ctx = makeFakeCtx();
      lastCtx = ctx;
      return { width: 0, height: 0, getContext: () => ctx, _ctx: ctx };
    },
  };
  try {
    return fn(() => lastCtx);
  } finally {
    globalThis.document = saved;
  }
}

function extractFilledPolygons(calls) {
  const out = [];
  let cur = null;
  for (const c of calls) {
    if (c.name === 'beginPath') cur = [];
    else if (cur && (c.name === 'moveTo' || c.name === 'lineTo')) {
      cur.push({ x: c.args[0], y: c.args[1] });
    } else if (c.name === 'fill' && cur) {
      out.push(cur);
      cur = null;
    }
  }
  return out;
}

/** 描画された代表点群（moveTo / ellipse のスクリーン座標）を取り出す */
function extractScreenAnchorPoints(calls, camX, camY) {
  const pts = [];
  for (const c of calls) {
    if (c.name === 'ellipse') {
      pts.push({ sx: c.args[0] - camX, sy: c.args[1] - camY });
    } else if (c.name === 'moveTo') {
      pts.push({ sx: c.args[0] - camX, sy: c.args[1] - camY });
    }
  }
  return pts;
}

test('全7ステージの遠景（CaveBackdrop 0.25x）が上・中・下の全面を覆い、1〜2面は自然岩窟・3〜7面はギーガー調円形回廊になる', () => {
  withFakeCanvas((getCtx) => {
    const fingerprints = new Set();

    STAGE_ENVIRONMENTS.forEach((env, idx) => {
      const palette = STAGE_PALETTES[idx];
      const bd = new CaveBackdrop(2400, 1200, palette.fill, new SeededRNG(31), env.backdrop);
      const calls = getCtx().calls;
      const spec = STAGE_VAULT_SPECS[bd.theme];

      assert.equal(calls.filter((c) => c.name === 'set:globalAlpha').length, 0,
        `stage ${idx + 1}: globalAlpha が使われている`);
      const saves = calls.filter((c) => c.name === 'save').length;
      const restores = calls.filter((c) => c.name === 'restore').length;
      assert.equal(saves, restores, `stage ${idx + 1}: save(${saves}) !== restore(${restores})`);

      const polys = extractFilledPolygons(calls);
      // 洞窟中盤（高さ 30%〜70%）に立体造形（岩穴／空洞／リブ）がしっかり存在すること
      const midBandPolys = polys.filter((poly) => {
        if (poly.length < 4) return false;
        const avgY = poly.reduce((s, p) => s + p.y, 0) / poly.length;
        return avgY >= bd.height * 0.30 && avgY <= bd.height * 0.70;
      });
      const ovals = calls.filter((c) => c.name === 'ellipse');
      const midOvals = ovals.filter((c) => c.args[1] >= bd.height * 0.30 && c.args[1] <= bd.height * 0.70);

      if (spec.bioMorph < 0.25) {
        // 1〜2面: 自然岩窟（不規則な自然岩穴＆まばらな非対称岩柱で構成され、機械的な円形リングはまだ出ない）
        assert.equal(ovals.length, 0, `stage ${idx + 1}: 自然岩窟フェーズに機械的な円形楕円が混入している`);
        assert.ok(midBandPolys.length >= 10, `stage ${idx + 1}: 洞窟中盤の自然岩窟造形が不足 (${midBandPolys.length})`);
      } else {
        // 3〜7面: 石造アーチ→ギーガー調湾曲リブ＋円形空洞（洞窟中盤にもしっかり存在）
        const curves = calls.filter((c) => c.name === 'quadraticCurveTo');
        assert.ok(curves.length >= 15, `stage ${idx + 1}: 湾曲リブ曲線が少なすぎる (${curves.length})`);
        assert.ok(midOvals.length >= 4, `stage ${idx + 1}: 洞窟中盤の円形空洞が不足 (${midOvals.length})`);
      }

      // 全幅ポリゴン（岩盤棚／骨格リブ帯）が 4 本以上あり、直線の全高縦柱が無いこと
      const widePolys = polys.filter((poly) => {
        if (poly.length < 4) return false;
        const xs = poly.map((p) => p.x);
        return (Math.max(...xs) - Math.min(...xs)) >= bd.width;
      });
      assert.ok(widePolys.length >= 4, `stage ${idx + 1}: 全幅リブ帯が4本未満 (${widePolys.length})`);

      const tallVerticalBars = polys.filter((poly) => {
        if (poly.length < 3) return false;
        const xs = poly.map((p) => p.x);
        const ys = poly.map((p) => p.y);
        return (Math.max(...ys) - Math.min(...ys)) >= bd.height * 0.85 && (Math.max(...xs) - Math.min(...xs)) < 160;
      });
      assert.equal(tallVerticalBars.length, 0, `stage ${idx + 1}: 全高縦柱が残っている`);

      fingerprints.add(`${bd.theme}:${polys.length}:${ovals.length}`);
    });

    assert.equal(fingerprints.size, STAGE_ENVIRONMENTS.length, 'いずれかのステージ遠景が他と重複している');
  });
});

test('LightingPass の中景（0.50x）は全7面で洞窟中盤でも縦横とも正確に 0.50x 等方スクロールする', () => {
  assert.equal(MIDGROUND_PARALLAX, 0.50);
  const lp = new LightingPass();

  STAGE_ENVIRONMENTS.forEach((env, idx) => {
    const theme = resolveStageTheme(STAGE_PALETTES[idx].fill, env.backdrop);
    const preset = ATMOSPHERE_PRESETS[theme];

    const ctxBase = makeFakeCtx();
    lp.drawAtmosphere(ctxBase, 200, 400, 1366, 768, theme, 2500);

    const ctxShiftY = makeFakeCtx();
    lp.drawAtmosphere(ctxShiftY, 200, 600, 1366, 768, theme, 2500);

    const ctxShiftX = makeFakeCtx();
    lp.drawAtmosphere(ctxShiftX, 400, 400, 1366, 768, theme, 2500);

    for (const ctx of [ctxBase, ctxShiftY, ctxShiftX]) {
      const saves = ctx.calls.filter((c) => c.name === 'save').length;
      const restores = ctx.calls.filter((c) => c.name === 'restore').length;
      assert.equal(saves, restores, `${theme}: save/restore 不一致`);
    }

    if (preset.bioMorph < 0.25) {
      // 1〜2面: 自然岩橋＆鍾乳岩塊（円形機械ボスや機械的曲線リブはまだ出さない）
      assert.equal(ctxBase.calls.filter((c) => c.name === 'ellipse').length, 0,
        `${theme}: 自然岩フェーズに円形機械ボスが混入している`);
      assert.equal(ctxBase.calls.filter((c) => c.name === 'quadraticCurveTo').length, 0,
        `${theme}: 自然岩フェーズに機械的な湾曲リブが混入している`);
    } else if (preset.bioMorph < 0.40) {
      // 3面: 自然岩＋手彫り石造アーチの過渡期（円形機械ボスはまだ出さない）
      assert.equal(ctxBase.calls.filter((c) => c.name === 'ellipse').length, 0,
        `${theme}: 3面過渡期に円形機械ボスが混入している`);
      assert.ok(ctxBase.calls.filter((c) => c.name === 'quadraticCurveTo').length >= 6,
        `${theme}: 3面の石造アーチ曲線が不足`);
    } else {
      assert.ok(ctxBase.calls.filter((c) => c.name === 'quadraticCurveTo').length >= 10,
        `${theme}: 中景の湾曲リブが不足`);
    }

    const basePts = extractScreenAnchorPoints(ctxBase.calls, 200, 400);
    const shiftYPts = extractScreenAnchorPoints(ctxShiftY.calls, 200, 600);
    const shiftXPts = extractScreenAnchorPoints(ctxShiftX.calls, 400, 400);

    assert.ok(basePts.length >= 20, `${theme}: 中景の描画頂点が不足 (${basePts.length})`);

    const yMatched = basePts.some((p1) =>
      shiftYPts.some((p2) => Math.abs(p2.sx - p1.sx) < 0.5 && Math.abs((p2.sy - p1.sy) - (-200 * MIDGROUND_PARALLAX)) < 0.5),
    );
    assert.ok(yMatched, `${theme}: 洞窟中盤の縦スクロール(ΔcamY=+200 → ΔscreenY=-100)が一致しない`);

    const xMatched = basePts.some((p1) =>
      shiftXPts.some((p2) => Math.abs((p2.sx - p1.sx) - (-200 * MIDGROUND_PARALLAX)) < 0.5 && Math.abs(p2.sy - p1.sy) < 0.5),
    );
    assert.ok(xMatched, `${theme}: 洞窟中盤の横スクロール(ΔcamX=+200 → ΔscreenX=-100)が一致しない`);
  });
});

test('LightingPass のブラウザ用オフスクリーンタイルキャッシュは全7面で1画面超えの非周期原盤になり 0.50x で転送される', () => {
  withFakeCanvas(() => {
    const lp = new LightingPass();
    STAGE_ENVIRONMENTS.forEach((env, idx) => {
      const theme = resolveStageTheme(STAGE_PALETTES[idx].fill, env.backdrop);
      const ctx1 = makeFakeCtx();
      lp.drawAtmosphere(ctx1, 100, 300, 1366, 768, theme, 1000);
      const ctx2 = makeFakeCtx();
      lp.drawAtmosphere(ctx2, 300, 500, 1366, 768, theme, 1000);

      const drawCalls1 = ctx1.calls.filter((c) => c.name === 'drawImage');
      assert.ok(drawCalls1.length >= 1, `${theme}: 中景タイルが drawImage で転送されていない`);
      const sheet = drawCalls1[0].args[0];
      assert.ok(sheet.width >= 1366 && sheet.height >= 768,
        `${theme}: 中景原盤(${sheet.width}x${sheet.height})が1画面未満のため繰り返しが見えてしまう`);

      const tiles1 = drawCalls1.map((c) => ({ sx: c.args[1] - 100, sy: c.args[2] - 300 }));
      const tiles2 = ctx2.calls.filter((c) => c.name === 'drawImage').map((c) => ({ sx: c.args[1] - 300, sy: c.args[2] - 500 }));
      const shifted = tiles1.some((t1) =>
        tiles2.some((t2) => Math.abs((t2.sx - t1.sx) - (-100)) < 0.5 && Math.abs((t2.sy - t1.sy) - (-100)) < 0.5),
      );
      assert.ok(shifted, `${theme}: キャッシュされた中景タイルの drawImage 座標が縦横 -0.50x でシフトしていない`);
    });
  });
});

test('1面→7面へ進むにつれ、自然岩窟→ギーガー調へ変貌しながら拡大率と書き込み密度が大きく引き上がる', () => {
  const orderedThemes = STAGE_ENVIRONMENTS.map((env, idx) =>
    resolveStageTheme(STAGE_PALETTES[idx].fill, env.backdrop),
  );

  // 1) テーブル上の単調増加＋1面→7面の明確な拡大倍率差
  for (let i = 1; i < orderedThemes.length; i++) {
    const prevKey = orderedThemes[i - 1];
    const currKey = orderedThemes[i];
    const farPrev = STAGE_VAULT_SPECS[prevKey];
    const farCurr = STAGE_VAULT_SPECS[currKey];
    assert.ok(farCurr.scale > farPrev.scale, `遠景 scale が増えていない: ${prevKey} -> ${currKey}`);
    assert.ok(farCurr.bioMorph > farPrev.bioMorph, `遠景 bioMorph が増えていない: ${prevKey} -> ${currKey}`);
    assert.ok(farCurr.alcoveRx > farPrev.alcoveRx, `遠景空洞 rx が増えていない: ${prevKey} -> ${currKey}`);
    assert.ok(farCurr.ribSegments > farPrev.ribSegments, `遠景リブ節数が増えていない: ${prevKey} -> ${currKey}`);
    assert.ok(farCurr.spineRibSpacing < farPrev.spineRibSpacing, `遠景骨格リブ間隔が密になっていない: ${prevKey} -> ${currKey}`);

    const midPrev = ATMOSPHERE_PRESETS[prevKey];
    const midCurr = ATMOSPHERE_PRESETS[currKey];
    assert.ok(midCurr.cellW > midPrev.cellW, `中景 cellW が増えていない: ${prevKey} -> ${currKey}`);
    assert.ok(midCurr.cellH > midPrev.cellH, `中景 cellH が増えていない: ${prevKey} -> ${currKey}`);
    assert.ok(midCurr.ribThick > midPrev.ribThick, `中景 ribThick が増えていない: ${prevKey} -> ${currKey}`);
    assert.ok(midCurr.segments > midPrev.segments, `中景 segments が増えていない: ${prevKey} -> ${currKey}`);
  }

  // 1面→7面で「はっきり迫ってきた」と感じられつつ大きすぎない適正倍率（遠景3.5倍超・円形空洞5倍超・中景2.5倍超）
  assert.ok(STAGE_VAULT_SPECS.machine.scale >= STAGE_VAULT_SPECS.cave_mine.scale * 3.5,
    '1面→7面の遠景拡大率が3.5倍未満');
  assert.ok(STAGE_VAULT_SPECS.machine.alcoveRx >= STAGE_VAULT_SPECS.cave_mine.alcoveRx * 5.0,
    '1面→7面の円形空洞半径拡大率が5倍未満');
  assert.ok(ATMOSPHERE_PRESETS.machine.cellW >= ATMOSPHERE_PRESETS.cave_mine.cellW * 2.5,
    '1面→7面の中景アーチ拡大率が2.5倍未満');
  assert.ok(ATMOSPHERE_PRESETS.machine.cellW <= 560,
    '7面の中景アーチが大きすぎる');

  // 2) 実描画された遠景円形空洞の最大半径が、3面→5面→7面で大きく拡大されていること
  withFakeCanvas((getCtx) => {
    const maxEllipseRx = (stageIdx) => {
      const env = STAGE_ENVIRONMENTS[stageIdx];
      new CaveBackdrop(2400, 1200, STAGE_PALETTES[stageIdx].fill, new SeededRNG(31), env.backdrop);
      const ellipses = getCtx().calls.filter((c) => c.name === 'ellipse');
      return Math.max(...ellipses.map((c) => c.args[2]));
    };
    const rxStage3 = maxEllipseRx(2);
    const rxStage5 = maxEllipseRx(4);
    const rxStage7 = maxEllipseRx(6);
    assert.ok(Number.isFinite(rxStage3) && rxStage3 >= 22, `3面の円形空洞半径が不正 (${rxStage3})`);
    assert.ok(rxStage5 > rxStage3 * 1.45, `5面の円形空洞(${rxStage5.toFixed(1)})が3面(${rxStage3.toFixed(1)})より十分拡大されていない`);
    assert.ok(rxStage7 > rxStage5 * 1.45, `7面の円形空洞(${rxStage7.toFixed(1)})が5面(${rxStage5.toFixed(1)})より十分拡大されていない`);
  });

  // 3) 実描画された中景のギーガー調曲線ストローク数が、1面（自然岩）より7面（機械要塞）で圧倒的に多いこと
  const lp = new LightingPass();
  const midCurveStrokes = (theme) => {
    const ctx = makeFakeCtx();
    lp.drawAtmosphere(ctx, 200, 400, 1366, 768, theme, 2500);
    return ctx.calls.filter((c) => c.name === 'quadraticCurveTo').length;
  };
  const c1 = midCurveStrokes('cave_mine');
  const c4 = midCurveStrokes('wet');
  const c7 = midCurveStrokes('machine');
  assert.equal(c1, 0, '1面の中景は自然岩ポリゴンで描かれ、機械的な曲線リブはまだ使わない');
  assert.ok(c4 >= 20 && c7 >= 20, `4面(${c4})・7面(${c7})の中景でギーガー調湾曲リブが描かれていない`);
});
