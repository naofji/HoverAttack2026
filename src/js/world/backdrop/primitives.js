// ============================================
// CaveBackdrop 共通プリミティブ（自然岩窟 → ギーガー調立体リブ回廊への連続モーフィング）
// ============================================
//
// 1〜2面は「不規則でゴツゴツした自然の岩窟（自然岩アーチ・不整形の横穴・岩肌地層）」として描き、
// 面が進むにつれて bioMorph (0.0 → 1.0) と拡大率 (scale) が大きく引き上がり、
// 7面では「至近に迫る巨大な円形リアクター空洞・密な蛇腹リブ・生体機械導管」へ変貌する。
//
// 制約:
// - globalAlpha は一切使わない（cave-backdrop.test.js の契約）。透過は rgba()/withAlpha() のみ。
// - Math.random() は一切使わない。すべて渡された派生 rng または決定的 seed を使う。
// - 不透明 #rrggbb 色は voidColor〜rockLight の範囲内に収め、前景輝度 0.45 倍上限を守る。

import { lerpColor, withAlpha } from '../../utils/color.js';

/** 決定的な簡易擬似乱数（-1..+1）。自然岩のゴツゴツした輪郭生成に使う */
function rockNoise(seed) {
    let h = Math.imul(seed | 0, 0x27d4eb2d);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return ((((h ^ (h >>> 13)) >>> 0) / 0xFFFFFFFF) - 0.5) * 2;
}

/**
 * 1〜2面向けの「ゴツゴツした自然岩の立体アーチ／岩柱」を描く。
 * 機械的な等幅パイプや等間隔の節を使わず、付け根が太く岩肌が波打つ自然石の立体造形にする。
 */
export function drawNaturalRockRib(ctx, x0, y0, cx, cy, x1, y1, opts) {
    const {
        thickness = 12,
        baseColor,
        highlightColor,
        shadowColor = 'rgba(0, 2, 6, 0.50)',
        rimColor = null,
        roughness = 1.0,
        seed = 1,
        stalactites = false,
    } = opts;

    const steps = 8;
    const leftPts = [];
    const rightPts = [];

    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        const px = u * u * x0 + 2 * u * t * cx + t * t * x1;
        const py = u * u * y0 + 2 * u * t * cy + t * t * y1;
        const tx = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
        const ty = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
        const len = Math.hypot(tx, ty) || 1;
        const nx = -ty / len;
        const ny = tx / len;

        // 付け根（t=0, 1）が自然に太く、中央で締まる岩のアーチ形状＋不規則な岩肌の凹凸
        const flare = 1.38 - Math.sin(t * Math.PI) * 0.48;
        const nL = rockNoise(seed * 31 + i * 7 + 3) * roughness;
        const nR = rockNoise(seed * 47 + i * 11 + 5) * roughness;
        const halfL = Math.max(2.5, thickness * 0.5 * flare * (1 + nL * 0.34));
        const halfR = Math.max(2.5, thickness * 0.5 * flare * (1 + nR * 0.34));

        leftPts.push({ x: px - nx * halfL, y: py - ny * halfL });
        rightPts.push({ x: px + nx * halfR, y: py + ny * halfR });
    }

    const traceRock = (ox = 0, oy = 0) => {
        ctx.beginPath();
        ctx.moveTo(leftPts[0].x + ox, leftPts[0].y + oy);
        for (let i = 1; i <= steps; i++) ctx.lineTo(leftPts[i].x + ox, leftPts[i].y + oy);
        for (let i = steps; i >= 0; i--) ctx.lineTo(rightPts[i].x + ox, rightPts[i].y + oy);
        ctx.closePath();
    };

    // 1) 岩の落ち影（背後の岩壁から浮き立つ立体感）
    ctx.fillStyle = shadowColor;
    traceRock(3.0, 4.0);
    ctx.fill();

    // 2) 自然岩の本体
    ctx.fillStyle = baseColor;
    traceRock(0, 0);
    ctx.fill();

    // 3) 左上側の岩肌ハイライト面（前景ブロックと同じ左上光源で立体感を統一）
    ctx.fillStyle = highlightColor;
    ctx.beginPath();
    ctx.moveTo(leftPts[0].x, leftPts[0].y);
    for (let i = 1; i <= steps; i++) ctx.lineTo(leftPts[i].x, leftPts[i].y);
    for (let i = steps; i >= 0; i--) {
        const mx = leftPts[i].x * 0.58 + rightPts[i].x * 0.42;
        const my = leftPts[i].y * 0.58 + rightPts[i].y * 0.42;
        ctx.lineTo(mx, my);
    }
    ctx.closePath();
    ctx.fill();

    // 4) 岩稜の控えめな環境光エッジ
    if (rimColor) {
        ctx.strokeStyle = rimColor;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(leftPts[0].x, leftPts[0].y);
        for (let i = 1; i <= steps; i++) ctx.lineTo(leftPts[i].x, leftPts[i].y);
        ctx.stroke();
    }

    // 5) 自然な斜めの岩の割れ目（規則正しい機械の節ではなく不規則に1〜2本だけ）
    ctx.strokeStyle = shadowColor;
    ctx.lineWidth = 1.2;
    for (const idx of [3, 6]) {
        const pL = leftPts[idx];
        const pR = rightPts[Math.min(steps, idx + 1)];
        ctx.beginPath();
        ctx.moveTo(pL.x, pL.y);
        ctx.lineTo(pR.x, pR.y);
        ctx.stroke();
    }

    // 6) 1〜2面自然洞窟向け: 岩橋の下面から不規則に垂れる鍾乳石シルエット
    if (stalactites) {
        ctx.fillStyle = baseColor;
        for (const idx of [2, 4, 6]) {
            if (rockNoise(seed * 19 + idx * 13) < -0.15) continue;
            const pA = leftPts[idx];
            const pB = rightPts[idx];
            const low = pA.y >= pB.y ? pA : pB;
            const len = thickness * (0.75 + Math.abs(rockNoise(seed * 41 + idx * 5)) * 1.35);
            const hw = Math.max(2.2, thickness * 0.24);
            ctx.beginPath();
            ctx.moveTo(low.x - hw, low.y - 2);
            ctx.lineTo(low.x + hw, low.y - 2);
            ctx.lineTo(low.x + rockNoise(seed + idx) * 2.5, low.y + len);
            ctx.closePath();
            ctx.fill();
        }
    }
}

