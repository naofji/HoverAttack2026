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
        // 環境トーン＋ビネットを1枚に焼き込んだ 1/2 解像度キャッシュ（backdropKind ごと）
        this._overlays = new Map();
        this._ovW = 0;
        this._ovH = 0;
        // エッジ発光（OD・被弾）の固定グラデーションキャッシュ
        this._edgeCtx = null;
        this._edgeW = 0;
        this._edgeH = 0;
        this._edgeGrads = null;
        this._lastPlayerHp = null;
        this._damageFlash = 0;
    }

    /**
     * 環境トーン縦グラデーションとシネマティックビネットを1枚の 1/2 解像度オフスクリーンへ
     * 統合キャッシュする。低周波の明暗なので 1/2 解像度からの拡大転送で見た目の劣化は無く、
     * 毎フレームの全面塗りを 2 パス→1 パス、ピクセル帯域を 1/4 に抑えられる。
     */
    _ensureOverlay(backdropKind, w, h) {
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
        if (this._ovW !== w || this._ovH !== h) {
            this._overlays.clear();
            this._ovW = w;
            this._ovH = h;
        }
        const key = GRADE_BY_BACKDROP[backdropKind] ? backdropKind : 'cave';
        const cached = this._overlays.get(key);
        if (cached) return cached;

        const sw = Math.max(1, Math.ceil(w / 2));
        const sh = Math.max(1, Math.ceil(h / 2));
        const topY = HUD_TOP_HEIGHT / 2;
        const cv = document.createElement('canvas');
        cv.width = sw;
        cv.height = sh;
        const g = cv.getContext('2d');
        if (!g || typeof g.createLinearGradient !== 'function' || typeof g.createRadialGradient !== 'function') return null;

        // 1) 環境トーンの縦グラデーション
        const grade = GRADE_BY_BACKDROP[key];
        const gradeGrad = g.createLinearGradient(0, topY, 0, sh);
        gradeGrad.addColorStop(0, grade.top);
        gradeGrad.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
        gradeGrad.addColorStop(1, grade.bottom);
        g.fillStyle = gradeGrad;
        g.fillRect(0, topY, sw, sh - topY);

        // 2) シネマティックビネット
        const cx = sw / 2;
        const cy = topY + (sh - topY) / 2;
        const rInner = Math.min(sw, sh) * 0.42;
        const rOuter = Math.hypot(sw * 0.56, sh * 0.56);
        const vigGrad = g.createRadialGradient(cx, cy, rInner, cx, cy, rOuter);
        vigGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0)');
        vigGrad.addColorStop(0.68, 'rgba(3, 7, 16, 0.14)');
        vigGrad.addColorStop(1.0, 'rgba(2, 5, 12, 0.44)');
        g.fillStyle = vigGrad;
        g.fillRect(0, topY, sw, sh - topY);

        this._overlays.set(key, cv);
        return cv;
    }

    _ensureEdgeGradients(ctx, w, h) {
        if (this._edgeCtx === ctx && this._edgeW === w && this._edgeH === h && this._edgeGrads) {
            return this._edgeGrads;
        }
        const odLeft = ctx.createLinearGradient(0, 0, 96, 0);
        odLeft.addColorStop(0, 'rgba(255, 195, 55, 1)');
        odLeft.addColorStop(1, 'rgba(255, 195, 55, 0)');
        const odRight = ctx.createLinearGradient(w, 0, w - 96, 0);
        odRight.addColorStop(0, 'rgba(255, 195, 55, 1)');
        odRight.addColorStop(1, 'rgba(255, 195, 55, 0)');

        const edge = 76;
        const dTop = ctx.createLinearGradient(0, HUD_TOP_HEIGHT, 0, HUD_TOP_HEIGHT + edge);
        dTop.addColorStop(0, 'rgba(255, 36, 72, 1)');
        dTop.addColorStop(1, 'rgba(255, 36, 72, 0)');
        const dBot = ctx.createLinearGradient(0, h, 0, h - edge);
        dBot.addColorStop(0, 'rgba(255, 36, 72, 1)');
        dBot.addColorStop(1, 'rgba(255, 36, 72, 0)');
        const dLeft = ctx.createLinearGradient(0, 0, edge, 0);
        dLeft.addColorStop(0, 'rgba(255, 36, 72, 1)');
        dLeft.addColorStop(1, 'rgba(255, 36, 72, 0)');
        const dRight = ctx.createLinearGradient(w, 0, w - edge, 0);
        dRight.addColorStop(0, 'rgba(255, 36, 72, 1)');
        dRight.addColorStop(1, 'rgba(255, 36, 72, 0)');

        this._edgeCtx = ctx;
        this._edgeW = w;
        this._edgeH = h;
        this._edgeGrads = { odLeft, odRight, dTop, dBot, dLeft, dRight, edge };
        return this._edgeGrads;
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

        const backdropKind = (game.map && game.map.backdrop && game.map.backdrop.backdrop) || 'cave';
        const overlay = this._ensureOverlay(backdropKind, w, h);

        // 1 + 2) 環境トーン＋シネマティックビネット（統合キャッシュを1回転送）
        if (overlay) {
            ctx.drawImage(overlay, 0, 0, w, h);
        } else {
            const grade = GRADE_BY_BACKDROP[backdropKind] || GRADE_BY_BACKDROP.cave;
            const gradeGrad = ctx.createLinearGradient(0, HUD_TOP_HEIGHT, 0, h);
            gradeGrad.addColorStop(0, grade.top);
            gradeGrad.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
            gradeGrad.addColorStop(1, grade.bottom);
            ctx.fillStyle = gradeGrad;
            ctx.fillRect(0, HUD_TOP_HEIGHT, w, playH);
        }

        const wantOd = !!(p && p.alive && p.overdriveActive);
        const lowHp = (p && p.alive && p.hp <= 30) ? (0.10 + 0.08 * Math.abs(Math.sin(t * 5.2))) : 0;
        // 巡航ミサイルの発射予告中は画面外周を赤く脈打たせて緊迫感を演出する
        const cruiseWarn = (game.base && game.base.alive && game.base.cruiseWarning)
            ? (0.14 + 0.14 * Math.abs(Math.sin(t * 9.5)))
            : 0;
        const dangerAlpha = Math.min(0.46, this._damageFlash * 0.38 + lowHp + cruiseWarn);
        if (!wantOd && dangerAlpha <= 0.01) return;

        const grads = this._ensureEdgeGradients(ctx, w, h);

        // 3) オーバードライブ中の左右ゴールドエッジ発光
        if (wantOd) {
            ctx.globalAlpha = 0.08 + 0.05 * Math.sin(t * 14);
            ctx.fillStyle = grads.odLeft;
            ctx.fillRect(0, HUD_TOP_HEIGHT, 96, playH);
            ctx.fillStyle = grads.odRight;
            ctx.fillRect(w - 96, HUD_TOP_HEIGHT, 96, playH);
        }

        // 4) 被弾フラッシュ＆低HP警告の画面縁クリムゾン
        if (dangerAlpha > 0.01) {
            const edge = grads.edge;
            ctx.globalAlpha = dangerAlpha;
            ctx.fillStyle = grads.dTop;
            ctx.fillRect(0, HUD_TOP_HEIGHT, w, edge);
            ctx.fillStyle = grads.dBot;
            ctx.fillRect(0, h - edge, w, edge);
            ctx.fillStyle = grads.dLeft;
            ctx.fillRect(0, HUD_TOP_HEIGHT, edge, playH);
            ctx.fillStyle = grads.dRight;
            ctx.fillRect(w - edge, HUD_TOP_HEIGHT, edge, playH);
        }

        ctx.globalAlpha = 1;
    }
}
