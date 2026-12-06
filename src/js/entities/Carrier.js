// ============================================
// Carrier (Supply Mothership)
// ============================================

import {
    TILE_SIZE,
    CARRIER_WIDTH, CARRIER_HEIGHT, CARRIER_SPEED, CARRIER_PUSH_SPEED_SCALE, PLAYER_MAX_SPEED,
    CARRIER_MAX_HP, CARRIER_INITIAL_LIVES, EXTRA_LIFE_FLASH_FRAMES,
    CARRIER_MAX_FALLING_SPEED,
    WATER_FALL_SPEED_SCALE,
    GRAVITY, FRICTION, SLOPE_CLIMB_MARGIN,
    HOVER_SNOW_MIST_MAX_ALT, HOVER_SNOW_MIST_INTERVAL, HOVER_SNOW_MIST_COUNT,
    HOVER_WATER_MIST_MAX_ALT, HOVER_WATER_MIST_INTERVAL, CARRIER_WATER_MIST_SCALE,
} from '../utils/Constants.js';
import { collidesWithTerrain } from '../utils/Physics.js';
import { liftOutOfFloor, floorBelow } from '../utils/slopeMotion.js';
import { SlopeBody } from './slopeBody.js';
import { motionFor, LAND_MOTION } from '../world/StageEnvironment.js';
import { groundClearance, groundSlopeDirection, snowMistOriginY, hoverGroundIsSnow, waterClearance, hoverWaterMistCount, hoverWaterMistCloseness } from '../utils/surface.js';
import { createDestructionFinale } from './DestructionFinale.js';
import { playDestruction } from './destruction.js';

// draw() は当たり判定より上に船体を描く（「浮いている感じを出すため」）。
// 雪煙の高さ判定は見た目の船底基準にしたいので、判定側でも同じ分だけ差し引く。
const CARRIER_FLOAT_DRAW_OFFSET = 8;

export class Carrier {
    constructor(game, x, y) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.spawnX = x;
        this.spawnY = y;
        this.width = CARRIER_WIDTH;
        this.height = CARRIER_HEIGHT;
        this.vx = 0;
        this.vy = 0;
        // 環境の物理係数。update() で毎フレーム引き直す（Player と同じ手順）。
        this.motion = LAND_MOTION;
        this.alive = true;

        this.hp = CARRIER_MAX_HP;
        this.maxHp = this.hp;
        this.lives = CARRIER_INITIAL_LIVES;

        // Platform area for docking (relative to carrier x)
        this.platformLeft = 16;
        this.platformRight = 48;