/**
 * 2次ベジェ曲線に沿って、円筒状の立体陰影＋段階的な節（セグメント）を持つ湾曲リブ／管を描く。
 * 後半面ほど節ハイライト・フランジが増え、ギーガー調の生体機械チューブ感が増す。
 */
export function drawSculptedRib(ctx, x0, y0, cx, cy, x1, y1, opts) {
    const {
        thickness = 12,
        baseColor,
        highlightColor,
        shadowColor = 'rgba(0, 2, 6, 0.52)',
        rimColor = null,
        segments = 0,
        segmentHighlight = null,
        flangeEvery = 0,
    } = opts;

    const trace = (ox = 0, oy = 0) => {
        ctx.beginPath();
        ctx.moveTo(x0 + ox, y0 + oy);
        if (typeof ctx.quadraticCurveTo === 'function') {
            ctx.quadraticCurveTo(cx + ox, cy + oy, x1 + ox, y1 + oy);
        } else {
            ctx.lineTo(cx + ox, cy + oy);
            ctx.lineTo(x1 + ox, y1 + oy);
        }
    };

    ctx.lineCap = 'round';

    // 1) 奥の落ち影
    ctx.strokeStyle = shadowColor;
    ctx.lineWidth = thickness + 5;
    trace(2.5, 3.5);
    ctx.stroke();

    // 2) リブ本体の暗いベース
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = thickness;
    trace(0, 0);
    ctx.stroke();

    // 3) 曲面の丸みハイライト（左上方向へオフセット）
    ctx.strokeStyle = highlightColor;
    ctx.lineWidth = Math.max(1.5, thickness * 0.46);
    trace(-thickness * 0.16, -thickness * 0.16);
    ctx.stroke();

    // 4) 最頂部の繊細な環境光リム
    if (rimColor) {
        ctx.strokeStyle = rimColor;
        ctx.lineWidth = Math.max(0.9, thickness * 0.15);
        trace(-thickness * 0.28, -thickness * 0.28);
        ctx.stroke();
    }

    // 5) ギーガー的・生体機械的な節（セグメントリング）。後半面ほど細かくおどろおどろしい蛇腹構造へ
    if (segments > 1) {
        const half = thickness * 0.48;
        const fineNotches = segments >= 10;
        for (let s = 1; s < segments; s++) {
            const t = s / segments;
            const u = 1 - t;
            const px = u * u * x0 + 2 * u * t * cx + t * t * x1;
            const py = u * u * y0 + 2 * u * t * cy + t * t * y1;
            const tx = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
            const ty = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
            const len = Math.hypot(tx, ty) || 1;
            const nx = -ty / len;
            const ny = tx / len;
            const ux = tx / len;
            const uy = ty / len;

            const isFlange = flangeEvery > 0 && (s % flangeEvery === 0);
            const ringHalf = isFlange ? half * 1.28 : half;

            ctx.strokeStyle = shadowColor;
            ctx.lineWidth = isFlange ? Math.max(2.2, thickness * 0.20) : Math.max(1.0, thickness * 0.12);
            ctx.beginPath();
            ctx.moveTo(px - nx * ringHalf, py - ny * ringHalf);
            ctx.lineTo(px + nx * ringHalf, py + ny * ringHalf);
            ctx.stroke();

            // 後半面の高密度蛇腹: 節の横に極細の二重溝を刻み、硬質な脊椎・生体ホース質感を出す
            if (fineNotches && !isFlange) {
                ctx.strokeStyle = 'rgba(0, 0, 4, 0.42)';
                ctx.lineWidth = 0.8;
                const gx = px + ux * 2.0;
                const gy = py + uy * 2.0;
                ctx.beginPath();
                ctx.moveTo(gx - nx * (half * 0.84), gy - ny * (half * 0.84));
                ctx.lineTo(gx + nx * (half * 0.84), gy + ny * (half * 0.84));
                ctx.stroke();
            }

            if (segmentHighlight) {
                ctx.strokeStyle = segmentHighlight;
                ctx.lineWidth = isFlange ? 1.2 : 0.75;
                const hx = px - ux * 1.6;
                const hy = py - uy * 1.6;
                ctx.beginPath();
                ctx.moveTo(hx - nx * (ringHalf * 0.85), hy - ny * (ringHalf * 0.85));
                ctx.lineTo(hx + nx * (ringHalf * 0.85), hy + ny * (ringHalf * 0.85));
                ctx.stroke();
            }
        }
    }
}

