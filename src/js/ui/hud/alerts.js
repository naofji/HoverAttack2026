// ============================================
// HUD: 警報（巡航ミサイルの予告・母艦の被弾と接近・敵基地の緊急防衛）
// ============================================
//
// ui/HUD.js から切り出した（2026-11-25、中身は動かしただけ）。
// ScreenRenderer と同じく **Object.assign(HUD.prototype, ...) で混ぜる前提**の
// オブジェクトリテラルで、`this` は HUD を指す。

import {
    HUD_TOP_HEIGHT,
    CRUISE_MISSILE_WARNING_TIME,
} from '../../utils/Constants.js';

export const HudAlerts = {
    /**
     * 巡航ミサイルの発射予告（画面の下 3/4 に大きく点滅するハザード警告バナー＋カウントダウンバー）。
     * もとは draw() の中に直に書いてあった（2026-11-25 に他の警報と同じ置き場へ）。
     */
    _drawCruiseMissileWarning(ctx, w) {
        if (!this.game.base || !this.game.base.cruiseWarning) return;

        const timer = Math.max(0, this.game.base.cruiseMissileTimer || 0);
        const timerSec = Math.ceil(timer / 60);
        const frac = Math.max(0, Math.min(1, timer / CRUISE_MISSILE_WARNING_TIME));
        const now = Date.now();
        const flashOn = Math.floor(now / 150) % 2 === 0;
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.02);

        const centerX = w / 2;
        const centerY = this.game.canvas.height * 0.75;
        const bw = 640;
        const bh = 64;
        const bx = centerX - bw / 2;
        const by = centerY - bh / 2;
        const cut = 12;

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const traceBanner = () => {
            ctx.beginPath();
            ctx.moveTo(bx + cut, by);
            ctx.lineTo(bx + bw - cut, by);
            ctx.lineTo(bx + bw, by + cut);
            ctx.lineTo(bx + bw, by + bh - cut);
            ctx.lineTo(bx + bw - cut, by + bh);
            ctx.lineTo(bx + cut, by + bh);
            ctx.lineTo(bx, by + bh - cut);
            ctx.lineTo(bx, by + cut);
            ctx.closePath();
        };

        // 1) 外側の赤い警戒グロー枠
        ctx.fillStyle = `rgba(255, 24, 52, ${(0.12 + pulse * 0.16).toFixed(3)})`;
        ctx.fillRect(bx - 6, by - 4, bw + 12, bh + 8);

        // 2) タクティカル・クリムゾン警告バナー本体
        if (typeof ctx.createLinearGradient === 'function') {
            const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
            grad.addColorStop(0, flashOn ? 'rgba(92, 10, 24, 0.94)' : 'rgba(54, 6, 16, 0.90)');
            grad.addColorStop(0.5, 'rgba(34, 4, 12, 0.94)');
            grad.addColorStop(1, flashOn ? 'rgba(84, 8, 20, 0.94)' : 'rgba(42, 5, 13, 0.90)');
            ctx.fillStyle = grad;
        } else {
            ctx.fillStyle = 'rgba(58, 6, 16, 0.92)';
        }
        traceBanner();
        ctx.fill();

        // 3) 上下端をスクロールする斜めハザードストライプ
        const stripeH = 6;
        const stripePeriod = 22;
        const stripeOffset = (now * 0.06) % stripePeriod;
        ctx.fillStyle = flashOn ? 'rgba(255, 62, 82, 0.85)' : 'rgba(255, 168, 42, 0.65)';
        for (let sx = bx + cut - stripePeriod + stripeOffset; sx < bx + bw - cut; sx += stripePeriod) {
            const x0 = Math.max(bx + cut, sx);
            const x1 = Math.min(bx + bw - cut, sx + 10);
            if (x1 <= x0) continue;
            ctx.fillRect(x0, by + 2, x1 - x0, stripeH);
            ctx.fillRect(x0, by + bh - stripeH - 2, x1 - x0, stripeH);
        }

        // 4) 発光ボーダー＆四隅の強調コーナーブラケット
        ctx.shadowColor = '#FF1E42';
        ctx.shadowBlur = flashOn ? 18 : 8;
        ctx.strokeStyle = flashOn ? '#FF4864' : '#CC1E38';
        ctx.lineWidth = flashOn ? 2.5 : 1.8;
        traceBanner();
        ctx.stroke();

        // 5) 警告テキスト（常に読めるコントラストを保ちつつ激しく明滅）
        ctx.fillStyle = flashOn ? '#FFFFFF' : '#FF8A9A';
        ctx.font = 'bold 21px "Orbitron", "JetBrains Mono", monospace';
        ctx.fillText(`⚠️ WARNING: CRUISE MISSILE LAUNCH IN T-${timerSec}... ⚠️`, centerX, centerY - 5);

        // 6) 発射カウントダウン・プログレスバー
        ctx.shadowBlur = 0;
        const barW = bw - 64;
        const barH = 5;
        const barX = centerX - barW / 2;
        const barY = by + bh - 17;
        ctx.fillStyle = 'rgba(255, 36, 62, 0.22)';
        ctx.fillRect(barX, barY, barW, barH);
        const fillW = barW * frac;
        if (fillW > 0) {
            ctx.fillStyle = flashOn ? '#FF3858' : '#FF8833';
            ctx.fillRect(barX, barY, fillW, barH);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(barX + Math.max(0, fillW - 3), barY - 1, 3, barH + 2);
        }

        ctx.restore();
    },

    _drawBaseEmergencyAlert(ctx, w) {
        if (!this.game.baseEmergencyAlert) return;

        // Stop blinking after a handful of cycles so the warning doesn't
        // stay visually noisy for the rest of the (possibly long) alert.
        const BLINK_PERIOD_MS = 400; // 200ms on + 200ms off
        const MAX_BLINKS = 10;
        const startTime = this.game.baseEmergencyAlertStartTime || Date.now();
        const elapsed = Date.now() - startTime;
        if (elapsed >= BLINK_PERIOD_MS * MAX_BLINKS) return;
        if (Math.floor(elapsed / 200) % 2 !== 0) return; // Blink

        const centerX = w / 2;
        const centerY = this.game.canvas.height * 0.35;
        const boxW = 680;
        const boxH = 50;
        const textPadding = 24; // keep text clear of the box border

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(centerX - boxW / 2, centerY - boxH / 2, boxW, boxH);

        ctx.strokeStyle = '#FF0000';
        ctx.lineWidth = 2;
        ctx.strokeRect(centerX - boxW / 2, centerY - boxH / 2, boxW, boxH);

        // Shrink the font until the text fits inside the box, so the
        // warning never overflows its frame.
        const text = 'WARNING: ENEMY BASE UNDER ATTACK! DEFENSE MODE ACTIVATED!';
        const maxTextW = boxW - textPadding * 2;
        let fontSize = 20;
        ctx.font = `bold ${fontSize}px "Space Mono", monospace`;
        while (fontSize > 10 && ctx.measureText(text).width > maxTextW) {
            fontSize--;
            ctx.font = `bold ${fontSize}px "Space Mono", monospace`;
        }

        ctx.fillStyle = '#FF0000';
        ctx.fillText(text, centerX, centerY);
        ctx.restore();
    },

    _drawProximityAlert(ctx, w) {
        // Yellow alert if enemies/bullets are near carrier
        if (!this.game.proximityAlertActive) return;

        // Don't show yellow if red damage alert is active (red has priority)
        if (this.game.carrier && this.game.carrier.damageTimer > 0) return;

        const carrier = this.game.carrier;
        const cam = this.game.camera;
        const screenX = carrier.x - cam.x;
        const screenW = w;
        const screenH = this.game.canvas.height;

        // Pulsing yellow — same timing style as damage alert
        const alpha = Math.sin(Date.now() / 120) * 0.35 + 0.45;
        ctx.fillStyle = `rgba(255, 220, 0, ${alpha})`;

        const thickness = 10;

        if (screenX + carrier.width < 0) {
            // Carrier is to the left of the screen
            ctx.fillRect(0, HUD_TOP_HEIGHT, thickness, screenH);
        } else if (screenX > screenW) {
            // Carrier is to the right of the screen
            ctx.fillRect(screenW - thickness, HUD_TOP_HEIGHT, thickness, screenH);
        } else {
            // Carrier is visible on screen: full border
            ctx.fillRect(0, HUD_TOP_HEIGHT, screenW, thickness); // Top
            ctx.fillRect(0, screenH - thickness, screenW, thickness); // Bottom
            ctx.fillRect(0, HUD_TOP_HEIGHT, thickness, screenH); // Left
            ctx.fillRect(screenW - thickness, HUD_TOP_HEIGHT, thickness, screenH); // Right
        }
    },

    _drawCarrierDamageAlert(ctx, w) {
        const carrier = this.game.carrier;
        if (!carrier || carrier.damageTimer <= 0) return;

        const cam = this.game.camera;
        const screenX = carrier.x - cam.x;
        const screenW = w;
        const screenH = this.game.canvas.height;

        // Pulse intensity
        const alpha = (Math.sin(Date.now() / 100) * 0.4 + 0.5) * (carrier.damageTimer / 60);
        ctx.fillStyle = `rgba(255, 0, 0, ${alpha})`;

        const thickness = 10;

        if (screenX + carrier.width < 0) {
            // Carrier is to the left of the screen
            ctx.fillRect(0, HUD_TOP_HEIGHT, thickness, screenH);
        } else if (screenX > screenW) {
            // Carrier is to the right of the screen
            ctx.fillRect(screenW - thickness, HUD_TOP_HEIGHT, thickness, screenH);
        } else {
            // Carrier is visible on screen: Pulse full border
            ctx.fillRect(0, HUD_TOP_HEIGHT, screenW, thickness); // Top
            ctx.fillRect(0, screenH - thickness, screenW, thickness); // Bottom
            ctx.fillRect(0, HUD_TOP_HEIGHT, thickness, screenH); // Left
            ctx.fillRect(screenW - thickness, HUD_TOP_HEIGHT, thickness, screenH); // Right
        }
    },
};
