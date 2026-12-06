// ============================================
// FortressBarrier - 要塞の電磁パルスのバリア
// ============================================
//
// 天井と床に1基ずつユニットが立ち、その間に縦のバリアが張られる。**両方**壊すと
// 消えて奥へ進めるようになる。壁を壊して進むのではなく装置を倒して進む形にした
// のは、横視点のゲームとして成立させるため（縦横の格子は真上から見た間取り図に
// 見える、という実機の指摘への答え）。
//
// 敵の一種にはしていない。game.enemies に入れると撃破数・スコア・Auto Aim の
// 対象に混ざってしまうので、地雷と同じく専用の配列（game.barriers）に置いて
// 自分で当たり判定を回す。
//
// 設計: docs/superpowers/specs/2026-09-06-stage7-fortress-design.md 節4b

import { applyKnockback } from '../utils/Knockback.js';
import {
    TILE_SIZE,
    BARRIER_EMITTER_HP, BARRIER_UNIT_W, BARRIER_UNIT_H, BARRIER_FIELD_W,
    BARRIER_TOUCH_DAMAGE, BARRIER_KNOCKBACK_VX, BARRIER_KNOCKBACK_VY,
    BARRIER_PULSE_PERIOD, BARRIER_COLOR, BARRIER_GLOW_COLOR,
    BARRIER_UNIT_COLOR, BARRIER_UNIT_LAMP_COLOR, BARRIER_UNIT_LAMP_OFF_COLOR,
    BARRIER_FLARE_FRAMES, BARRIER_FLARE_WIDTH, BARRIER_FLARE_HEIGHT,
    BARRIER_SUCK_COUNT, BARRIER_SUCK_RADIUS, BARRIER_SUCK_FRAMES, BARRIER_SUCK_SIZE,
    BARRIER_EXTEND_MAX, BLOCK_EMPTY,
    BARRIER_UNIT_MG_MULT, PLAYER_MISSILE_DAMAGE, PLAYER_MG_DAMAGE, GRENADE_DAMAGE,
} from '../utils/Constants.js';
import { Particle } from './Particle.js';
import { Missile } from './Missile.js';
import { PlayerBullet } from './PlayerBullet.js';
import { Grenade } from './Grenade.js';
import { playBlast } from './destruction.js';
import { recordHit } from '../utils/hitPoint.js';
import { audioManager } from '../audio/AudioManager.js';

function overlaps(a, b) {
    return a.x < b.x + b.width && a.x + a.width > b.x
        && a.y < b.y + b.height && a.y + a.height > b.y;
}

function pointIn(px, py, r) {
    return px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height;
}

/**
 * 線分 (x1, y1)→(x2, y2) と矩形 rect の交差を Liang–Barsky で判定し、
 * 交われば重なり区間の中点 { x, y } を返す。交わらなければ null。
 *
 * 敵基地のレーザー（BaseLaser）は長さ 100px・速度 12px/フレームで、幅 6px のバリアを
 * 1フレームで飛び越すため、中心1点の pointIn だけでは素通りする。線分と矩形の交差を
 * 見ることで、取りこぼしを防ぎつつ光の輪・吸い込み粒を正確な交点高さへ出せる。
 */
function segmentRectHit(x1, y1, x2, y2, rect) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const left = rect.x;
    const right = rect.x + rect.width;
    const top = rect.y;
    const bottom = rect.y + rect.height;

    let t0 = 0;
    let t1 = 1;
    const clip = (p, q) => {
        if (p === 0) return q >= 0;
        const r = q / p;
        if (p < 0) {
            if (r > t1) return false;
            if (r > t0) t0 = r;
        } else {
            if (r < t0) return false;
            if (r < t1) t1 = r;
        }
        return true;
    };

    if (!clip(-dx, x1 - left)) return null;
    if (!clip(dx, right - x1)) return null;
    if (!clip(-dy, y1 - top)) return null;
    if (!clip(dy, bottom - y1)) return null;

    const tm = (t0 + t1) * 0.5;
    return { x: x1 + dx * tm, y: y1 + dy * tm };
}

