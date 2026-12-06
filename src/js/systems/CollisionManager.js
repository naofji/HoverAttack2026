// ============================================
// Collision Manager - Centralized projectile/bullet collision
// ============================================

import { Missile } from '../entities/Missile.js';
import { PlayerBullet } from '../entities/PlayerBullet.js';
import { pointInRect, segmentIntersectsRect, closestPointOnSegment } from '../utils/Physics.js';
import { applyKnockback } from '../utils/Knockback.js';
import { applyRecoil } from '../utils/Recoil.js';
import {
    MISSILE_HIT_KNOCKBACK_VY, MISSILE_HIT_KNOCKBACK_VX,
    ENEMY_BULLET_DAMAGE, BASE_LASER_DAMAGE, PLAYER_MG_DAMAGE,
    CRUISE_MISSILE_DAMAGE, ENEMY_HOMING_MISSILE_DAMAGE, PLAYER_MISSILE_DAMAGE,
    ENEMY_MISSILE_DAMAGE_PLAYER, ENEMY_MISSILE_DAMAGE_CARRIER,
    HOMING_INTERCEPT_RADIUS_SQ, CRUISE_INTERCEPT_RADIUS_SQ,
    HOMING_INTERCEPT_SCORE, CRUISE_MISSILE_SCORE,
    REFLECT_BEAM_DAMAGE, SPIDER_SHELL_INTERCEPT_RADIUS_SQ,
} from '../utils/Constants.js';
import { playBlast } from '../entities/destruction.js';
import { playRicochet } from '../entities/ricochet.js';
import { playBeamHit } from '../entities/beamHit.js';
import { recordHit } from '../utils/hitPoint.js';
import { sweepProjectileAgainstOrbs } from './orbInteractions.js';

export class CollisionManager {
    constructor(game) {
        this.game = game;
    }

    /** Process all projectile and enemy bullet collisions for the current frame. */
    update() {
        this._updateEnemyBullets();
        this._updateProjectiles();
    }

    // ------------------------------------------
    // Enemy Bullets vs Player / Carrier
    // ------------------------------------------
    _updateEnemyBullets() {
        const game = this.game;

        // 町（3〜5面の建物・木・植物）。敵の弾も建物で止まる（遮蔽・当たり判定はある）が、建物は無傷（町は敵の陣地。
        // Town.sweepProjectile のルールを参照）。例外は自機・母艦が重なっている建物（vulnerable）で、そこは欠ける。
        // 撃った位置に重なる建物は通過する。1回の更新で1度だけ集める
        const town = game.map && game.map.town;
        const vulnerable = town && game.enemyBullets.length > 0
            ? town.buildingsUnder([game.player, game.carrier].filter((e) => e && e.alive)) : null;

        for (let i = game.enemyBullets.length - 1; i >= 0; i--) {
            const bullet = game.enemyBullets[i];
            bullet.update();
            // スパイダーの糸は点の弾ではない（建物・岩では糸が自分で止まる）。自機に触れたら絡まるだけで、母艦には効かない
            if (bullet.isSpiderWeb) {
                this._updateSpiderWeb(bullet);
                if (!bullet.alive) game.enemyBullets.splice(i, 1);
                continue;
            }
            // 自機・母艦との当たりより先に見る（壁で止まった弾は当たらない）
            if (town && bullet.alive) town.sweepProjectile(bullet, vulnerable);
            // 2面の Orb。町と同じく、自機・母艦との当たりより先に見る（Orb は盾になる）
            if (bullet.alive) sweepProjectileAgainstOrbs(game, bullet);
            // 7面の電磁バリア。町・Orb と同じく、移動直後・自機/母艦との当たりより先に吸収する
            // （バリアのすぐ裏にいる自機が、吸収される前のフレームでレーザー等に貫通被弾するのを防ぐ）
            if (bullet.alive && game.barriers && game.barriers.length > 0) {
                for (const barrier of game.barriers) {
                    if (typeof barrier.absorbProjectile === 'function' && barrier.absorbProjectile(bullet)) {
                        break;
                    }
                }
            }

            if (bullet.alive) {
                const playerVulnerable = game.player && game.player.alive
                    && !game.player.docked && game.player.invincibleTimer <= 0;

                const playerHit = playerVulnerable ? this._bulletHitPoint(bullet, game.player) : null;
                if (playerHit) {
                    this._applyBulletHit(bullet, game.player, playerHit);
                }

                const carrierHit = (game.carrier && game.carrier.alive && bullet.alive)
                    ? this._bulletHitPoint(bullet, game.carrier) : null;
                if (carrierHit) {
                    this._applyBulletHit(bullet, game.carrier, carrierHit);
                }
            }

            if (!bullet.alive) game.enemyBullets.splice(i, 1);
        }
    }

