// ============================================
// EnemyHomingMissile - Homing projectile that avoids obstacles
// ============================================

import {
    ENEMY_HOMING_MISSILE_MAX_SPEED,
    ENEMY_HOMING_MISSILE_TURN_RATE,
    ENEMY_HOMING_MISSILE_LIFETIME,
    ENEMY_HOMING_MISSILE_DELAY,
    ENEMY_HOMING_MISSILE_ENGAGE_DISTANCE,
    PARTICLE_LIFETIME
} from '../utils/Constants.js';
import { TrailParticle } from './Particle.js';
import { playBlast } from './destruction.js';
import { avoidObstacle } from '../utils/obstacleAvoidance.js';
import { motionFor } from '../world/StageEnvironment.js';

export class EnemyHomingMissile {
    constructor(game, x, y, initialAngle) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.angle = initialAngle;
        // 判別子（isBurstShell・isBaseLaser と同じ作法。constructor.name は使わない）。CollisionManager が見る
        this.isHomingMissile = true;
        this.speed = 0; // Starts from zero as requested
        this.maxSpeed     = ENEMY_HOMING_MISSILE_MAX_SPEED;
        this.turnRate     = ENEMY_HOMING_MISSILE_TURN_RATE;
        this.lifetime     = ENEMY_HOMING_MISSILE_LIFETIME;
        this.homingDelay  = ENEMY_HOMING_MISSILE_DELAY;
        this.acceleration = 0.08; // Gradual startup
        this.alive = true;
        // 3面の町の当たり方（Constants の TOWN_PROJECTILE_IMPACT の行）
        this.townKind = 'missile';
        this.exploded = false;
        this.frameCounter = 0;
        this.isPlayerOwned = false; // Never player owned

        // Drift / Obstacle avoidance timer
        this.driftAngle = 0;
        