export class FortressBarrier {
    /**
     * @param {object} game
     * @param {{c:number, top:number, bottom:number}} spec タイル座標。
     *   Map._generateFortress() が fortressZones[].barriers に入れたもの
     */
    constructor(game, spec) {
        this.game = game;
        this.alive = true;
        this.timer = 0;
        const cx = spec.c * TILE_SIZE + TILE_SIZE / 2;
        // ユニットは**矩形と HP を1つのオブジェクトにまとめる**。こうしておくと
        // Game._drawHpBarIfDamaged() にそのまま渡せて、他の敵と同じダメージバーが
        // 出る（矩形と HP が別々だと渡す形が作れない。実機の指摘）
        const unit = (y) => ({
            x: cx - BARRIER_UNIT_W / 2, y,
            width: BARRIER_UNIT_W, height: BARRIER_UNIT_H,
            hp: BARRIER_EMITTER_HP, maxHp: BARRIER_EMITTER_HP, alive: true,
        });
        // 吸収した跡。当たった高さに光の輪を残す（消えるだけだとバグに見える）
        this.flares = [];

        this.units = {
            top: unit(spec.top * TILE_SIZE),
            bottom: unit((spec.bottom + 1) * TILE_SIZE - BARRIER_UNIT_H),
        };
        // バリアの帯はユニットとユニットの間。ユニットを壊すとその向きへ伸びるので、
        // タイル座標を覚えておいて毎フレーム測り直す
        this.col = spec.c;
        this.topRow = spec.top;
        this.bottomRow = spec.bottom;
        this.fieldX = cx - BARRIER_FIELD_W / 2;
        this.fieldW = BARRIER_FIELD_W;
        this._measureField();
    }

    /** この列の (r) が固いか。マップを持たない偽ゲームでは「固い」扱いにして伸ばさない。 */
    _solidAt(r) {
        const map = this.game.map;
        if (!map || !map.grid) return true;
        if (r < 0 || r >= map.rows) return true;
        return map.grid[r][this.col] !== BLOCK_EMPTY;
    }

    /**
     * バリアの上端と下端を地形から測る。
     *
     * 生きているユニットの側は、そのユニットで止まる。**壊れた側は、空中が
     * 続く限り伸びる**（実機の案）。床は硬い岩＝自機が壊せるので、先に床へ穴を
     * 開けてから片方を壊すと、その穴を通って上下の階まで塞がる。
     * **毎フレーム測り直すのが要点** — 固定にすると穴を開けても伸びない。
     */
    _measureField() {
        let topRow = this.topRow;
        if (!this.units.top.alive) {
            for (let i = 0; i < BARRIER_EXTEND_MAX && !this._solidAt(topRow - 1); i++) topRow--;
        }
        let bottomRow = this.bottomRow;
        if (!this.units.bottom.alive) {
            for (let i = 0; i < BARRIER_EXTEND_MAX && !this._solidAt(bottomRow + 1); i++) bottomRow++;
        }
        // 生きているユニットの側はユニットの内側から、壊れた側はタイルの端まで
        const top = this.units.top.alive
            ? this.units.top.y + this.units.top.height
            : topRow * TILE_SIZE;
        const bottom = this.units.bottom.alive
            ? this.units.bottom.y
            : (bottomRow + 1) * TILE_SIZE;
        this.fieldY = top;
        this.fieldH = Math.max(0, bottom - top);
    }

    /**
     * **2基とも壊すまでバリアは消えない**（片方だけでは残る）。
     * 「両方を潰す」が遊びの核なので、片方で消えると成立しない。
     * 残った1基が張り続けている、という絵として読ませる。
     */
    get active() {
        return this.units.top.alive || this.units.bottom.alive;
    }

    get fieldRect() {
        return { x: this.fieldX, y: this.fieldY, width: this.fieldW, height: this.fieldH };
    }