    /**
     * スパイダーの糸（entities/SpiderWeb.js）。縦糸・横糸のどれかが自機の箱に触れたら絡めて消す。
     * ダメージは無い（2026-11-23 ユーザー指定「動きを邪魔する」）。無敵の間・ドック中は絡まない（普通の弾と同じ）
     */
    _updateSpiderWeb(web) {
        const p = this.game.player;
        // 覆い被さっている途中（wrapping）の糸はもう当たらない（1つの糸で何度も絡めない）
        if (!web.alive || web.wrapping || !p || !p.alive || p.docked || p.invincibleTimer > 0) return;
        if (web.segments().some((s) => segmentIntersectsRect(s.x1, s.y1, s.x2, s.y2, p))) {
            p.entangle();
            // 消さずに機体へ覆い被さって消える（2026-11-23 ユーザー指定「急に消えるのでは無くて」）
            web.wrapOnto(p);
        }
    }

    /**
     * 触れているなら**当たった場所**を、触れていなければ null を返す。
     *
     * 反射ビームだけは**帯全体**が当たるので、先端の1点ではなく節ごとの線分で見る。
     * 判定に使う帯は描画と同じ segments() の戻り値で、ここが食い違うと
     * 「見えているのに当たらない／見えていないのに当たる」になる。
     * 判別子は isReflectBeam フラグに揃える（isBaseLaser と同じ作法。以前は触れているかだけを
     * 返す _bulletTouches がここだけ `typeof segments === 'function'` という別の基準を使っていて、
     * ダメージ側（_applyBulletHit）と食い違っていた。_bulletTouches は呼ばれなくなったので消した）。
     *
     * 反射ビームは帯の途中でも当たるので、弾の座標（＝帯の先端）は当たった場所とは
     * 限らない。帯は最大80pxあり、先端を被弾点にすると火花も破片の爆心も
     * 見当違いな場所に出てしまう。当たった節から被弾点を取り直す。
     *
     * 点で当たる従来の弾は今までどおり弾の座標をそのまま返す。
     */
    _bulletHitPoint(bullet, target) {
        if (bullet.isReflectBeam) {
            const cx = target.x + target.width / 2;
            const cy = target.y + target.height / 2;
            for (const s of bullet.segments()) {
                if (segmentIntersectsRect(s.x1, s.y1, s.x2, s.y2, target)) {
                    return closestPointOnSegment(s.x1, s.y1, s.x2, s.y2, cx, cy);
                }
            }
            return null;
        }
        return pointInRect(bullet.x, bullet.y, target) ? { x: bullet.x, y: bullet.y } : null;
    }

