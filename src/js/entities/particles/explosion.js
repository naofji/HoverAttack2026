// ============================================
// 爆発とダメージのスパーク
// ============================================
//
// 爆発の火の粉（Particle）・中央の閃光（FlashParticle）と、それを撒く createExplosion /
// createSparks。機体ごとの爆発の広がり（*_EXPLOSION_OPTS）もここ。
// もとは entities/Particle.js の1ファイル（11クラス・670行）だった。2026-11-25 に系統で3つに
// 分けた（中身は動かしただけ）。使う側は今までどおり entities/Particle.js から import する。

import {
    PARTICLE_LIFETIME, EXPLOSION_SPREAD_WITH_DEBRIS, PLAYER_DEATH_EXPLOSION_SPREAD,
    CARRIER_DEATH_EXPLOSION_SPREAD,
} from '../../utils/Constants.js';
import { lerpColor } from '../../utils/color.js';
import { getSmokeSprite } from './weaponFx.js';

/**
 * 本物のパーツ破片を撒く6機体（Player / Carrier / Drone / Tank / Turret / Attacker）が
 * 共有する爆発オプション。擬似デブリ粒子を混ぜず、広がりを抑えて破片を隠さない。
 */
export const MACHINE_EXPLOSION_OPTS = {
    debrisSmoke: false,
    spread: EXPLOSION_SPREAD_WITH_DEBRIS,
};

/**
 * 自機の死専用。他機体より広く取る（PLAYER_DEATH_EXPLOSION_SPREAD の理由は
 * Constants.js のコメント参照）。
 */
export const PLAYER_EXPLOSION_OPTS = {
    debrisSmoke: false,
    spread: PLAYER_DEATH_EXPLOSION_SPREAD,
};

/** 母艦の死専用。最大の機体なので、いちばん広く取る。 */
export const CARRIER_EXPLOSION_OPTS = {
    debrisSmoke: false,
    spread: CARRIER_DEATH_EXPLOSION_SPREAD,
};

// --------------------------------------------
// Explosion Particle
// --------------------------------------------
export class Particle {
    /**
     * @param {string} color 出た瞬間の色
     * @param {string|null} [fadeTo] 寿命の終わりに寄っていく色。
     *   反射ビームの被弾（白く出て紫に冷める）のために後から足した。
     *   **省略すると従来どおり最後まで単色**で、既存の粒は見た目が変わらない
     */
    constructor(x, y, vx, vy, color, size, lifetime, fadeTo = null) {
        this.x = x;
        this.y = y;
        this.vx = vx;
        this.vy = vy;
        this.color = color;
        this.fadeTo = fadeTo;
        this.size = size;
        this.maxLifetime = lifetime || PARTICLE_LIFETIME;
        this.lifetime = this.maxLifetime;
        this.alive = true;
    }

    update() {
        if (!this.alive) return;

        this.x += this.vx;
        this.y += this.vy;
        this.vy += 0.05; // slight gravity on particles
        this.lifetime--;

        if (this.lifetime <= 0) {
            this.alive = false;
        }
    }

    draw(ctx) {
        if (!this.alive) return;

        const alpha = this.lifetime / this.maxLifetime;
        const s = this.size * (0.5 + 0.5 * alpha);
        const col = this.fadeTo
            ? lerpColor(this.color, this.fadeTo, 1 - alpha)
            : this.color;

        ctx.globalAlpha = alpha;

        // 2026年版 爆煙粒子（灰色デブリ煙はソフトスモークパフで立体膨張させる）
        if (col === '#888888' && !this.fadeTo) {
            const smoke = getSmokeSprite('dark');
            const dia = (this.size * 2.4) * (1.0 + (1 - alpha) * 1.4);
            if (smoke && typeof ctx.drawImage === 'function') {
                ctx.globalAlpha = alpha * 0.72;
                ctx.drawImage(smoke, this.x - dia / 2, this.y - dia / 2, dia, dia);
                ctx.globalAlpha = 1.0;
                return;
            }
        }

        // 2026年版 火花表現: 高速な粒は長い2重発光ストリーク尾＋白熱コア＋色芯を描画
        // （tests/reflect-beam-collision.test.js の末尾 fillStyle 色検証・trail-particle-draw.test.js の低速1呼出契約を両立）
        const speedSq = this.vx * this.vx + this.vy * this.vy;
        if (speedSq > 1.8) {
            const tailX = this.x - this.vx * 2.5;
            const tailY = this.y - this.vy * 2.5;
            ctx.strokeStyle = col;
            ctx.lineWidth = Math.max(1.2, s * 0.85);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(this.x, this.y);
            ctx.lineTo(tailX, tailY);
            ctx.stroke();

            // 高温中心の白熱筋
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = Math.max(0.7, s * 0.36);
            ctx.beginPath();
            ctx.moveTo(this.x, this.y);
            ctx.lineTo(this.x - this.vx * 1.25, this.y - this.vy * 1.25);
            ctx.stroke();
        }
        ctx.fillStyle = col;
        ctx.fillRect(this.x - s / 2, this.y - s / 2, s, s);
        ctx.globalAlpha = 1.0;
    }
}

