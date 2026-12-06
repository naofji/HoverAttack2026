// ============================================
// Crosshair - Mouse aiming reticle
// ============================================

import {
    COLOR_CROSSHAIR, HUD_TOP_HEIGHT, HUD_BOTTOM_HEIGHT,
    LEAD_MARKER_MIN_OFFSET, LEAD_MARKER_RADIUS, LEAD_MARKER_DASH,
    CROSSHAIR_MG_SPREAD_PX_PER_RAD, CROSSHAIR_MG_SPREAD_MAX_PX, CROSSHAIR_MG_BLOOM_EASE,
} from '../utils/Constants.js';
import { nextMgShotIndex, mgMoveRatio, mgShotSpread } from '../utils/mgSpread.js';
import { UI } from './theme.js';

/**
 * 現在のマシンガンばらつき幅（rad）に応じた照準の広がり量（px）を返す。
 * ミサイル選択中・ドッキング中・死亡中は 0（引き締まった基準照準のまま）。
 * 発射側（CombatActions._fireMachineGun）と完全に同じ mgSpread 関数を参照することで、
 * 見た目の広がりと実際の弾の散り具合が必ず一致する。
 */
export function crosshairMgSpreadPx(player) {
    if (!player || player.currentWeapon !== 'mg' || player.alive === false || player.docked) {
        return 0;
    }
    const shot = nextMgShotIndex(player.mgStreak || 0, player.mgSinceShot ?? Infinity);
    const spreadRad = mgShotSpread(shot, mgMoveRatio(player));
    return Math.min(CROSSHAIR_MG_SPREAD_MAX_PX, spreadRad * CROSSHAIR_MG_SPREAD_PX_PER_RAD);
}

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
    const clampedLeft = mx < minX;
    const clampedRight = mx > maxX;
    const clampedUp = my < minY;
    const clampedDown = my > maxY;

    if (clampedLeft) mx = minX;
    if (clampedRight) mx = maxX;
    if (clampedUp) my = minY;
    if (clampedDown) my = maxY;

    return { x: mx, y: my, clampedLeft, clampedRight, clampedUp, clampedDown };
}

export class Crosshair {
    constructor(game) {
        this.game = game;
        this._displayBloom = null;
    }