    /**
     * Apply a bullet hit to a target (player or carrier).
     * Handles special cases for cruise/homing missiles and base lasers.
     */
    _applyBulletHit(bullet, target, hitPoint = null) {
        const game = this.game;
        const hx = hitPoint ? hitPoint.x : bullet.x;
        const hy = hitPoint ? hitPoint.y : bullet.y;
        let damage = ENEMY_BULLET_DAMAGE;
        // 爆発する弾（ミサイル）は当たった機体を飛ばす。自機の被弾ノックバック（2026-11-23 ユーザー指定）。
        // 普通の敵弾・レーザー・スパイダーの弾は飛ばさない（アタッカーも MG では飛ばない）。母艦は vx を持たないので効かない
        let knock = false;

        if (bullet.isBaseLaser) {
            damage = BASE_LASER_DAMAGE;
        } else if (bullet.isReflectBeam) {
            damage = REFLECT_BEAM_DAMAGE;
            // 閃光・紫の火花・beamHit の音。Orb がレーザーを吸収するときも同じ演出なので entities/beamHit.js に出した
            playBeamHit(game, hx, hy);
        } else if (bullet.isCruiseMissile) {
            damage = CRUISE_MISSILE_DAMAGE;
            bullet._explode(true);   // 自機に当たって爆発。撃ち落とした爆発（下の迎撃）とは違い、町と地雷は巻き込まない
            knock = true;
        } else if (bullet.isHomingMissile) {
            damage = ENEMY_HOMING_MISSILE_DAMAGE;
            playBlast(game, bullet.x, bullet.y, 'homingHit', undefined, { fromEnemy: true });
            knock = true;
        } else if (bullet.isBurstShell) {
            // スパイダーの弾の直撃。ダメージは普通の敵弾と同じで、割れる演出だけ出す。
            // その場から5発を出すと機体の中から出て次のフレームで全部当たり、1発で 60 になるので出さない
            bullet.burst({ fragments: false });
        }

        recordHit(target, hx, hy);
        target.takeDamage(damage);
        if (knock && target === game.player) {
            applyKnockback(target, (target.x + target.width / 2) - hx, MISSILE_HIT_KNOCKBACK_VY, MISSILE_HIT_KNOCKBACK_VX);
        }
        if (!bullet.isBaseLaser) bullet.alive = false;
    }

    // ------------------------------------------
    // Player Projectiles vs Enemy Bullets (Interception)
    // ------------------------------------------
    /**
     * Check if a player projectile intercepts an in-flight homing or cruise missile.
     * @returns {boolean} true if the projectile was consumed by an interception.
     */
    _checkInterception(proj) {
        const game = this.game;

        for (const bullet of game.enemyBullets) {
            if (!bullet.alive) continue;

            if (bullet.isHomingMissile) {
                if (this._distSq(proj, bullet) < HOMING_INTERCEPT_RADIUS_SQ) {
                    bullet.alive = false;
                    bullet.exploded = true;
                    proj.alive = false;
                    if (proj instanceof Missile) proj.exploded = true;
                    playBlast(game, bullet.x, bullet.y, 'homingHit');   // 自機が撃ち落とした爆発は誘爆させてよい
                    game.addScore(HOMING_INTERCEPT_SCORE);
                    return true;
                }
            } else if (bullet.isBurstShell) {
                // スパイダーの弾。MG では壊れず跳ね返す（弾は飛び続ける）、ミサイルなら一撃で壊れる（ユーザー指定）
                if (this._distSq(proj, bullet) < SPIDER_SHELL_INTERCEPT_RADIUS_SQ) {
                    proj.alive = false;
                    if (proj instanceof Missile) {
                        proj.exploded = true;
                        bullet.destroyByPlayer();
                    } else {
                        playRicochet(game, proj.x, proj.y, proj.vx, proj.vy);
                    }
                    return true;
                }
            } else if (bullet.isCruiseMissile) {
                if (this._distSq(proj, bullet) < CRUISE_INTERCEPT_RADIUS_SQ) {
                    const damage = proj instanceof Missile ? PLAYER_MISSILE_DAMAGE : PLAYER_MG_DAMAGE;
                    bullet.hp -= damage;
                    proj.alive = false;
                    if (proj instanceof Missile) proj.exploded = true;

                    if (bullet.hp <= 0) {
                        bullet._explode();
                        game.addScore(CRUISE_MISSILE_SCORE);
                    } else {
                        playBlast(game, proj.x, proj.y, 'cruiseSpark');
                    }
                    return true;
                }
            }
        }
        return false;
    }

    // ------------------------------------------
    // Projectiles (Missiles/Grenades) vs Entities
    // ------------------------------------------
    _updateProjectiles() {
        const game = this.game;

        for (const proj of game.projectiles) {
            if (!proj.alive || proj.exploded) continue;

            const isPlayerProj = (proj instanceof Missile && proj.isPlayerOwned) || (proj instanceof PlayerBullet);

            // Player projectiles may intercept airborne enemy missiles
            if (isPlayerProj && this._checkInterception(proj)) continue;

            if (proj instanceof Missile && proj.isPlayerOwned) {
                this._playerMissileVsEnemies(proj);
            } else if (proj instanceof PlayerBullet) {
                this._playerBulletVsEnemies(proj);
            } else if (proj instanceof Missile && !proj.isPlayerOwned) {
                this._enemyMissileVsTargets(proj);
            }
        }
    }

