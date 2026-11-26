// ============================================
// EnemyCruiseMissile - Heavy, long-range homing missile
// ============================================

import {
    CRUISE_MISSILE_MAX_SPEED,
    CRUISE_MISSILE_TURN_RATE,
    CRUISE_MISSILE_ENGAGE_DISTANCE,
    CRUISE_MISSILE_LIFETIME,
    CRUISE_MISSILE_HP,
    PARTICLE_LIFETIME,
    TILE_SIZE,
    GRENADE_BLAST_RADIUS,
} from '../utils/Constants.js';
import { TrailParticle } from './Particle.js';
import { audioManager } from '../audio/AudioManager.js';
import { playBlast } from './destruction.js';
import { avoidObstacle } from '../utils/obstacleAvoidance.js';

export class EnemyCruiseMissile {
    constructor(game, x, y, initialAngle, path = null) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.width = 24; // Visual size from exhaust (-10) to tip (+14)
        this.height = 16; // Visual size from top wing (-8) to bottom wing (+8)
        // x,y は左上ではなく中心。width/height は見た目の広がりを表すだけで、
        // 描画も translate(x,y) してから -width/2 を基準にしている（Physics.centerOf）
        this.originIsCenter = true;
        // 判別子（isBurstShell・isBaseLaser と同じ作法。constructor.name は使わない）。CollisionManager が見る
        this.isCruiseMissile = true;
        this.angle = initialAngle;
        this.speed = 0; // Starts from zero
        this.maxSpeed = CRUISE_MISSILE_MAX_SPEED;
        this.acceleration = 0.05; // Slower acceleration than homing missile
        this.alive = true;
        // 3面の町の当たり方（Constants の TOWN_PROJECTILE_IMPACT の行）
        this.townKind = 'missile';
        this.exploded = false;
        this.lifetime = CRUISE_MISSILE_LIFETIME;
        this.frameCounter = 0;
        this.isPlayerOwned = false; // Never player owned

        this.hp = CRUISE_MISSILE_HP; // Can be shot down

        // Path following
        this.path = path;
        this.currentPathIndex = 1; // Start at 1 because 0 is the origin

        // Arming delay: ignore map collision for the first N frames to escape the launch area
        this.armingTimer = 45; // 45 frames (~0.75 sec) before collision detection activates

        // Drift / Obstacle avoidance timer
        this.driftAngle = 0;