        this.damageTimer = 0;
        this.lifeUpTimer = 0;   // 1UP 直後の「1UP」表示＆HUD点滅の残りフレーム
    }

    update() {
        if (!this.alive) return;

        const input = this.game.input;
        const player = this.game.player;

        // Carrier moves with A/D when player is docked
        if (player && player.docked) {
            if (input.isKeyDown('KeyA') || input.isKeyDown('ArrowLeft')) {
                this.vx -= CARRIER_SPEED;
            }
            if (input.isKeyDown('KeyD') || input.isKeyDown('ArrowRight')) {
                this.vx += CARRIER_SPEED;
            }
        }

        // Friction & Gravity
        this.vx *= FRICTION;
        if (Math.abs(this.vx) < 0.05) this.vx = 0;
        // 自機に横から押されているあいだは、その速さで動く（pushFrom）。摩擦の後に置くのは、押した速さが
        // そのまま出るように（摩擦の前だと 0.82 倍になって「自機の半分」より遅くなる）。離せば上の摩擦で滑って止まる
        if (this.pushVx) {
            this.vx = this.pushVx;
            this.pushVx = 0;
        }
        this.motion = motionFor(this.game, this.x + this.width / 2, this.y + this.height / 2);
        this.vy += GRAVITY * this.motion.gravity + (this.motion.downforce || 0);
        const fallScale = this.motion.fallSpeedScale !== undefined
            ? this.motion.fallSpeedScale
            : (this.motion.speed < 1 ? WATER_FALL_SPEED_SCALE : 1);
        const maxFall = CARRIER_MAX_FALLING_SPEED * fallScale;
        if (this.vy > maxFall) this.vy = maxFall;

        // Movement with collision
        this._moveAndCollide();
        this._applyBuoyancy();

        // Keep docked player on top
        if (player && player.docked) {
            player.x = this.x + this.width / 2 - player.width / 2;
            player.y = this.y - player.height;
        }

        // Damage alert timer
        if (this.damageTimer > 0) {
            this.damageTimer--;
        }
        if (this.lifeUpTimer > 0) {
            this.lifeUpTimer--;
        }

        this._kickHoverSnowMist();
        this._kickHoverWaterMist();
    }

    /**
     * 雪面の上にいるあいだ、船体の下で粉雪が舞う。
     *
     * 自機・敵アタッカーは重力に逆らうホバー推力を持ち、「浮いている(MIN_ALT
     * 以上)」と「接地して歩いている(SNOW_KICK)」を高さで住み分けられる。
     * キャリアにはそのホバー推力が無く、重力で落ちて地形に密着した位置で
     * そのまま止まるだけ（実機の指摘: SpawnManager は床にぴったり乗る高さへ
     * 配置するため、実プレイでは地面から16px以上浮いた状態がほぼ発生しない
     * ── 下限を自機・敵アタッカーと同じ MIN_ALT にすると事実上一度も鳴らない）。
     * 「止まっていても常にスラスターは動いている」という設定なので、
     * キャリアだけは下限を設けず、上限(MAX_ALT)以内なら接地に近い高さでも出す。
     *
     * 横幅が広い（CARRIER_WIDTH=64px=4タイル）ので、船体中心1点ではなく
     * 左・中央・右の3等分それぞれの下で独立に判定する（実機の指摘: 左右2カ所では
     * 足りず、片側が段差にかかっているようなときのためにも中央が要る）。
     */
    _kickHoverSnowMist() {
        if (!this.game.spawnSnowMist) return;
        if (this.motion.slide <= 0) return;
        const thirdWidth = this.width / 3;
        this._kickHoverSnowMistSide('L', this.x);
        this._kickHoverSnowMistSide('C', this.x + thirdWidth);
        this._kickHoverSnowMistSide('R', this.x + thirdWidth * 2);
    }

    /**
     * 船体の1/3ぶんの footprint で1カ所だけ判定する。距離は当たり判定ではなく
     * **見た目の船底**基準にする。draw() が船体を CARRIER_FLOAT_DRAW_OFFSET だけ
     * 上にずらして描く（浮いている感じを出すため）ぶん、判定側の足元もその分だけ
     * 浅くした footprint で見る（実機の指摘）。
     */
    _kickHoverSnowMistSide(side, footX) {
        const footprint = { x: footX, y: this.y, width: this.width / 3, height: this.height - CARRIER_FLOAT_DRAW_OFFSET };
        const clearance = groundClearance(footprint, this.game, HOVER_SNOW_MIST_MAX_ALT);
        if (clearance === null) return;
        if (!hoverGroundIsSnow(footprint, this.game, clearance)) return;   // 無敵ブロックの上には雪が無い
        const timerKey = `_hoverMistTimer${side}`;
        this[timerKey] = (this[timerKey] || 0) + 1;
        if (this[timerKey] % HOVER_SNOW_MIST_INTERVAL !== 0) return;
        const onSlope = groundSlopeDirection(footprint, this.game, clearance) !== 0;
        // 地面の本当の上面から出す（snowMistOriginY のコメント）。4px 刻みの探索で見つけた点は岩の中で、
        // 揺れずに止まったキャリアの下では毎回 4px 近く深く、粒がほとんど岩に当たって消えた
        // （本物の5面で止まっている間に見えている粒: 坂 22 → 118、平地 15 → 約 120。直す前の main は
        // 着地のたびの 1px 弱の揺れで浅い所から出ることがあり 70・48）
        this.game.spawnSnowMist(footprint.x + footprint.width / 2, snowMistOriginY(footprint, this.game, clearance), HOVER_SNOW_MIST_COUNT, onSlope);
    }

    /**
     * 水面の上にいるあいだ、船体の下で水滴が舞う（_kickHoverSnowMist の水面版）。
     * キャリアは _applyBuoyancy で水面にぴったり浮くので、雪と同じ理由で下限は
     * 設けない（浮いた位置の clearance はほぼ0になる）。左・中央・右の3等分も同じ。
     */
    _kickHoverWaterMist() {
        if (!this.game.spawnWaterMist) return;
        if (!this.game.env || this.game.env.kind !== 'water') return;
        const thirdWidth = this.width / 3;
        this._kickHoverWaterMistSide('L', this.x);
        this._kickHoverWaterMistSide('C', this.x + thirdWidth);
        this._kickHoverWaterMistSide('R', this.x + thirdWidth * 2);
    }

    _kickHoverWaterMistSide(side, footX) {
        const footprint = { x: footX, y: this.y, width: this.width / 3, height: this.height - CARRIER_FLOAT_DRAW_OFFSET };
        const clearance = waterClearance(footprint, this.game, HOVER_WATER_MIST_MAX_ALT);
        if (clearance === null) return;
        const timerKey = `_hoverWaterMistTimer${side}`;
        this[timerKey] = (this[timerKey] || 0) + 1;
        if (this[timerKey] % HOVER_WATER_MIST_INTERVAL !== 0) return;
        // 自機・敵アタッカーより控えめに（CARRIER_WATER_MIST_SCALE のコメント）
        const count = Math.round(hoverWaterMistCount(clearance) * CARRIER_WATER_MIST_SCALE);
        const closeness = hoverWaterMistCloseness(clearance);
        this.game.spawnWaterMist(footprint.x + footprint.width / 2, footprint.y + footprint.height + clearance, count, closeness);
    }

    // ------------------------------------------
    // Physics
    // ------------------------------------------

    _moveAndCollide() {
        const map = this.game.map;
        const prevGrounded = this._grounded;
        this._grounded = false;

        // --- Horizontal ---
        const dx = this.vx * this.motion.speed;
        this.x += dx;
        // 5面の坂と面取り: 斜辺の外へ持ち上げて進む（1フレームに横の移動量＋余裕まで。戦車と同じ）。
        // 下の段差の手順（3px ずつ持ち上げる）のままだと、坂の1タイルごとに跳ねて斜辺から浮いた
        const lift = this._collidesWithMap() && this._touchesShapedTile(dx, 0)
            ? liftOutOfFloor(map, this, Math.abs(dx) + SLOPE_CLIMB_MARGIN, this._slopePoints)
            : null;
        if (lift !== null) {
            this.y -= lift;
        } else if (this._collidesWithMap()) {
            // Check if it's a 1-tile step
            this.y -= TILE_SIZE;
            const canClimb = !this._collidesWithMap();
            this.y += TILE_SIZE;

            if (canClimb) {
                this.x -= this.vx * this.motion.speed;
                this.y -= 3;
                this.vy = 0;
            } else {
                this.x -= this.vx * this.motion.speed;
                this.vx = 0;
            }
        }

        // Push non-docked player out of the way
        this._pushPlayer();

        // --- Vertical ---
        const dy = this.vy * this.motion.speed;
        const yBefore = this.y;
        this.y += dy;
        if (this._collidesWithMap()) {
            // 坂への着地は斜辺へ（タイルの上端ではない）。四角い床と同じく 0.01px 浮かせる
            const landLift = this.vy > 0 && this._touchesShapedTile(0, dy)
                ? liftOutOfFloor(map, this, Math.abs(dy) + SLOPE_CLIMB_MARGIN, this._slopePoints)
                : null;
            if (landLift !== null) {
                this.y -= landLift + 0.01;
                this._grounded = true;
            } else if (this.vy > 0) {
                this.y = Math.floor((this.y + this.height) / TILE_SIZE) * TILE_SIZE - this.height - 0.01;
                this._grounded = true;
                // 形のあるタイルの近くで、四角いタイル用のスナップが船体を岩（上の浮いた板など）に
                // 置いたら、動く前の高さへ戻す（自機の _undoSnapIntoRock と同じ）。船体の点のすき間に
                // 浮いた板の先が入った状態で落ちると、床と思って 15px 持ち上げ、上の板に刺さって
                // 動けなくなった（段4の最終レビュー。本物の5面で 177 回中 16 回）
                this._undoSnapIntoRock('y', yBefore);
            } else if (this.vy < 0) {
                this.y = Math.ceil(this.y / TILE_SIZE) * TILE_SIZE + 0.01;
            }
            this.vy = 0;
        } else if (prevGrounded && this.vy >= 0) {
            // 坂を下るとき: 横へ動いた分だけ床が下がっていたら、落下を待たずに斜辺へ下ろす（戦車と同じ）。
            // 下ろすのは横の移動量＋余裕までなので、崖では落ちる
            const reach = Math.abs(dx) + SLOPE_CLIMB_MARGIN;
            if (this._touchesShapedTile(reach, reach)) {
                const floor = floorBelow(map, this, reach, this._slopePoints, 1);
                if (floor !== null) {
                    const prevY = this.y;
                    this.y = floor - this.height - 0.01;
                    if (this._collidesWithMap()) this.y = prevY;
                    else { this.vy = 0; this._grounded = true; }
                }
            }
        }
    }

    /**
     * 水面に浮く。キャリアには重力に逆らうホバー推力が無く、水は衝突しない
     * （isSolidAtPixel が false）ので、_moveAndCollide だけでは水域で床の
     * 無い場所まで沈み続けてしまう。船体中心の直下が水なら、その水塊の液面
     * (map.getSurfaceY)を疑似的な床として扱い、底(y+height)がそこに届いたら
     * それ以上沈ませない。
     *
     * 陸地に来れば(直下が水でなくなれば)何もしないので、通常のソリッド衝突に
     * そのまま戻る。
     */
    _applyBuoyancy() {
        if (!this.game.env || this.game.env.kind !== 'water') return;
        const map = this.game.map;
        if (!map || !map.isWater || !map.getSurfaceY) return;
        const cx = this.x + this.width / 2;
        const bottomY = this.y + this.height;
        const r = Math.floor(bottomY / TILE_SIZE);
        const c = Math.floor(cx / TILE_SIZE);
        if (!map.isWater(r, c)) return;
        const surfaceY = map.getSurfaceY(r, c);
        if (surfaceY < 0) return;
        const floatY = surfaceY - this.height;
        if (this.y > floatY) {
            this.y = floatY;
            if (this.vy > 0) this.vy = 0;
        }
    }

    /**
     * 自機に横から押された（Player._pushOutOfCarrierHorizontally）。次の update でこの向きへ
     * 自機の歩きの最高速 × CARRIER_PUSH_SPEED_SCALE で動く。自機は母艦の後に更新されるので、
     * 押したぶんは次のフレームに効く
     * @param {-1|1} dir 押された向き
     */
    pushFrom(dir) {
        this.pushVx = dir * PLAYER_MAX_SPEED * CARRIER_PUSH_SPEED_SCALE;
    }

    _pushPlayer() {
        const player = this.game.player;
        if (!player || !player.alive || player.docked || this.vx === 0) return;

        // Simple AABB overlap check
        if (player.x < this.x + this.width &&
            player.x + player.width > this.x &&
            player.y < this.y + this.height &&
            player.y + player.height > this.y) {

            const xBefore = player.x;
            if (this.vx > 0 && player.x + player.width / 2 >= this.x + this.width / 2) {
                player.x = this.x + this.width;
            } else if (this.vx < 0 && player.x + player.width / 2 <= this.x + this.width / 2) {
                player.x = this.x - player.width;
            }
            // 押した先が岩の中なら押さない（壁際の自機を壁へ押し込んでいた。Player の押し出しと同じ規則）。
            // 自機は母艦と重なったまま残るが、次のフレーム以降に離れる
            if (player.x !== xBefore && player._collidesWithMap()) player.x = xBefore;
        }
    }

    _collidesWithMap() {
        // 点は _slopePoints（ファイル末尾）。坂と面取りは形で当てる
        const map = this.game.map;
        if (collidesWithTerrain(this, map, this._slopePoints(this))) return true;
        // 形のあるタイルの近くでは、点の囲む矩形でも当てる（既定の点の collidesWithTerrain と同じ規則。
        // 点を渡すとその規則が働かないので、ここで足す）。面取りの先の岩は 2px ほどの細い楔になり、
        // 点の格子では拾えず、船体が浮いた板に刺さった（実機の指摘、2面。本物の2面で走らせた
        // 4848 回のうち 46.5% で船体が岩に入っていた）
        return map.hasShapedTileIn(this.x, this.y, this.width, this.height)
            && map.rectHitsTerrain(this.x + 2, this.y + 2, this.width - 4, this.height - 3);
    }

    // ------------------------------------------
    // Docking
    // ------------------------------------------

    canDock(player) {
        if (player.docked) return false;
        const px = player.x + player.width / 2;
        const py = player.y + player.height;

        const onPlatform =
            px >= this.x + this.platformLeft &&
            px <= this.x + this.platformRight &&
            py >= this.y - 5 &&
            py <= this.y + 5 &&
            player.onGround === false;

        const onTop =
            px >= this.x + this.platformLeft &&
            px <= this.x + this.platformRight &&
            Math.abs((player.y + player.height) - this.y) < 8;

        return onPlatform || onTop;
    }

    // ------------------------------------------
    // Damage & Respawn
    // ------------------------------------------

    takeDamage(amount) {
        if (!this.alive) return;
        // デバッグ用の無敵モード。母艦が落ちてもランが終わるので、
        // 「止めずに先の面まで進めて確認する」には自機と両方が要る
        if (this.game.debugInvincible) return;
        this.hp -= amount;
        this.damageTimer = 60; // Show alert for 1 second
        this.game.spawnHeavyDamage(this.x + this.width / 2, this.y + this.height / 2);
        if (this.hp <= 0) {
            this.die();
        }
    }

    die() {
        this.alive = false;
        playDestruction(this.game, this, 'carrier');
        const cx = this.x + this.width / 2;
        const cy = this.y + this.height / 2;
        // 母艦の喪失は残機1＝必ずゲームオーバー。ゲーム中で最大の見せ場なので、
        // 敵基地と同じフィナーレ（集中線→衝撃波リング）も重ねる。
        this.game.particles.push(...createDestructionFinale(cx, cy));

        this.lives--;

        // Force undock player if docked
        const player = this.game.player;
        if (player && player.alive && player.docked) {
            player.docked = false;
            player.vy = -3; // Throw player slightly up into the air
            player.walkFrame = 2; // Standing straight
        }
    }

    /** 残機を 1 増やす（満タン時のリペアキット消費が呼ぶ）。「1UP」の表示と HUD 点滅も始める */
    gainLife() {
        this.lives++;
        this.lifeUpTimer = EXTRA_LIFE_FLASH_FRAMES;
    }

    respawn() {
        this.x = (this.spawnX !== undefined) ? this.spawnX : (5 * 16);
        this.y = (this.spawnY !== undefined) ? this.spawnY : (5 * 16);
        this.vx = 0;
        this.vy = 0;
        this.hp = CARRIER_MAX_HP;
        this.lifeUpTimer = 0;
        this.alive = true;
    }

    // ------------------------------------------
    // Draw
    // ------------------------------------------

    draw(ctx) {
        if (!this.alive) return;

        const x = Math.round(this.x);
        const y = Math.round(this.y);
        const drawY = y - CARRIER_FLOAT_DRAW_OFFSET; // Shifted up to simulate float

        this._drawHull(ctx, x, drawY);
        this._drawEngines(ctx, x, drawY);
        this._drawDockingIndicator(ctx, x, drawY);
        this._drawLifeUp(ctx, drawY);
    }

    _drawHull(ctx, x, drawY) {
        const deckW = this.platformRight - this.platformLeft;
        const deckX = x + this.platformLeft;
        const hasGrad = typeof ctx.createLinearGradient === 'function';

        ctx.save();

        // 1) ベース船体（破片パーツ carrierParts と座標・色を一致させる）
        ctx.fillStyle = '#1a3a6a';
        ctx.fillRect(x + 4, drawY + 14, 56, 16);
        ctx.fillStyle = '#AA2222';
        ctx.fillRect(x + 8, drawY + 8, 48, 8);
        ctx.fillStyle = '#CC9900';
        ctx.fillRect(deckX, drawY + 4, deckW, 5);
        ctx.fillStyle = '#FFCC00';
        ctx.fillRect(deckX, drawY + 4, deckW, 2);
        ctx.fillStyle = '#00AAFF';
        ctx.fillRect(x + 28, drawY + 10, 8, 4);

        // 2) 2026年版 ステルス揚陸空母「HA-26 CARRIER」多面体造形
        // 傾斜ステルス下部船体＋艦首・艦尾ノーズフェアリング
        if (hasGrad) {
            const hullGrad = ctx.createLinearGradient(x, drawY + 13, x, drawY + 31);
            hullGrad.addColorStop(0.0, '#4674B8');
            hullGrad.addColorStop(0.45, '#1D3E72');
            hullGrad.addColorStop(1.0, '#0B1830');
            ctx.fillStyle = hullGrad;
        } else {
            ctx.fillStyle = '#1F4278';
        }
        ctx.beginPath();
        ctx.moveTo(x + 4, drawY + 14);
        ctx.lineTo(x + 60, drawY + 14);
        ctx.lineTo(x + 65, drawY + 21);
        ctx.lineTo(x + 58, drawY + 30.5);
        ctx.lineTo(x + 6, drawY + 30.5);
        ctx.lineTo(x - 1, drawY + 21);
        ctx.closePath();
        ctx.fill();

        // 上部クリムゾン装甲フェアリング（面取り傾斜）
        if (hasGrad) {
            const topGrad = ctx.createLinearGradient(x, drawY + 7, x, drawY + 16);
            topGrad.addColorStop(0.0, '#E84258');
            topGrad.addColorStop(0.55, '#A81D32');
            topGrad.addColorStop(1.0, '#4C0A16');
            ctx.fillStyle = topGrad;
        } else {
            ctx.fillStyle = '#B8253A';
        }
        ctx.beginPath();
        ctx.moveTo(x + 11, drawY + 7.5);
        ctx.lineTo(x + 53, drawY + 7.5);
        ctx.lineTo(x + 59, drawY + 15.5);
        ctx.lineTo(x + 5, drawY + 15.5);
        ctx.closePath();
        ctx.fill();

        // 装甲パネルライン・キール陰影・リムハイライト
        ctx.fillStyle = 'rgba(180, 228, 255, 0.34)';
        ctx.fillRect(x + 5, drawY + 14, 54, 1);
        ctx.fillStyle = 'rgba(255, 200, 210, 0.42)';
        ctx.fillRect(x + 11, drawY + 7.5, 42, 1);
        ctx.fillStyle = 'rgba(5, 12, 26, 0.55)';
        ctx.fillRect(x + 18, drawY + 15, 1.2, 15);
        ctx.fillRect(x + 45, drawY + 15, 1.2, 15);
        ctx.fillRect(x + 4, drawY + 22, 56, 1.2);

        // 甲板: 傾斜デッキプレート＋鏡面リム＋流れる着艦誘導灯
        if (hasGrad) {
            const deckGrad = ctx.createLinearGradient(deckX, drawY + 3.5, deckX, drawY + 9);
            deckGrad.addColorStop(0, '#FFE478');
            deckGrad.addColorStop(0.5, '#D49A14');
            deckGrad.addColorStop(1, '#7A5208');
            ctx.fillStyle = deckGrad;
        } else {
            ctx.fillStyle = '#E0AA18';
        }
        ctx.beginPath();
        ctx.moveTo(deckX - 1, drawY + 4);
        ctx.lineTo(deckX + deckW + 1, drawY + 4);
        ctx.lineTo(deckX + deckW - 1.5, drawY + 8.5);
        ctx.lineTo(deckX + 1.5, drawY + 8.5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#FFF7C2';
        ctx.fillRect(deckX, drawY + 4, deckW, 1.3);
        const phase = Math.floor(Date.now() / 160) % 4;
        for (let i = 0; i < 4; i++) {
            const lx = deckX + 4 + i * ((deckW - 10) / 3);
            ctx.fillStyle = (i === phase) ? '#3EF2FF' : 'rgba(46, 230, 255, 0.25)';
            ctx.fillRect(lx, drawY + 6.4, 3.2, 1.4);
        }

        // 流線型コマンドブリッジ（キャノピー＋シアン発光＋斜め反射）
        ctx.fillStyle = '#0D1C34';
        ctx.beginPath();
        ctx.moveTo(x + 26.5, drawY + 10);
        ctx.lineTo(x + 37.5, drawY + 10);
        ctx.lineTo(x + 36, drawY + 14.5);
        ctx.lineTo(x + 28, drawY + 14.5);
        ctx.closePath();
        ctx.fill();
        ctx.shadowColor = '#2EE6FF';
        ctx.shadowBlur = 8;
        ctx.fillStyle = '#38E8FF';
        ctx.fillRect(x + 28, drawY + 10.7, 8, 2.6);
        ctx.fillStyle = 'rgba(235, 253, 255, 0.85)';
        ctx.fillRect(x + 29, drawY + 10.9, 4.5, 1.0);
        ctx.restore();
    }

    _drawEngines(ctx, x, drawY) {
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        ctx.save();
        // ベースエンジンポッド（破片パーツと一致）
        ctx.fillStyle = '#2255AA';
        ctx.fillRect(x, drawY + 18, 8, 10);
        ctx.fillRect(x + 56, drawY + 18, 8, 10);

        // 2026年版 ベクターVTOLタービンナセル（傾斜ダクトカウル＋推進リング）
        for (const isLeft of [true, false]) {
            const px = isLeft ? x : x + 56;
            if (hasGrad) {
                const podGrad = ctx.createLinearGradient(px, drawY + 16, px, drawY + 29);
                podGrad.addColorStop(0, '#7AB2F0');
                podGrad.addColorStop(0.5, '#2A5598');
                podGrad.addColorStop(1, '#0D1F40');
                ctx.fillStyle = podGrad;
            } else {
                ctx.fillStyle = '#2B5AA0';
            }
            ctx.beginPath();
            ctx.moveTo(px + (isLeft ? 2 : 0), drawY + 16.5);
            ctx.lineTo(px + (isLeft ? 8 : 6), drawY + 16.5);
            ctx.lineTo(px + 9, drawY + 28.5);
            ctx.lineTo(px - 1, drawY + 28.5);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = 'rgba(215, 242, 255, 0.55)';
            ctx.fillRect(px + (isLeft ? 2 : 0.5), drawY + 17, 5.5, 1);
            ctx.fillStyle = '#4CF4FF';
            ctx.fillRect(px + 1, drawY + 27.2, 6, 1.4);
        }

        // Thruster plumes（2026年版 加算プラズマジェット＋ノズル光）
        const time = Date.now() / 120;
        const glowOffset = Math.sin(time) * 2.4;
        const nozzles = [
            { nx: x + 4, ny: drawY + 28.5, len: 8.5 + glowOffset, w: 6.5 },
            { nx: x + 60, ny: drawY + 28.5, len: 8.5 + glowOffset, w: 6.5 },
            { nx: x + 23, ny: drawY + 30.5, len: 9.5 + glowOffset, w: 6.5 },
            { nx: x + 41, ny: drawY + 30.5, len: 9.5 + glowOffset, w: 6.5 },
        ];
        ctx.globalCompositeOperation = 'lighter';
        for (const n of nozzles) {
            if (hasGrad) {
                const g = ctx.createLinearGradient(n.nx, n.ny, n.nx, n.ny + n.len);
                g.addColorStop(0, 'rgba(245, 254, 255, 0.96)');
                g.addColorStop(0.4, 'rgba(54, 228, 255, 0.78)');
                g.addColorStop(1, 'rgba(20, 110, 255, 0)');
                ctx.fillStyle = g;
            } else {
                ctx.fillStyle = '#00CCFF';
            }
            ctx.beginPath();
            ctx.moveTo(n.nx - n.w / 2, n.ny);
            ctx.lineTo(n.nx + n.w / 2, n.ny);
            ctx.lineTo(n.nx, n.ny + n.len);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
    }

    _drawDockingIndicator(ctx, x, drawY) {
        const player = this.game.player;
        if (player && !player.docked && this.canDock(player)) {
            ctx.fillStyle = Math.floor(Date.now() / 300) % 2 === 0 ? '#00FF00' : '#005500';
            ctx.fillRect(x + 30, drawY + 2, 4, 2);
        }
    }

    /**
     * キャリア 1UP 直後に機体の上へ出す「1UP」（Player._drawLifeUp と同じ演出）。
     * ドッキング中の自機と同時に 1UP した場合（複数キットで上限5を跨いだとき）は、
     * 自機側の「1UP」と文字が重ならないよう甲板寄りの高さへ少しずらして並べる。
     */
    _drawLifeUp(ctx, drawY) {
        if (this.lifeUpTimer <= 0) return;
        const t = 1 - this.lifeUpTimer / EXTRA_LIFE_FLASH_FRAMES;   // 0 → 1
        const alpha = Math.min(1, (1 - t) / 0.4);                    // 最後の 40% で薄れる
        const player = this.game.player;
        const bothUp = !!(player && player.docked && player.lifeUpTimer > 0);
        const baseY = bothUp ? drawY - 2 : this.y - 28;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = '800 13px "Orbitron", "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.shadowColor = '#2EE6FF';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText('1UP', Math.round(this.x + this.width / 2), Math.round(baseY - t * 18));
        ctx.restore();
    }
}

// 地形の判定の点。坂の部品（slopeMotion.js）が足の列を探すときも同じ点を使う。
// 縦3段 × 横5列。どの2点のあいだも 16px（1タイル）以下にして、船体に掛かる四角いタイルは必ず
// どれかの点が拾うようにしてある。以前は上の段が 3点（30px 空き）・縦は上端と下端の2段だけで、
// 船体の高さの途中にある浮いた板を通り抜け、段差の確かめ（1タイル持ち上げて空くか）も誤って
// 「上れる」と答えて板の中へ持ち上げていた（実機の指摘、2026-11-04。本物の1面で 8.6% の走行）。
// 下の段（足）は前と同じ5点なので、坂の上り下り（footPoints を使う）は変わらない
Carrier.prototype._slopePoints = (c) => {
    const xs = [c.x + 2, c.x + c.width / 4, c.x + c.width / 2, c.x + c.width * 3 / 4, c.x + c.width - 2];
    const ys = [c.y + 2, c.y + c.height / 2, c.y + c.height - 1];
    return ys.flatMap((y) => xs.map((x) => ({ x, y })));
};
// 体の近くに形のあるタイルがあるか（自機・アタッカー・戦車と同じ判定）
Carrier.prototype._touchesShapedTile = SlopeBody._touchesShapedTile;
Carrier.prototype._undoSnapIntoRock = SlopeBody._undoSnapIntoRock;
