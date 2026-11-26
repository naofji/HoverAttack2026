// ============================================
// Landmine - Floor trap that explodes on contact
// ============================================

import {
    LANDMINE_WIDTH, LANDMINE_HEIGHT,
    LANDMINE_DAMAGE, LANDMINE_KNOCKBACK_VY, LANDMINE_KNOCKBACK_VX,
    LANDMINE_BLINK_INTERVAL,
    LANDMINE_BLAST_RADIUS
} from '../utils/Constants.js';
import { applyBlastDamage } from '../utils/blastDamage.js';
import { playBlast } from './destruction.js';
import { fallToGround, hasGroundBelow } from './PickupItem.js';

export class Landmine {
    constructor(game, x, y) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.width = LANDMINE_WIDTH;
        this.height = LANDMINE_HEIGHT;
        this.alive = true;
        this.blinkTimer = Math.floor(Math.random() * LANDMINE_BLINK_INTERVAL);
        // 足場のブロックが壊れたら落ちる（ユーザー指定。格納塔・アイテムと同じ fallToGround）
        this.vy = 0;
        this.onGround = true;
    }

    update() {
        if (!this.alive) return;
        this.blinkTimer++;
        this._fallIfUnsupported();
    }

    /**
     * 足場が無くなったら落ちる。毎フレーム見るのは、足場は横から・下からも壊れるため（格納塔と同じ）。
     * map の無い偽ゲームのテストが多いので、map が無ければ何もしない。
     * 地図の外周は固い岩なので、落ちた先が無くて落ち続けることはない。
     */
    _fallIfUnsupported() {
        const map = this.game && this.game.map;
        if (!map || !map.isSolidPoint) return;
        if (this.onGround && !hasGroundBelow(this)) this.onGround = false;
        if (this.onGround) return;
        fallToGround(this);
        // 落下中だけ見る。町は地雷の隣にも建つので、床に置いてあるだけで起爆してはいけない
        if (this._touchesStructure()) this.detonate();
    }

    /**
     * 敵以外の構造物（格納塔・町の建物）に触れているか（ユーザー指定）。
     * 敵機は見ない: 敵が敵の地雷で壊れるのは friendly fire で、この変更の趣旨に反する。
     * 町は、かけらのある所だけを当たりにする（建物の外接矩形では、屋根の下の空きや
     * 欠けた穴に触れただけで爆発してしまう）。地雷の四隅と中心の5点で見る
     */
    _touchesStructure() {
        const g = this.game;
        for (const t of g.storageTowers || []) {
            if (t.alive && this.x < t.x + t.width && this.x + this.width > t.x &&
                this.y < t.y + t.height && this.y + this.height > t.y) return true;
        }
        const town = g.map && g.map.town;
        if (!town) return false;
        const xs = [this.x, this.x + this.width - 1, this.x + this.width / 2];
        const ys = [this.y, this.y + this.height - 1, this.y + this.height / 2];
        for (const px of xs) {
            for (const py of ys) {
                for (const b of town.buildingsAt(px, py)) {
                    const k = town.cellAt(b, px, py);
                    if (k >= 0 && b.cells[k]) return true;
                }
            }
        }
        return false;
    }

    /**
     * Check collision with a rectangular entity (player, carrier, etc.)
     * Returns true if this mine overlaps with the given bounding box.
     */
    collidesWith(entity) {
        if (!this.alive || !entity.alive) return false;
        return (
            this.x < entity.x + entity.width &&
            this.x + this.width > entity.x &&
            this.y < entity.y + entity.height &&
            this.y + this.height > entity.y
        );
    }

    /**
     * Check collision with a point (for projectiles like missiles).
     */
    collidesWithPoint(px, py) {
        if (!this.alive) return false;
        return (
            px >= this.x && px <= this.x + this.width &&
            py >= this.y && py <= this.y + this.height
        );
    }

    /**
     * Detonate the mine: spawn explosion, deal AoE damage, and trigger chain reactions.
     */
    detonate() {
        if (!this.alive) return;
        this.alive = false;

        // Explosion visual
        const cx = this.x + this.width / 2;
        const cy = this.y + this.height / 2;
        playBlast(this.game, cx, cy, 'landmine');

        applyBlastDamage(this.game, cx, cy, {
            radius: LANDMINE_BLAST_RADIUS, damage: LANDMINE_DAMAGE,
            knockVy: LANDMINE_KNOCKBACK_VY, knockVx: LANDMINE_KNOCKBACK_VX, source: this,
            // 自機の被弾ノックバック（反動の時間）は付けない。上へ跳ね上げるだけ（横の速さは歩く入力ですぐ消える）。
            // 2026-11-23 ユーザー指定「地雷は以前のように上方向に押し出すだけでよい。歩いているときにうざい」
            recoil: false,
        });
    }

    draw(ctx) {
        if (!this.alive) return;

        const cycle = (this.blinkTimer % LANDMINE_BLINK_INTERVAL) / LANDMINE_BLINK_INTERVAL;
        const blinkOn = cycle < 0.5;
        const pulse = 0.5 + 0.5 * Math.sin(cycle * Math.PI * 2);
        const cx = this.x + this.width / 2;
        const bottomY = this.y + this.height;
        const hasGrad = typeof ctx.createLinearGradient === 'function';

        ctx.save();

        // 1) ミリタリー傾斜台座ケーシング（アンカー爪＋鋳造メタル勾配）
        if (hasGrad) {
            const g = ctx.createLinearGradient(this.x, this.y, this.x, bottomY);
            g.addColorStop(0, '#6A7478');
            g.addColorStop(0.5, '#3A4246');
            g.addColorStop(1, '#1A2024');
            ctx.fillStyle = g;
        } else {
            ctx.fillStyle = '#3A4246';
        }
        ctx.beginPath();
        ctx.moveTo(this.x - 1, bottomY);
        ctx.lineTo(this.x + 1.2, this.y + 1.5);
        ctx.lineTo(this.x + this.width - 1.2, this.y + 1.5);
        ctx.lineTo(this.x + this.width + 1, bottomY);
        ctx.closePath();
        ctx.fill();

        // 上面圧力センサープレート＋警戒ハザード帯
        ctx.fillStyle = '#8C989E';
        ctx.fillRect(this.x + 2, this.y + 0.5, this.width - 4, 1.5);
        ctx.fillStyle = '#E5A822';
        ctx.fillRect(this.x + 1.5, bottomY - 2.2, 2.5, 1.3);
        ctx.fillRect(this.x + this.width - 4.0, bottomY - 2.2, 2.5, 1.3);
        // 側面の金属リベット
        ctx.fillStyle = '#B8C4CA';
        ctx.fillRect(this.x + 0.8, bottomY - 1.5, 1, 1);
        ctx.fillRect(this.x + this.width - 1.8, bottomY - 1.5, 1, 1);

        // 2) 中央のドーム型信管＋パルス発光LED＆薄い感知アーク
        const ledY = this.y + 1.2;
        ctx.fillStyle = blinkOn ? '#FF2233' : '#551418';
        ctx.beginPath();
        ctx.arc(cx, ledY, 1.7, 0, Math.PI * 2);
        ctx.fill();

        if (blinkOn) {
            ctx.globalCompositeOperation = 'lighter';
            if (typeof ctx.createRadialGradient === 'function') {
                const rad = 5.5 + pulse * 3.0;
                const glow = ctx.createRadialGradient(cx, ledY, 0, cx, ledY, rad);
                glow.addColorStop(0, 'rgba(255, 120, 120, 0.95)');
                glow.addColorStop(0.4, 'rgba(255, 35, 50, 0.45)');
                glow.addColorStop(1, 'rgba(255, 20, 40, 0)');
                ctx.fillStyle = glow;
                ctx.beginPath();
                ctx.arc(cx, ledY, rad, 0, Math.PI * 2);
                ctx.fill();
            }
            // 上向きの薄いレーザー感知パルス弧
            ctx.strokeStyle = `rgba(255, 65, 80, ${0.42 * (1 - cycle * 2)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(cx, ledY, 3.5 + cycle * 12, Math.PI * 1.15, Math.PI * 1.85);
            ctx.stroke();

            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(cx - 0.5, ledY - 0.5, 1, 1);
        }

        ctx.restore();
    }
}