// --------------------------------------------
// Flash Particle - 2026年版 多層ファイアーボール＋衝撃波＋重厚爆煙雲
// --------------------------------------------
const FIREBALL_SPRITE_PX = 96;
let fireballSprite = null;

function getFireballSprite() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    if (fireballSprite) return fireballSprite;
    const cv = document.createElement('canvas');
    cv.width = FIREBALL_SPRITE_PX;
    cv.height = FIREBALL_SPRITE_PX;
    const g = cv.getContext('2d');
    if (!g || typeof g.createRadialGradient !== 'function') return null;
    const half = FIREBALL_SPRITE_PX / 2;
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, '#FFFFFF');
    grad.addColorStop(0.22, '#FFF5B8');
    grad.addColorStop(0.50, 'rgba(255, 145, 32, 0.78)');
    grad.addColorStop(0.78, 'rgba(220, 48, 12, 0.34)');
    grad.addColorStop(1.0, 'rgba(180, 20, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, FIREBALL_SPRITE_PX, FIREBALL_SPRITE_PX);
    fireballSprite = cv;
    return cv;
}

const SMOKE_LOBES = [
    { ang: 0.2, dist: 0.48, scale: 0.85 },
    { ang: 1.5, dist: 0.56, scale: 0.72 },
    { ang: 2.7, dist: 0.44, scale: 0.90 },
    { ang: 4.0, dist: 0.54, scale: 0.78 },
    { ang: 5.2, dist: 0.46, scale: 0.82 },
];

export class FlashParticle {
    constructor(x, y, maxSize, lifetime = 20) {
        this.x = x;
        this.y = y;
        this.maxSize = maxSize;
        this.maxLifetime = lifetime;
        this.lifetime = lifetime;
        this.seed = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % (Math.PI * 2);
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
        const alpha = Math.max(0, 1.0 - progress);
        const size = this.maxSize * (0.28 + 0.82 * Math.sin(Math.min(1, progress * 1.15) * Math.PI * 0.5));

        ctx.save();

        // 1) 重厚な爆煙クラウド（中盤〜終盤に外縁から立ち上る暗煙）
        const smokeAlpha = Math.sin(progress * Math.PI) * 0.62;
        const darkSmoke = getSmokeSprite('dark');
        if (darkSmoke && typeof ctx.drawImage === 'function' && smokeAlpha > 0.04) {
            ctx.globalAlpha = smokeAlpha;
            for (const lobe of SMOKE_LOBES) {
                const a = lobe.ang + this.seed;
                const d = this.maxSize * lobe.dist * (0.35 + progress * 0.95);
                const dia = this.maxSize * lobe.scale * (0.7 + progress * 0.9);
                const lx = this.x + Math.cos(a) * d;
                const ly = this.y + Math.sin(a) * d - progress * 5;
                ctx.drawImage(darkSmoke, lx - dia / 2, ly - dia / 2, dia, dia);
            }
        }

        ctx.globalCompositeOperation = 'lighter';

        // 2) 灼熱ファイアーボール（白熱コア → 黄金 → 灼熱橙 → 深紅）
        // ブラウザ環境では事前生成スプライトを drawImage 1回で描き、毎フレームの createRadialGradient を避ける
        const fireAlpha = Math.max(0, 1.0 - progress * 1.12);
        if (fireAlpha > 0.02) {
            ctx.globalAlpha = fireAlpha * 0.94;
            const r = Math.max(1, size * 1.22);
            const sprite = getFireballSprite();
            if (sprite && typeof ctx.drawImage === 'function') {
                ctx.drawImage(sprite, this.x - r, this.y - r, r * 2, r * 2);
            } else {
                const grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, r);
                grad.addColorStop(0.0, '#FFFFFF');
                grad.addColorStop(0.22, '#FFF5B8');
                grad.addColorStop(0.50, 'rgba(255, 145, 32, 0.78)');
                grad.addColorStop(0.78, 'rgba(220, 48, 12, 0.34)');
                grad.addColorStop(1.0, 'rgba(180, 20, 0, 0)');

                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // 3) 爆発直後の鋭い十字レンズフレア（序盤35%のみ）
        if (progress < 0.38) {
            const fAlpha = (1 - progress / 0.38) * 0.85;
            const len = this.maxSize * (1.2 + progress * 1.8);
            ctx.globalAlpha = fAlpha;
            ctx.strokeStyle = '#FFF4CC';
            ctx.lineWidth = Math.max(1, (1 - progress / 0.38) * 2.4);
            ctx.beginPath();
            ctx.moveTo(this.x - len, this.y); ctx.lineTo(this.x + len, this.y);
            ctx.moveTo(this.x, this.y - len * 0.72); ctx.lineTo(this.x, this.y + len * 0.72);
            ctx.stroke();
        }

        // 4) 2重衝撃波リング（外側の高速エアリング＋内側の熱波リング）
        const outerR = this.maxSize * (0.35 + progress * 1.55);
        ctx.globalAlpha = alpha * 0.58;
        ctx.strokeStyle = '#FFD480';
        ctx.lineWidth = Math.max(0.8, (1 - progress) * 2.8);
        ctx.beginPath();
        ctx.arc(this.x, this.y, outerR, 0, Math.PI * 2);
        ctx.stroke();

        if (progress < 0.75) {
            const innerR = this.maxSize * (0.2 + progress * 1.05);
            ctx.globalAlpha = (1 - progress / 0.75) * 0.45;
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = Math.max(0.6, (1 - progress) * 1.6);
            ctx.beginPath();
            ctx.arc(this.x, this.y, innerR, 0, Math.PI * 2);
            ctx.stroke();
        }

        ctx.restore();
    }
}

// --------------------------------------------
// Factory: Explosion Particles
// --------------------------------------------
const EXPLOSION_COLORS = ['#FFFF00', '#FFAA00', '#FF6600', '#FFFFFF', '#FF4400'];

/**
 * @param {number} x
 * @param {number} y
 * @param {number} count
 * @param {object} [opts]
 * @param {boolean} [opts.debrisSmoke=true] 灰色のデブリ粒子を混ぜるか。
 *   本物のパーツ破片を撒く機体では false にして画面が濁るのを避ける。
 * @param {number} [opts.spread=1] 爆発の広がり倍率。粒子の初速と中央フラッシュの
 *   大きさに乗る。粒子数は変えないので、下げると密度を保ったまま塊が小さくなる。
 */
export function createExplosion(x, y, count, opts = {}) {
    const { debrisSmoke = true, spread = 1 } = opts;
    const particles = [];

    // Add a central flash
    const flashSize = (10 + count / 4) * spread;
    particles.push(new FlashParticle(x, y, flashSize));

    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (0.5 + Math.random() * (count > 50 ? 5 : 3)) * spread;
        const vx = Math.cos(angle) * speed;
        const vy = Math.sin(angle) * speed;

        // Variety of colors
        let color = EXPLOSION_COLORS[Math.floor(Math.random() * EXPLOSION_COLORS.length)];
        if (debrisSmoke && Math.random() < 0.2) color = '#888888'; // Add some debris/smoke particles

        const size = 1 + Math.random() * 4;
        const lifetime = 15 + Math.floor(Math.random() * 25);

        particles.push(new Particle(x, y, vx, vy, color, size, lifetime));
    }

