// ============================================
// 武器の演出（跳弾の筋・ミサイルの軌跡・MG の薬莢・着弾の閃光）
// ============================================
//
// もとは entities/Particle.js の一部（2026-11-25 に分けた、中身は動かしただけ）。
// 使う側は今までどおり entities/Particle.js から import する。

import {
    PARTICLE_LIFETIME, IMPACT_FLASH_LIFETIME, IMPACT_FLASH_RADIUS, RICOCHET_STREAK_LENGTH,
    RICOCHET_STREAK_LIFETIME, RICOCHET_STREAK_WIDTH, COLOR_RICOCHET, COLOR_RICOCHET_FADE,
    CASING_COLOR, CASING_LENGTH, CASING_WIDTH, CASING_GRAVITY, CASING_MAX_FALL_SPEED,
    CASING_LIFETIME, CASING_FADE_START, CASING_BOUNCE, CASING_FRICTION, CASING_SPIN,
} from '../../utils/Constants.js';
import { lerpColor } from '../../utils/color.js';
import { motionFor } from '../../world/StageEnvironment.js';

/**
 * 装甲に弾かれた跳弾の光。
 *
 * 既存の粒（Particle）は全て「四角い点」で、跳弾には向かない。点だと
 * 何がどちらへ抜けたのか読めず、当たった場所で光っただけに見えてしまう。
 * 進行方向へ伸びる線分にすると、跳ね返って飛び去ったことが一目で分かる。
 *
 * 重力を掛けていないのは、落ち始めると跳弾ではなく火花に見えるため。
 * 跳弾は一瞬で視界から消えるものなので、寿命の短さで表現している。
 */
export class RicochetStreak {
    constructor(x, y, vx, vy) {
        this.x = x;
        this.y = y;
        this.vx = vx;
        this.vy = vy;
        this.maxLifetime = RICOCHET_STREAK_LIFETIME;
        this.lifetime = this.maxLifetime;
        this.alive = true;
    }

    update() {
        if (!this.alive) return;
        this.x += this.vx;
        this.y += this.vy;
        this.lifetime--;
        if (this.lifetime <= 0) this.alive = false;
    }

    draw(ctx) {
        if (!this.alive) return;

        const alpha = this.lifetime / this.maxLifetime;
        const speed = Math.hypot(this.vx, this.vy) || 1;
        const ux = this.vx / speed;
        const uy = this.vy / speed;
        const ex = this.x + ux * RICOCHET_STREAK_LENGTH;
        const ey = this.y + uy * RICOCHET_STREAK_LENGTH;

        // 2026年版 2重発光跳弾ストリーク（外側グロー＋純白高温芯）
        ctx.globalAlpha = alpha * 0.45;
        ctx.strokeStyle = lerpColor(COLOR_RICOCHET, COLOR_RICOCHET_FADE, 1 - alpha);
        ctx.lineWidth = RICOCHET_STREAK_WIDTH * 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(this.x, this.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(0.9, RICOCHET_STREAK_WIDTH * 0.85);
        ctx.beginPath();
        ctx.moveTo(this.x, this.y);
        ctx.lineTo(this.x + ux * RICOCHET_STREAK_LENGTH * 0.72, this.y + uy * RICOCHET_STREAK_LENGTH * 0.72);
        ctx.stroke();
        ctx.globalAlpha = 1.0;
    }
}

// --------------------------------------------
// ソフトスモークパフ・スプライトキャッシュ（TrailParticle / 爆煙用）
// --------------------------------------------
// 毎フレーム数百粒出ても 60fps を保つため、32×32 のふんわりした煙雲スプライトを
// 1回だけオフスクリーン canvas へ焼き、描画時は drawImage 1回で済ませる。
const SMOKE_SPRITE_PX = 32;
const smokeSpriteCache = new Map();

export function getSmokeSprite(kind = 'white') {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const cached = smokeSpriteCache.get(kind);
    if (cached) return cached;

    const cv = document.createElement('canvas');
    cv.width = SMOKE_SPRITE_PX;
    cv.height = SMOKE_SPRITE_PX;
    const g = cv.getContext('2d');
    if (!g || typeof g.createRadialGradient !== 'function') return null;

    const half = SMOKE_SPRITE_PX / 2;
    // 中心のソフトパフ＋わずかにずらしたサブパフで自然な雲の輪郭を作る
    const palette = kind === 'warm'
        ? ['rgba(255, 240, 200, 0.92)', 'rgba(255, 195, 130, 0.50)', 'rgba(210, 175, 155, 0.14)', 'rgba(180, 165, 160, 0)']
        : kind === 'dark'
            ? ['rgba(78, 72, 70, 0.86)', 'rgba(46, 44, 48, 0.56)', 'rgba(26, 26, 30, 0.18)', 'rgba(18, 18, 22, 0)']
            : ['rgba(242, 248, 255, 0.82)', 'rgba(195, 212, 228, 0.44)', 'rgba(135, 154, 172, 0.14)', 'rgba(105, 122, 140, 0)'];

    const drawLobe = (cx, cy, r) => {
        const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0.0, palette[0]);
        grad.addColorStop(0.38, palette[1]);
        grad.addColorStop(0.72, palette[2]);
        grad.addColorStop(1.0, palette[3]);
        g.fillStyle = grad;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
    };
    drawLobe(half, half, half * 0.82);
    drawLobe(half - 3.5, half - 2.5, half * 0.52);
    drawLobe(half + 3.5, half + 2.0, half * 0.50);