        // Delay before homing seeker can turn on (minimum arming time)
        this.homingDelay = 60; // frames (1 second before it can engage tracking)
        this.homingActive = false;
        this.engageDistance = CRUISE_MISSILE_ENGAGE_DISTANCE; // pixels (Switches to terminal homing when close)
    }

    update() {
        if (!this.alive || this.exploded) return;

        this._updateAcceleration();
        this.frameCounter++;
        this._updateGuidance();
        this._avoidObstacles();

        this.x += Math.cos(this.angle + this.driftAngle) * this.speed;
        this.y += Math.sin(this.angle + this.driftAngle) * this.speed;
        this.driftAngle *= 0.85;

        this._updateTrail();

        this.lifetime--;
        if (this.lifetime <= 0) { this.alive = false; return; }

        if (this.armingTimer > 0) { this.armingTimer--; return; }

        this._checkMapCollision();
    }

    /** Gradually accelerate from rest to cruise speed. */
    _updateAcceleration() {
        this.speed = Math.min(this.speed + this.acceleration, this.maxSpeed);
    }

    /** Manage path-following vs. terminal-homing guidance. */
    _updateGuidance() {
        const target = this._getTarget();
        if (!target) return;

        const dx = (target.x + target.width / 2) - this.x;
        const dy = (target.y + target.height / 2) - this.y;

        if (!this.homingActive && this.frameCounter > this.homingDelay) {
            if (dx * dx + dy * dy < this.engageDistance * this.engageDistance) {
                this.homingActive = true;
                this.path = null;
            }
        }

        if (this.homingActive) {
            const diff = this._normalizeAngle(Math.atan2(dy, dx) - this.angle);
            this.angle += Math.max(-CRUISE_MISSILE_TURN_RATE,
                Math.min(CRUISE_MISSILE_TURN_RATE, diff));
        } else if (this.path) {
            this._followPath();
        }
    }

    /** Spawn heavy smoke/fire trail particles. */
    _updateTrail() {
        if (this.frameCounter % 2 !== 0) return;
        for (let i = 0; i < 3; i++) {
            const tp = new TrailParticle(
                this.x + (Math.random() - 0.5) * 8,
                this.y + (Math.random() - 0.5) * 8,
                PARTICLE_LIFETIME * 2.0
            );
            if (this.homingActive && Math.random() < 0.4) {
                tp.color = 'rgba(255, 60, 0, 0.9)';
                tp.vx = (Math.random() - 0.5) * 4.0;
                tp.vy = (Math.random() - 0.5) * 4.0;
            } else {
                tp.color = 'rgba(180, 180, 180, 0.8)';
                tp.vx = (Math.random() - 0.5) * 2.0;
                tp.vy = (Math.random() - 0.5) * 2.0;
            }
            this.game.particles.push(tp);
        }
    }

    /** OBB map collision check using rotated AABB of the missile hull. */
    _checkMapCollision() {
        const map = this.game.map;
        const TS = TILE_SIZE;
        const cos = Math.cos(this.angle + this.driftAngle);
        const sin = Math.sin(this.angle + this.driftAngle);

        const corners = [
            { x: -10, y: -3 }, { x: 8, y: -3 },
            { x: 10, y: 3 }, { x: -8, y: 3 }
        ];

        let minX = Infinity, maxX = -Infinity;
        let minY = Infinity, maxY = -Infinity;
        for (const pt of corners) {
            const rx = pt.x * cos - pt.y * sin;
            const ry = pt.x * sin + pt.y * cos;
            if (rx < minX) minX = rx;
            if (rx > maxX) maxX = rx;
            if (ry < minY) minY = ry;
            if (ry > maxY) maxY = ry;
        }

        const startC = Math.floor((this.x + minX + 2) / TS);
        const endC = Math.floor((this.x + maxX - 2) / TS);
        const startR = Math.floor((this.y + minY + 2) / TS);
        const endR = Math.floor((this.y + maxY - 2) / TS);

        // 5面の坂と面取りの近くでは、矩形を形で当てる（板の先の削れた空中をかすめて爆発しない）。
        // それ以外は今までのタイルの総当たりのまま。端のタイルを含む閉区間なので、半開の
        // rectHitsTerrain に替えると矩形の端がタイルの境目ちょうどのとき答えが変わる（段2の
        // collidesWithTerrain と同じく、形のあるタイルの近くだけ形で見る）
        const x0 = this.x + minX + 2, y0 = this.y + minY + 2;
        const x1 = this.x + maxX - 2, y1 = this.y + maxY - 2;
        let hit;
        if (map.hasShapedTileIn(x0, y0, x1 - x0, y1 - y0)) {
            hit = map.rectHitsTerrain(x0, y0, x1 - x0, y1 - y0);
        } else {
            // 地図の上の外（row −1）で当たると hitR が −1 になって「当たらなかった」と同じに読まれる
            // （上端すれすれでは爆発せず、画面外の判定で消える）。5面以外の軌跡を変えないため、そのまま残す
            let hitR = -1;
            outer: for (let r = startR; r <= endR; r++) {
                for (let c = startC; c <= endC; c++) {
                    if (map.isSolid(r, c)) { hitR = r; break outer; }
                }
            }
            hit = hitR !== -1;
        }

        if (hit) {
            this._explode(true);
            return;
        }

        if (this.x < 0 || this.x > map.width || this.y < 0 || this.y > map.height) {
            this.alive = false;
        }
    }

    _followPath() {
        if (!this.path || this.currentPathIndex >= this.path.length) {
            this.path = null;
            return;
        }

        const pt = this.path[this.currentPathIndex];
        const dx = pt.x - this.x;
        const dy = pt.y - this.y;

        if (dx * dx + dy * dy < TILE_SIZE * TILE_SIZE) {
            this.currentPathIndex++;
            return;
        }

        const diff = this._normalizeAngle(Math.atan2(dy, dx) - this.angle);
        const rate = CRUISE_MISSILE_TURN_RATE * 2;
        this.angle += Math.max(-rate, Math.min(rate, diff));
    }

    /** Wrap an angle to the range (-π, π]. */
    _normalizeAngle(a) {
        while (a < -Math.PI) a += Math.PI * 2;
        while (a > Math.PI) a -= Math.PI * 2;
        return a;
    }

    _getTarget() {
        // Cruise missile prioritizes the Carrier. If dead, targets Player.
        const carrier = this.game.carrier;
        if (carrier && carrier.alive) {
            return carrier;
        }
        const player = this.game.player;
        if (player && player.alive && !player.docked) {
            return player;
        }
        return null;
    }

    _avoidObstacles() {
        const { driftAngle, turn } = avoidObstacle({
            x: this.x, y: this.y, angle: this.angle, map: this.game.map,
            // 経路を辿っている間は見通しを詰める（角に過剰反応させない）
            lookAhead: this.homingActive ? 40 : (this.path ? 50 : 80),
            sideDrift: 0.12, sideTurn: 0.03,
            deadEndDrift: 0.1,
        });
        if (driftAngle === 0 && turn === 0) return;

        this.driftAngle = driftAngle;
        // 終末誘導中と経路追従中は進路を変えない（経路から外れてしまう）
        if (!this.homingActive && !this.path) this.angle += turn;
    }

    /** 町の厚い壁に当たった。岩に当たったときと同じ _explode() */
    onTownWall(x, y) {
        this.x = x;
        this.y = y;
        this._explode(true);
    }

    /**
     * @param {boolean} fromEnemy 自機に撃ち落とされたのではなく、自分で当たって爆発した。
     *   町（敵の陣地）と地雷は、敵の弾の爆発では巻き込まない（playBlast の fromEnemy）。
     *   自機が撃ち落とした爆発（既定）は、自機の戦果なので町も地雷も巻き込む
     */
    _explode(fromEnemy = false) {
        if (this.exploded) return;
        this.exploded = true;
        this.alive = false;

        const map = this.game.map;
        const tile = map.pixelToTile(this.x, this.y);

        // AOE Map destruction (large blast like a grenade)
        map.destroyArea(tile.r, tile.c, GRENADE_BLAST_RADIUS);

        // Visual and Audio feedback
        playBlast(this.game, this.x, this.y, 'cruise', undefined, { fromEnemy });
        audioManager.playExplosion(true, this.x);
        if (this.game.camera) this.game.camera.shake(8, 15);
    }

    draw(ctx) {
        if (!this.alive || this.exploded) return;

        // --- Debug: Draw A* Path ---
        if (this.path && this.path.length > 0) {
            ctx.save();
            ctx.strokeStyle = 'rgba(0, 255, 255, 0.4)'; // Cyan translucent line
            ctx.setLineDash([5, 5]); // Dashed line for a "scanning" look
            ctx.lineWidth = 1;
            ctx.beginPath();

            // Start from the missile's position
            ctx.moveTo(this.x, this.y);

            // Draw lines through remaining waypoints
            for (let i = this.currentPathIndex; i < this.path.length; i++) {
                const pt = this.path[i];
                ctx.lineTo(pt.x, pt.y);
            }
            ctx.stroke();
            ctx.restore();
        }

        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.angle + this.driftAngle);

        const hasGrad = typeof ctx.createLinearGradient === 'function';
        // 2026年版 大型ステルス巡航ミサイル（アフターバーナー＋後退翼＋立体胴体＋シーカー）
        if (hasGrad) {
            const jet = ctx.createLinearGradient(-22, 0, -8, 0);
            jet.addColorStop(0, 'rgba(60, 220, 255, 0)');
            jet.addColorStop(0.45, 'rgba(255, 130, 35, 0.85)');
            jet.addColorStop(1, '#FFFFFF');
            ctx.fillStyle = jet;
        } else {
            ctx.fillStyle = '#FF8800';
        }
        ctx.beginPath();
        ctx.moveTo(-8.5, -2.8);
        ctx.lineTo(-21, 0);
        ctx.lineTo(-8.5, 2.8);
        ctx.closePath();
        ctx.fill();

        // 大型後退デルタ主翼＋尾翼
        ctx.fillStyle = '#C81E2B';
        ctx.beginPath();
        ctx.moveTo(2, -3); ctx.lineTo(-3, -7.2); ctx.lineTo(-6.2, -7.2); ctx.lineTo(-4.5, -3);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(2, 3); ctx.lineTo(-3, 7.2); ctx.lineTo(-6.2, 7.2); ctx.lineTo(-4.5, 3);
        ctx.closePath();
        ctx.fill();

        // 立体ステルス胴体
        if (hasGrad) {
            const bg = ctx.createLinearGradient(0, -3.5, 0, 3.5);
            bg.addColorStop(0, '#9AA8B8');
            bg.addColorStop(0.45, '#4A5462');
            bg.addColorStop(1, '#1A2028');
            ctx.fillStyle = bg;
        } else {
            ctx.fillStyle = '#444444';
        }
        ctx.fillRect(-8.5, -3.2, 16.5, 6.4);
        ctx.fillStyle = '#FF3848';
        ctx.fillRect(2.5, -3.2, 2.2, 6.4);
        ctx.fillStyle = 'rgba(235, 248, 255, 0.55)';
        ctx.fillRect(-7.5, -2.5, 14.5, 1.0);

        // 鋭利な弾頭ノーズコーン＋発光シーカー
        ctx.fillStyle = '#FFD238';
        ctx.beginPath();
        ctx.moveTo(8, -3.2);
        ctx.lineTo(15, 0);
        ctx.lineTo(8, 3.2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#3EF2FF';
        ctx.fillRect(9.5, -0.8, 2.2, 1.6);

        // Draw HP indicator if damaged
        if (this.hp < CRUISE_MISSILE_HP) {
            ctx.fillStyle = 'rgba(255, 45, 45, 0.45)';
            ctx.fillRect(-8.5, -4, 17, 8);
        }

        ctx.restore();
    }
}