    /** ユニットにダメージ。壊れた瞬間に爆発を出す。 */
    damageEmitter(which, amount) {
        const unit = this.units[which];
        if (!unit.alive) return false;
        unit.hp -= amount;
        if (unit.hp <= 0) {
            unit.hp = 0;
            unit.alive = false;
            playBlast(this.game, unit.x + unit.width / 2, unit.y + unit.height / 2, 'missileHit');
            // 2基目を壊した瞬間だけ、電源が落ちる音を重ねる。1基目では鳴らさない
            // （まだ張られているので「開いた」と誤解させない）
            if (!this.active) audioManager.playBarrierDown(unit.x + unit.width / 2);
            return true;
        }
        return false;
    }

    update() {
        this.timer++;
        const game = this.game;

        // 壊れた側は地形が変われば伸びる。毎フレーム測り直す
        if (this.active) this._measureField();

        // 吸収の跡を進める（バリアが消えたあとも残りを描き切る）
        for (const f of this.flares) f.age++;
        this.flares = this.flares.filter((f) => f.age < BARRIER_FLARE_FRAMES);

        // 1. 飛んでいるものは「ユニットに当たったら削る」「バリアに当たったら吸収」。
        //    ユニットを先に見るのは、ユニットがバリアの手前側にあるので
        //    そちらが優先されないと開けられなくなるため。
        //
        //    **2つの配列を見る。** 自機の弾・グレネードと敵アタッカーの弾は
        //    game.projectiles、敵の弾・ホーミング・反射ビーム・巡航ミサイルは
        //    game.enemyBullets に入る。片方だけ見ると「ホーミングだけ素通りする」
        //    ことになり、実際に実機の指摘で見つかった
        for (const list of [game.projectiles, game.enemyBullets]) {
            for (const proj of list || []) {
                if (!proj.alive || proj.exploded) continue;
                if (proj.isPlayerOwned && this._hitUnit(proj)) continue;
                this.absorbProjectile(proj);
            }
        }

        if (!this.active) return;

        // 2. 自機: ダメージ＋来た方向へ押し戻す。ダメージだけだと強行突破できてしまう
        const player = game.player;
        if (player && player.alive && !player.docked && player.invincibleTimer <= 0
            && overlaps(player, this.fieldRect)) {
            recordHit(player, this.fieldX + this.fieldW / 2, player.y);
            player.takeDamage(BARRIER_TOUCH_DAMAGE);
            this._pushBack(player);
        }

        // 2b. キャリア（母艦）: 自機と同様にダメージ＋来た方向へ押し戻す。
        //     自機がドッキングしたまま母艦ごと強行突破するのを防ぐ。
        const carrier = game.carrier;
        if (carrier && carrier.alive && overlaps(carrier, this.fieldRect)) {
            recordHit(carrier, this.fieldX + this.fieldW / 2, carrier.y);
            carrier.takeDamage(BARRIER_TOUCH_DAMAGE);
            this._pushBack(carrier);
            // 自機がドッキング中なら、母艦の位置同期に合わせて自機座標も即座に外へ戻す
            if (player && player.docked) {
                player.x = carrier.x + carrier.width / 2 - player.width / 2;
                player.y = carrier.y - player.height;
            }
        }

        // 3. 敵: **壁と同じ扱いにして向きを変えさせる**（実機の案）。ダメージは
        //    与えない — 守備隊が自分のバリアで自滅すると「開けた瞬間に出てくる」
        //    という狙いが成立しなくなる。
        //    押し戻して跳ね飛ばすより、巡回の向きを反転させるほうが自然に見えるし、
        //    タンクもドローンも patrolDir を持っていて地形の壁で同じことをしている
        for (const enemy of game.enemies || []) {
            if (!enemy.alive) continue;
            if (enemy.width == null) continue; // 基地など矩形を持たないものは無視
            if (overlaps(enemy, this.fieldRect)) this._turnAway(enemy);
        }
    }

