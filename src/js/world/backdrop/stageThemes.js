// ============================================
// CaveBackdrop 7ステージ別 非周期・自然岩窟→ギーガー調立体回廊（遠景 0.25x）
// ============================================
//
// 全7面を通じて「規則的な格子・等間隔のタイル繰り返し」を排し、
// 1〜2面は不規則な自然岩穴・斜め岩柱・鍾乳石の自然洞窟、
// 3面は自然岩に手彫りの石造アーチが点在する地下町の洞窟、
// 4〜7面は大小さまざまな円形空洞（主役の大空洞＋衛星小空洞）と、
// うねる非対称な生体機械リブ・斜め導管束が有機的に絡み合うギーガー調壁画として描く。
// 面が進むほど拡大率（scale）とロートーンの細密書き込みが段階的に高まる。
//
// 制約:
// - globalAlpha 禁止（rgba / withAlpha のみ）。
// - 不透明 #rrggbb 塗りは voidColor〜rockLight の範囲内（前景輝度 0.45 倍上限を厳守）。

import { lerpColor, withAlpha } from '../../utils/color.js';
import {
    drawNaturalRockRib,
    drawSculptedRib,
    drawRecessedAlcove,
    drawSculptedVaultSpine,
} from './primitives.js';

/**
 * 7面ごとの深層拡大率＆自然→ギーガー変貌パラメータ表（前景ブロックと調和する適正縮尺）
 * - scale: 遠景構造の拡大率（0.42 → 1.56、約3.7倍の段階拡大）
 * - bioMorph: 0.0（完全な自然岩窟）→ 1.0（緻密なギーガー調生体機械要塞）
 */
export const STAGE_VAULT_SPECS = {
    cave_mine: {
        stage: 1, scale: 0.42, bioMorph: 0.00, detailLevel: 1, motif: 'mine',
        archSpan: 112, tierH: 150, waveAmp: 28, skewSlope: 0,
        ribThick: 6.5, ribSegments: 0, spineRibSpacing: 60, spineThick: 16,
        alcoveRx: 14, alcoveRy: 15, alcoveRings: 0, alcoveSpokes: 0, alcoveGlowAlpha: 0.042,
        tendrils: 0, extraDuct: false, isSnow: false, isMachine: false,
    },
    cave_orb: {
        stage: 2, scale: 0.52, bioMorph: 0.12, detailLevel: 2, motif: 'orb',
        archSpan: 126, tierH: 164, waveAmp: 24, skewSlope: 22,
        ribThick: 7.5, ribSegments: 2, spineRibSpacing: 50, spineThick: 18,
        alcoveRx: 19, alcoveRy: 21, alcoveRings: 0, alcoveSpokes: 0, alcoveGlowAlpha: 0.056,
        tendrils: 0, extraDuct: false, isSnow: false, isMachine: false,
    },
    cave_town: {
        stage: 3, scale: 0.66, bioMorph: 0.28, detailLevel: 3, motif: 'town',
        archSpan: 146, tierH: 180, waveAmp: 18, skewSlope: 0,
        ribThick: 9.0, ribSegments: 4, spineRibSpacing: 40, spineThick: 20,
        alcoveRx: 26, alcoveRy: 31, alcoveRings: 1, alcoveSpokes: 0, alcoveGlowAlpha: 0.056,
        tendrils: 0, extraDuct: false, isSnow: false, isMachine: false,
    },
    wet: {
        stage: 4, scale: 0.84, bioMorph: 0.50, detailLevel: 4, motif: 'wet',
        archSpan: 174, tierH: 196, waveAmp: 16, skewSlope: 0,
        ribThick: 10.5, ribSegments: 7, spineRibSpacing: 30, spineThick: 22,
        alcoveRx: 35, alcoveRy: 40, alcoveRings: 1, alcoveSpokes: 0, alcoveGlowAlpha: 0.064,
        tendrils: 1, extraDuct: false, isSnow: false, isMachine: false,
    },
    snow: {
        stage: 5, scale: 1.04, bioMorph: 0.72, detailLevel: 5, motif: 'snow',
        archSpan: 206, tierH: 214, waveAmp: 14, skewSlope: 0,
        ribThick: 12.2, ribSegments: 10, spineRibSpacing: 22, spineThick: 25,
        alcoveRx: 46, alcoveRy: 52, alcoveRings: 2, alcoveSpokes: 0, alcoveGlowAlpha: 0.062,
        tendrils: 2, extraDuct: false, isSnow: true, isMachine: false,
    },
    fog: {
        stage: 6, scale: 1.28, bioMorph: 0.88, detailLevel: 6, motif: 'fog',
        archSpan: 248, tierH: 234, waveAmp: 11, skewSlope: 0,
        ribThick: 14.2, ribSegments: 14, spineRibSpacing: 16, spineThick: 28,
        alcoveRx: 58, alcoveRy: 64, alcoveRings: 2, alcoveSpokes: 8, alcoveGlowAlpha: 0.052,
        tendrils: 3, extraDuct: true, isSnow: false, isMachine: false,
    },
    machine: {
        stage: 7, scale: 1.56, bioMorph: 1.00, detailLevel: 7, motif: 'machine',
        archSpan: 296, tierH: 256, waveAmp: 8, skewSlope: 0,
        ribThick: 16.5, ribSegments: 20, spineRibSpacing: 12, spineThick: 32,
        alcoveRx: 74, alcoveRy: 80, alcoveRings: 3, alcoveSpokes: 12, alcoveGlowAlpha: 0.070,
        tendrils: 4, extraDuct: true, isSnow: false, isMachine: true,
    },
};

