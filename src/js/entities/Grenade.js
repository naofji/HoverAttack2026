// ============================================
// Grenade - Arc trajectory projectile
// ============================================

import {
    GRENADE_SPEED,
    GRENADE_BLAST_RADIUS, GRENADE_DAMAGE_RADIUS, GRENADE_DAMAGE,
    GRENADE_BLOCK_DAMAGE, ENEMY_GRENADE_BLOCK_DAMAGE,
    GRENADE_KNOCKBACK_VY, GRENADE_KNOCKBACK_VX,
    GRENADE_LIFETIME,
} from '../utils/Constants.js';
import { applyKnockback } from '../utils/Knockback.js';
import { playBlast } from './destruction.js';
import { recordHit } from '../utils/hitPoint.js';
import { motionFor } from '../world/StageEnvironment.js';
import { stepGrenade } from '../utils/grenadePhysics.js';
import { damageTowersInRadius } from './StorageTower.js';
import { destroyShellsInRadius } from './EnemyBurstShell.js';

export class Grenade {
    constructor(game, x, y, angle, speed = GRENADE_SPEED) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.vx = Math.cos(angle) * speed;
        this.vy = Math.sin(angle) * speed;
        this.alive = true;
        // 3面の町の当たり方（Constants の TOWN_PROJECTILE_IMPACT の行）
        this.townKind = 'grenade';
        this.lifetime = GRENADE_LIFETIME;
        this.rotation = 0;
        this.isPlayerOwned = true; // Default to player owned
    }

    update() {
        if (!this.alive) return;

        const map = this.game.map;
        stepGrenade(map, this, motionFor(this.game, this.x, this.y));

        // Rotation based on speed
        this.rotation += this.vx * 0.1;

        this.lifetime--;

        if (this.lifetime <= 0) {
            this._explode();
            return;
        }

        // --- Out of bounds ---
        if (this.x < 0 || this.x > map.width || this.y < 0 || this.y > map.height) {
            this.alive = false;
        }
    }

    _explode() {
        this.alive = false;
        const map = this.game.map;
        const tile = map.pixelToTile(this.x, this.y);

        // Map destruction
        // 半径は持ち主で変えない（変えると敵のグレネードが当たっていないように見える）。
        // 弱めるのはブロックへのダメージだけ。敵は 1 なので通常岩は今までどおり一撃で
        // 消えるが、硬い岩（HP 3）は残る＝足場の骨組みが撃ち崩されない
        const destroyed = map.destroyArea(
            tile.r, tile.c, GRENADE_BLAST_RADIUS,
            this.isPlayerOwned ? GRENADE_BLOCK_DAMAGE : ENEMY_GRENADE_BLOCK_DAMAGE,
        );
        // 敵のグレネードは地雷を誘爆させない（敵どうしの巻き添え無効。誘爆した地雷の爆風は敵機にも当たる）
        playBlast(this.game, this.x, this.y, 'grenade', undefined, { fromEnemy: !this.isPlayerOwned });

        // Score for map blocks
        // 持ち主を見ずに加点していたので、**敵が壊した地形でプレイヤーに点が入っていた**
        // （敵のグレネードが増える後半ほど勝手に稼げる）。自機が壊した分だけ加点する
        if (this.isPlayerOwned && destroyed.length > 0) {
            this.game.addScore(destroyed.length * 10);
        }

        // --- Entity Area Damage (AoE) ---
        if (this.isPlayerOwned) {
            // Player grenade: Damages enemies only (No friendly fire)
            for (const enemy of this.game.enemies) {
                if (!enemy.alive) continue;
                const dx = (enemy.x + enemy.width / 2) - this.x;
                const dy = (enemy.y + enemy.height / 2) - this.y;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < GRENADE_DAMAGE_RADIUS) {
                    recordHit(enemy, this.x, this.y);
                    // 炸裂点のXを渡す。6面以降の基地の周回シールドが左右を見る
                    enemy.takeDamage(GRENADE_DAMAGE, this.x);
                }
            }
            // 格納塔（敵ではないので上の一覧に入っていない）。敵のグレネードでは壊れない
            damageTowersInRadius(this.game, this.x, this.y, GRENADE_DAMAGE_RADIUS, GRENADE_DAMAGE);
            // 6面のスパイダーの弾は自機のグレネードで壊せる（ユーザー指定）。他の敵弾は消さない
            destroyShellsInRadius(this.game, this.x, this.y, GRENADE_DAMAGE_RADIUS);
        } else {
            // Enemy grenade: Damages player and carrier only (No friendly fire for enemies)
            const player = this.game.player;
            if (player && player.alive && !player.docked && player.invincibleTimer <= 0) {
                const dx = (player.x + player.width / 2) - this.x;
                const dy = (player.y + player.height / 2) - this.y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < GRENADE_DAMAGE_RADIUS) {
                    recordHit(player, this.x, this.y);
                    player.takeDamage(GRENADE_DAMAGE / 2); // Less damage to player
                    applyKnockback(player, dx, GRENADE_KNOCKBACK_VY, GRENADE_KNOCKBACK_VX);
                }
            }

            const carrier = this.game.carrier;
            if (carrier && carrier.alive) {
                const dx = (carrier.x + carrier.width / 2) - this.x;
                const dy = (carrier.y + carrier.height / 2) - this.y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < GRENADE_DAMAGE_RADIUS) {
                    recordHit(carrier, this.x, this.y);
                    carrier.takeDamage(GRENADE_DAMAGE / 4);
                }
            }
        }
    }


    draw(ctx) {
        if (!this.alive) return;

        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.rotation);

        // 2026年版 タクティカル・フラググレネード（自機＝緑系／敵＝赤系で一目で判別可能、同程度の控えめな表現）
        const bodyColor = this.isPlayerOwned ? '#38B852' : '#B83228';
        const bandColor = this.isPlayerOwned ? '#A8FF88' : '#FF7755';
        const ledColor = this.isPlayerOwned ? '#55FF77' : '#FF3344';
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.arc(0, 0.4, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.beginPath();
        ctx.arc(-1.1, -0.8, 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = bandColor;
        ctx.fillRect(-3.0, 0.1, 6.0, 1.0);
        // 信管キャップ＆安全レバー＆点滅LED（lifetime 基準で一定間隔点滅）
        ctx.fillStyle = '#2B3238';
        ctx.fillRect(-1.5, -4.4, 3.0, 1.8);
        ctx.fillStyle = '#D0DCE6';
        ctx.fillRect(1.5, -4.0, 1.2, 2.4);
        if (Math.floor(this.lifetime / 4) % 2 === 0) {
            ctx.fillStyle = ledColor;
            ctx.fillRect(-0.7, -4.2, 1.4, 1.4);
        }

        ctx.restore();
    }
}