    /**
     * 飛翔体（弾・ミサイル・反射ビーム・基地レーザー）がバリアに掛かったか調べ、
     * 当たっていれば吸収して true を返す。
     *
     * `update()` に加えて `CollisionManager._updateEnemyBullets()` からも呼ぶ。
     * 敵弾・基地レーザーは CollisionManager の中で移動した直後に自機・母艦と当たるため、
     * 移動直後にも吸収を通さないと、バリアのすぐ裏にいる自機が吸収前に被弾してしまう。
     */
    absorbProjectile(proj) {
        if (!this.active || !proj || !proj.alive || proj.exploded) return false;
        const hit = this._projectileHitPoint(proj);
        if (!hit) return false;
        // 吸収。exploded を立てて、着弾の爆発と地形破壊が走らないようにする。
        // 反射ビームや基地レーザーも alive を落とせば帯ごと消える（＝吸われた）
        proj.alive = false;
        proj.exploded = true;
        audioManager.playBarrierAbsorb(hit.x);
        this.flares.push({ y: hit.y, age: 0 });
        this._spawnSuckParticles(hit.y);
        return true;
    }

    /**
     * 飛翔体がバリアの帯（this.fieldRect）に触れた位置 { x, y } を返す。触れていなければ null。
     *
     * 基地レーザー（BaseLaser）は幅 100px・速度 12px/フレームで、幅 6px のバリアを
     * 1フレームで飛び越すため、帯全体（後端→先端）と先端の1フレーム移動線分の両方で
     * 交差判定する（orbInteractions.js の absorbBaseLaser と同じ方針）。
     */
    _projectileHitPoint(proj) {
        const rect = this.fieldRect;
        if (proj.isBaseLaser) {
            const half = (proj.width || 0) * 0.5;
            const dx = proj.dx || 0;
            const dy = proj.dy || 0;
            const angle = proj.angle != null ? proj.angle : Math.atan2(dy, dx);
            const ux = half > 0 ? Math.cos(angle) : 0;
            const uy = half > 0 ? Math.sin(angle) : 0;
            const tx = proj.x - ux * half;
            const ty = proj.y - uy * half;
            const hx = proj.x + ux * half;
            const hy = proj.y + uy * half;
            return segmentRectHit(tx, ty, hx, hy, rect)
                || ((dx !== 0 || dy !== 0) ? segmentRectHit(hx - dx, hy - dy, hx, hy, rect) : null);
        }
        if (pointIn(proj.x, proj.y, rect)) {
            return { x: proj.x, y: proj.y };
        }
        if (proj.isReflectBeam && typeof proj.segments === 'function') {
            for (const s of proj.segments()) {
                const hit = segmentRectHit(s.x1, s.y1, s.x2, s.y2, rect);
                if (hit) return hit;
            }
        }
        return null;
    }

    /**
     * その弾がユニットに与えるダメージ。
     *
     * **弾の種類を見ないと、マシンガンでも一律15になって2発で壊れてしまう**
     * （実機の指摘で見つかった）。ミサイル2発・マシンガン5発になるよう、
     * マシンガンだけ BARRIER_UNIT_MG_MULT を掛ける（素の3だと10発かかって、
     * 撫でて壊すには長すぎる）。グレネードは一撃で潰せる。
     */
    _damageFor(proj) {
        if (proj instanceof PlayerBullet) return PLAYER_MG_DAMAGE * BARRIER_UNIT_MG_MULT;
        if (proj instanceof Grenade) return GRENADE_DAMAGE;
        if (proj instanceof Missile) return PLAYER_MISSILE_DAMAGE;
        return PLAYER_MISSILE_DAMAGE;   // 未知の弾はミサイル扱い
    }

    /** 自機の弾がユニットに当たったか。当たったら削って true。 */
    _hitUnit(proj) {
        for (const which of ['top', 'bottom']) {
            const unit = this.units[which];
            if (!unit.alive) continue;
            if (!pointIn(proj.x, proj.y, unit)) continue;
            this.damageEmitter(which, this._damageFor(proj));
            proj.alive = false;
            proj.exploded = true;
            return true;
        }
        return false;
    }