    draw(ctx) {
        const input = this.game.input;
        const player = this.game.player;
        // 解除中は「効いていない」ので、赤い照準にも AUTO ラベルにもしない
        const autoAimPaused = !!(player && player.autoAimPaused && player.autoAimTimer > 0);
        const autoAimActive = !!(player && player.autoAimTimer > 0) && !autoAimPaused;
        const autoAimTarget = this.game.autoAimTarget;

        const { x: mx, y: my, clampedLeft, clampedRight, clampedUp, clampedDown } = crosshairScreenPos(this.game);

        // マシンガン選択時は現在のばらつき幅（静止／移動／連射反動）に応じて照準を滑らかに開閉する
        const targetBloom = crosshairMgSpreadPx(player);
        if (this._displayBloom === null || Math.abs(targetBloom - this._displayBloom) < 0.05) {
            this._displayBloom = targetBloom;
        } else {
            this._displayBloom += (targetBloom - this._displayBloom) * CROSSHAIR_MG_BLOOM_EASE;
        }
        const bloom = this._displayBloom;

        const armLen = 9;
        const gap = 3 + bloom;
        const size = gap + armLen;

        // 色の優先順位: スナップ中/オートエイム有効(赤) > ロックオン(ピュアイエロー) > 通常(高視認性イエロー)
        const isSnapping = !!autoAimTarget;
        const color = (isSnapping || autoAimActive) ? '#FF3300' : (input.crosshairLocked ? '#FFFF00' : COLOR_CROSSHAIR);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = (isSnapping || input.crosshairLocked) ? 2.2 : 1.5;
        ctx.shadowColor = color;
        ctx.shadowBlur = (isSnapping || input.crosshairLocked) ? 10 : 6;

        ctx.beginPath();
        if (isSnapping || input.crosshairLocked) {
            const r = 15 + bloom * 0.85; // corner radius（ばらつきに応じて外枠も広がる）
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
                const r0 = 8 + bloom * 0.65;
                const r1 = 12 + bloom * 0.65;
                ctx.moveTo(mx + Math.cos(a) * r0, my + Math.sin(a) * r0);
                ctx.lineTo(mx + Math.cos(a) * r1, my + Math.sin(a) * r1);
            }
            ctx.stroke();
            ctx.globalAlpha = 1;
        } else {
            // Horizontal lines（ばらつきが大きいほど中心から外側へ開く）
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

            // 繊細な斜めコーナーティック（arc を使わずシャープなSFレティクルに。ばらつきに連動して開く）
            const cOut = 9 + bloom;
            const cLen = 2 + Math.min(3, bloom * 0.12);
            ctx.lineWidth = 1;
            ctx.globalAlpha = 0.55;
            ctx.beginPath();
            for (const sx of [-1, 1]) {
                for (const sy of [-1, 1]) {
                    ctx.moveTo(mx + sx * (cOut - cLen), my + sy * cOut);
                    ctx.lineTo(mx + sx * cOut, my + sy * cOut);
                    ctx.lineTo(mx + sx * cOut, my + sy * (cOut - cLen));
                }
            }
            ctx.stroke();

            // ばらつきが出ている間は拡散範囲を8角形の繊細な線分ゲージで示す（arc・setLineDash は使わない）
            if (bloom >= 2) {
                const ringR = gap;
                const segSpan = 0.22;
                ctx.lineWidth = 1;
                ctx.globalAlpha = Math.min(0.45, 0.20 + (bloom / CROSSHAIR_MG_SPREAD_MAX_PX) * 0.25);
                ctx.beginPath();
                for (let k = 0; k < 4; k++) {
                    const mid = (k * 0.5 + 0.25) * Math.PI;
                    const a0 = mid - segSpan;
                    const a1 = mid + segSpan;
                    ctx.moveTo(mx + Math.cos(a0) * ringR, my + Math.sin(a0) * ringR);
                    ctx.lineTo(mx + Math.cos(a1) * ringR, my + Math.sin(a1) * ringR);
                }
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
        }

        // Center dot（2x2 fillRect。lead-marker.test.js の中心検出と一致）
        ctx.fillStyle = color;
        ctx.fillRect(mx - 1, my - 1, 2, 2);
        ctx.restore();

        // リードマーカー（照準は敵に据えたまま、着弾予定地点だけを別に示す）
        this._drawLeadMarker(ctx, mx, my, color);

        // AUTO ラベル（オートエイム有効中のみ）／解除中は AUTO OFF
        const labelOffset = Math.max(12, size);
        if (autoAimActive) {
            ctx.save();
            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            ctx.fillStyle = '#FF3B5C';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText('AUTO', mx + labelOffset + 3, my - labelOffset + 2);
            ctx.restore();
        } else if (autoAimPaused) {
            // 右下に置くのは、真上・真横だと照準の線と重なって読みにくく、
            // 狙っている相手も隠すため。警告ではなく状態表示なので赤や点滅は使わない
            ctx.save();
            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            ctx.fillStyle = UI.dim;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText('AUTO OFF', mx + labelOffset + 3, my + labelOffset - 2);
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
                ctx.moveTo(mx, my);
                ctx.lineTo(mx - tw, my + th);
                ctx.lineTo(mx + tw, my + th);
                ctx.closePath();
                ctx.fill();
            }
            if (clampedDown) {
                // 頂点(mx, my)、底辺は上方へ伸びる ▼
                ctx.beginPath();
                ctx.moveTo(mx, my);
                ctx.lineTo(mx - tw, my - th);
                ctx.lineTo(mx + tw, my - th);
                ctx.closePath();
                ctx.fill();
            }
            if (clampedLeft) {
                // 頂点(mx, my)、底辺は右方へ伸びる ◀
                ctx.beginPath();
                ctx.moveTo(mx, my);
                ctx.lineTo(mx + th, my - tw);
                ctx.lineTo(mx + th, my + tw);
                ctx.closePath();
                ctx.fill();
            }
            if (clampedRight) {
                // 頂点(mx, my)、底辺は左方へ伸びる ▶
                ctx.beginPath();
                ctx.moveTo(mx, my);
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
