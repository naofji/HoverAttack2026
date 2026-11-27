// ============================================
// Bullet - 直進する小さな弾の共通の振る舞い
// ============================================

import { audioManager } from '../audio/AudioManager.js';
import { motionFor } from '../world/StageEnvironment.js';
import { BULLET_WATER_DRAG, BULLET_WATER_MIN_SPEED, BULLET_WATER_TRAIL_INTERVAL, PARTICLE_LIFETIME } from '../utils/Constants.js';
import { TrailParticle } from './Particle.js';

/**
 * マシンガン弾の土台。自機と敵で、速さ・大きさ・寿命・音・色が違うだけで、
 * 「まっすぐ飛ぶ・寿命で消える・壁に当たったら消える」は全く同じだった。
 *
 * 地形は壊さない（壊すのはミサイルとグレネードの仕事）。機体との当たり判定は
 * ここでは見ない。CollisionManager が一括で処理する。
 *
 * 新しい弾を足すときは、このクラスを継承して SPEC を渡す。
 */
// 曳光弾ハロー用の事前生成スプライト（自機＝オレンジ、敵＝イエローの2枚だけキャッシュ）。
// 撃ち合いで弾が数十発飛ぶ場面でも、毎フレームの createRadialGradient 生成を避けて drawImage 1回で済ませる。
const BULLET_HALO_PX = 32;
let bulletHaloSprites = null;

function getBulletHaloSprite(isPlayerOwned) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    if (!bulletHaloSprites) {
        const make = (inner, outer) => {
            const cv = document.createElement('canvas');
            cv.width = BULLET_HALO_PX;
            cv.height = BULLET_HALO_PX;
            const g = cv.getContext('2d');
            if (!g || typeof g.createRadialGradient !== 'function') return null;
            const half = BULLET_HALO_PX / 2;
            const grad = g.createRadialGradient(half, half, 0.5, half, half, half);
            grad.addColorStop(0, inner);
            grad.addColorStop(1, outer);
            g.fillStyle = grad;
            g.fillRect(0, 0, BULLET_HALO_PX, BULLET_HALO_PX);
            return cv;
        };
        bulletHaloSprites = {
            player: make('rgba(255, 150, 45, 0.44)', 'rgba(255, 120, 20, 0)'),
            enemy: make('rgba(255, 230, 60, 0.36)', 'rgba(255, 210, 30, 0)'),
        };
    }
    return isPlayerOwned ? bulletHaloSprites.player : bulletHaloSprites.enemy;
}

export class Bullet {
    /**
     * @param {object} game
     * @param {number} x 発射位置
     * @param {number} y
     * @param {number} angle 進む向き（ラジアン）
     * @param {object} spec 弾の性格
     * @param {number} spec.speed 1フレームに進む距離
     * @param {number} spec.radius 当たり・見た目の半径
     * @param {number} spec.lifetime 消えるまでのフレーム数
     * @param {string} [spec.sound] WEAPON_SOUNDS のキー。無ければ鳴らさない
     */
    constructor(game, x, y, angle, spec) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.vx = Math.cos(angle) * spec.speed;
        this.vy = Math.sin(angle) * spec.speed;
        this.radius = spec.radius;
        this.alive = true;
        // 3面の町の当たり方（Constants の TOWN_PROJECTILE_IMPACT の行）
        this.townKind = 'bullet';
        this.lifetime = spec.lifetime;
        this.frameCounter = 0;

