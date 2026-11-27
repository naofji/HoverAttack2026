// ============================================
// HUD - Head-Up Display
// ============================================
//
// 本体に残しているのは draw()（何をどの順で重ねるかの唯一の記述）と、main.js が別の面で呼ぶ
// drawCarrierArrow() だけ。各ゾーンと警報は ui/hud/ の層（ScreenRenderer と同じ
// Object.assign(HUD.prototype, ...) 方式。2026-11-25 に分けた）、寸法は ui/hud/layout.js。
// 層どうしで名前が重なると黙って上書きされるので tests/hud-mixins.test.js が縛っている。

import {
    HUD_TOP_HEIGHT,
    HUD_FONT, HUD_BG_COLOR,
    PLAYER_MAX_HP, CARRIER_MAX_HP,
    CARRIER_ARROW_ALPHA,
} from '../utils/Constants.js';
import { hudZones, HUD_ROW1_Y, HUD_ROW2_Y, SLOT_INSET } from './hud/layout.js';
import { HudAlerts } from './hud/alerts.js';
import { HudWeapons } from './hud/weapons.js';
import { HudUnits } from './hud/units.js';
import { HudStatus } from './hud/status.js';

// テストが今までどおり HUD.js から読めるように
export { HUD_MIN_WIDTH, HUD_BUFF_TICK_COLOR, HUD_HP_DAMAGE_COLOR, BUFF_SPECS } from './hud/layout.js';

/**
 * 母艦の方向を示す矢印の画面座標。表示されないときは null。
 * ミニマップが矢印を隠さないよう、避ける対象としても使う（ScreenRenderer.drawMiniMap）。
 *
 * Crosshair.js の crosshairScreenPos() と同じ理由で切り出した: 避ける位置と
 * 実際に描かれる位置が食い違うと意味が無いため、_drawCarrierArrow() もこの
 * 関数を呼ぶ形にして、計算を二重に持たないようにしている。
 *
 * @param {object} game
 * @returns {{x:number, y:number, angle:number}|null}
 */
export function carrierArrowScreenPos(game) {
    const player = game.player;
    const carrier = game.carrier;

    if (!carrier || !carrier.alive) return null;
    if (player && player.docked) return null;

    const cam = game.camera;
    const w = game.canvas.width;
    const h = game.canvas.height;
    const cx = carrier.x + carrier.width / 2;
    const cy = carrier.y + carrier.height / 2;
    const isOffScreen =
        cx < cam.x ||
        cx > cam.x + w ||
        cy < cam.y ||
        cy > cam.y + h;

    if (!isOffScreen) return null;

    const screenCenterX = cam.x + w / 2;
    const screenCenterY = cam.y + h / 2;
    const angle   = Math.atan2(cy - screenCenterY, cx - screenCenterX);
    const radiusX = (w / 2) - 30;
    const radiusY = (h / 2) - HUD_TOP_HEIGHT - 10;
    const x = w / 2 + Math.cos(angle) * radiusX;
    const y = h / 2 + Math.sin(angle) * radiusY;

    return { x, y, angle };
}

export class HUD {
    constructor(game) {
        this.game = game;
        this._gradCtx = null;
        this._gradW = 0;
        this._bgGrad = null;
        this._sepGrad = null;
    }

    _ensureBarGradients(ctx, w) {
        if (this._gradCtx === ctx && this._gradW === w) return;
        this._gradCtx = ctx;
        this._gradW = w;
        const bgGrad = ctx.createLinearGradient(0, 0, 0, HUD_TOP_HEIGHT);
        bgGrad.addColorStop(0, 'rgba(9, 17, 34, 0.94)');
        bgGrad.addColorStop(0.85, 'rgba(6, 12, 24, 0.88)');
        bgGrad.addColorStop(1, 'rgba(4, 9, 18, 0.94)');
        this._bgGrad = bgGrad;

        const sepGrad = ctx.createLinearGradient(0, 0, w, 0);
        sepGrad.addColorStop(0, 'rgba(46, 230, 255, 0.12)');
        sepGrad.addColorStop(0.25, 'rgba(46, 230, 255, 0.50)');
        sepGrad.addColorStop(0.75, 'rgba(46, 230, 255, 0.50)');
        sepGrad.addColorStop(1, 'rgba(46, 230, 255, 0.12)');
        this._sepGrad = sepGrad;
    }