    return particles;
}

// --------------------------------------------
// Factory: Damage Sparks
// --------------------------------------------
const SPARK_COLORS = ['#FFFFE0', '#FFD700', '#FFA500'];

/**
 * ダメージのスパーク。
 *
 * opts は反射ビームの被弾演出（紫・全方向・数多め）のために後から足した。
 * **既定値は従来の見た目そのまま**にしてあり、引数なしの既存の呼び出し
 * （game.spawnSparks 経由が全部これ）は挙動が変わらない。
 *
 * @param {object} [opts]
 * @param {string[]} [opts.colors] 色の候補
 * @param {number} [opts.count] 個数（省略時は3〜5のランダム）
 * @param {boolean} [opts.radial] true なら全方向へ。既定は従来どおり上向きに扇状
 * @param {number} [opts.speedMin]
 * @param {number} [opts.speedMax]
 * @param {number} [opts.lifetime] 省略時は10〜19のランダム
 * @param {number} [opts.size] 粒の一辺。省略時は従来どおり2
 * @param {string} [opts.fadeTo] 寿命の終わりに寄っていく色。省略時は単色のまま
 */
export function createSparks(x, y, opts = {}) {
    const {
        colors = SPARK_COLORS,
        count = 3 + Math.floor(Math.random() * 3), // 3 to 5 sparks
        radial = false,
        speedMin = 1.5,
        speedMax = 4.0,
        lifetime = null,
        size = 2,
        fadeTo = null,
    } = opts;
    const particles = [];

    for (let i = 0; i < count; i++) {
        // 上向きの扇（従来）か、被弾点から全方向へ弾ける形か
        const angle = radial
            ? Math.random() * Math.PI * 2
            : -Math.PI / 2 + (Math.random() - 0.5) * Math.PI;
        const speed = speedMin + Math.random() * (speedMax - speedMin);
        const vx = Math.cos(angle) * speed;
        const vy = Math.sin(angle) * speed;
        const color = colors[Math.floor(Math.random() * colors.length)];
        const life = lifetime ?? 10 + Math.floor(Math.random() * 10);

        particles.push(new Particle(x, y, vx, vy, color, size, life, fadeTo));
    }

    return particles;
}