        // 音なしの弾もある（スパイダーの弾が破裂した5発。同時に5つ鳴ると重なって大きくなるので、破裂音1つで代える）
        if (spec.sound) audioManager.playWeapon(spec.sound, this.x, this.y);
    }

    update() {
        if (!this.alive) return;

        // 水中(滝含む)では motion.speed をその場の倍率として移動量に掛けるのではなく、
        // vx/vy 自体を毎フレーム弱める。前者だと「水中だけ遅いが空気に出た瞬間に
        // 元の速さへ戻る」不自然な動きになる（実機の指摘）。抗力方式なら水中でどんどん
        // 減速して止まり、空気に出ても減速済みの速度のまま飛び続ける
        const motion = motionFor(this.game, this.x, this.y);
        if (motion.speed < 1) {
            this.vx *= BULLET_WATER_DRAG;
            this.vy *= BULLET_WATER_DRAG;
            // 寿命が尽きるまで水中に静止したまま漂うのは不自然なので、
            // 十分弱まったら寿命を待たずに自然消滅させる
            if (Math.hypot(this.vx, this.vy) < BULLET_WATER_MIN_SPEED) {
                this.alive = false;
                return;
            }
            // 水中を進んでいることが分かるよう、白い尾を引く（Missile と同じ仕組み）
            this.frameCounter++;
            if (this.frameCounter % BULLET_WATER_TRAIL_INTERVAL === 0) {
                this.game.particles.push(new TrailParticle(this.x, this.y, PARTICLE_LIFETIME));
            }
        }
        const prevY = this.y;   // 着弾で雪面を上から割ったかを見る始点（spawnBulletSnowPuff）
        this.x += this.vx;
        this.y += this.vy;
        this.lifetime--;

        if (this.lifetime <= 0) {
            this.alive = false;
            return;
        }

        // 壁に当たったら消える。弾はブロックを壊さない。5面の坂と面取りは形で当てる（削れた空中は素通り）
        if (this.game.map.isSolidPoint(this.x, this.y)) {
            this.alive = false;
            // 5面の雪面なら雪を舞わせる（自機・敵の弾とも）。雪かどうかの判定は向こう
            if (this.game.spawnBulletSnowPuff) this.game.spawnBulletSnowPuff(this.x, prevY, this.y);
        }
    }

    /** 町の厚い壁に当たった（Town.sweepProjectile）。消えるだけだとバグに見えるので必ず火花を出す */
    onTownWall(x, y) {
        this.x = x;
        this.y = y;
        this.alive = false;
        this.game.spawnSparks(x, y);
    }

    /**
     * 2026年版 ミリタリー曳光弾（トレーサー弾）。
     * 自機弾（オレンジ系）と敵弾（黄色系）を同じ控えめなボリュームに揃え、
     * 派手すぎず撃ち合いの中でも自敵の軌道がはっきり区別できるようにする。
     * 毎フレームの createLinearGradient / createRadialGradient / save・restore を避け、
     * 2段の単色トレーサー線＋キャッシュ済みハロースプライトで 60fps を保つ。
     */
    draw(ctx) {
        if (!this.alive) return;

        const speed = Math.hypot(this.vx, this.vy);
        // 当たり判定半径と描画サイズを分離（自機弾も敵弾と同等の見た目サイズにする）
        const r = this.drawRadius;

        if (speed > 0.2) {
            const ux = this.vx / speed;
            const uy = this.vy / speed;
            // 自機弾・敵弾とも同程度の控えめな曳光尾
            const tailLen = Math.min(12, Math.max(5, speed * 1.15));
            const tx = this.x - ux * tailLen;
            const ty = this.y - uy * tailLen;
            const mx = this.x - ux * (tailLen * 0.45);
            const my = this.y - uy * (tailLen * 0.45);

            const prevComp = ctx.globalCompositeOperation;
            const prevCap = ctx.lineCap;
            ctx.globalCompositeOperation = 'lighter';
            ctx.lineCap = 'round';

            // 尾の外側（淡い残光）＋先端側（高温芯線）の2段でグラデーションを軽量に再現
            ctx.strokeStyle = this.isPlayerOwned ? 'rgba(255, 145, 38, 0.46)' : 'rgba(255, 222, 42, 0.40)';
            ctx.lineWidth = Math.max(1.8, r * 0.95);
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(this.x, this.y);
            ctx.stroke();

            ctx.strokeStyle = this.isPlayerOwned ? 'rgba(255, 232, 185, 0.85)' : 'rgba(255, 255, 205, 0.82)';
            ctx.lineWidth = Math.max(1.0, r * 0.52);
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(this.x, this.y);
            ctx.stroke();

            // 外側の控えめな発光ハロー（ブラウザではキャッシュ済みスプライトを drawImage 1回）
            const haloR = r * 1.9;
            const haloSprite = getBulletHaloSprite(this.isPlayerOwned);
            if (haloSprite && typeof ctx.drawImage === 'function') {
                ctx.drawImage(haloSprite, this.x - haloR, this.y - haloR, haloR * 2, haloR * 2);
            } else if (typeof ctx.createRadialGradient === 'function') {
                const hGrad = ctx.createRadialGradient(this.x, this.y, 0.3, this.x, this.y, haloR);
                if (this.isPlayerOwned) {
                    hGrad.addColorStop(0, 'rgba(255, 150, 45, 0.44)');
                    hGrad.addColorStop(1, 'rgba(255, 120, 20, 0)');
                } else {
                    hGrad.addColorStop(0, 'rgba(255, 230, 60, 0.36)');
                    hGrad.addColorStop(1, 'rgba(255, 210, 30, 0)');
                }
                ctx.fillStyle = hGrad;
                ctx.beginPath();
                ctx.arc(this.x, this.y, haloR, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.lineCap = prevCap;
            ctx.globalCompositeOperation = prevComp;
        }

        // 弾頭本体（派生クラスの bodyColor）＋高温純白コア
        ctx.fillStyle = this.bodyColor;
        ctx.beginPath();
        ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(this.x, this.y, Math.max(1, r * 0.48), 0, Math.PI * 2);
        ctx.fill();
    }

    /** 見た目上の描画半径。既定は当たり判定半径と同じ。 */
    get drawRadius() { return this.radius; }

    /** 弾の外周の色。派生クラスが実装する。 @abstract */
    get bodyColor() { return '#FFFFFF'; }
}