    smokeSpriteCache.set(kind, cv);
    return cv;
}

// --------------------------------------------
// Missile Smoke Trail Particle (2026 ソフト膨張スモーク)
// --------------------------------------------
export class TrailParticle {
    constructor(x, y, lifetime = PARTICLE_LIFETIME) {
        this.x = x;
        this.y = y;
        this.maxLifetime = lifetime;
        this.lifetime = lifetime;
        this.alive = true;
    }

    update() {
        if (!this.alive) return;
        this.lifetime--;
        if (this.lifetime <= 0) {
            this.alive = false;
        }
    }

    draw(ctx) {
        if (!this.alive) return;

        const progress = 1.0 - (this.lifetime / this.maxLifetime);
        const alpha = Math.max(0.06, (1.0 - progress) * 0.78);
        // 発射直後は締まった高温噴煙、時間経過でふんわり膨張しながらわずかに上昇
        const diameter = 4.5 + progress * 8.5;
        const riseY = progress * 3.0;
        const sprite = getSmokeSprite(progress < 0.22 ? 'warm' : 'white');

        // save/restore を使わず 1 呼び出しで軽量描画（ピーク690粒でも60fps維持）
        ctx.globalAlpha = alpha;
        if (sprite && typeof ctx.drawImage === 'function') {
            ctx.drawImage(
                sprite,
                this.x - diameter / 2,
                this.y - riseY - diameter / 2,
                diameter,
                diameter,
            );
        } else {
            ctx.fillStyle = progress < 0.22 ? '#FFE8C0' : '#DCE8F4';
            ctx.fillRect(Math.round(this.x) - diameter / 4, Math.round(this.y - riseY) - diameter / 4, diameter / 2, diameter / 2);
        }
        ctx.globalAlpha = 1.0;
    }
}

// --------------------------------------------
// Casing Particle - マシンガンの薬莢
// --------------------------------------------
// DebrisPart と違い、地形に当たると跳ね返る（Grenade と同じ2D バウンス）。
// 「破片は地形を無視して落ちる」既存の演出用パーティクルとは違う挙動だが、
// 薬莢は数が多く近くで繰り返し見えるので、跳ねて転がる方が臨場感が出る（実機の指摘）。
// game.map が無い（テストのスタブなど）場合は衝突を見ずに素通りする、DebrisPart 相当の
// フォールバックにしておく。
// 水中かどうかだけは motionFor で見て、ゆっくり沈む見た目にする
// （Bullet の抗力方式とは違い、こちらは重力そのものを弱めるだけでよい。
// 水から出て加速して見える問題は起きない ― 薬莢は沈むだけで浮き上がらないため）。
export class CasingParticle {
    constructor(game, x, y, vx, vy) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.vx = vx;
        this.vy = vy;
        this.angle = Math.random() * Math.PI * 2;
        this.spin = (Math.random() - 0.5) * CASING_SPIN; // rad/frame。転がりながら落ちる見た目
        this.maxLife = CASING_LIFETIME;
        this.life = CASING_LIFETIME;
        this.alive = true;
        // 水面をまたいだ瞬間のしぶきは StageEnvironment._trackWaterCrossings が
        // isDebris を目印に particles から拾う。薬莢も同じ仕組みに乗せる
        this.isDebris = true;
    }

    update() {
        if (!this.alive) return;

        const motion = motionFor(this.game, this.x, this.y);
        this.vy = Math.min(this.vy + CASING_GRAVITY * motion.gravity, CASING_MAX_FALL_SPEED);

        const map = this.game && this.game.map;
        if (map && map.isSolidAtPixel) {
            let nextX = this.x + this.vx * motion.speed;
            if (map.isSolidAtPixel(nextX, this.y)) {
                this.vx *= -CASING_BOUNCE;
                nextX = this.x + this.vx * motion.speed;
            }
            this.x = nextX;

            let nextY = this.y + this.vy * motion.speed;
            if (map.isSolidAtPixel(this.x, nextY)) {
                // 落ちてきた勢いが弱ければ跳ねずに転がって止まる（Grenade と同じ考え方）
                if (Math.abs(this.vy) > 0.5) {
                    this.vy *= -CASING_BOUNCE;
                } else {
                    this.vy = 0;
                    this.vx *= CASING_FRICTION;
                }
                nextY = this.y + this.vy * motion.speed;
            }
            this.y = nextY;
        } else {
            this.x += this.vx * motion.speed;
            this.y += this.vy * motion.speed;
        }

        this.angle += this.spin;

        if (--this.life <= 0) this.alive = false;
    }

    /** 不透明度。DebrisPart と同じ考え方（経過が CASING_FADE_START 未満は不透明のまま）。 */
    get alpha() {
        const p = 1 - this.life / this.maxLife;
        if (p < CASING_FADE_START) return 1;
        return Math.max(0, (1 - p) / (1 - CASING_FADE_START));
    }

    draw(ctx) {
        if (!this.alive) return;

        ctx.save();
        ctx.globalAlpha = this.alpha;
        ctx.translate(this.x, this.y);
        ctx.rotate(this.angle);
        ctx.fillStyle = CASING_COLOR;
        ctx.fillRect(-CASING_LENGTH / 2, -CASING_WIDTH / 2, CASING_LENGTH, CASING_WIDTH);
        ctx.restore();
    }
}

