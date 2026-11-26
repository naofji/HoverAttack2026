// ============================================
// StorageTower - 壊すと中身が出る格納塔
// ============================================
//
// お宝をむき出しで置くと、着いた時点で中身が全部見えてしまう。塔に入れて
// 「何かあるのは分かるが、中身は分からない」にする（ユーザーの案）。
//
// **どこに立つか（x, y）と中身（kind）だけを受け取り、要塞のことは知らない。**
// 今は7面の要塞の奥にだけ立つが、ほかの面に置くことも検討中なので、置き場所は
// map.storageTowerSpawns に足すだけで済む形にしてある。
//
// 敵の一種にはしていない。game.enemies に入れると撃破数・スコア・Auto Aim の
// 対象に混ざるので、バリアと同じく専用の配列（game.storageTowers）に置き、
// 自分で当たり判定を回す。自機は通り抜けられる（障害物にしない。地雷と同じ）。
//
// 設計: docs/superpowers/specs/2026-10-31-stage7-storage-towers-design.md

import {
    TILE_SIZE, STORAGE_TOWER_W, STORAGE_TOWER_H, STORAGE_TOWER_HP,
    STORAGE_TOWER_BODY_COLOR, STORAGE_TOWER_LIGHT_COLOR, STORAGE_TOWER_SHADE_COLOR,
    STORAGE_TOWER_STAND_COLOR, STORAGE_TOWER_STAND_H, STORAGE_TOWER_STRIPE_COLOR, STORAGE_TOWER_STRIPE_EDGE_COLOR, STORAGE_TOWER_STRIPE_H, STORAGE_TOWER_STRIPE_LIFT,
    STORAGE_TOWER_STRIPE_COUNT, STORAGE_TOWER_BLINK_PERIOD,
    STORAGE_TOWER_STRIPE_ALPHA_MIN, STORAGE_TOWER_STRIPE_ALPHA_MAX, STORAGE_TOWER_PHASE_STEP,
    PLAYER_MISSILE_DAMAGE, PLAYER_MG_DAMAGE,
} from '../utils/Constants.js';
import { Missile } from './Missile.js';
import { PlayerBullet } from './PlayerBullet.js';
import { ITEM_SIZE, fallToGround, hasGroundBelow } from './PickupItem.js';
import { spawnItem } from './itemKinds.js';
import { playBlast } from './destruction.js';

function pointIn(px, py, r) {
    return px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height;
}

export class StorageTower {
    /**
     * @param {object} game
     * @param {{x:number, y:number, kind:string}} spec x は中心、y は**下端**（立っている床の上面）。
     *   kind は壊したときに出る中身（entities/itemKinds.js の種類）
     */
    constructor(game, { x, y, kind }) {
        this.game = game;
        this.kind = kind;
        this.width = STORAGE_TOWER_W;
        this.height = STORAGE_TOWER_H;
        this.x = x - STORAGE_TOWER_W / 2;
        this.y = y - STORAGE_TOWER_H;
        this.hp = STORAGE_TOWER_HP;
        this.maxHp = STORAGE_TOWER_HP;
        this.alive = true;
        this.timer = 0;
        // 立っている床が撃ち抜かれたら落ちる（ユーザー指定）。落ち方はアイテムと同じ（fallToGround）
        this.vy = 0;
        this.onGround = true;
    }

    /**
     * 自機の弾だけを見る。敵の弾（isPlayerOwned が偽）では壊れない —
     * 守備隊の流れ弾で勝手に開くと「自分で壊して中身を見る」が崩れるため。
     * グレネードは素通りさせ、爆風（damageTowersInRadius）で削る（敵に対してと同じ）。
     */
    update() {
        if (!this.alive) return;
        this.timer++;
        // 足場が無くなったら落ちる。宙に浮いたまま残ると、床を撃ち抜いた手応えが無い
        // （最終レビューの指摘・ユーザー指定）。毎フレーム見るのは、床は横から・下からも壊れるため
        if (this.onGround && this.game.map && !hasGroundBelow(this)) this.onGround = false;
        fallToGround(this);
        for (const proj of this.game.projectiles || []) {
            // 壊れた後の弾は素通り。同じフレームの2発目まで吸うと、弾が何も無い所で消える
            if (!this.alive) break;
            if (!proj.alive || proj.exploded || !proj.isPlayerOwned) continue;
            if (!pointIn(proj.x, proj.y, this)) continue;
            if (proj instanceof Missile) {
                proj.alive = false;
                proj.exploded = true;
                playBlast(this.game, proj.x, proj.y, 'missileHit');
                this.damage(PLAYER_MISSILE_DAMAGE);
            } else if (proj instanceof PlayerBullet) {
                proj.alive = false;
                playBlast(this.game, proj.x, proj.y, 'mgHit');
                this.damage(PLAYER_MG_DAMAGE);
            }
        }
    }