/** 1〜2面専用の「非周期・自由配置の自然岩窟」を描く。 */
function renderNaturalFarCavern({ ctx, rng, W, H, theme, spec, colors, accent }) {
    const { voidColor, rockDark, rockLight } = colors;
    const ribBase = lerpColor(voidColor, rockDark, 0.72);
    const ribHi = lerpColor(rockDark, rockLight, 0.56);
    const ribRim = withAlpha(accent.glow, 0.045 + spec.detailLevel * 0.005);
    const slantBias = spec.skewSlope * 1.4;

    // 1) 自由配置の自然岩穴・岩の裂け目（大小・縦横比とも不規則に散らす）
    const hollowCount = Math.max(12, Math.round((W * H) / 48000));
    for (let i = 0; i < hollowCount; i++) {
        const band = i / hollowCount;
        const cx = ((band * W * 1.15) + rng.next() * 240) % (W + 80) - 40;
        const cy = H * (0.08 + rng.next() * 0.84);
        const shapeRoll = rng.next();
        const sizeScale = 0.65 + rng.next() * 1.15;
        const sx = shapeRoll < 0.45 ? 1.55 : (shapeRoll < 0.75 ? 0.78 : 1.12);
        const sy = shapeRoll < 0.45 ? 0.68 : (shapeRoll < 0.75 ? 1.25 : 0.96);
        const rx = spec.alcoveRx * sizeScale * sx;
        const ry = spec.alcoveRy * sizeScale * sy;
        const showMotif = rng.next() < (spec.motif === 'orb' ? 0.65 : 0.48);

        drawRecessedAlcove(ctx, cx, cy, rx, ry, {
            voidColor,
            rimColor: withAlpha(rockLight, 0.20),
            innerGlow: (theme === 'cave_orb' && rng.next() < 0.45) ? accent.crystal : accent.glow,
            innerGlowAlpha: spec.alcoveGlowAlpha,
            rings: 0,
            spokes: 0,
            motif: showMotif ? spec.motif : 'none',
            bioMorph: spec.bioMorph,
            seed: i * 37 + spec.stage * 11,
        });
    }

    // 2) 自由配置の不規則な自然岩柱・斜め岩橋・鍾乳岩アーチ
    const rockArchCount = Math.max(14, Math.round((W * H) / 44000));
    for (let i = 0; i < rockArchCount; i++) {
        const x0 = rng.next() * (W + 120) - 60;
        const y0 = rng.next() * H;
        const spanH = 85 + rng.next() * 195;
        const dir = rng.next() < 0.5 ? -1 : 1;
        const spanW = dir * (35 + rng.next() * 115) + slantBias;
        const x1 = x0 + spanW;
        const y1 = y0 + (rng.next() < 0.75 ? spanH : -spanH * 0.65);
        const ctrlX = (x0 + x1) * 0.5 + (rng.next() - 0.5) * 90;
        const ctrlY = (y0 + y1) * 0.5 + (rng.next() - 0.5) * 70;
        const thick = spec.ribThick * (0.85 + rng.next() * 1.15);

        drawNaturalRockRib(ctx, x0, y0, ctrlX, ctrlY, x1, y1, {
            thickness: thick,
            baseColor: ribBase,
            highlightColor: ribHi,
            rimColor: ribRim,
            roughness: 1.0 - spec.bioMorph * 1.4,
            seed: i * 29 + spec.stage * 7,
            stalactites: rng.next() < 0.72,
        });
    }

    // 3) 不等間隔でうねる自然岩盤層（全幅ポリゴン4〜5本）
    const ledgeCount = Math.max(4, Math.round(H / 205));
    for (let k = 0; k < ledgeCount; k++) {
        const baseFrac = (k + 0.35 + (rng.next() - 0.5) * 0.38) / ledgeCount;
        const spineY = H * Math.max(0.06, Math.min(0.94, baseFrac));
        const thick = spec.spineThick * (0.75 + rng.next() * 0.85);
        drawSculptedVaultSpine(ctx, rng, W, spineY, thick, colors, accent, {
            archSpan: spec.archSpan * (1.3 + rng.next() * 1.1),
            waveAmp: spec.waveAmp * (0.8 + rng.next() * 0.65),
            skewSlope: spec.skewSlope * 0.65,
            isSnow: false,
            isMachine: false,
            bioMorph: spec.bioMorph,
            spineRibSpacing: spec.spineRibSpacing,
            detailLevel: spec.detailLevel,
        });
    }
}

