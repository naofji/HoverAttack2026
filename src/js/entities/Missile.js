// ============================================
// Missile - Straight-line projectile
// ============================================

import { MISSILE_SPEED, MISSILE_LIFETIME, PARTICLE_LIFETIME } from '../utils/Constants.js';
import { TrailParticle } from './Particle.js';
import { playBlast } from './destruction.js';
import { motionFor } from '../world/StageEnvironment.js';

export class Missile {
    constructor(game, x, y, angle, isPlayerOwned = true, isRival = false) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.vx = Math.cos(angle) * MISSILE_SPEED;
        this.vy = Math.sin(angle) * MISSILE_SPEED;
        this.alive = true;
        // 3面の町の当たり方（Constants の TOWN_PROJECTILE_IMPACT の行）
        this.townKind = 'missile';
        this.exploded = false;
        this.isPlayerOwned = isPlayerOwned;
        this.isRival = isRival; // Rival attacker's missile: distinct color, double damage
        this.lifetime = MISSILE_LIFETIME;
        this.frameCounter = 0;
    }

    update() {
        if (!this.alive || this.exploded) return;

        this.frameCounter++;

        // Spawn a trail particle every 2 frames
        if (this.frameCounter % 2 === 0) {
            this.game.particles.push(new TrailParticle(this.x, this.y, PARTICLE_LIFETIME));
        }

        const motion = motionFor(this.game, this.x, this.y);
        this.x += this.vx * motion.speed;
        this.y += this.vy * motion.speed;
        this.lifetime--;

        if (this.lifetime <= 0) {
            this.alive = false;
            return;
        }

        // --- Map collision ---
        const map = this.game.map;
        const tile = map.pixelToTile(this.x, this.y);

        // 5面の坂と面取りは形で当てる。削れた空中で爆発すると、何も無い所で足場が壊れて見える
        if (map.isSolidPoint(this.x, this.y)) {
            map.damageBlock(tile.r, tile.c, 1);
            playBlast(this.game, this.x, this.y, 'missileTerrain', undefined, { fromEnemy: !this.isPlayerOwned });
            this.exploded = true;
            this.alive = false;

            if (this.isPlayerOwned) {
                this.game.addScore(10);
            }
            return;
        }

        // --- Out of bounds ---
        if (this.x < 0 || this.x > map.width || this.y < 0 || this.y > map.height) {
            this.alive = false;
        }
    }

    /** 町の厚い壁に当たった。岩に当たったときと同じく爆発する（岩は壊さず、点も入れない） */
    onTownWall(x, y) {
        this.x = x;
        this.y = y;
        playBlast(this.game, x, y, 'missileTerrain', undefined, { fromEnemy: !this.isPlayerOwned });
        this.exploded = true;
        this.alive = false;
    }

    draw(ctx) {
        if (!this.alive || this.exploded) return;

        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(Math.atan2(this.vy, this.vx));

        // 2020年代ロケット噴射コーン（加算グラデーション）
        const plumeGrad = ctx.createLinearGradient(-15, 0, -4, 0);
        if (this.isPlayerOwned) {
            plumeGrad.addColorStop(0, 'rgba(46, 220, 255, 0)');
            plumeGrad.addColorStop(0.55, 'rgba(255, 170, 50, 0.72)');
            plumeGrad.addColorStop(1, 'rgba(255, 255, 240, 0.98)');
        } else {
            plumeGrad.addColorStop(0, 'rgba(255, 60, 20, 0)');
            plumeGrad.addColorStop(0.55, 'rgba(255, 110, 40, 0.72)');
            plumeGrad.addColorStop(1, 'rgba(255, 235, 190, 0.95)');
        }
        ctx.fillStyle = plumeGrad;
        ctx.beginPath();
        ctx.moveTo(-4, -2);
        ctx.lineTo(-14, 0);
        ctx.lineTo(-4, 2);
        ctx.closePath();
        ctx.fill();

        // Body（立体ミサイル胴体＋鋭利な弾頭）
        ctx.fillStyle = this.isPlayerOwned ? '#F5FAFF' : (this.isRival ? '#FF4433' : '#C8D4E0');
        ctx.fillRect(-4, -1.5, 7, 3);
        ctx.fillStyle = this.isPlayerOwned ? '#FFB930' : (this.isRival ? '#FFAA22' : '#7A8CA0');
        ctx.beginPath();
        ctx.moveTo(3, -1.5);
        ctx.lineTo(6.5, 0);
        ctx.lineTo(3, 1.5);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
    }
}