    /**
     * ダメージを与える。壊れた瞬間に一度だけ中身を出す。
     * @returns {boolean} この呼び出しで壊れたら true
     */
    damage(amount) {
        if (!this.alive) return false;
        this.hp -= amount;
        if (this.hp > 0) return false;
        this.hp = 0;
        this.alive = false;
        const cx = this.x + this.width / 2;
        playBlast(this.game, cx, this.y + this.height / 2, 'missileHit');
        // 中身は塔の足元の床の上に出す（上端 = 下端 - アイテムの高さ）。宙から落とすと、
        // 落ちる間に床の穴や水へ流れて取れなくなることがある
        spawnItem(this.game, this.kind, cx, this.y + this.height - ITEM_SIZE);
        return true;
    }

    /**
     * 今の横縞の明るさ。MIN と MAX の間を余弦でなめらかに往復する（ぱっと点滅すると警告灯に見える）。
     * 位相は位置からずらす。お宝は2タイルおきに並ぶので、3本が同時に光らず林立して見える
     */
    stripeAlpha() {
        const phase = this.timer / STORAGE_TOWER_BLINK_PERIOD
            + (this.x / TILE_SIZE) * STORAGE_TOWER_PHASE_STEP;
        const k = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
        return STORAGE_TOWER_STRIPE_ALPHA_MIN
            + (STORAGE_TOWER_STRIPE_ALPHA_MAX - STORAGE_TOWER_STRIPE_ALPHA_MIN) * k;
    }