/**
 * 奥へ凹んだ洞窟空洞（アルコーブ）を描く。
 * - bioMorph が低い序盤（1〜2面）は、不規則でゴツゴツした自然の岩穴（横穴・鍾乳洞の凹み）。
 * - bioMorph が高い後半（4〜7面）は、大きく迫り出す精密な円形・同心リングのギーガー調チャンバーへ変貌する。
 */
export function drawRecessedAlcove(ctx, cx, cy, rx, ry, opts) {
    const {
        voidColor,
        rimColor,
        innerGlow = null,
        innerGlowAlpha = 0.09,
        rings = 0,
        spokes = 0,
        motif = 'none',
        bioMorph = 1.0,
        seed = 1,
    } = opts;

    const deepHollow = lerpColor(voidColor, '#000000', 0.65);
    // 1面(0.0)→2面(0.12)は不規則な自然岩穴、3面(0.28)以降は石造・円形空洞へ移行
    const irregularity = Math.max(0, 1 - bioMorph * 3.8);

    const traceCavity = (rX, rY, ox = 0, oy = 0) => {
        ctx.beginPath();
        if (irregularity > 0.05) {
            const verts = 12;
            for (let i = 0; i < verts; i++) {
                const ang = (i / verts) * Math.PI * 2;
                const wave = Math.sin(ang * 3 + seed * 1.7) * 0.18 + Math.cos(ang * 5 - seed * 2.3) * 0.12;
                // 自然洞窟らしく下端（床側）をわずかに平らにする
                const floorFlat = Math.sin(ang) > 0.35 ? -0.14 * irregularity : 0;
                const k = 1 + (wave + floorFlat) * irregularity;
                const vx = cx + ox + Math.cos(ang) * Math.max(1, rX) * k;
                const vy = cy + oy + Math.sin(ang) * Math.max(1, rY) * k;
                if (i === 0) ctx.moveTo(vx, vy);
                else ctx.lineTo(vx, vy);
            }
            ctx.closePath();
            return;
        }
        if (typeof ctx.ellipse === 'function') {
            ctx.ellipse(cx + ox, cy + oy, Math.max(1, rX), Math.max(1, rY), 0, 0, Math.PI * 2);
        } else if (typeof ctx.arc === 'function') {
            ctx.arc(cx + ox, cy + oy, Math.max(1, (rX + rY) * 0.5), 0, Math.PI * 2);
        } else {
            ctx.moveTo(cx + ox - rX, cy + oy);
            ctx.lineTo(cx + ox, cy + oy - rY);
            ctx.lineTo(cx + ox + rX, cy + oy);
            ctx.lineTo(cx + ox, cy + oy + rY);
            ctx.closePath();
        }
    };

    // 1) 外縁の隆起リム（自然洞窟では岩の縁、後半面では重厚な円形フレーム）
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 1.8 + Math.min(3.2, rings * 0.9);
    traceCavity(rx + 2.5, ry + 2.5, -1.2, -1.2);
    ctx.stroke();

    // 2) 深い凹み本体
    ctx.fillStyle = deepHollow;
    traceCavity(rx, ry, 0, 0);
    ctx.fill();

    // 3) 凹み最奥の微光
    if (innerGlow && typeof ctx.createRadialGradient === 'function') {
        const rad = Math.max(rx, ry) * 0.96;
        const g = ctx.createRadialGradient(cx, cy + ry * 0.14, 0, cx, cy, rad);
        g.addColorStop(0.0, withAlpha(innerGlow, innerGlowAlpha));
        g.addColorStop(0.55, withAlpha(innerGlow, innerGlowAlpha * 0.30));
        g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }

    // 4) 深層ほど増える同心円リング（空洞の奥へ段差が吸い込まれるトンネル立体感）
    for (let r = 1; r <= rings; r++) {
        const ratio = 1 - r * (0.68 / (rings + 1));
        ctx.strokeStyle = 'rgba(0, 2, 6, 0.55)';
        ctx.lineWidth = Math.max(1.8, 4.2 - r * 0.6);
        traceCavity(rx * ratio, ry * ratio, 1.0, 1.2);
        ctx.stroke();

        ctx.strokeStyle = withAlpha(innerGlow || '#88A0C0', 0.08 + r * 0.028);
        ctx.lineWidth = 1.1;
        traceCavity(rx * ratio, ry * ratio, -1.0, -1.0);
        ctx.stroke();
    }

    // 5) 後半面（6〜7面）の放射状スポークリブ（大径ダクト／生体機械リアクターの骨格）
    if (spokes > 0) {
        const innerR = 0.28;
        ctx.strokeStyle = 'rgba(0, 2, 6, 0.54)';
        ctx.lineWidth = 3.0;
        for (let i = 0; i < spokes; i++) {
            const ang = (i / spokes) * Math.PI * 2 + 0.25;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(ang) * rx * innerR, cy + Math.sin(ang) * ry * innerR);
            ctx.lineTo(cx + Math.cos(ang) * rx * 0.94, cy + Math.sin(ang) * ry * 0.94);
            ctx.stroke();
        }
        ctx.strokeStyle = rimColor;
        ctx.lineWidth = 0.85;
        for (let i = 0; i < spokes; i++) {
            const ang = (i / spokes) * Math.PI * 2 + 0.25;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(ang) * rx * innerR - 0.9, cy + Math.sin(ang) * ry * innerR - 0.9);
            ctx.lineTo(cx + Math.cos(ang) * rx * 0.92 - 0.9, cy + Math.sin(ang) * ry * 0.92 - 0.9);
            ctx.stroke();
        }
    }

    // 5b) 後半面（4〜7面）のおどろおどろしいロートーン細密書き込み（内壁の歯・肋骨格子・生体ケーブル）
    if (bioMorph >= 0.45) {
        const darkLine = 'rgba(0, 0, 4, 0.56)';
        if (motif === 'wet') {
            // 4面: 海食洞の奥に並ぶ化石化した肋骨エラ格子（おどろおどろしい有機骨格の予兆）
            ctx.strokeStyle = darkLine;
            ctx.lineWidth = 1.6;
            for (const frac of [-0.42, -0.18, 0.08, 0.34]) {
                const gy = cy + ry * frac;
                const span = Math.sqrt(Math.max(0.08, 1 - frac * frac)) * rx * 0.82;
                ctx.beginPath();
                ctx.moveTo(cx - span, gy);
                if (typeof ctx.quadraticCurveTo === 'function') {
                    ctx.quadraticCurveTo(cx, gy + ry * 0.12, cx + span, gy);
                } else {
                    ctx.lineTo(cx + span, gy);
                }
                ctx.stroke();
            }
        } else if (motif === 'snow') {
            // 5面: 空洞内周から内側へ突き出す凍てついた骨牙・氷棘リング（ロートーン）
            const fangs = 14;
            ctx.strokeStyle = darkLine;
            ctx.lineWidth = 1.6;
            for (let i = 0; i < fangs; i++) {
                const ang = (i / fangs) * Math.PI * 2;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(ang) * rx * 0.92, cy + Math.sin(ang) * ry * 0.92);
                ctx.lineTo(cx + Math.cos(ang) * rx * 0.72, cy + Math.sin(ang) * ry * 0.72);
                ctx.stroke();
            }
        } else if (motif === 'fog') {
            // 6面: 工場ダクト内周の歯車ノッチ＋奥に垂れる暗い工業ホース束
            const teeth = 18;
            ctx.strokeStyle = darkLine;
            ctx.lineWidth = 2.0;
            for (let i = 0; i < teeth; i++) {
                const ang = (i / teeth) * Math.PI * 2;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(ang) * rx * 0.95, cy + Math.sin(ang) * ry * 0.95);
                ctx.lineTo(cx + Math.cos(ang) * rx * 0.80, cy + Math.sin(ang) * ry * 0.80);
                ctx.stroke();
            }
            ctx.lineWidth = 2.2;
            for (const drop of [0.35, 0.56]) {
                ctx.beginPath();
                ctx.moveTo(cx - rx * 0.72, cy + ry * 0.12);
                if (typeof ctx.quadraticCurveTo === 'function') {
                    ctx.quadraticCurveTo(cx, cy + ry * drop, cx + rx * 0.72, cy + ry * 0.12);
                } else {
                    ctx.lineTo(cx + rx * 0.72, cy + ry * 0.12);
                }
                ctx.stroke();
            }
        } else if (motif === 'machine') {
            // 7面: ギーガー調の極致 — 内周の細密な脊椎歯リング＋奥へ垂れる多重生体ケーブル網
            const teeth = 24;
            ctx.strokeStyle = darkLine;
            ctx.lineWidth = 2.2;
            for (let i = 0; i < teeth; i++) {
                const ang = (i / teeth) * Math.PI * 2;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(ang) * rx * 0.96, cy + Math.sin(ang) * ry * 0.96);
                ctx.lineTo(cx + Math.cos(ang) * rx * 0.78, cy + Math.sin(ang) * ry * 0.78);
                ctx.stroke();
            }
            // 内リング沿いの極淡エッジで歯の凹凸をロートーンのまま浮かせる
            ctx.strokeStyle = withAlpha(innerGlow || '#38B6FF', 0.08);
            ctx.lineWidth = 0.8;
            for (let i = 0; i < teeth; i += 2) {
                const ang = (i / teeth) * Math.PI * 2;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(ang) * rx * 0.92, cy + Math.sin(ang) * ry * 0.92);
                ctx.lineTo(cx + Math.cos(ang) * rx * 0.80, cy + Math.sin(ang) * ry * 0.80);
                ctx.stroke();
            }
            // 空洞の奥を這う生体ケーブル（ロートーン暗部）
            ctx.strokeStyle = darkLine;
            ctx.lineWidth = 2.6;
            for (const [y0f, dip] of [[-0.22, 0.25], [0.05, 0.48], [0.26, 0.68]]) {
                ctx.beginPath();
                ctx.moveTo(cx - rx * 0.82, cy + ry * y0f);
                if (typeof ctx.quadraticCurveTo === 'function') {
                    ctx.quadraticCurveTo(cx, cy + ry * dip, cx + rx * 0.82, cy + ry * y0f);
                } else {
                    ctx.lineTo(cx + rx * 0.82, cy + ry * y0f);
                }
                ctx.stroke();
            }
        }
    }

    // 6) 各面のデザイン構成に合わせた控えめな空洞内モチーフ
    if (motif === 'mine') {
        // 1面: 自然洞窟天井の小さな鍾乳石シルエット（人工感を出さない）
        ctx.fillStyle = lerpColor(voidColor, '#000000', 0.45);
        for (const [ox, len] of [[-0.28, 0.36], [0.16, 0.46]]) {
            const sx = cx + rx * ox;
            const sy = cy - ry * 0.72;
            ctx.beginPath();
            ctx.moveTo(sx - 2.6, sy);
            ctx.lineTo(sx + 2.6, sy);
            ctx.lineTo(sx, sy + ry * len);
            ctx.closePath();
            ctx.fill();
        }
    } else if (motif === 'orb' && typeof ctx.arc === 'function') {
        // 2面: 自然岩の窪みに抱かれた休眠 Orb 球体
        const or = Math.min(rx, ry) * 0.54;
        ctx.fillStyle = lerpColor(voidColor, '#090612', 0.70);
        ctx.beginPath();
        ctx.arc(cx, cy + ry * 0.08, or, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = withAlpha(innerGlow || '#A86BE8', 0.20);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(cx, cy + ry * 0.08, or * 0.84, Math.PI * 1.1, Math.PI * 1.85);
        ctx.stroke();
    } else if (motif === 'town') {
        // 3面: 空洞の奥に覗く遠方の地下町シルエット＋極小の窓明かり
        const baseY = cy + ry * 0.62;
        const bldgColor = lerpColor(voidColor, '#000000', 0.48);
        const offsets = [-0.46, -0.14, 0.20];
        const heights = [0.52, 0.78, 0.46];
        for (let k = 0; k < 3; k++) {
            const bw = rx * 0.28;
            const bh = ry * heights[k];
            const bx = cx + rx * offsets[k];
            ctx.fillStyle = bldgColor;
            ctx.fillRect(bx, baseY - bh, bw, bh);
            ctx.fillStyle = withAlpha(innerGlow || '#E6B458', 0.22);
            ctx.fillRect(bx + bw * 0.32, baseY - bh * 0.68, 2.2, 2.6);
        }
    } else if (motif === 'wet') {
        // 4面: 地底水面の水平反射
        ctx.strokeStyle = withAlpha(innerGlow || '#2AE8D8', 0.16);
        ctx.lineWidth = 1.1;
        for (let k = 0; k < 2; k++) {
            const wy = cy + ry * (0.42 + k * 0.18);
            const hw = rx * (0.58 - k * 0.16);
            ctx.beginPath();
            ctx.moveTo(cx - hw, wy);
            ctx.lineTo(cx + hw, wy);
            ctx.stroke();
        }
    } else if (motif === 'snow') {
        // 5面: 空洞上縁から垂れる氷柱シルエット
        ctx.fillStyle = withAlpha(innerGlow || '#C4F0FF', 0.12);
        for (let k = -1; k <= 1; k++) {
            const ix = cx + k * rx * 0.34;
            const iy = cy - ry * 0.76 + Math.abs(k) * ry * 0.14;
            const ilen = ry * (k === 0 ? 0.56 : 0.36);
            ctx.beginPath();
            ctx.moveTo(ix - 3.6, iy);
            ctx.lineTo(ix + 3.6, iy);
            ctx.lineTo(ix, iy + ilen);
            ctx.closePath();
            ctx.fill();
        }
    } else if (motif === 'fog') {
        // 6面: 工場ダクトの排気羽根ハブ
        const hubR = Math.min(rx, ry) * 0.25;
        ctx.fillStyle = lerpColor(voidColor, '#000000', 0.50);
        if (typeof ctx.arc === 'function') {
            ctx.beginPath();
            ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.strokeStyle = withAlpha(innerGlow || '#B8C8DC', 0.14);
        ctx.lineWidth = 1.2;
        traceCavity(hubR, hubR, -0.6, -0.6);
        ctx.stroke();
    } else if (motif === 'machine' && typeof ctx.arc === 'function') {
        // 7面: 巨大な生体機械リアクターの中枢コアリング
        const rr = Math.min(rx, ry) * 0.40;
        ctx.fillStyle = lerpColor(voidColor, '#040814', 0.72);
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(42, 68, 112, 0.52)';
        ctx.lineWidth = 4.4;
        ctx.beginPath();
        ctx.arc(cx, cy, rr * 1.18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = withAlpha(innerGlow || '#38B6FF', 0.22);
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(cx, cy, rr * 0.74, 0, Math.PI * 2);
        ctx.stroke();
    }

    // 7) 内壁の深い上縁シャドウ（穴の厚みを強調）
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.56)';
    ctx.lineWidth = 2.6;
    traceCavity(rx - 1, ry - 1, 1.0, 1.4);
    ctx.stroke();
}

/**
 * 横方向へうねりながら画面全幅を横断する「自然岩盤地層 → ギーガー調機械脊椎リブ帯」を1本描く。
 * bioMorph が低い1〜2面ではゴツゴツした自然な岩盤棚・斜めの岩割れ目になり、
 * 後半面ほど密な蛇腹節と中央コンジット線を持つ生体機械リブ帯へ変貌する。
 */
export function drawSculptedVaultSpine(ctx, rng, width, centerY, thickness, colors, accent, opts = {}) {
    const { rockDark, rockLight } = colors;
    const step = 20;
    const count = Math.ceil(width / step) + 1;
    const archSpan = opts.archSpan ?? 170;
    const waveAmp = opts.waveAmp ?? 16;
    const skewSlope = opts.skewSlope ?? 0;
    const isSnow = Boolean(opts.isSnow);
    const isMachine = Boolean(opts.isMachine);
    const bioMorph = opts.bioMorph ?? 0.5;
    const ribSpacing = opts.spineRibSpacing ?? 32;
    const detailLevel = opts.detailLevel ?? 3;
    const phase = rng.next() * Math.PI * 2;

    const naturalRough = Math.max(0, 1 - bioMorph * 1.6);
    const topYs = new Array(count);
    const botYs = new Array(count);
    for (let i = 0; i < count; i++) {
        const x = i * step;
        const archPhase = (x / archSpan) * Math.PI * 2 + phase;
        const pinch = 0.62 + 0.38 * Math.cos(archPhase);
        const swell = Math.sin(archPhase * 0.5) * waveAmp + Math.sin(x * 0.023 + phase) * (10 * naturalRough);
        const slope = skewSlope !== 0 ? Math.sin((x / archSpan) * Math.PI) * skewSlope : 0;
        const halfT = thickness * 0.5 * pinch;
        const jitterAmp = isMachine ? 0.9 : (1.6 + naturalRough * 5.2);
        const jitter = (rng.next() - 0.5) * jitterAmp;
        topYs[i] = centerY + swell + slope - halfT + jitter;
        botYs[i] = centerY + swell + slope + halfT + jitter * 0.8;
    }

    const trace = () => {
        ctx.beginPath();
        ctx.moveTo(0, topYs[0]);
        for (let i = 1; i < count; i++) ctx.lineTo(i * step, topYs[i]);
        for (let i = count - 1; i >= 0; i--) ctx.lineTo(i * step, botYs[i]);
        ctx.closePath();
    };

    // 1) 本体ベース（rockDark 契約維持）
    ctx.fillStyle = rockDark;
    trace();
    ctx.fill();

    // 2) 立体シェーディング
    ctx.save();
    trace();
    if (typeof ctx.clip === 'function') ctx.clip();

    if (typeof ctx.createLinearGradient === 'function') {
        const g = ctx.createLinearGradient(0, centerY - thickness, 0, centerY + thickness);
        g.addColorStop(0.0, withAlpha(rockLight, 0.45));
        g.addColorStop(0.28, withAlpha(rockLight, 0.14));
        g.addColorStop(0.62, 'rgba(0, 0, 0, 0)');
        g.addColorStop(1.0, 'rgba(0, 2, 8, 0.54)');
        ctx.fillStyle = g;
        ctx.fillRect(0, centerY - thickness - waveAmp - 26, width, (thickness + waveAmp) * 2 + 52);
    }

    // 上縁のハイライト帯（rockLight 契約維持）
    const hiColor = isSnow ? lerpColor(rockLight, '#FFFFFF', 0.04) : rockLight;
    ctx.fillStyle = hiColor;
    ctx.beginPath();
    ctx.moveTo(0, topYs[0]);
    for (let i = 1; i < count; i++) ctx.lineTo(i * step, topYs[i]);
    for (let i = count - 1; i >= 0; i--) {
        ctx.lineTo(i * step, topYs[i] + 3.2 + Math.sin(i * 0.5) * 1.4);
    }
    ctx.closePath();
    ctx.fill();

    if (bioMorph < 0.25) {
        // 1〜2面（自然岩盤）: 規則的な蛇腹ではなく、不規則な斜めの岩層クラックを控えめに刻む
        ctx.strokeStyle = 'rgba(0, 2, 6, 0.34)';
        ctx.lineWidth = 1.4;
        for (let x = 38; x < width; x += 68) {
            const ox = x + (rng.next() - 0.5) * 24;
            const idx = Math.min(count - 1, Math.max(0, Math.round(ox / step)));
            const y0 = topYs[idx];
            const y1 = botYs[idx];
            const slant = (rng.next() - 0.5) * 22;
            ctx.beginPath();
            ctx.moveTo(ox, y0);
            ctx.lineTo(ox + slant * 0.5, (y0 + y1) * 0.5);
            ctx.lineTo(ox + slant, y1);
            ctx.stroke();
        }
    } else {
        // 3面〜7面: 段階的に密になっていくギーガー調の横節（蛇腹・機械脊椎）
        ctx.strokeStyle = 'rgba(0, 2, 6, 0.36)';
        ctx.lineWidth = detailLevel >= 6 ? 1.9 : 1.4;
        for (let x = ribSpacing * 0.5; x < width; x += ribSpacing) {
            const idx = Math.min(count - 1, Math.round(x / step));
            const y0 = topYs[idx];
            const y1 = botYs[idx];
            const bend = isMachine ? 3 : 6;
            ctx.beginPath();
            ctx.moveTo(x, y0);
            if (typeof ctx.quadraticCurveTo === 'function') {
                ctx.quadraticCurveTo(x + bend, (y0 + y1) * 0.5, x, y1);
            } else {
                ctx.lineTo(x + bend, (y0 + y1) * 0.5);
                ctx.lineTo(x, y1);
            }
            ctx.stroke();

            if (detailLevel >= 3) {
                ctx.strokeStyle = withAlpha(accent.glow, 0.045 + detailLevel * 0.009);
                ctx.lineWidth = 0.85;
                ctx.beginPath();
                ctx.moveTo(x - 1.5, y0 + 2);
                ctx.lineTo(x - 1.5 + bend * 0.6, (y0 + y1) * 0.5);
                ctx.lineTo(x - 1.5, y1 - 2);
                ctx.stroke();
                ctx.strokeStyle = 'rgba(0, 2, 6, 0.36)';
                ctx.lineWidth = detailLevel >= 6 ? 1.9 : 1.4;
            }
        }
    }

    // 後半面（5〜7面）: リブ帯の中央を走る生体機械コンジット線＋脊椎ビーズ節（おどろおどろしい細密感）
    if (detailLevel >= 5) {
        ctx.strokeStyle = 'rgba(0, 2, 6, 0.48)';
        ctx.lineWidth = detailLevel >= 7 ? 2.8 : 2.0;
        ctx.beginPath();
        for (let i = 0; i < count; i++) {
            const my = (topYs[i] + botYs[i]) * 0.5;
            if (i === 0) ctx.moveTo(0, my);
            else ctx.lineTo(i * step, my);
        }
        ctx.stroke();

        if (detailLevel >= 6) {
            ctx.fillStyle = 'rgba(0, 0, 4, 0.52)';
            const beadStep = detailLevel >= 7 ? 16 : 24;
            for (let x = beadStep * 0.5; x < width; x += beadStep) {
                const idx = Math.min(count - 1, Math.round(x / step));
                const my = (topYs[idx] + botYs[idx]) * 0.5;
                ctx.fillRect(x - 2, my - 2.5, 4, 5);
            }
        }
    }

    ctx.restore();

    // 1〜2面の自然岩盤棚: 下縁から控えめな鍾乳石を不規則に垂らして自然洞窟らしさを高める
    if (bioMorph < 0.22) {
        ctx.fillStyle = rockDark;
        for (let i = 2; i < count - 2; i += 3) {
            if (rng.next() < 0.52) continue;
            const sx = i * step + (rng.next() - 0.5) * 10;
            const sy = botYs[i] - 2;
            const slen = 8 + rng.next() * 16;
            const sw = 2.6 + rng.next() * 2.8;
            ctx.beginPath();
            ctx.moveTo(sx - sw, sy);
            ctx.lineTo(sx + sw, sy);
            ctx.lineTo(sx + (rng.next() - 0.5) * 2, sy + slen);
            ctx.closePath();
            ctx.fill();
        }
    }

    // 上端のごく淡い大気リム
    ctx.strokeStyle = withAlpha(accent.glow, isSnow ? 0.14 : 0.08);
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(0, topYs[0] + 0.5);
    for (let i = 1; i < count; i++) ctx.lineTo(i * step, topYs[i] + 0.5);
    ctx.stroke();

    return {
        centerY,
        topAt: (x) => topYs[Math.max(0, Math.min(count - 1, Math.round(x / step)))],
        botAt: (x) => botYs[Math.max(0, Math.min(count - 1, Math.round(x / step)))],
    };
}