// --------------------------------------------
// Impact Flash - 着弾の瞬間を示す小さく硬い閃光
// --------------------------------------------
// FlashParticle（爆発の中央に入る柔らかいグラデーション）とは役割が違う。
// あちらは爆発の「熱」を表す下地で、こちらは「命中した」という一瞬の合図。
// 輪郭をはっきりさせるため、グラデーションではなく単色の円＋外周のリングで描く。
export class ImpactFlash {
    /**
     * @param {number} x 着弾点
     * @param {number} y
     * @param {number} [radius] 最大半径。弾種で変えられる
     * @param {number} [delay] 光り始めるまでの待ち。破壊時に連ねて瞬かせるのに使う
     * @param {object} [colors] 色。反射ビームの被弾（紫）のために後から足した。
     *   **既定は従来の白＋淡い橙**で、色を渡さない既存の呼び出しは見た目が変わらない
     * @param {string} [colors.core] 中心の芯
     * @param {string} [colors.ring] 外周のリング
     */
    constructor(x, y, radius = IMPACT_FLASH_RADIUS, delay = 0, colors = {}) {
        this.x = x;
        this.y = y;
        this.radius = radius;
        this.delay = delay;
        this.coreColor = colors.core ?? '#FFFFFF';
        this.ringColor = colors.ring ?? '#FFE8A0';
        this.maxLifetime = IMPACT_FLASH_LIFETIME;
        this.lifetime = IMPACT_FLASH_LIFETIME;
        this.alive = true;
    }

    update() {
        if (!this.alive) return;
        // 待機中は寿命を消費しない。消費すると遅い閃光ほど短命になってしまう
        if (this.delay > 0) {
            this.delay--;
            return;
        }
        this.lifetime--;
        if (this.lifetime <= 0) this.alive = false;
    }

    draw(ctx) {
        if (!this.alive || this.delay > 0) return;

        const p = 1 - this.lifetime / this.maxLifetime;   // 0 → 1
        const r = this.radius * (0.35 + 0.65 * p);        // 広がる
        const alpha = 1 - p;                              // 薄れる

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;

        // 中心の芯。序盤ほど大きく、すぐ縮んで消える
        ctx.fillStyle = this.coreColor;
        ctx.beginPath();
        ctx.arc(this.x, this.y, r * (1 - p) * 0.9, 0, Math.PI * 2);
        ctx.fill();

        // 2026年版 鋭い4方向スパーククロス閃光（着弾のキレを強調）
        const crossLen = r * (1.45 - p * 0.55);
        ctx.strokeStyle = this.coreColor;
        ctx.lineWidth = Math.max(0.8, 1.8 * (1 - p));
        ctx.beginPath();
        ctx.moveTo(this.x - crossLen, this.y);
        ctx.lineTo(this.x + crossLen, this.y);
        ctx.moveTo(this.x, this.y - crossLen);
        ctx.lineTo(this.x, this.y + crossLen);
        ctx.stroke();

        // 外周のリング。これが「輪郭のある閃光」に見せている部分
        ctx.strokeStyle = this.ringColor;
        ctx.lineWidth = Math.max(1, 2.2 * (1 - p));
        ctx.beginPath();
        ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.restore();
    }
}
