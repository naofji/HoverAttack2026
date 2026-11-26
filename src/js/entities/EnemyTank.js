// ============================================
// EnemyTank - Hovering ground patrol enemy
// ============================================

import {
    TILE_SIZE, GRAVITY, FRICTION,
    ENEMY_TANK_WIDTH, ENEMY_TANK_HEIGHT, ENEMY_TANK_HP,
    ENEMY_TANK_SPEED, ENEMY_TANK_SIGHT_RANGE,
    ENEMY_TANK_FIRE_INTERVAL, ENEMY_TANK_SCORE,
    ENEMY_TANK_MAX_FALLING_SPEED,

    ENEMY_RECOIL_PROFILES,
    VIEW_CULL_MARGIN, SLOPE_DOWNHILL_ACCEL, ICE_MAX_SLIDE_SPEED, SLOPE_CLIMB_MARGIN,
    ENEMY_TANK_SLIDE_SCALE,
    SNOW_KICK_WALK, SNOW_KICK_SLIDE
} from '../utils/Constants.js';
import { collidesWithTerrain, checkHorizontalEntityCollision, checkVerticalEntityCollision, withinSight } from '../utils/Physics.js';
import { liftOutOfFloor, floorBelow } from '../utils/slopeMotion.js';
import { SlopeBody } from './slopeBody.js';
import { isInView } from '../utils/viewCull.js';
import { floorSlide, groundSlide, approachVx } from '../utils/surface.js';
import { motionFor, LAND_MOTION, sightScaleFor } from '../world/StageEnvironment.js';
import { EnemyBullet } from './EnemyBullet.js';
import { tickRecoil, isRecoiling } from '../utils/Recoil.js';
import { playDestruction } from './destruction.js';
import { applyDamage } from '../utils/damage.js';

import { spawnStateRng } from '../utils/spawnState.js';

export class EnemyTank {
    constructor(game, x, y) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.width = ENEMY_TANK_WIDTH;
        this.height = ENEMY_TANK_HEIGHT;
        this.vx = 0;
        this.vy = 0;
        // 環境の物理係数（水中で重力・速度を落とす等）。update() で毎フレーム引き直す。
        this.motion = LAND_MOTION;
        // 前フレームの接地。雪の粒を接地中だけに絞るのに使う（自機の onGround と対）
        this.grounded = false;
        // 履帯なので雪でも滑らない（utils/surface.js の groundSlide が読む）。
        // 雪煙のほうは床の性質なので、滑らなくても今までどおり上がる
        this.slideScale = ENEMY_TANK_SLIDE_SCALE;
        this.recoilProfile = ENEMY_RECOIL_PROFILES.tank;
        this.recoilTimer = 0;
        this.alive = true;

        this.hp = ENEMY_TANK_HP;
        this.maxHp = this.hp;
        this.score = ENEMY_TANK_SCORE;
        // 初期状態は**湧いた場所**から決める。Math.random() だと同じ週の同じ面でも
        // 走るたびに向きと撃ち出しがずれ、タイムアタックの記録が比べられない
        // （実機の報告。utils/spawnState.js のコメントに経緯）
        const spawnRng = spawnStateRng(game, x, y);
        this.facingRight = spawnRng.next() < 0.5;

        // AI state
        this.fireTimer = Math.floor(spawnRng.next() * ENEMY_TANK_FIRE_INTERVAL);
        this.patrolDir = this.facingRight ? 1 : -1;