    /**
     * 敵をバリアの外へ出し、巡回の向きを反転させる。
     *
     * 地形の壁にぶつかったときと同じ扱い（タンクもドローンも patrolDir を反転
     * させている）。**位置も戻すのが要点** — 速度や向きだけ変えても、敵は自分の
     * update() で毎フレーム vx を組み立て直すので、重なったまま押し合って
     * すり抜けることがある。
     */
    _turnAway(enemy) {
        const center = this.fieldX + this.fieldW / 2;
        const enemyCenter = enemy.x + enemy.width / 2;
        // 来た方向は速度で見る。中心の位置で決めると、幅のある敵が半分通過した
        // 時点で判定が反転し、勢いのまま向こう側へ出てしまう
        const dir = enemy.vx ? -Math.sign(enemy.vx) : (enemyCenter < center ? -1 : 1);
        enemy.x = dir < 0
            ? this.fieldX - enemy.width - 1
            : this.fieldX + this.fieldW + 1;
        enemy.vx = 0;
        if (enemy.patrolDir != null) enemy.patrolDir = dir;
        if (enemy.facingRight != null) enemy.facingRight = dir > 0;
    }

    /**
     * 来た方向へ返す（自機だけ）。ダメージと合わせて「強行突破できない」を体で示す。
     *
     * **速度を変えるだけでは足りない。** 敵は自分の AI で毎フレーム vx を
     * 上書きするので、押し戻したつもりでもそのまま突っ切ってしまう（実機の指摘）。
     * 位置そのものを場の外へ戻すことで、速度が何であっても中に居られなくする。
     */
    _pushBack(entity) {
        // 「来た方向」は**速度**で見る。中心の位置で決めると、幅のある敵が半分
        // 通過した時点で判定が反転し、突っ込んだ勢いのまま向こう側へ出てしまう
        // （実際にタンクで起きた）。止まっているものだけ位置で決める
        const center = this.fieldX + this.fieldW / 2;
        const entityCenter = entity.x + entity.width / 2;
        const dir = entity.vx ? -Math.sign(entity.vx) : (entityCenter < center ? -1 : 1);
        // 速度は爆発・ミサイルと同じ applyKnockback で（自機はこれで反動の時間も付き、入力ですぐ消されない）
        applyKnockback(entity, dir, BARRIER_KNOCKBACK_VY, BARRIER_KNOCKBACK_VX);
        // 場の外側の縁へ置き直す。1px 余分に離すのは、次のフレームでまた
        // 重なったと判定されて押し戻しが毎フレーム走り続けるのを防ぐため
        entity.x = dir < 0
            ? this.fieldX - entity.width - 1
            : this.fieldX + this.fieldW + 1;
    }

    /**
     * 吸収の粒。**爆発とは逆に、外から中心へ集まって消える。**
     * バリアの周りに円形に置き、中心へ向かう速度を与えるだけ。
     */
    _spawnSuckParticles(y) {
        const cx = this.fieldX + this.fieldW / 2;
        for (let i = 0; i < BARRIER_SUCK_COUNT; i++) {
            const a = (i / BARRIER_SUCK_COUNT) * Math.PI * 2;
            const px = cx + Math.cos(a) * BARRIER_SUCK_RADIUS;
            const py = y + Math.sin(a) * BARRIER_SUCK_RADIUS;
            // 寿命のあいだにちょうど中心へ着く速さ。着いた瞬間に消えるので
            // 「吸い込まれた」で終わり、通り抜けて散らない
            const vx = (cx - px) / BARRIER_SUCK_FRAMES;
            const vy = (y - py) / BARRIER_SUCK_FRAMES;
            this.game.particles.push(
                new Particle(px, py, vx, vy, BARRIER_COLOR, BARRIER_SUCK_SIZE, BARRIER_SUCK_FRAMES),
            );
        }
    }

    /** 吸収の跡。**縮みながら**薄くなる輪（広げると爆発に見える）。 */
    _drawFlares(ctx) {
        const canPath = typeof ctx.beginPath === 'function' && typeof ctx.arc === 'function';
        for (const f of this.flares) {
            const t = f.age / BARRIER_FLARE_FRAMES;
            const w = BARRIER_FLARE_WIDTH * (1 - t * 0.8);   // 広がるのではなく縮む
            const cx = this.fieldX + this.fieldW / 2;
            ctx.globalAlpha = 1 - t;
            ctx.fillStyle = BARRIER_COLOR;
            ctx.fillRect(cx - w / 2, f.y - BARRIER_FLARE_HEIGHT / 2, w, BARRIER_FLARE_HEIGHT);

            // 2026年版 収束プラズマリング＆純白コア（元の縮む矩形契約を保ったまま重ねる）
            if (canPath) {
                const prevComp = ctx.globalCompositeOperation;
                ctx.globalCompositeOperation = 'lighter';
                const r = Math.max(1.5, (w * 0.55));
                ctx.strokeStyle = '#9CF8FF';
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.arc(cx, f.y, r, 0, Math.PI * 2);
                ctx.stroke();

                ctx.fillStyle = '#FFFFFF';
                ctx.beginPath();
                ctx.arc(cx, f.y, Math.max(1, r * 0.35), 0, Math.PI * 2);
                ctx.fill();
                ctx.globalCompositeOperation = prevComp;
            }
            ctx.globalAlpha = 1;
        }
    }

