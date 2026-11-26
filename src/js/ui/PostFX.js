// ============================================
// PostFX - HoverAttack2026 シネマティック・ポストエフェクト
// ============================================
//
// ワールド描画と環境オーバーレイの上、HUD の下に1パスで重ねる。
// - シネマティックビネット（オフスクリーンキャッシュで毎フレーム drawImage 1回）
// - 面の雰囲気に合わせた微細なカラグレーディング
// - 被弾時のクリムゾン・エッジフラッシュ（player.hp の減少を視覚側だけで検知）
// - 低HP警告パルス / オーバードライブのエッジ光彩 / 緊急防衛の微細パルス

import { HUD_TOP_HEIGHT } from '../utils/Constants.js';

const GRADE_BY_BACKDROP = {
    cave: { top: 'rgba(18, 36, 68, 0.10)', bottom: 'rgba(6, 10, 22, 0.18)' },
    wet: { top: 'rgba(12, 62, 84, 0.11)', bottom: 'rgba(4, 18, 30, 0.20)' },
    snow: { top: 'rgba(130, 185, 240, 0.08)', bottom: 'rgba(12, 24, 48, 0.16)' },
    fog: { top: 'rgba(95, 110, 135, 0.09)', bottom: 'rgba(18, 22, 32, 0.18)' },
    machine: { top: 'rgba(38, 46, 86, 0.11)', bottom: 'rgba(8, 10, 20, 0.22)' },
};

export class PostFX {
    constructor() {
        this._vignette = null;
        this._vigW = 0;
        this._vigH = 0;
        this._lastPlayerHp = null;
        this._damageFlash = 0;
    }

    _ensureVignette(w, h) {
        if (this._vignette && this._vigW === w && this._vigH === h) return this._vignette;
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;

        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const g = cv.getContext('2d');
        const cx = w / 2;
        const cy = HUD_TOP_HEIGHT + (h - HUD_TOP_HEIGHT) / 2;
        const rInner = Math.min(w, h) * 0.42;
        const rOuter = Math.hypot(w * 0.56, h * 0.56);
        const grad = g.createRadialGradient(cx, cy, rInner, cx, cy, rOuter);
        grad.addColorStop(0.0, 'rgba(0, 0, 0, 0)');
        grad.addColorStop(0.68, 'rgba(3, 7, 16, 0.14)');
        grad.addColorStop(1.0, 'rgba(2, 5, 12, 0.44)');
        g.fillStyle = grad;
        g.fillRect(0, HUD_TOP_HEIGHT, w, h - HUD_TOP_HEIGHT);

        this._vignette = cv;
        this._vigW = w;
        this._vigH = h;
        return cv;
    }

    /** 画面空間（translate 前）で呼び出す */
    draw(ctx, game, nowMs = Date.now()) {
        if (!game || !game.canvas) return;
        const w = game.canvas.width;
        const h = game.canvas.height;
        const playH = h - HUD_TOP_HEIGHT;
        const t = nowMs * 0.001;

        // 被弾検知（描画側だけの状態なので物理・テストへ影響ゼロ）
        const p = game.player;
        if (p && p.alive) {
            if (this._lastPlayerHp !== null && p.hp < this._lastPlayerHp) {
                const lost = this._lastPlayerHp - p.hp;
                this._damageFlash = Math.min(1, this._damageFlash + 0.35 + lost * 0.012);
            }
            this._lastPlayerHp = p.hp;
        } else {
            this._lastPlayerHp = null;
        }
        if (this._damageFlash > 0) {
            this._damageFlash = Math.max(0, this._damageFlash - 0.045);
        }

        ctx.save();

        // 1) 環境トーンの縦グラデーション（極薄く空気感を統一）
        const backdropKind = (game.map && game.map.backdrop && game.map.backdrop.backdrop) || 'cave';
        const grade = GRADE_BY_BACKDROP[backdropKind] || GRADE_BY_BACKDROP.cave;
        const gradeGrad = ctx.createLinearGradient(0, HUD_TOP_HEIGHT, 0, h);
        gradeGrad.addColorStop(0, grade.top);
        gradeGrad.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
        gradeGrad.addColorStop(1, grade.bottom);
        ctx.fillStyle = gradeGrad;
        ctx.fillRect(0, HUD_TOP_HEIGHT, w, playH);

        // 2) シネマティックビネット
        const vig = this._ensureVignette(w, h);
        if (vig) ctx.drawImage(vig, 0, 0);

        // 3) オーバードライブ中の左右ゴールドエッジ発光
        if (p && p.alive && p.overdriveActive) {
            const pulse = 0.08 + 0.05 * Math.sin(t * 14);
            const leftG = ctx.createLinearGradient(0, 0, 96, 0);
            leftG.addColorStop(0, `rgba(255, 195, 55, ${pulse})`);
            leftG.addColorStop(1, 'rgba(255, 195, 55, 0)');
            ctx.fillStyle = leftG;
            ctx.fillRect(0, HUD_TOP_HEIGHT, 96, playH);

            const rightG = ctx.createLinearGradient(w, 0, w - 96, 0);
            rightG.addColorStop(0, `rgba(255, 195, 55, ${pulse})`);
            rightG.addColorStop(1, 'rgba(255, 195, 55, 0)');
            ctx.fillStyle = rightG;
            ctx.fillRect(w - 96, HUD_TOP_HEIGHT, 96, playH);
        }

        // 4) 被弾フラッシュ＆低HP警告の画面縁クリムゾン
        const lowHp = (p && p.alive && p.hp <= 30) ? (0.10 + 0.08 * Math.abs(Math.sin(t * 5.2))) : 0;
        const dangerAlpha = Math.min(0.42, this._damageFlash * 0.38 + lowHp);
        if (dangerAlpha > 0.01) {
            const edge = 76;
            const gTop = ctx.createLinearGradient(0, HUD_TOP_HEIGHT, 0, HUD_TOP_HEIGHT + edge);
            gTop.addColorStop(0, `rgba(255, 36, 72, ${dangerAlpha})`);
            gTop.addColorStop(1, 'rgba(255, 36, 72, 0)');
            ctx.fillStyle = gTop;
            ctx.fillRect(0, HUD_TOP_HEIGHT, w, edge);

            const gBot = ctx.createLinearGradient(0, h, 0, h - edge);
            gBot.addColorStop(0, `rgba(255, 36, 72, ${dangerAlpha})`);
            gBot.addColorStop(1, 'rgba(255, 36, 72, 0)');
            ctx.fillStyle = gBot;
            ctx.fillRect(0, h - edge, w, edge);

            const gLeft = ctx.createLinearGradient(0, 0, edge, 0);
            gLeft.addColorStop(0, `rgba(255, 36, 72, ${dangerAlpha})`);
            gLeft.addColorStop(1, 'rgba(255, 36, 72, 0)');
            ctx.fillStyle = gLeft;
            ctx.fillRect(0, HUD_TOP_HEIGHT, edge, playH);

            const gRight = ctx.createLinearGradient(w, 0, w - edge, 0);
            gRight.addColorStop(0, `rgba(255, 36, 72, ${dangerAlpha})`);
            gRight.addColorStop(1, 'rgba(255, 36, 72, 0)');
            ctx.fillStyle = gRight;
            ctx.fillRect(w - edge, HUD_TOP_HEIGHT, edge, playH);
        }

        ctx.restore();
    }
}