        // Hover engine exhaust animation
        this.exhaustTimer = 0;
    }

    update() {
        if (!this.alive) return;

        this.exhaustTimer++;

        // 反動中は巡回の速度で上書きしない（上書きすると反動が1tickで消える）
        const recoiling = tickRecoil(this);

        // --- Patrol Movement ---
        // ここで決めるのは「こう動きたい」。実際に出る速度は下で床が決める
        const desiredVx = recoiling ? this.vx : this.patrolDir * ENEMY_TANK_SPEED;

        // --- Gravity (hover tanks float but are affected by gravity) ---
        // 中心座標で環境を引く。_moveAndCollide はこの後に呼ばれるので、
        // そちら側にも同じ値を持たせて速度への掛け目を揃える（Player と同じ手順）。
        this.motion = motionFor(this.game, this.x + this.width / 2, this.y + this.height / 2);
        this.vy += GRAVITY * this.motion.gravity + (this.motion.downforce || 0);
        if (this.vy > ENEMY_TANK_MAX_FALLING_SPEED) this.vy = ENEMY_TANK_MAX_FALLING_SPEED;

        // --- Friction ---
        // 陸上は今までどおり FRICTION で落ち着く。雪の地形の上では前フレームの
        // 速度が残るので、止まるのにも反転にも時間がかかる（自機と同じ床）
        const slide = groundSlide(this, this.game);
        this.vx = slide
            ? approachVx(this.vx, desiredVx, slide)
            : desiredVx * FRICTION;
        if (Math.abs(this.vx) < 0.05) this.vx = 0;

        // 雪の階段では下りに加速し、雪を蹴る（自機と同じ規則。ホバー戦車なので45度の補間は無し）
        if (this.motion.slide > 0) this._applySnowSlope();

        // --- Movement with collision (carrier-style) ---
        this._moveAndCollide();

        // --- Facing direction ---
        this.facingRight = this.patrolDir > 0;

        // --- AI: Detect and shoot at player ---
        this._handleShooting();
    }

    // ------------------------------------------
    // Physics (similar to Carrier)
    // ------------------------------------------

    /**
     * 雪の階段の下りで加速し、動いているあいだ雪を蹴る。
     * 粒は画面内の戦車だけ（画面外の 9 割で撒くと particles を食い潰す）。
     */
    _applySnowSlope() {
        // 坂の向きは中心の列の床の形から読む（自機と同じ。slopeBody.js の _applySlope のコメント）。
        // 戦車は床の 0.3〜0.9px 上を上下するので、足の下端から半タイル下まで探す
        const map = this.game.map;
        const cx = this.x + this.width / 2, bottom = this.y + this.height;
        const floorY = map.terrainTopY(cx, bottom - 1, bottom + TILE_SIZE / 2);
        const dir = floorY === null ? 0 : map.floorSlopeAt(cx, floorY);
        if (dir !== 0) {
            this.vx += -dir * SLOPE_DOWNHILL_ACCEL;
            this.vx = Math.max(-ICE_MAX_SLIDE_SPEED, Math.min(ICE_MAX_SLIDE_SPEED, this.vx));
        }
        // 粒は接地しているときだけ。_applySnowSlope は _moveAndCollide より前に走るので
        // this.grounded は前フレームの結果（自機が this.onGround を同じ順で見ているのと対）。
        // 接地を条件にしないと、崖から落ちる戦車が空中で雪を撒く
        // 床の性質（floorSlide）も見る: 敵基地の無敵ブロックの上では雪を蹴らない
        if (this.grounded && floorSlide(this, this.game) && this.game.spawnSnowKick && Math.abs(this.vx) > 0.1
            && this.game.camera && isInView(this, this.game.camera, this.game.canvas, VIEW_CULL_MARGIN)) {
            this.game.spawnSnowKick(this.x + this.width / 2, this.y + this.height, dir !== 0 ? SNOW_KICK_SLIDE : SNOW_KICK_WALK);
        }
    }

    _moveAndCollide() {
        const map = this.game.map;
        // 岩の中で詰まっていたら先に真上へ出す（slopeBody.js の _popOutOfRock。決定13 の前は壊れて増えた岩が
        // 足の1段上の行で体の下の角に掛かると、タイルの上端へのスナップでは同じ高さに戻るだけだった。
        // 今は壊れて岩が増えないので、ほかの経路で岩に入ったときの備え）
        this._popOutOfRock();
        const x0 = this.x, y0 = this.y;

        // --- Determine if on ground ---
        this.y += 1;
        const grounded = this._collidesWithMap();
        this.y -= 1;
        this.grounded = grounded;
        // 滑りの判定用。**grounded をそのまま使ってはいけない** ── ホバー戦車は
        // 床の 0.3px 上を上下していて、grounded は1フレームおきに途切れる
        // （実測: G / - / G / -）。途切れたフレームだけ陸上の摩擦に落ちて、
        // 氷の上でも即座に反転していた。足元に地形があるかを直接見る。
        // 戦車は甲板にも敵の頭にも乗らないので、地形以外に乗ることはない。
        // 地形はタイルの形で見る（isSolidPoint）。タイル単位だと5面の坂で斜辺から浮いていても接地になる
        const probeY = this.y + this.height + 1;
        this.onTerrain = map.isSolidPoint(this.x + 2, probeY)
            || map.isSolidPoint(this.x + this.width - 2, probeY);

        // --- Predictive Navigation (User Rules) ---
        // 形のあるタイル（坂）の近くでは、前の床の高さを形で見て決める（_navigateOnSlope）。
        // タイルの中心で見る下の判断のままだと、坂の1段ごとに 16px 持ち上げる瞬間移動になる
        const onSlopeArea = this._touchesShapedTile(this.width + 2, TILE_SIZE);
        if (grounded && !isRecoiling(this) && onSlopeArea) {
            this._navigateOnSlope();
        } else if (grounded && !isRecoiling(this)) { // Only decide path when firmly on the ground
            const frontX = this.patrolDir > 0 ? this.x + this.width + 1 : this.x - 1;
            const tx = Math.floor(frontX / TILE_SIZE);
            const ty = Math.floor((this.y + this.height - 1) / TILE_SIZE); // Tank body Y

            const isSolid = (cx, cy) => {
                return map.isSolidAtPixel(cx * TILE_SIZE + TILE_SIZE / 2, cy * TILE_SIZE + TILE_SIZE / 2);
            };

            const blockFront = isSolid(tx, ty);
            const blockDown1 = isSolid(tx, ty + 1);
            const blockDown2 = isSolid(tx, ty + 2);
            const blockUp = isSolid(tx, ty - 1);

            if (!blockFront && (blockDown1 || blockDown2)) {
                // 1) Front empty, and either 1-level down or 2-level down is solid => go straight
            } else if (blockFront && !blockUp) {
                // 2) Front solid, and above it is empty => step up 1 block and go straight
                // The user says "1マス分ジャンプして" (jump 1 block)
                this.y -= TILE_SIZE;

                // Nudge X over the ledge so it doesn't fall back down immediately
                // By placing the right/left edge 1.0 pixel into the new block, it guarantees
                // vertical collision will detect the block under it on this frame.
                if (this.patrolDir > 0) {
                    this.x = (tx * TILE_SIZE) - this.width + 1.0;
                } else {
                    this.x = (tx * TILE_SIZE) + TILE_SIZE - 1.0;
                }
            } else {
                // 3) Otherwise (e.g. wall too high, or cliff too deep) => turn around
                this.patrolDir *= -1;
                this.vx = this.patrolDir * ENEMY_TANK_SPEED;
            }
        }

        // --- Apply Horizontal Movement ---
        this.x += this.vx * this.motion.speed;

        // 坂なら斜辺の外へ持ち上げて進む（1フレームに横の移動量＋余裕まで）
        const dx = this.vx * this.motion.speed;
        const lift = this._collidesWithMap() && this._touchesShapedTile(dx, 0)
            ? liftOutOfFloor(map, this, Math.abs(dx) + SLOPE_CLIMB_MARGIN, this._slopePoints)
            : null;
        if (lift !== null) this.y -= lift;

        // Safety Fallback (in case of strange map overlaps)
        if (this._collidesWithMap()) {
            this.x -= this.vx * this.motion.speed;
            this.vx = 0;
            if (!isRecoiling(this)) this.patrolDir *= -1;
        }

        // Horizontal Entity Collision
        this._checkHorizontalEntities();

        // --- Vertical ---
        const dy = this.vy * this.motion.speed;
        this.y += dy;
        if (this._collidesWithMap()) {
            // 坂への着地は斜辺へ（タイルの上端ではない）。四角い床と同じく 0.01px 浮かせる
            const landLift = this.vy > 0 && this._touchesShapedTile(0, dy)
                ? liftOutOfFloor(map, this, Math.abs(dy) + SLOPE_CLIMB_MARGIN, this._slopePoints)
                : null;
            if (landLift !== null) {
                this.y -= landLift + 0.01;
            } else if (this.vy > 0) {
                // Landing
                this.y = Math.floor((this.y + this.height) / TILE_SIZE) * TILE_SIZE - this.height - 0.01;
            } else if (this.vy < 0) {
                // Hit ceiling
                this.y = Math.ceil(this.y / TILE_SIZE) * TILE_SIZE + 0.01;
            }
            this.vy = 0;
        } else if (grounded && this.vy >= 0 && onSlopeArea) {
            // 坂を下るとき: 横へ動いた分だけ床が下がっていたら、落下を待たずに斜辺へ下ろす
            // （段を跳ねない）。下ろすのは横の移動量＋余裕までなので崖では落ちる
            const reach = Math.abs(dx) + SLOPE_CLIMB_MARGIN;
            const floor = floorBelow(map, this, reach, this._slopePoints, 1);
            if (floor !== null) {
                const prevY = this.y;
                this.y = floor - this.height - 0.01;
                if (this._collidesWithMap()) this.y = prevY;
                else this.vy = 0;
            }
        }

        // Vertical Entity Collision
        if (this.vy > 0) {
            checkVerticalEntityCollision(this, this._buildEntityList(), () => this._collidesWithMap());
        }

        // 形のあるタイルの近くで、岩の外から始めたフレームを岩の中で終えたら、始めの位置へ戻す。
        // 1段の乗り上げ（16px 持ち上げ）が浮いた菱形の下の1タイルの隙間へ体を入れ、真上も岩なので
        // _popOutOfRock でも出られず、ずっと止まった（段4の最終レビュー。本物の5面で壊しながら走らせて）
        if (this._touchesShapedTile(TILE_SIZE, TILE_SIZE) && this._collidesWithMap()) {
            this.x = x0;
            this.y = y0;
            if (!this._collidesWithMap()) {
                // 同じ乗り上げを繰り返さないよう、壁に当たったときと同じく引き返す
                this.vx = 0;
                this.vy = 0;
                if (!isRecoiling(this)) this.patrolDir *= -1;
            }
        }
    }

    /**
     * 坂（形のあるタイル）の近くの行き先の判断。前の床の上面を形で探し、1タイルより高い壁か
     * 2タイルより深い崖なら引き返す（四角い地形の判断と同じ高さの基準）。それ以外はまっすぐ
     * 進み、上りは横の移動の後の持ち上げ、下りは吸着が斜辺に沿わせる。
     */
    _navigateOnSlope() {
        const map = this.game.map;
        const frontX = this.patrolDir > 0 ? this.x + this.width + 1 : this.x - 1;
        const bottom = this.y + this.height;
        const yFrom = bottom - TILE_SIZE - 1;
        const surf = map.terrainTopY(frontX, yFrom, bottom + 2 * TILE_SIZE);
        if (surf === null || surf <= yFrom) {
            this.patrolDir *= -1;
            this.vx = this.patrolDir * ENEMY_TANK_SPEED;
        }
    }

    /**
     * 押しても Orb が動かない（orbInteractions が呼ぶ）。壁と同じく折り返す。Orb（24px）は1段（16px）より高いので
     * 乗り上げはしない。反動中は向きを変えない（壁のときと同じ）
     */
    onBlockedByOrb() {
        if (isRecoiling(this)) return;
        this.patrolDir *= -1;
        this.vx = this.patrolDir * ENEMY_TANK_SPEED;
    }

    _checkHorizontalEntities() {
        checkHorizontalEntityCollision(this, this._buildEntityList(), () => {
            this.patrolDir *= -1;
        }, () => this._collidesWithMap());
    }

    /** Build collideable entity list (enemies + active player). */
    _buildEntityList() {
        const list = [...this.game.enemies];
        const player = this.game.player;
        if (player && player.alive && !player.docked) list.push(player);
        return list;
    }

    _collidesWithMap() {
        // EnemyTank uses 5 check points (4 corners + bottom center)。点は _slopePoints（ファイル末尾）
        return collidesWithTerrain(this, this.game.map, this._slopePoints(this));
    }

    // ------------------------------------------
    // AI: Shooting
    // ------------------------------------------

    _handleShooting() {
        this.fireTimer--;
        if (this.fireTimer > 0) return;

        const target = this._findTarget();
        if (target) {
            const dx = (target.x + target.width / 2) - (this.x + this.width / 2);
            const dy = (target.y + target.height / 2) - (this.y + this.height / 2);
            const angle = Math.atan2(dy, dx);
            const bulletX = this.x + this.width / 2 + Math.cos(angle) * 8;
            const bulletY = this.y + this.height / 2 + Math.sin(angle) * 4;
            this.game.enemyBullets.push(new EnemyBullet(this.game, bulletX, bulletY, angle));
            this.facingRight = dx > 0;
        }

        this.fireTimer = ENEMY_TANK_FIRE_INTERVAL;
    }

    /**
     * Find the closest valid target within the forward arc.
     * Player is preferred over carrier; both must be within sight range.
     */
    _findTarget() {
        const halfW = this.width / 2;
        const halfH = this.height / 2;
        const selfCX = this.x + halfW;
        const selfCY = this.y + halfH;

        let best = null;
        let minDist = Infinity;

        const check = (entity) => {
            if (!entity || !entity.alive) return;
            const dx = (entity.x + entity.width / 2) - selfCX;
            const dy = (entity.y + entity.height / 2) - selfCY;
            // Only target entities in the forward 180° arc
            if ((this.patrolDir > 0 && dx >= 0) || (this.patrolDir < 0 && dx <= 0)) {
                // 索敵の内外は楕円で、その中での順位付けはユークリッド距離で。
                // 正規化距離で順位を付けると、縦のほうが半径が小さいぶん
                // 横に居る標的が不当に優先されてしまう。
                // 霧では索敵半径が縮む（sightScaleFor、陸上/env無しは1倍）
                if (!withinSight(dx, dy, ENEMY_TANK_SIGHT_RANGE * sightScaleFor(this.game))) return;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist <= minDist) { minDist = dist; best = entity; }
            }
        };

        const player = this.game.player;
        if (player && !player.docked) check(player);
        check(this.game.carrier);
        return best;
    }

    // ------------------------------------------
    // Damage
    // ------------------------------------------

    takeDamage(amount) {
        applyDamage(this, amount);
    }

    die() {
        this.alive = false;
        playDestruction(this.game, this, 'tank');
        this.game.addScore(this.score);
    }

    // ------------------------------------------
    // Drawing
    // ------------------------------------------

    draw(ctx) {
        if (!this.alive) return;

        const x = this.x;
        const y = this.y;

        ctx.save();
        if (!this.facingRight) {
            ctx.translate(x + this.width, y);
            ctx.scale(-1, 1);
        } else {
            ctx.translate(x, y);
        }

        // 1) ベース装甲（破片パーツ tankDebris と座標・色を一致させる）
        ctx.fillStyle = '#CCAA00';
        ctx.fillRect(1, 2, 14, 7);
        ctx.fillStyle = '#DDBB22';
        ctx.fillRect(2, 2, 12, 3);
        ctx.fillStyle = '#2266AA';
        ctx.fillRect(8, 0, 6, 4);
        ctx.fillStyle = '#445566';
        ctx.fillRect(14, 1, 4, 2);
        ctx.fillStyle = '#334455';
        ctx.fillRect(0, 9, 16, 3);

        // 2) 2026年版 ステルス・ホバータンク造形
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        // 傾斜くさび型車体＋サイドスカート
        if (hasGrad) {
            const g = ctx.createLinearGradient(0, 2, 0, 9.5);
            g.addColorStop(0, '#FFE468');
            g.addColorStop(0.5, '#C89E10');
            g.addColorStop(1, '#5A3E04');
            ctx.fillStyle = g;
        } else {
            ctx.fillStyle = '#CFA616';
        }
        ctx.beginPath();
        ctx.moveTo(0.5, 4.5);
        ctx.lineTo(3.5, 2.0);
        ctx.lineTo(13.5, 2.0);
        ctx.lineTo(16.8, 5.2);
        ctx.lineTo(15.8, 9.2);
        ctx.lineTo(0.2, 9.2);
        ctx.closePath();
        ctx.fill();

        // 装甲エッジハイライト＆暗部パネルスリット
        ctx.fillStyle = 'rgba(255, 252, 220, 0.72)';
        ctx.fillRect(3.2, 2.1, 10.2, 1.0);
        ctx.fillStyle = 'rgba(30, 20, 4, 0.55)';
        ctx.fillRect(3, 5.8, 10, 1.1);

        // 低姿勢ステルス砲塔＋発光光学センサー
        if (hasGrad) {
            const tg = ctx.createLinearGradient(7, -0.5, 7, 4.2);
            tg.addColorStop(0, '#5FA8E8');
            tg.addColorStop(0.55, '#2560A0');
            tg.addColorStop(1, '#0F2A4C');
            ctx.fillStyle = tg;
        } else {
            ctx.fillStyle = '#2764A6';
        }
        ctx.beginPath();
        ctx.moveTo(6.8, 4.0);
        ctx.lineTo(8.2, -0.5);
        ctx.lineTo(13.2, -0.5);
        ctx.lineTo(15.0, 2.2);
        ctx.lineTo(14.4, 4.0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FF385C';
        ctx.fillRect(12.2, 0.7, 2.0, 1.4);

        // レール砲身＋先端マズルブレーキ
        ctx.fillStyle = '#3A4C60';
        ctx.fillRect(14, 0.6, 5.5, 2.2);
        ctx.fillStyle = '#C4DCFA';
        ctx.fillRect(14.5, 0.8, 4.2, 0.8);
        ctx.fillStyle = '#1E2A38';
        ctx.fillRect(18.5, 0.2, 1.8, 3.0);

        // 底面ホバースカート＆反重力プラズマクッション
        ctx.fillStyle = '#202E3E';
        ctx.beginPath();
        ctx.moveTo(-0.5, 9.0);
        ctx.lineTo(16.5, 9.0);
        ctx.lineTo(15.4, 11.8);
        ctx.lineTo(0.6, 11.8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#4CE8FF';
        ctx.fillRect(2.5, 10.2, 3.5, 1.0);
        ctx.fillRect(10.0, 10.2, 3.5, 1.0);

        // --- Hover exhaust (soft plasma glow beneath) ---
        const glowAlpha = 0.48 + 0.24 * Math.sin(this.exhaustTimer * 0.15);
        if (hasGrad) {
            const hGrad = ctx.createLinearGradient(0, 11, 0, 14.5);
            hGrad.addColorStop(0, `rgba(150, 245, 255, ${glowAlpha})`);
            hGrad.addColorStop(1, 'rgba(30, 160, 255, 0)');
            ctx.fillStyle = hGrad;
        } else {
            ctx.fillStyle = `rgba(100, 200, 255, ${glowAlpha})`;
        }
        ctx.fillRect(0.5, 11, 15, 3.5);

        ctx.restore();
    }
}

// プロトタイプ既定値。既存テストの一部は `Object.create(EnemyTank.prototype)` で
// constructor を通さずインスタンスを作る（sight-ellipse.test.js など）ため、
// constructor 内の `this.motion = LAND_MOTION;` だけでは救えない（Player.js と同じ理由）。
EnemyTank.prototype.motion = LAND_MOTION;
// 地形の判定の5点（4隅＋足の中央）。坂の部品（slopeMotion.js）が足の列を探すときも同じ点を使う
EnemyTank.prototype._slopePoints = (t) => [
    { x: t.x + 1, y: t.y + 1 },
    { x: t.x + t.width - 1, y: t.y + 1 },
    { x: t.x + 1, y: t.y + t.height - 1 },
    { x: t.x + t.width - 1, y: t.y + t.height - 1 },
    { x: t.x + t.width / 2, y: t.y + t.height - 1 },
];
// 体の近くに形のあるタイルがあるか（自機・アタッカーと同じ判定）
EnemyTank.prototype._touchesShapedTile = SlopeBody._touchesShapedTile;
EnemyTank.prototype._popOutOfRock = SlopeBody._popOutOfRock;