    draw(ctx) {
        const player = this.game.player;
        const carrier = this.game.carrier;
        const w = this.game.canvas.width;

        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';

        // ====== Background（2020年代タクティカル・グラス帯） ======
        if (typeof ctx.createLinearGradient === 'function') {
            this._ensureBarGradients(ctx, w);
            ctx.fillStyle = this._bgGrad;
        } else {
            ctx.fillStyle = HUD_BG_COLOR;
        }
        ctx.fillRect(0, 0, w, HUD_TOP_HEIGHT);
        // 上端の繊細なグロスハイライト
        ctx.fillStyle = 'rgba(120, 215, 255, 0.08)';
        ctx.fillRect(0, 0, w, 1);
        ctx.font = HUD_FONT;

        const z = hudZones(w);

        // ====== 機体 ======
        this._drawUnitHpBar(ctx, player,  PLAYER_MAX_HP,  'ATTACKER', z.units, HUD_ROW1_Y);
        this._drawUnitHpBar(ctx, carrier, CARRIER_MAX_HP, 'CARRIER',  z.units, HUD_ROW2_Y);
        this._drawRepairKitIcons(ctx, player, HUD_ROW2_Y, z.units);

        // ====== 武装 ======
        this._drawWeaponSlots(ctx, player, HUD_ROW1_Y, z.weapons);
        this._drawGauges(ctx, player, HUD_ROW2_Y, z.weapons + SLOT_INSET);

        // ====== ステータス ======
        this._drawStatus(ctx, z, w);

        this._drawDebugInvincibleBadge(ctx, w, HUD_ROW1_Y);
        // 母艦の方向矢印はここでは描かない。ミニマップより上の面に出したいため、
        // main.js が _drawOverlays(ミニマップ)の後に drawCarrierArrow() を呼ぶ。

        // Separator line（シアン発光トリム）
        if (typeof ctx.createLinearGradient === 'function') {
            ctx.strokeStyle = this._sepGrad;
        } else {
            ctx.strokeStyle = '#2EE6FF';
        }
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, HUD_TOP_HEIGHT - 0.5);
        ctx.lineTo(w, HUD_TOP_HEIGHT - 0.5);
        ctx.stroke();

        this._drawCruiseMissileWarning(ctx, w);

        // --- Carrier Alerts ---
        this._drawCarrierDamageAlert(ctx, w);
        this._drawProximityAlert(ctx, w);
        this._drawBaseEmergencyAlert(ctx, w);

        ctx.restore();
    }

    // ------------------------------------------
    // Off-screen carrier direction indicator
    // ------------------------------------------
    // 公開メソッド: main.js がミニマップ(_drawOverlays)より後に呼ぶ
    // （ミニマップより上の面に矢印を出すため）。座標はすべて
    // carrierArrowScreenPos(this.game) から取れるので、player/carrier/w の
    // 引数は不要（前回のリファクタで実質未使用になっていたぶんを整理）。
    drawCarrierArrow(ctx) {
        const pos = carrierArrowScreenPos(this.game);
        if (!pos) return;

        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(pos.angle);
        // ミニマップより上の面に描くため、不透明のままだと下のミニマップを
        // 塗りつぶす。restore() で自動的に元へ戻るのでここで薄くする。
        // shadowBlur は毎フレームのブラーコストが高いため、太い半透明縁で光彩を代替する。
        ctx.globalAlpha = CARRIER_ARROW_ALPHA;
        ctx.beginPath();
        ctx.moveTo( 12,  0);   // Tip
        ctx.lineTo( -8,  9);   // Bottom left
        ctx.lineTo( -3,  0);   // Inner indent
        ctx.lineTo( -8, -9);   // Top left
        ctx.closePath();
        ctx.strokeStyle = 'rgba(255, 185, 48, 0.42)';
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.fillStyle = '#FFFF00';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
    }
}

Object.assign(HUD.prototype, HudAlerts, HudWeapons, HudUnits, HudStatus);