    /** Player missile hits the first enemy it touches */
    _playerMissileVsEnemies(proj) {
        const game = this.game;
        for (const enemy of game.enemies) {
            if (!enemy.alive) continue;
            if (pointInRect(proj.x, proj.y, enemy)) {
                recordHit(enemy, proj.x, proj.y);
                // 第2引数の被弾点Xは、6面以降の基地の周回シールドが
                // 「どちら側から来たか」を見るために要る（他の敵は無視する）
                enemy.takeDamage(PLAYER_MISSILE_DAMAGE, proj.x);
                // 着弾点から見て外向きへ吹き飛ばす。反動プロファイルを持たない
                // 据え付け物（砲台・基地）には何も起きない。
                applyRecoil(enemy, (enemy.x + enemy.width / 2) - proj.x);
                playBlast(game, proj.x, proj.y, 'missileHit');
                proj.alive = false;
                proj.exploded = true;
                break;
            }
        }
    }

    /** Machine-gun bullet hits the first enemy it touches (boss is immune) */
    _playerBulletVsEnemies(proj) {
        const game = this.game;
        for (const enemy of game.enemies) {
            if (!enemy.alive) continue;
            if (pointInRect(proj.x, proj.y, enemy)) {
                recordHit(enemy, proj.x, proj.y);
                // 装甲を持つ敵（mgDamageMult）は MG だけダメージが通りにくい。
                // 表に行が無い敵は等倍のままなので、既存の敵は何も変わらない
                const mgMult = enemy.mgDamageMult ?? 1;
                if (!enemy.isBase) enemy.takeDamage(PLAYER_MG_DAMAGE * mgMult);

                if (enemy.isBase && enemy.isOrbitGuarded && enemy.isOrbitGuarded(proj.x)) {
                    // MG はもともと基地にダメージが入らない。周回シールドに当たった
                    // ときだけ、通常の着弾ではなく跳弾として見せる
                    enemy._deflect(proj.x);
                } else if (mgMult < 1) {
                    // 「効いていない感」を伝える跳弾。ダメージは軽減されつつも
                    // 入っているので、基地のシールド（完全に弾く）とは別の演出にする
                    playRicochet(game, proj.x, proj.y, proj.vx, proj.vy);
                } else {
                    playBlast(game, proj.x, proj.y, 'mgHit');
                }
                proj.alive = false;
                break;
            }
        }
    }

    /** Enemy missile hits player then carrier */
    _enemyMissileVsTargets(proj) {
        const game = this.game;
        const player = game.player;
        const carrier = game.carrier;

        const damageMultiplier = proj.isRival ? 2 : 1;

        if (player && player.alive && !player.docked && player.invincibleTimer <= 0
            && pointInRect(proj.x, proj.y, player)) {
            recordHit(player, proj.x, proj.y);
            player.takeDamage(ENEMY_MISSILE_DAMAGE_PLAYER * damageMultiplier);
            const dx = (player.x + player.width / 2) - proj.x;
            applyKnockback(player, dx, MISSILE_HIT_KNOCKBACK_VY, MISSILE_HIT_KNOCKBACK_VX);
            playBlast(game, proj.x, proj.y, 'enemyMissileHit', undefined, { fromEnemy: true });
            proj.alive = false;
            proj.exploded = true;
            return;
        }

        if (carrier && carrier.alive && pointInRect(proj.x, proj.y, carrier)) {
            recordHit(carrier, proj.x, proj.y);
            carrier.takeDamage(ENEMY_MISSILE_DAMAGE_CARRIER * damageMultiplier);
            playBlast(game, proj.x, proj.y, 'enemyMissileHit', undefined, { fromEnemy: true });
            proj.alive = false;
            proj.exploded = true;
        }
    }

    // ------------------------------------------
    // Utility
    // ------------------------------------------
    /** Squared distance between two objects with .x/.y */
    _distSq(a, b) {
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        return dx * dx + dy * dy;
    }
}