    /**
     * 足台の上の黄白色の円筒と、オレンジの横縞。fillRect だけで描く
     * （tools/render-fortress-scene.mjs の PixelCanvas でも同じ絵が出るように）。
     * 3本とも同じ絵で、中身の手がかりは出さない。
     */
    draw(ctx) {
        if (!this.alive) return;
        const x = Math.round(this.x), y = Math.round(this.y);
        const w = this.width, h = this.height;
        const sh = STORAGE_TOWER_STAND_H;
        const bodyTop = y + 2, bodyH = h - 2 - sh;

        // 足台: 横板と2本の脚（テスト契約と PixelCanvas 互換のため fillRect を維持）
        ctx.fillStyle = STORAGE_TOWER_STAND_COLOR;
        ctx.fillRect(x + 1, y + h - sh, w - 2, 2);
        ctx.fillRect(x + 2, y + h - sh + 2, 2, sh - 2);
        ctx.fillRect(x + w - 4, y + h - sh + 2, 2, sh - 2);

        // 円筒: 地 → 左右の端を暗く → 中央寄りに照り。ふたは少し細く
        ctx.fillStyle = STORAGE_TOWER_BODY_COLOR;
        ctx.fillRect(x + 1, bodyTop, w - 2, bodyH);
        ctx.fillStyle = STORAGE_TOWER_SHADE_COLOR;
        ctx.fillRect(x + 1, bodyTop, 2, bodyH);
        ctx.fillRect(x + w - 3, bodyTop, 2, bodyH);
        ctx.fillRect(x + 3, y, w - 6, 2);
        ctx.fillStyle = STORAGE_TOWER_LIGHT_COLOR;
        ctx.fillRect(x + 5, bodyTop, 3, bodyH);

        // 2026年版 円筒メタリック3Dシェーディング・上部キャップ光沢・補強リブ（多角形塗りで fillRect 契約を維持）
        const canVector = typeof ctx.beginPath === 'function';
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        if (canVector && hasGrad) {
            const cylGrad = ctx.createLinearGradient(x + 1, bodyTop, x + w - 1, bodyTop);
            cylGrad.addColorStop(0, 'rgba(18, 26, 38, 0.52)');
            cylGrad.addColorStop(0.28, 'rgba(255, 255, 255, 0.34)');
            cylGrad.addColorStop(0.52, 'rgba(255, 255, 255, 0.06)');
            cylGrad.addColorStop(0.82, 'rgba(16, 24, 36, 0.38)');
            cylGrad.addColorStop(1, 'rgba(10, 16, 26, 0.58)');
            ctx.fillStyle = cylGrad;
            ctx.beginPath();
            ctx.moveTo(x + 1, bodyTop); ctx.lineTo(x + w - 1, bodyTop);
            ctx.lineTo(x + w - 1, bodyTop + bodyH); ctx.lineTo(x + 1, bodyTop + bodyH);
            ctx.closePath();
            ctx.fill();

            // 上部ドームキャップのハイライトと側面面取り
            ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
            ctx.beginPath();
            ctx.moveTo(x + 4, y); ctx.lineTo(x + 8, y);
            ctx.lineTo(x + 8, y + 1.5); ctx.lineTo(x + 4, y + 1.5);
            ctx.closePath();
            ctx.fill();

            // 足台の補強クロスブレース＆アンカー陰影
            ctx.fillStyle = 'rgba(12, 18, 28, 0.55)';
            ctx.beginPath();
            ctx.moveTo(x + 4, y + h - sh + 2);
            ctx.lineTo(x + w - 4, y + h - sh + 2);
            ctx.lineTo(x + w - 4, y + h - sh + 3.2);
            ctx.lineTo(x + 4, y + h - sh + 3.2);
            ctx.closePath();
            ctx.fill();
        }

        // 横縞の光。円筒の高さを等分した位置に STRIPE_H ずつ。先に上下1pxの暗い帯（明滅しない）を引き、
        // その間にオレンジを明滅させる。暗い帯を後に描くと、オレンジの帯の端を上書きして細く見える
        const gap = bodyH / (STORAGE_TOWER_STRIPE_COUNT + 1);
        const stripeYs = [];
        for (let i = 1; i <= STORAGE_TOWER_STRIPE_COUNT; i++) {
            stripeYs.push(Math.round(bodyTop + gap * i - STORAGE_TOWER_STRIPE_H / 2 - STORAGE_TOWER_STRIPE_LIFT));
        }
        ctx.fillStyle = STORAGE_TOWER_STRIPE_EDGE_COLOR;
        for (const sy of stripeYs) {
            ctx.fillRect(x + 1, sy - 1, w - 2, 1);
            ctx.fillRect(x + 1, sy + STORAGE_TOWER_STRIPE_H, w - 2, 1);
        }
        const alpha = this.stripeAlpha();
        ctx.fillStyle = STORAGE_TOWER_STRIPE_COLOR;
        ctx.globalAlpha = alpha;
        for (const sy of stripeYs) ctx.fillRect(x + 1, sy, w - 2, STORAGE_TOWER_STRIPE_H);

        // 2026年版 発光スリットの純白ハイライト芯＆上下ハロー（多角形塗り）
        if (canVector) {
            const prevComp = ctx.globalCompositeOperation;
            ctx.globalCompositeOperation = 'lighter';
            for (const sy of stripeYs) {
                ctx.globalAlpha = alpha * 0.45;
                ctx.fillStyle = 'rgba(255, 165, 60, 0.7)';
                ctx.beginPath();
                ctx.moveTo(x + 1, sy - 1.5); ctx.lineTo(x + w - 1, sy - 1.5);
                ctx.lineTo(x + w - 1, sy + STORAGE_TOWER_STRIPE_H + 1.5);
                ctx.lineTo(x + 1, sy + STORAGE_TOWER_STRIPE_H + 1.5);
                ctx.closePath();
                ctx.fill();

                ctx.globalAlpha = alpha * 0.72;
                ctx.fillStyle = '#FFF3D1';
                ctx.beginPath();
                ctx.moveTo(x + 4, sy + 0.4); ctx.lineTo(x + 9, sy + 0.4);
                ctx.lineTo(x + 9, sy + STORAGE_TOWER_STRIPE_H - 0.4);
                ctx.lineTo(x + 4, sy + STORAGE_TOWER_STRIPE_H - 0.4);
                ctx.closePath();
                ctx.fill();
            }
            ctx.globalCompositeOperation = prevComp;
        }
        ctx.globalAlpha = 1;
    }
}

/**
 * 爆風で塔を削る（自機のグレネード用）。距離は塔の中心まで — Grenade._explode が
 * 敵に対して測るのと同じ測り方にして、「敵なら当たる距離で塔には当たらない」を作らない。
 */
export function damageTowersInRadius(game, x, y, radius, amount) {
    for (const t of game.storageTowers || []) {
        if (!t.alive) continue;
        const dx = (t.x + t.width / 2) - x;
        const dy = (t.y + t.height / 2) - y;
        if (Math.sqrt(dx * dx + dy * dy) < radius) t.damage(amount);
    }
}
