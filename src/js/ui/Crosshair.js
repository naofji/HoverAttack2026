// ============================================
// Crosshair - Mouse aiming reticle
// ============================================

import {
    COLOR_CROSSHAIR, HUD_TOP_HEIGHT, HUD_BOTTOM_HEIGHT,
    LEAD_MARKER_MIN_OFFSET, LEAD_MARKER_RADIUS, LEAD_MARKER_DASH,
} from '../utils/Constants.js';
import { UI } from './theme.js';

/**
 * クロスヘアが実際に描かれるスクリーン座標（クランプ後）を返す。
 *
 * Crosshair.draw() の 3分岐（オートエイム中／ロック中／マウス）＋ HUD 帯クランプ。
 * ミニマップが「クロスヘアが下に入ったら薄くなる」判定に同じ計算が要るので切り出してある
 * （計算を二重に持つと、判定する位置と描く位置がずれる）。元は隅を自動で避ける
 * 判定のためだったが、そちらは 2026-11-07 に撤去した。
 *
 * @param {object} game
 * @returns {{x:number, y:number, clampedLeft:boolean, clampedRight:boolean, clampedUp:boolean, clampedDown:boolean}}
 */
export function crosshairScreenPos(game) {
    const input = game.input;
    const camera = game.camera;
    const autoAimTarget = game.autoAimTarget;

    let mx, my;
    if (autoAimTarget) {
        // オートエイムスナップ中: 敵のスクリーン座標に表示
        mx = autoAimTarget.x - camera.x;
        my = autoAimTarget.y - camera.y;
    } else if (input.crosshairLocked) {
        mx = input.lockedWorldX - camera.x;
        my = input.lockedWorldY - camera.y;
    } else {
        mx = input.mouse.x;
        my = input.mouse.y;
    }

    // クランプ範囲
    const minX = 0;
    const maxX = game.canvas.width;
    const minY = HUD_TOP_HEIGHT;
    const maxY = game.canvas.height - HUD_BOTTOM_HEIGHT;

    // クランプされた方向を記録してから補正
    const clampedLeft  = mx < minX;
    const clampedRight = mx > maxX;
    const clampedUp    = my < minY;
    const clampedDown  = my > maxY;

    if (clampedLeft)  mx = minX;
    if (clampedRight) mx = maxX;
    if (clampedUp)    my = minY;
    if (clampedDown)  my = maxY;

    return { x: mx, y: my, clampedLeft, clampedRight, clampedUp, clampedDown };
}

export class Crosshair {
    constructor(game) {
        this.game = game;
    }