    draw(ctx) {
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        const hasRad = typeof ctx.createRadialGradient === 'function';
        const canPath = typeof ctx.beginPath === 'function';

        // ユニット（壊れていない側だけ）— 2026年版面取り金属エミッター筐体
        for (const [which, u] of [['top', this.units.top], ['bottom', this.units.bottom]]) {
            if (!u.alive) continue;
            const isTop = which === 'top';
            ctx.fillStyle = BARRIER_UNIT_COLOR;
            ctx.fillRect(u.x, u.y, u.width, u.height);

            // 立体メタリック勾配＋放熱スリット＆固定クランプ
            if (hasGrad && canPath) {
                const uGrad = ctx.createLinearGradient(u.x, u.y, u.x + u.width, u.y + u.height);
                uGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
                uGrad.addColorStop(0.5, 'rgba(200, 225, 245, 0.05)');
                uGrad.addColorStop(1, 'rgba(12, 22, 38, 0.58)');
                ctx.fillStyle = uGrad;
                ctx.beginPath();
                ctx.moveTo(u.x, u.y); ctx.lineTo(u.x + u.width, u.y);
                ctx.lineTo(u.x + u.width, u.y + u.height); ctx.lineTo(u.x, u.y + u.height);
                ctx.closePath();
                ctx.fill();

                // 外縁の暗色金属フレーム＆左右リベット
                ctx.strokeStyle = '#182433';
                ctx.lineWidth = 1.2;
                if (typeof ctx.strokeRect === 'function') {
                    ctx.strokeRect(u.x + 0.5, u.y + 0.5, u.width - 1, u.height - 1);
                }
                // バリア側の放射ノズル台形
                const nozzleY = isTop ? u.y + u.height - 2 : u.y;
                ctx.fillStyle = '#314255';
                ctx.beginPath();
                ctx.moveTo(u.x + 2.5, nozzleY);
                ctx.lineTo(u.x + u.width - 2.5, nozzleY);
                ctx.lineTo(u.x + u.width - 3.5, nozzleY + 2);
                ctx.lineTo(u.x + 3.5, nozzleY + 2);
                ctx.closePath();
                ctx.fill();
            }

            // 稼働中だけランプが点く。消えていれば「もう片方を探せ」の合図になる
            if (this.active) {
                const lit = (this.timer % BARRIER_PULSE_PERIOD) < BARRIER_PULSE_PERIOD / 2;
                // 消灯は本体色ではなく暗いスレート。本体を白くしたので、本体色に
                // 戻すと「消えている」ほうが明るくなって点滅が逆に見える
                ctx.fillStyle = lit ? BARRIER_UNIT_LAMP_COLOR : BARRIER_UNIT_LAMP_OFF_COLOR;
                ctx.fillRect(u.x + 2, u.y + u.height / 2 - 1, u.width - 4, 2);
                if (lit && canPath) {
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
                    ctx.beginPath();
                    ctx.moveTo(u.x + 3.5, u.y + u.height / 2 - 0.5);
                    ctx.lineTo(u.x + u.width - 3.5, u.y + u.height / 2 - 0.5);
                    ctx.lineTo(u.x + u.width - 3.5, u.y + u.height / 2 + 0.5);
                    ctx.lineTo(u.x + 3.5, u.y + u.height / 2 + 0.5);
                    ctx.closePath();
                    ctx.fill();
                }
            }
        }
        this._drawFlares(ctx);
        if (!this.active) return;

        // バリア本体: 2026年版 多層高圧プラズマシールド＋走査パルス
        const phase = (this.timer % BARRIER_PULSE_PERIOD) / BARRIER_PULSE_PERIOD;
        const pulse = 0.6 + 0.4 * Math.sin(phase * Math.PI * 2);
        const cx = this.fieldX + this.fieldW / 2;

        if (hasGrad && canPath) {
            const prevComp = ctx.globalCompositeOperation;
            ctx.globalCompositeOperation = 'lighter';

            // ワイド外周シアン光幕（左右グラデ）
            const auraGrad = ctx.createLinearGradient(this.fieldX - 7, 0, this.fieldX + this.fieldW + 7, 0);
            auraGrad.addColorStop(0, 'rgba(0, 210, 255, 0)');
            auraGrad.addColorStop(0.5, `rgba(60, 230, 255, ${0.28 + pulse * 0.18})`);
            auraGrad.addColorStop(1, 'rgba(0, 210, 255, 0)');
            ctx.fillStyle = auraGrad;
            ctx.beginPath();
            ctx.moveTo(this.fieldX - 7, this.fieldY);
            ctx.lineTo(this.fieldX + this.fieldW + 7, this.fieldY);
            ctx.lineTo(this.fieldX + this.fieldW + 7, this.fieldY + this.fieldH);
            ctx.lineTo(this.fieldX - 7, this.fieldY + this.fieldH);
            ctx.closePath();
            ctx.fill();
            ctx.globalCompositeOperation = prevComp;
        }

        ctx.fillStyle = BARRIER_GLOW_COLOR;
        ctx.fillRect(this.fieldX - 3, this.fieldY, this.fieldW + 6, this.fieldH);
        ctx.globalAlpha = pulse;
        ctx.fillStyle = BARRIER_COLOR;
        ctx.fillRect(this.fieldX, this.fieldY, this.fieldW, this.fieldH);
        ctx.globalAlpha = 1;

        // 純白プラズマ芯線＆上下へ流れるエネルギー走査線
        if (canPath) {
            const prevComp = ctx.globalCompositeOperation;
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = `rgba(235, 252, 255, ${0.55 + pulse * 0.35})`;
            ctx.beginPath();
            ctx.moveTo(cx - 1, this.fieldY);
            ctx.lineTo(cx + 1, this.fieldY);
            ctx.lineTo(cx + 1, this.fieldY + this.fieldH);
            ctx.lineTo(cx - 1, this.fieldY + this.fieldH);
            ctx.closePath();
            ctx.fill();

            // 縦方向に流れる走査ノード（20px間隔）
            const scanStep = 20;
            const offset = (this.timer * 1.4) % scanStep;
            ctx.fillStyle = 'rgba(210, 250, 255, 0.72)';
            for (let sy = this.fieldY + offset; sy < this.fieldY + this.fieldH - 2; sy += scanStep) {
                ctx.beginPath();
                ctx.moveTo(this.fieldX - 1.5, sy);
                ctx.lineTo(this.fieldX + this.fieldW + 1.5, sy);
                ctx.lineTo(this.fieldX + this.fieldW + 1.5, sy + 2.2);
                ctx.lineTo(this.fieldX - 1.5, sy + 2.2);
                ctx.closePath();
                ctx.fill();
            }

            // 生きているエミッター接合部の高輝度プラズマ放電
            if (hasRad) {
                for (const [alive, ey] of [
                    [this.units.top.alive, this.fieldY + 1],
                    [this.units.bottom.alive, this.fieldY + this.fieldH - 1],
                ]) {
                    if (!alive) continue;
                    const jGrad = ctx.createRadialGradient(cx, ey, 0.5, cx, ey, 7.5);
                    jGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
                    jGrad.addColorStop(0.45, 'rgba(80, 235, 255, 0.52)');
                    jGrad.addColorStop(1, 'rgba(0, 190, 255, 0)');
                    ctx.fillStyle = jGrad;
                    ctx.beginPath();
                    ctx.arc(cx, ey, 7.5, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
            ctx.globalCompositeOperation = prevComp;
        }
    }
}