        // Delay before homing seeker can turn on (minimum arming time)
        this.homingActive = false;
        this.engageDistance = ENEMY_HOMING_MISSILE_ENGAGE_DISTANCE;
    }

    update() {
        if (!this.alive || this.exploded) return;

        const motion = motionFor(this.game, this.x, this.y);
        this._updateAcceleration(motion.speed);
        this.frameCounter++;
        this._updateHoming();
        this._avoidObstacles();

        this.x += Math.cos(this.angle + this.driftAngle) * this.speed * motion.speed;
        this.y += Math.sin(this.angle + this.driftAngle) * this.speed * motion.speed;
        this.driftAngle *= 0.85;

        this._updateTrail();

        this.lifetime--;
        if (this.lifetime <= 0) { this.alive = false; return; }

        const map  = this.game.map;
        const tile = map.pixelToTile(this.x, this.y);
        // 形で当てる（Missile と同じ）。5面の足場を削るのは主に敵のミサイル
        if (map.isSolidPoint(this.x, this.y)) {
            map.damageBlock(tile.r, tile.c, 1);
            playBlast(this.game, this.x, this.y, 'missileTerrain', undefined, { fromEnemy: true });
            this.exploded = true;
            this.alive    = false;
            return;
        }
        if (this.x < 0 || this.x > map.width || this.y < 0 || this.y > map.height) {
            this.alive = false;
        }
    }

    /** Gradually accelerate from rest to cruise speed. */
    _updateAcceleration(speedScale = 1) {
        this.speed = Math.min(this.speed + this.acceleration * speedScale, this.maxSpeed);
    }

    /** Engage seeker when arming conditions are met, then steer toward target. */
    _updateHoming() {
        const target = this._getTarget();
        if (!target) return;

        const tx = target.x + target.width  / 2;
        const ty = target.y + target.height / 2;

        if (!this.homingActive && this.frameCounter > this.homingDelay) {
            const dx = tx - this.x;
            const dy = ty - this.y;
            if (dx * dx + dy * dy < this.engageDistance * this.engageDistance) {
                this.homingActive = true;
            }
        }

        if (this.homingActive) {
            const targetAngle = Math.atan2(ty - this.y, tx - this.x);
            const diff = this._normalizeAngle(targetAngle - this.angle);
            this.angle += Math.max(-ENEMY_HOMING_MISSILE_TURN_RATE,
                           Math.min( ENEMY_HOMING_MISSILE_TURN_RATE, diff));
        }
    }

    /** Wrap an angle to the range (-π, π]. */
    _normalizeAngle(a) {
        while (a < -Math.PI) a += Math.PI * 2;
        while (a >  Math.PI) a -= Math.PI * 2;
        return a;
    }

    /** Spawn smoke/fire trail particles. */
    _updateTrail() {
        if (this.frameCounter % 2 !== 0) return;
        for (let i = 0; i < 2; i++) {
            const tp = new TrailParticle(
                this.x + (Math.random() - 0.5) * 4,
                this.y + (Math.random() - 0.5) * 4,
                PARTICLE_LIFETIME * 1.5
            );
            if (this.homingActive && Math.random() < 0.3) {
                tp.color = 'rgba(255, 100, 0, 0.9)';
                tp.vx = (Math.random() - 0.5) * 3.0;
                tp.vy = (Math.random() - 0.5) * 3.0;
            } else {
                tp.color = 'rgba(220, 220, 220, 0.7)';
                tp.vx = (Math.random() - 0.5) * 1.5;
                tp.vy = (Math.random() - 0.5) * 1.5;
            }
            this.game.particles.push(tp);
        }
    }

    _getTarget() {
        const player = this.game.player;
        if (player && player.alive && !player.docked) {
            return player;
        }
        // If player is dead or docked, target carrier
        const carrier = this.game.carrier;
        if (carrier && carrier.alive) {
            return carrier;
        }
        return null;
    }

    _avoidObstacles() {
        const { driftAngle, turn } = avoidObstacle({
            x: this.x, y: this.y, angle: this.angle, map: this.game.map,
            // 巡航中は遠くまで見る（終末誘導に入ったら目標を優先して見通しを詰める）
            lookAhead: this.homingActive ? 25 : 45,
            sideDrift: 0.15, sideTurn: 0.05,
            deadEndDrift: 0.2,
        });
        if (driftAngle === 0 && turn === 0) return;

        this.driftAngle = driftAngle;
        // 終末誘導に入ったら進路は目標が決める。傾けるだけにする
        if (!this.homingActive) this.angle += turn;
    }

    /** 町の厚い壁に当たった。岩に当たったときと同じく爆発する（岩は壊さず、点も入れない） */
    onTownWall(x, y) {
        this.x = x;
        this.y = y;
        playBlast(this.game, x, y, 'missileTerrain', undefined, { fromEnemy: true });
        this.exploded = true;
        this.alive = false;
    }

    draw(ctx) {
        if (!this.alive || this.exploded) return;

        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.angle + this.driftAngle);

        // 2026年版 誘導ホーミングミサイル（ロケット噴射コーン＋立体胴体＋後退翼＋発光シーカー）
        if (typeof ctx.createLinearGradient === 'function') {
            const flame = ctx.createLinearGradient(-15, 0, -5, 0);
            flame.addColorStop(0, 'rgba(255, 60, 10, 0)');
            flame.addColorStop(0.5, 'rgba(255, 150, 35, 0.85)');
            flame.addColorStop(1, '#FFF8D8');
            ctx.fillStyle = flame;
        } else {
            ctx.fillStyle = '#FF8822';
        }
        ctx.beginPath();
        ctx.moveTo(-5, -2.0);
        ctx.lineTo(-15, 0);
        ctx.lineTo(-5, 2.0);
        ctx.closePath();
        ctx.fill();

        // 後退安定翼
        ctx.fillStyle = '#B84210';
        ctx.beginPath();
        ctx.moveTo(-5.5, -2); ctx.lineTo(-2, -2);
        ctx.lineTo(-4.5, -4.8); ctx.lineTo(-6.2, -4.8);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-5.5, 2); ctx.lineTo(-2, 2);
        ctx.lineTo(-4.5, 4.8); ctx.lineTo(-6.2, 4.8);
        ctx.closePath();
        ctx.fill();

        // ミサイル胴体（立体金属勾配）
        if (typeof ctx.createLinearGradient === 'function') {
            const bg = ctx.createLinearGradient(0, -2.2, 0, 2.2);
            bg.addColorStop(0, '#FFE488');
            bg.addColorStop(0.5, '#EE9214');
            bg.addColorStop(1, '#7A3808');
            ctx.fillStyle = bg;
        } else {
            ctx.fillStyle = '#FFAA00';
        }
        ctx.fillRect(-5, -2.1, 10, 4.2);
        ctx.fillStyle = '#2B2420';
        ctx.fillRect(1.5, -2.1, 1.4, 4.2);

        // 赤いシーカー弾頭＋光学レンズ点
        ctx.fillStyle = '#FF2233';
        ctx.beginPath();
        ctx.moveTo(5, -2.1);
        ctx.lineTo(8.8, 0);
        ctx.lineTo(5, 2.1);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(6.0, -0.5, 1.3, 0.9);

        ctx.restore();
    }
}