    draw(ctx) {
        const input = this.game.input;
        const player = this.game.player;
        // 解除中は「効いていない」ので、赤い照準にも AUTO ラベルにもしない
        const autoAimPaused = !!(player && player.autoAimPaused && player.autoAimTimer > 0);
        const autoAimActive = !!(player && player.autoAimTimer > 0) && !autoAimPaused;
        const autoAimTarget = this.game.autoAimTarget;

        const { x: mx, y: my, clampedLeft, clampedRight, clampedUp, clampedDown } = crosshairScreenPos(this.game);

        const size = 12;
        const gap = 3;

        // 色の優先順位: スナップ中/オートエイム有効 > ロックオン > 通常
        const isSnapping = !!autoAimTarget;
        const color = (isSnapping || autoAimActive) ? '#FF3300' : (input.crosshairLocked ? '#FFD644' : COLOR_CROSSHAIR);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = (isSnapping || input.crosshairLocked) ? 2.2 : 1.5;
        ctx.shadowColor = color;
        ctx.shadowBlur = (isSnapping || input.crosshairLocked) ? 10 : 6;

        ctx.beginPath();
        if (isSnapping || input.crosshairLocked) {
            const r = 15; // corner radius
            const l = 7;  // length of the L segment

            // Top-Left
            ctx.moveTo(mx - r, my - r + l);
            ctx.lineTo(mx - r, my - r);
            ctx.lineTo(mx - r + l, my - r);

            // Top-Right
            ctx.moveTo(mx + r - l, my - r);
            ctx.lineTo(mx + r, my - r);
            ctx.lineTo(mx + r, my - r + l);

            // Bottom-Right
            ctx.moveTo(mx + r, my + r - l);
            ctx.lineTo(mx + r, my + r);
            ctx.lineTo(mx + r - l, my + r);

            // Bottom-Left
            ctx.moveTo(mx - r + l, my + r);
            ctx.lineTo(mx - r, my + r);
            ctx.lineTo(mx - r, my + r - l);
            ctx.stroke();

            // 回転する戦術ダイヤモンド・ティック（線分で描き、リードマーカーの arc 検出と分離）
            const rot = (Date.now() * 0.003) % (Math.PI * 2);
            ctx.lineWidth = 1.2;
            ctx.globalAlpha = 0.72;
            ctx.beginPath();
            for (let k = 0; k < 4; k++) {
                const a = rot + k * (Math.PI / 2);
                const r0 = 8, r1 = 12;
                ctx.moveTo(mx + Math.cos(a) * r0, my + Math.sin(a) * r0);
                ctx.lineTo(mx + Math.cos(a) * r1, my + Math.sin(a) * r1);
            }
            ctx.stroke();
            ctx.globalAlpha = 1;
        } else {
            // Horizontal lines
            ctx.moveTo(mx - size, my);
            ctx.lineTo(mx - gap, my);
            ctx.moveTo(mx + gap, my);
            ctx.lineTo(mx + size, my);
            // Vertical lines
            ctx.moveTo(mx, my - size);
            ctx.lineTo(mx, my - gap);
            ctx.moveTo(mx, my + gap);
            ctx.lineTo(mx, my + size);
            ctx.stroke();

            // 繊細な斜めコーナーティック（arc を使わずシャープなSFレティクルに）
            ctx.lineWidth = 1;
            ctx.globalAlpha = 0.55;
            ctx.beginPath();
            for (const sx of [-1, 1]) {
                for (const sy of [-1, 1]) {
                    ctx.moveTo(mx + sx * 7, my + sy * 9);
                    ctx.lineTo(mx + sx * 9, my + sy * 9);
                    ctx.lineTo(mx + sx * 9, my + sy * 7);
                }
            }
            ctx.stroke();
            ctx.globalAlpha = 1;
        }

        // Center dot（2x2 fillRect。lead-marker.test.js の中心検出と一致）
        ctx.fillStyle = color;
        ctx.fillRect(mx - 1, my - 1, 2, 2);
        ctx.restore();

        // リードマーカー（照準は敵に据えたまま、着弾予定地点だけを別に示す）
        this._drawLeadMarker(ctx, mx, my, color);

        // AUTO ラベル（オートエイム有効中のみ）／解除中は AUTO OFF
        if (autoAimActive) {
            ctx.save();
            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            ctx.fillStyle = '#FF3B5C';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText('AUTO', mx + size + 3, my - size + 2);
            ctx.restore();
        } else if (autoAimPaused) {
            // 右下に置くのは、真上・真横だと照準の線と重なって読みにくく、
            // 狙っている相手も隠すため。警告ではなく状態表示なので赤や点滅は使わない
            ctx.save();
            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            ctx.fillStyle = UI.dim;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText('AUTO OFF', mx + size + 3, my + size - 2);
            ctx.restore();
        }

        // 画面外方向インジケーター（頂点をクロスヘア中心に合わせたパス三角形）
        if (clampedLeft || clampedRight || clampedUp || clampedDown) {
            ctx.save();
            ctx.fillStyle = color;
            const tw = 5; // 底辺の半幅
            const th = 9; // 三角形の高さ

            if (clampedUp) {
                // 頂点(mx, my)、底辺は下方へ伸びる ▲
                ctx.beginPath();
                ctx.moveTo(mx,      my);
                ctx.lineTo(mx - tw, my + th);
                ctx.lineTo(mx + tw, my + th);
                ctx.closePath();
                ctx.fill();
            }
            if (clampedDown) {
                // 頂点(mx, my)、底辺は上方へ伸びる ▼
                ctx.beginPath();
                ctx.moveTo(mx,      my);
                ctx.lineTo(mx - tw, my - th);
                ctx.lineTo(mx + tw, my - th);
                ctx.closePath();
                ctx.fill();
            }
            if (clampedLeft) {
                // 頂点(mx, my)、底辺は右方へ伸びる ◀
                ctx.beginPath();
                ctx.moveTo(mx,      my);
                ctx.lineTo(mx + th, my - tw);
                ctx.lineTo(mx + th, my + tw);
                ctx.closePath();
                ctx.fill();
            }
            if (clampedRight) {
                // 頂点(mx, my)、底辺は左方へ伸びる ▶
                ctx.beginPath();
                ctx.moveTo(mx,      my);
                ctx.lineTo(mx - th, my - tw);
                ctx.lineTo(mx - th, my + tw);
                ctx.closePath();
                ctx.fill();
            }
            ctx.restore();
        }

        ctx.lineWidth = 1;
    }

    /**
     * 着弾予定地点を戦闘機の HUD 風に示す。
     * 照準（敵の中心）から予測地点まで破線を引き、その先にリードサークルを描く。
     * 照準そのものは動かさないので、狙っている敵を見失わない。
     *
     * @param {number} tx 照準のスクリーン座標（＝ロック中の敵の中心）
     * @param {number} ty
     */
    _drawLeadMarker(ctx, tx, ty, color) {
        const lead = this.game.autoAimLeadPoint;
        const target = this.game.autoAimTarget;
        if (!lead || !target) return;

        const camera = this.game.camera;
        const lx = lead.x - camera.x;
        const ly = lead.y - camera.y;

        // ずれが小さいうちは出さない。止まっている敵に点が重なって見えるだけで、
        // むしろちらついて目障りになる
        if (Math.hypot(lx - tx, ly - ty) < LEAD_MARKER_MIN_OFFSET) return;

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;

        // 照準 → 予測地点の破線
        ctx.setLineDash(LEAD_MARKER_DASH);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(lx, ly);
        ctx.stroke();

        // 予測地点のリードサークル（破線は解除して実線で描く）
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(lx, ly, LEAD_MARKER_RADIUS, 0, Math.PI * 2);
        ctx.stroke();

        ctx.restore();
    }
}