/**
 * 3〜7面専用の「非格子・大小の円形空洞と非対称ギーガー調リブ壁画」を描く。
 * 等間隔のレンガ積みパターンをやめ、主役の大空洞・中空洞・衛星小空洞を重ならないよう有機配置し、
 * その周囲を多様なサイズ・傾きの湾曲リブ・斜め生体ケーブル束・不等間隔の脊椎帯で絡め取る。
 */
function renderOrganicBiomechanicalFar({ ctx, rng, W, H, theme, spec, colors, accent }) {
    const { voidColor, rockDark, rockLight } = colors;
    const ribBase = lerpColor(voidColor, rockDark, 0.72);
    const ribHi = lerpColor(rockDark, rockLight, 0.56);
    const ribRim = withAlpha(accent.glow, spec.isSnow ? 0.10 : (0.045 + spec.detailLevel * 0.006));
    const segHi = spec.detailLevel >= 4
        ? withAlpha(rockLight, 0.09 + (spec.detailLevel - 4) * 0.02)
        : null;
    const flangeEvery = spec.detailLevel >= 6 ? 3 : 0;

    // 1) 重なりを避けた有機配置の円形空洞群（主役1.25x・標準0.88x・衛星小空洞0.56xを不規則に配置）
    const areaPerChamber = spec.archSpan * spec.tierH * 1.25;
    const targetCount = Math.max(10, Math.round((W * H) / areaPerChamber));
    const chambers = [];

    for (let i = 0; i < targetCount; i++) {
        // 洞窟の上・中・下すべてへ自然に散らばるよう候補から最小距離を満たす位置を選ぶ
        const roleRoll = i % 5;
        const sizeMul = roleRoll === 0
            ? (1.12 + rng.next() * 0.16)
            : roleRoll <= 2
                ? (0.76 + rng.next() * 0.24)
                : (0.48 + rng.next() * 0.22);
        const rx = spec.alcoveRx * sizeMul;
        const ry = spec.alcoveRy * sizeMul * (0.92 + rng.next() * 0.16);

        let chosen = null;
        for (let attempt = 0; attempt < 18; attempt++) {
            const cx = rng.next() * (W - 40) + 20;
            // 中盤（0.28..0.72）にも必ずバランスよく配置されるよう帯域バイアスを交互に混ぜる
            const cy = (i % 3 === 0)
                ? H * (0.30 + rng.next() * 0.40)
                : H * (0.08 + rng.next() * 0.84);
            let ok = true;
            for (const prev of chambers) {
                const minDist = (Math.max(rx, ry) + Math.max(prev.rx, prev.ry)) * 1.08 + 18;
                if (Math.hypot(cx - prev.cx, cy - prev.cy) < minDist) {
                    ok = false;
                    break;
                }
            }
            if (ok) {
                chosen = { cx, cy, rx, ry, sizeMul };
                break;
            }
        }
        if (!chosen) continue;
        chambers.push(chosen);

        const rings = chosen.sizeMul < 0.62 ? Math.max(0, spec.alcoveRings - 1) : spec.alcoveRings;
        const spokes = chosen.sizeMul < 0.65 ? Math.round(spec.alcoveSpokes * 0.5) : spec.alcoveSpokes;
        const showMotif = chosen.sizeMul >= 0.62 && rng.next() < (spec.motif === 'machine' ? 0.82 : 0.68);

        drawRecessedAlcove(ctx, chosen.cx, chosen.cy, chosen.rx, chosen.ry, {
            voidColor,
            rimColor: withAlpha(rockLight, 0.22 + spec.detailLevel * 0.014),
            innerGlow: accent.glow,
            innerGlowAlpha: spec.alcoveGlowAlpha * (chosen.sizeMul >= 1.0 ? 1.1 : 0.82),
            rings,
            spokes,
            motif: showMotif ? spec.motif : 'none',
            bioMorph: spec.bioMorph,
            seed: i * 19 + spec.stage * 7,
        });
    }

    // 2) 各空洞を抱き込み、あるいは空洞同士を有機的に繋ぐ非対称な湾曲リブアーチ群
    for (let i = 0; i < chambers.length; i++) {
        const ch = chambers[i];
        const thick = spec.ribThick * (0.72 + ch.sizeMul * 0.42);
        const hugX = ch.rx * (1.28 + rng.next() * 0.28);
        const hugY = ch.ry * (1.35 + rng.next() * 0.45);
        const tilt = (rng.next() - 0.5) * 38;

        if (spec.bioMorph < 0.40) {
            // 3面（地下の町）: 自然岩の壁面と手彫り石造アーチが非対称に組み合わさる
            drawNaturalRockRib(
                ctx,
                ch.cx - hugX, ch.cy - hugY,
                ch.cx - ch.rx * 0.75 + tilt * 0.4, ch.cy,
                ch.cx - hugX * 0.92 + tilt, ch.cy + hugY,
                {
                    thickness: thick * 1.05,
                    baseColor: ribBase,
                    highlightColor: ribHi,
                    rimColor: ribRim,
                    roughness: 0.48,
                    seed: i * 31 + 3,
                },
            );
            if (rng.next() < 0.78) {
                drawSculptedRib(
                    ctx,
                    ch.cx - ch.rx * 1.12, ch.cy + ch.ry * 0.45,
                    ch.cx + tilt * 0.3, ch.cy - ch.ry * 1.55,
                    ch.cx + ch.rx * 1.12, ch.cy + ch.ry * 0.45,
                    {
                        thickness: thick * 0.85,
                        baseColor: ribBase,
                        highlightColor: ribHi,
                        rimColor: ribRim,
                        segments: spec.ribSegments,
                    },
                );
            }
        } else {
            // 4〜7面: 空洞の左右・上下をうねりながら抱え込む非対称のギーガー調リブ
            const ribOpts = {
                thickness: thick,
                baseColor: ribBase,
                highlightColor: ribHi,
                rimColor: ribRim,
                segments: Math.max(4, Math.round(spec.ribSegments * (0.75 + ch.sizeMul * 0.35))),
                segmentHighlight: segHi,
                flangeEvery,
            };
            // 左弧・右弧をわずかに非対称な長さ・曲率で描くことで壁紙パターン感を消す
            const leftScale = 0.85 + rng.next() * 0.35;
            const rightScale = 0.85 + rng.next() * 0.35;
            drawSculptedRib(
                ctx,
                ch.cx - hugX * leftScale, ch.cy - hugY * leftScale,
                ch.cx - ch.rx * 0.72 + tilt * 0.4, ch.cy + (rng.next() - 0.5) * 24,
                ch.cx - hugX * 0.9 + tilt, ch.cy + hugY * leftScale,
                ribOpts,
            );
            drawSculptedRib(
                ctx,
                ch.cx + hugX * rightScale, ch.cy - hugY * rightScale,
                ch.cx + ch.rx * 0.72 - tilt * 0.4, ch.cy + (rng.next() - 0.5) * 24,
                ch.cx + hugX * 0.9 - tilt, ch.cy + hugY * rightScale,
                ribOpts,
            );

            // 深層ほど増える生体腱・巻き付きホース（空洞の縁に沿って有機的に絡みつく）
            for (let td = 0; td < spec.tendrils; td++) {
                if (td >= 2 && ch.sizeMul < 0.70) continue;
                const arcSpread = 0.95 + td * 0.20;
                const upper = td % 2 === 0;
                const yEdge = ch.cy + (upper ? -ch.ry : ch.ry) * (0.55 + td * 0.14);
                const yCtrl = ch.cy + (upper ? -ch.ry : ch.ry) * (1.45 + td * 0.16);
                drawSculptedRib(
                    ctx,
                    ch.cx - ch.rx * arcSpread, yEdge,
                    ch.cx + tilt * 0.35, yCtrl,
                    ch.cx + ch.rx * arcSpread, yEdge,
                    {
                        thickness: Math.max(3.4, thick * (0.34 - td * 0.04)),
                        baseColor: ribBase,
                        highlightColor: withAlpha(rockLight, 0.24),
                        shadowColor: 'rgba(0, 2, 6, 0.38)',
                        rimColor: withAlpha(accent.glow, 0.08),
                        segments: Math.max(5, Math.round(spec.ribSegments * 0.65)),
                        segmentHighlight: td === 0 ? segHi : null,
                        flangeEvery: td === 0 ? flangeEvery : 0,
                    },
                );
            }
        }
    }

    // 2b) 4〜7面: 画面全体を斜めにうねり渡る長大な生体導管・斜めケーブル束（全体の構図に動きを生む）
    if (spec.bioMorph >= 0.45) {
        const conduitCount = Math.max(5, Math.round((W / 320) * (0.7 + spec.bioMorph * 0.7)));
        const ductBase = spec.extraDuct ? lerpColor(voidColor, '#121720', 0.50) : ribBase;
        for (let c = 0; c < conduitCount; c++) {
            const x0 = rng.next() * W;
            const y0 = rng.next() * H;
            const len = 180 + rng.next() * 280;
            const ang = (rng.next() - 0.5) * 1.45;
            const x1 = x0 + Math.cos(ang) * len;
            const y1 = y0 + Math.sin(ang) * len;
            const bend = (rng.next() - 0.5) * 110;
            const cx = (x0 + x1) * 0.5 - Math.sin(ang) * bend;
            const cy = (y0 + y1) * 0.5 + Math.cos(ang) * bend;
            const bundle = spec.detailLevel >= 7 ? 2 : 1;

            for (let b = 0; b < bundle; b++) {
                const off = b * 9;
                drawSculptedRib(
                    ctx,
                    x0 + off, y0 + off * 0.6,
                    cx + off, cy + off * 0.6,
                    x1 + off, y1 + off * 0.6,
                    {
                        thickness: Math.max(4.0, (spec.ribThick * 0.42) - b * 1.4),
                        baseColor: ductBase,
                        highlightColor: withAlpha(rockLight, 0.22),
                        shadowColor: 'rgba(0, 0, 4, 0.42)',
                        rimColor: withAlpha(accent.glow, 0.08),
                        segments: Math.max(6, Math.round(spec.ribSegments * 0.75)),
                        segmentHighlight: segHi,
                        flangeEvery,
                    },
                );
            }
        }
    }

    // 3) 不等間隔でうねる「骨格・機械脊椎リブ帯」（全幅ポリゴン4本以上、平行定規感を排除）
    const spineCount = Math.max(4, Math.round(H / 220));
    for (let k = 0; k < spineCount; k++) {
        const baseFrac = (k + 0.30 + (rng.next() - 0.5) * 0.36) / spineCount;
        const spineY = H * Math.max(0.06, Math.min(0.94, baseFrac));
        const thick = spec.spineThick * (0.70 + rng.next() * 0.65);
        drawSculptedVaultSpine(ctx, rng, W, spineY, thick, colors, accent, {
            archSpan: spec.archSpan * (0.95 + rng.next() * 0.85),
            waveAmp: spec.waveAmp * (0.75 + rng.next() * 0.85),
            skewSlope: spec.skewSlope * 0.5,
            isSnow: spec.isSnow,
            isMachine: spec.isMachine,
            bioMorph: spec.bioMorph,
            spineRibSpacing: spec.spineRibSpacing,
            detailLevel: spec.detailLevel,
        });
    }

    // 4) 面固有の仕上げアクセント
    if (theme === 'wet' && typeof ctx.createLinearGradient === 'function') {
        const lakeY = H * 0.84;
        const wg = ctx.createLinearGradient(0, lakeY, 0, H);
        wg.addColorStop(0, 'rgba(52, 220, 212, 0.10)');
        wg.addColorStop(1, 'rgba(2, 10, 18, 0.36)');
        ctx.fillStyle = wg;
        ctx.fillRect(0, lakeY, W, H - lakeY);
    } else if (theme === 'machine') {
        const steel = lerpColor(voidColor, '#1C2434', 0.65);
        for (const ch of chambers) {
            if (ch.sizeMul < 0.75) continue;
            ctx.fillStyle = steel;
            ctx.fillRect(ch.cx - 3, ch.cy - ch.ry - 8, 6, 4);
            ctx.fillStyle = withAlpha(accent.glow, 0.20);
            ctx.fillRect(ch.cx - 1.5, ch.cy - ch.ry - 7, 3, 2);
        }
    }
}

/**
 * 遠景（0.25x）の自然岩窟→ギーガー調立体リブ回廊を描き切る。
 */
export function renderSculptedCavernBackdrop({ ctx, rng, W, H, theme, colors, accent }) {
    const spec = STAGE_VAULT_SPECS[theme] || STAGE_VAULT_SPECS.cave_mine;
    const hasRad = typeof ctx.createRadialGradient === 'function';
    const hasLin = typeof ctx.createLinearGradient === 'function';

    // 1) 最奥の控えめな大気光（洞窟の奥行きにやわらかな陰影の濃淡を作る）
    if (hasRad) {
        const glowCount = Math.max(2, Math.round(W / 480));
        for (let i = 0; i < glowCount; i++) {
            const gx = (i + 0.25 + rng.next() * 0.5) * (W / glowCount);
            const gy = H * (0.18 + rng.next() * 0.64);
            const r = (130 + rng.next() * 120) * (0.80 + spec.scale * 0.22);
            const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
            const alpha = spec.isSnow ? 0.055 : (theme === 'fog' ? 0.035 : 0.048);
            g.addColorStop(0, withAlpha(accent.glow, alpha));
            g.addColorStop(0.55, withAlpha(accent.glow, alpha * 0.26));
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g;
            ctx.fillRect(gx - r, gy - r, r * 2, r * 2);
        }
    }

    // 面固有の最奥大気アレンジ（5面: オーロラ気配 / 2面: 下層の地熱気配）
    if (spec.isSnow && hasLin) {
        for (let c = 0; c < 2; c++) {
            const x0 = (0.12 + c * 0.44 + rng.next() * 0.08) * W;
            const bw = W * 0.28;
            const g = ctx.createLinearGradient(x0, 0, x0 + 40, H * 0.45);
            g.addColorStop(0, 'rgba(90, 235, 255, 0)');
            g.addColorStop(0.4, 'rgba(80, 220, 250, 0.060)');
            g.addColorStop(1, 'rgba(80, 180, 255, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(x0, 0, bw, H * 0.45);
        }
    } else if (theme === 'cave_orb' && hasLin) {
        const g = ctx.createLinearGradient(0, H * 0.65, 0, H);
        g.addColorStop(0, 'rgba(205, 76, 32, 0)');
        g.addColorStop(1, 'rgba(215, 82, 34, 0.10)');
        ctx.fillStyle = g;
        ctx.fillRect(0, H * 0.65, W, H * 0.35);
    }

    if (spec.bioMorph < 0.25) {
        renderNaturalFarCavern({ ctx, rng, W, H, theme, spec, colors, accent });
    } else {
        renderOrganicBiomechanicalFar({ ctx, rng, W, H, theme, spec, colors, accent });
    }
}
