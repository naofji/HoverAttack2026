// ============================================
// Player - 描画（胴体・脚・武装・噴射・オーバードライブの光・1UP）
// ============================================
//
// 自機の見た目。動き・当たり・武装の状態は Player.js が持っていて、ここは読むだけ。
// 1431行のうち約390行が絵で、動きのロジックと混ざって見通しが悪かったので分けた
// （敵アタッカーの attacker/draw.js と同じ切り方）。
//
// **Player.prototype へ Object.assign で混ぜる前提**のオブジェクトリテラルで、
// `this` はインスタンスを指す（理由は attacker/legs.js の冒頭）。
// 脚の関節（_legJoints / _collectLegPoses）と照準の角度（_aimAngle）は破片生成
// （debris/playerParts.js）も読む。描画と破片が同じポーズになるよう、供給元はここ1つ。

import {
    PLAYER_MAX_SPEED,
    HOVER_MAX_FUEL,
    EXTRA_LIFE_FLASH_FRAMES,
    COLOR_HOVER_EXHAUST,
    OVERDRIVE_WARN_TICKS, OVERDRIVE_GLOW_RADIUS, OVERDRIVE_BLINK_MS,
    COLOR_SPIDER_WEB, SPIDER_WEB_DASH, SPIDER_WEB_ENTANGLE_FRAMES,
    SPIDER_WEB_WRAP_FRAMES, SPIDER_WEB_JOLT_FRAMES, SPIDER_WEB_CLING_RADIUS, SPIDER_WEB_CLING_MIN_RADIUS,
    SPIDER_WEB_CLING_SPOKES, SPIDER_WEB_CLING_DRAG,
} from '../../utils/Constants.js';
import { drawThrusterFlame } from '../thrusterFlame.js';

/**
 * オーバードライブの輝きのグラデーション。
 * [位置, 赤のときのRGB, 金のときのRGB, 不透明度]。
 * 描画専用のパラメータなので Constants ではなくここに置いている。
 */
const OVERDRIVE_GLOW_STOPS = [
    [0, [255, 70, 40], [255, 215, 60], 0.55],
    [0.55, [255, 30, 20], [255, 190, 30], 0.22],
    [1, [255, 0, 0], [255, 180, 0], 0],
];

/** 2色を t で混ぜて rgba 文字列にする。 */
function mixRgba([r1, g1, b1], [r2, g2, b2], t, alpha) {
    const at = (a, b) => Math.round(a + (b - a) * t);
    return `rgba(${at(r1, r2)}, ${at(g1, g2)}, ${at(b1, b2)}, ${alpha})`;
}

/**
 * 歩行4フレーム → 手前脚/奥脚のポーズ番号（_legPose の walkPose に渡す）。
 * フレーム2は直立・停止時。以前は描画と破片生成が同じ表をそれぞれ持っていた。
 */
const WALK_POSES = [
    { near: 0, far: 1 },
    { near: 2, far: 3 },
    { near: 2, far: 2 }, // Standing straight/idle pose
    { near: 3, far: 2 },
];

/**
 * しゃがみ（およびドッキング中）の固定ポーズ。膝を外に折った形。
 * 歩行やホバーと違って計算で求まらないので、関節座標を直接持つ。
 */
const CROUCH_LEG_JOINTS = [
    { isNear: false, hipX: 7, hipY: 16, kx: 2, ky: 20, fx: 6, fy: 22 },
    { isNear: true, hipX: 10, hipY: 16, kx: 15, ky: 20, fx: 11, fy: 22 },
];

/**
 * 武装の回転中心（自機中心 X からの前後オフセット、上端 Y からの高さ）と、
 * 各武器の銃口先端までの距離（武装ローカル座標、y=0 軸上）。
 * 描画（_drawBazooka / _drawMachineGun）・射出位置（CombatActions）・破片（playerParts）が
 * 同じ基準値を共有することで、銃口先端とミサイル・弾の出現位置を一致させる
 * （EnemyTurret の BARREL_BASE / BARREL_LENGTH と同じ設計）。
 */
export const WEAPON_PIVOT_X = 2;
export const WEAPON_PIVOT_Y = 6;
export const BAZOOKA_MUZZLE_LENGTH = 15.4; // マズルリング(x=11.6, w=3.8)の先端
export const MG_MUZZLE_LENGTH = 13.8;      // マズルブレーキ(x=11.2, w=2.6)の先端

/**
 * バズーカとマシンガンの識別用アクセント色（描画専用パラメータ）。
 * 派手なネオン色にすると本体やバイザーの視認性を邪魔するため（実機フィードバック）、
 * ミリタリー装甲に馴染む落ち着いた彩度のオレンジ（バズーカ）／グリーン（マシンガン）で
 * 最小限の差し色にとどめ、互いの色は混ぜない。
 */
export const BAZOOKA_ACCENT = {
    stripe: '#CC6A24',      // 砲身側面の細いオレンジ識別ライン
    muzzleBand: '#D4762C',  // マズルリングの控えめなオレンジ帯
    scopeLens: '#C47B34',   // 上部照準レンズ（緑を排して落ち着いたオレンジ系）
};

export const MG_ACCENT = {
    scopeBody: '#3E9B5C',   // 前方スコープの落ち着いたグリーン帯
    scopeLens: '#5AC478',   // スコープ前面レンズ（発光ぼかし無しでバイザーと干渉させない）
    magStripe: '#3A8854',   // ボックスマガジンの控えめなグリーン帯
};

export const PlayerDraw = {
    draw(ctx) {
        if (!this.alive) return;

        // Blinking during invincibility
        if (this.invincibleTimer > 0 && Math.floor(this.invincibleTimer / 3) % 2 === 0) {
            return;
        }

        // 点滅の早期 return より後に save するので、restore は末尾の1回で足りる
        ctx.save();

        const x = Math.round(this.x);
        const y = Math.round(this.y);
        const isCrouched = this.crouching || this.docked;
        const crouchOffset = isCrouched ? 8 : 0;

        // 機体より先に描いて「背後から漏れる光」にする。手前に描くと
        // 機体そのものが赤く塗り潰されて、被弾の点滅と紛らわしい
        this._drawOverdriveGlow(ctx);
        this._drawBody(ctx, x, y, isCrouched, crouchOffset);
        if (!isCrouched) {
            if (this.currentWeapon === 'missile') {
                this._drawBazooka(ctx, x, y, crouchOffset);
            } else {
                this._drawMachineGun(ctx, x, y, crouchOffset);
            }
        }
        this._drawHoverExhaust(ctx);
        this._drawWeb(ctx, x, y, crouchOffset);
        ctx.restore();
        this._drawLifeUp(ctx);
    },

    /**
     * スパイダーの糸に絡まっている間、機体にまとわりつく糸（SpiderWeb と同じ色・点線）。
     * 機体の中心から放射状の CLING_SPOKES 本と、内・外の2重の輪（輪は少したるむ）。
     * - 当たった直後は小さく、SpiderWeb が覆い被さる WRAP_FRAMES の間に育つ（向こうの糸と入れ替わる）
     * - 半径は残り時間に比例して縮む。揺さぶると残り時間が減るので「振りほどくほど小さく」なる（ユーザー指定）
     * - 糸の先は動いた向きの反対へ引きずられ（DRAG）、揺さぶった瞬間ははねる（JOLT）
     */
    _drawWeb(ctx, x, y, crouchOffset) {
        if (!(this.webTimer > 0)) return;
        const f = this.webTimer / SPIDER_WEB_ENTANGLE_FRAMES;
        const grow = Math.min(1, this._webAge / SPIDER_WEB_WRAP_FRAMES);
        const jolt = this._webJolt / SPIDER_WEB_JOLT_FRAMES;
        const radius = (SPIDER_WEB_CLING_MIN_RADIUS + (SPIDER_WEB_CLING_RADIUS - SPIDER_WEB_CLING_MIN_RADIUS) * f)
            * grow * (1 + 0.25 * jolt);
        const cx = x + this.width / 2;
        const cy = y + crouchOffset + (this.height - crouchOffset) / 2;
        // 引きずり。落ちる速さで糸が機体から外れて見えないよう、半径の半分までに抑える
        let dx = -this.vx * SPIDER_WEB_CLING_DRAG - this._webJoltDir * 4 * jolt;
        let dy = -this.vy * SPIDER_WEB_CLING_DRAG;
        const dl = Math.hypot(dx, dy);
        if (dl > radius * 0.5) {
            dx *= radius * 0.5 / dl;
            dy *= radius * 0.5 / dl;
        }
        const n = SPIDER_WEB_CLING_SPOKES;
        // k = 0.5（内の輪）と 1（先）の点。引きずりは先ほど大きい
        const at = (i, k) => {
            const a = (i * 2 * Math.PI) / n + 0.12 * Math.sin(this.webTimer * 0.15 + i * 1.7);
            const len = radius * (0.9 + 0.1 * Math.sin(i * 2.3)) * k;
            return { x: cx + Math.cos(a) * len + dx * k, y: cy + Math.sin(a) * len + dy * k };
        };
        ctx.save();
        ctx.globalAlpha = 0.5 + 0.5 * f;
        ctx.strokeStyle = COLOR_SPIDER_WEB;
        ctx.lineWidth = 1;
        ctx.setLineDash(SPIDER_WEB_DASH);
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
            const m = at(i, 0.5);
            const e = at(i, 1);
            ctx.moveTo(cx, cy);
            ctx.lineTo(m.x, m.y);
            ctx.lineTo(e.x, e.y);
            for (const k of [0.5, 1]) {
                const p = at(i, k);
                const q = at((i + 1) % n, k);
                ctx.moveTo(p.x, p.y);
                ctx.lineTo((p.x + q.x) / 2, (p.y + q.y) / 2 + 1.5 * k);
                ctx.lineTo(q.x, q.y);
            }
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
    },

    /**
     * 残機を拾った直後に頭の上へ出す「1UP」。上へ昇りながら、後半で薄れる。
     * HUD の数字の点滅（HUD.js）だけだと、視線を下へ外さないと拾ったことが読めない。
     */
    _drawLifeUp(ctx) {
        if (this.lifeUpTimer <= 0) return;
        const t = 1 - this.lifeUpTimer / EXTRA_LIFE_FLASH_FRAMES;   // 0 → 1
        const alpha = Math.min(1, (1 - t) / 0.4);                    // 最後の 40% で薄れる
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = '800 13px "Orbitron", "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.shadowColor = '#2EE6FF';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText('1UP', Math.round(this.x + this.width / 2), Math.round(this.y - 4 - t * 18));
        ctx.restore();
    },

    /**
     * オーバードライブ中の輝き。
     *
     * HUD の残時間バーだけだと視線を下へ外さないと状態が読めないので、
     * 機体そのものにも出す。
     *
     * 効いている間は**金と赤を速く往復**する。金はアイテムの色、赤は過負荷で
     * 焼けている色で、2色が入れ替わり続けることで「無理をして回っている」絵になる。
     * 残り3秒（OVERDRIVE_WARN_TICKS）を切ると**金の成分が残り時間に比例して
     * 抜けていき**、最後は赤だけの明滅になる。効果そのものが色として失われていく
     * ので、しきい値でいきなり演出が切り替わるより読みやすい。
     *
     * 赤一色になっても点滅は続ける必要がある（止まると「切れた」と誤読される）
     * ので、金が抜けるぶんは濃さの差に振り替えている。
     */
    _drawOverdriveGlow(ctx) {
        if (this.overdriveTimer <= 0) return;

        // 金の残り具合。しきい値より前は満量、そこから 0 へ落ちる
        const goldMix = Math.min(1, this.overdriveTimer / OVERDRIVE_WARN_TICKS);
        // 往復の片側だけを金に寄せる。もう片側は常に赤
        const goldPhase = Math.floor(Date.now() / OVERDRIVE_BLINK_MS) % 2 === 1;
        const mix = goldPhase ? goldMix : 0;
        // 金が抜けきったときに点滅が消えないよう、濃さの差へ振り替える
        const dim = goldPhase ? 0.35 + 0.65 * goldMix : 1;

        const cx = this.x + this.width / 2;
        const cy = this.y + this.height / 2;
        const radius = this.width * OVERDRIVE_GLOW_RADIUS;

        ctx.save();
        // lighter で重ねると地形の上でも色が沈まない（コアの bloom と同じ手）
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        for (const [stop, red, gold, alpha] of OVERDRIVE_GLOW_STOPS) {
            g.addColorStop(stop, mixRgba(red, gold, mix, alpha * dim));
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    },

    _drawBody(ctx, x, y, isCrouched, crouchOffset) {
        ctx.save();

        if (!this.facingRight) {
            ctx.translate(x + this.width, y);
            ctx.scale(-1, 1);
        } else {
            ctx.translate(x, y);
        }

        const bodyH = isCrouched ? 8 : 12;
        const bodyY = 4 + crouchOffset;
        const bpH = isCrouched ? 6 : 8;

        // 1) ベース装甲（破片パーツ playerBodyParts と座標・色を一致させる）
        ctx.fillStyle = '#E8E8E8';
        ctx.fillRect(5, bodyY, 10, bodyH);
        ctx.fillStyle = '#CCCCCC';
        ctx.fillRect(6, crouchOffset, 8, 5);
        ctx.fillStyle = '#00AAFF';
        ctx.fillRect(10, 1 + crouchOffset, 3, 3);
        ctx.fillStyle = '#AAAAAA';
        ctx.fillRect(2, 5 + crouchOffset, 4, bpH);
        ctx.fillStyle = '#FF6600';
        ctx.fillRect(2, (isCrouched ? 10 : 12) + crouchOffset, 4, 2);

        // 2) 2026年版 アーマードトルーパー（AT）風「HA-26 ドッグ」ミリタリー造形
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        const hasArc = typeof ctx.arc === 'function';

        // 2a) 無骨な箱型ミッションパック（ラウンドムーバー風スラスターパック＆弾薬箱）
        if (hasGrad) {
            const bpGrad = ctx.createLinearGradient(0.5, 4.5 + crouchOffset, 6.2, 5 + crouchOffset + bpH);
            bpGrad.addColorStop(0, '#78847C');
            bpGrad.addColorStop(0.55, '#4A544E');
            bpGrad.addColorStop(1, '#232926');
            ctx.fillStyle = bpGrad;
        } else {
            ctx.fillStyle = '#4F5A53';
        }
        ctx.beginPath();
        ctx.moveTo(0.8, 4.6 + crouchOffset);
        ctx.lineTo(5.8, 4.6 + crouchOffset);
        ctx.lineTo(5.8, 5.2 + bpH + crouchOffset);
        ctx.lineTo(0.8, 5.2 + bpH + crouchOffset);
        ctx.closePath();
        ctx.fill();
        // パック上面の弾薬蓋・リベット・フレーム線
        ctx.fillStyle = '#9BA8A0';
        ctx.fillRect(1.2, 4.8 + crouchOffset, 4.2, 1.0);
        ctx.fillStyle = '#1E2421';
        ctx.fillRect(1.2, 7.2 + crouchOffset, 4.2, 0.8);

        // 下部円筒バーニアノズル＋噴射口熱光
        const nozY = (isCrouched ? 10 : 12) + crouchOffset;
        ctx.fillStyle = '#2B3136';
        ctx.beginPath();
        ctx.moveTo(1.2, nozY);
        ctx.lineTo(5.8, nozY);
        ctx.lineTo(6.4, nozY + 2.6);
        ctx.lineTo(0.6, nozY + 2.6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = this.hovering ? '#5CF2FF' : '#FF7722';
        ctx.fillRect(1.8, nozY + 1.2, 3.4, 1.2);

        // 2b) 胴体: 寸胴・箱型ハッチ式コックピットブロック（ミリタリー塗装＋リベット）
        if (hasGrad) {
            const chestGrad = ctx.createLinearGradient(4.5, bodyY, 15.5, bodyY + bodyH);
            chestGrad.addColorStop(0.0, '#F0F2EC');
            chestGrad.addColorStop(0.45, '#CED4CA');
            chestGrad.addColorStop(0.82, '#869086');
            chestGrad.addColorStop(1.0, '#3C4440');
            ctx.fillStyle = chestGrad;
        } else {
            ctx.fillStyle = '#D4DAD0';
        }
        ctx.beginPath();
        ctx.moveTo(4.8, bodyY);
        ctx.lineTo(14.6, bodyY);
        ctx.lineTo(16.0, bodyY + 2.4);
        ctx.lineTo(15.2, bodyY + bodyH - 1.2);
        ctx.lineTo(5.0, bodyY + bodyH - 1.2);
        ctx.closePath();
        ctx.fill();

        // 前面コックピットハッチの傾斜装甲板・排熱ルーバー・フック
        ctx.fillStyle = '#4B5650';
        ctx.beginPath();
        ctx.moveTo(9.2, bodyY + 1.0);
        ctx.lineTo(15.2, bodyY + 2.0);
        ctx.lineTo(14.5, bodyY + Math.min(6.4, bodyH - 2.2));
        ctx.lineTo(9.2, bodyY + Math.min(6.4, bodyH - 2.2));
        ctx.closePath();
        ctx.fill();
        // ハッチ上面リム＆金属リベット点
        ctx.fillStyle = '#F8FAF4';
        ctx.fillRect(5.2, bodyY + 0.2, 9.2, 0.9);
        ctx.fillStyle = '#262E2B';
        ctx.fillRect(10.0, bodyY + 2.2, 4.2, 0.8);
        ctx.fillRect(10.0, bodyY + 3.8, 4.2, 0.8);
        // 胸の小さな戦術インジケータ（シアン光）
        ctx.fillStyle = '#38E8FF';
        ctx.fillRect(13.2, bodyY + 1.3, 1.4, 1.0);

        // 無骨な腰部ブロック＆フロントアーマースカート
        ctx.fillStyle = '#343C3A';
        ctx.fillRect(5.4, bodyY + bodyH - 3.2, 9.6, 3.4);
        ctx.fillStyle = '#A8B2A8';
        ctx.beginPath();
        ctx.moveTo(8.5, bodyY + bodyH - 2.8);
        ctx.lineTo(15.0, bodyY + bodyH - 2.5);
        ctx.lineTo(14.4, bodyY + bodyH + 0.4);
        ctx.lineTo(8.8, bodyY + bodyH + 0.4);
        ctx.closePath();
        ctx.fill();

        // 2c) 象徴的な球形ショルダーアーマー（丸ドーム＋レッドショルダー調ワンポイント＋リベット）
        if (hasArc) {
            if (hasGrad) {
                const shGrad = ctx.createLinearGradient(5, bodyY - 1, 11, bodyY + 6);
                shGrad.addColorStop(0, '#F6F8F2');
                shGrad.addColorStop(0.55, '#B2BCB4');
                shGrad.addColorStop(1, '#434C48');
                ctx.fillStyle = shGrad;
            } else {
                ctx.fillStyle = '#C4CEC6';
            }
            ctx.beginPath();
            ctx.arc(8.2, bodyY + 2.8, 3.6, 0, Math.PI * 2);
            ctx.fill();
            // 戦術クリムゾン・ショルダーアクセント帯（ボトムズへのオマージュ）
            ctx.fillStyle = '#B83232';
            ctx.beginPath();
            ctx.arc(8.2, bodyY + 2.8, 3.5, Math.PI * 1.15, Math.PI * 1.72);
            ctx.lineTo(8.2, bodyY + 2.8);
            ctx.closePath();
            ctx.fill();
            // 肩アーマー縁＆フックボルト
            ctx.strokeStyle = '#252C2A';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.arc(8.2, bodyY + 2.8, 3.5, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = '#E8F0EA';
            ctx.fillRect(7.4, bodyY + 2.2, 1.4, 1.2);
        }

        // 2d) 頭部: 鋳造丸ドームヘルメット＋細い通信ロッドアンテナ＋開閉バイザーひさし＋3連ターレットレンズ
        // 後部の細い通信ロッドアンテナ（Vフィンではなくミリタリー無線の細棒）
        ctx.strokeStyle = '#C8D2CC';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(6.8, crouchOffset + 0.6);
        ctx.lineTo(5.0, crouchOffset - 4.4);
        ctx.stroke();

        // 丸みを帯びた鋳造ドームヘルメット
        if (hasGrad) {
            const headGrad = ctx.createLinearGradient(6, crouchOffset - 1.5, 13.5, crouchOffset + 5);
            headGrad.addColorStop(0, '#F5F7F0');
            headGrad.addColorStop(0.55, '#B8C2B8');
            headGrad.addColorStop(1, '#4C5652');
            ctx.fillStyle = headGrad;
        } else {
            ctx.fillStyle = '#C2CCC2';
        }
        if (hasArc) {
            ctx.beginPath();
            ctx.arc(9.8, crouchOffset + 2.4, 4.0, Math.PI, 0);
            ctx.lineTo(13.8, crouchOffset + 4.8);
            ctx.lineTo(5.8, crouchOffset + 4.8);
            ctx.closePath();
            ctx.fill();
        } else {
            ctx.fillRect(6, crouchOffset - 0.5, 8, 5.2);
        }

        // 頭部の平たい開閉バイザーひさし（スコープドッグの額庇）
        ctx.fillStyle = '#38423E';
        ctx.fillRect(6.0, crouchOffset + 0.8, 9.2, 1.3);
        ctx.fillStyle = '#DCE4DC';
        ctx.fillRect(6.4, crouchOffset + 0.5, 8.2, 0.7);

        // 前面に突き出た回転ターレットレンズ（3連カメラユニット）
        ctx.fillStyle = '#1E2628';
        ctx.fillRect(11.6, crouchOffset + 1.5, 3.6, 3.0);
        if (hasArc) {
            ctx.save();
            ctx.shadowColor = '#2EE6FF';
            ctx.shadowBlur = 7;
            // メイン大レンズ（ターレット正面）
            ctx.fillStyle = '#2EE6FF';
            ctx.beginPath();
            ctx.arc(13.8, crouchOffset + 2.9, 1.45, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(14.1, crouchOffset + 2.5, 0.55, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            // サブ小レンズ（横に並ぶ赤・緑レンズ）
            ctx.fillStyle = '#FF4455';
            ctx.beginPath();
            ctx.arc(11.8, crouchOffset + 2.4, 0.7, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#66FF88';
            ctx.beginPath();
            ctx.arc(11.8, crouchOffset + 3.8, 0.55, 0, Math.PI * 2);
            ctx.fill();
        }

        // Legs
        this._drawLegs(ctx, isCrouched);

        ctx.restore();
    },

    _drawLegs(ctx, isCrouched) {
        const joints = this._legJoints(isCrouched);
        if (isCrouched) {
            this._drawCrouchedLegs(ctx, joints);
        } else {
            // 奥脚を先に描く（手前脚が上に重なる）
            for (const j of joints) this._drawSingleLeg(ctx, j);
        }
    },

    /**
     * しゃがみの脚（ATの降着姿勢風）。関節は _legJoints() と同じ座標を使う。
     */
    _drawCrouchedLegs(ctx, joints) {
        ctx.strokeStyle = '#DDDDDD';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (const j of joints) {
            ctx.beginPath();
            ctx.moveTo(j.hipX, j.hipY);
            ctx.lineTo(j.kx, j.ky);
            ctx.lineTo(j.fx, j.fy);
            ctx.stroke();

            // AT風丸リベット膝関節
            if (typeof ctx.arc === 'function') {
                ctx.fillStyle = '#2E3634';
                ctx.beginPath();
                ctx.arc(j.kx, j.ky, 1.8, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#D6DED6';
                ctx.beginPath();
                ctx.arc(j.kx, j.ky, 0.8, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // Feet（厚底ATブーツ＋かかとグライディングホイール）
        ctx.fillStyle = '#888888';
        ctx.fillRect(4, 21, 5, 3);
        ctx.fillRect(9, 21, 5, 3);
        ctx.fillStyle = '#363E3C';
        ctx.fillRect(3.5, 21.8, 5.8, 2.2);
        ctx.fillRect(9, 21.8, 5.8, 2.2);
        if (typeof ctx.arc === 'function') {
            ctx.fillStyle = '#1A2024';
            ctx.beginPath();
            ctx.arc(4.2, 23.4, 1.1, 0, Math.PI * 2);
            ctx.arc(9.8, 23.4, 1.1, 0, Math.PI * 2);
            ctx.fill();
        }
    },

    /**
     * 脚1本の関節座標を求める（描画はしない）。
     * 描画と破片生成の両方から使うので、ここが唯一の計算箇所。
     * @param {boolean} isNear 手前脚か
     * @param {number|null} walkPose 歩行ポーズ番号。ホバー中は null
     * @param {number|null} hoverSwing ホバー中の振り子量 -1..+1。接地中は null
     * @returns {{hipX:number,hipY:number,kx:number,ky:number,fx:number,fy:number}}
     */
    _legPose(isNear, walkPose, hoverSwing) {
        const hipX = isNear ? 10 : 7;
        const hipY = 16;
        let kx, ky, fx, fy;

        if (hoverSwing !== null) {
            const maxAngle = Math.PI / 4;
            const angle = hoverSwing * maxAngle;
            const baseKx = isNear ? 1 : -1;
            const baseKy = 3;
            const baseFx = isNear ? 0 : -2;
            const baseFy = 6;
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);

            kx = hipX + (baseKx * cosA - baseKy * sinA);
            ky = hipY + (baseKx * sinA + baseKy * cosA);
            fx = hipX + (baseFx * cosA - baseFy * sinA);
            fy = hipY + (baseFx * sinA + baseFy * cosA);
        } else {
            switch (walkPose) {
                case 0: kx = hipX + 2; ky = hipY + 3; fx = kx + 2; fy = 22; break;
                case 1: kx = hipX - 3; ky = hipY + 3; fx = kx - 2; fy = 20; break;
                case 2: kx = hipX; ky = hipY + 3; fx = kx; fy = 22; break;
                case 3: kx = hipX + 4; ky = hipY + 1; fx = kx - 1; fy = 19; break;
            }
        }

        return { hipX, hipY, kx, ky, fx, fy };
    },

    /**
     * 死亡時の両脚の関節座標を集める（描画はしない）。
     * 破片生成が「今どんなポーズだったか」を知るための唯一の入口。
     * @returns {Array<{isNear:boolean,hipX:number,hipY:number,kneeX:number,kneeY:number,footX:number,footY:number,lineWidth:number}>}
     */
    /**
     * ホバー中の両脚の振り子量。奥脚は位相をずらして左右が揃わないようにする。
     * @returns {Array<[boolean, number]>} [手前脚か, 振り子量 -1..+1]
     */
    _hoverSwings() {
        let localVx = this.facingRight ? this.vx : -this.vx;
        localVx = Math.max(-PLAYER_MAX_SPEED, Math.min(PLAYER_MAX_SPEED, localVx));
        const swing = localVx / PLAYER_MAX_SPEED;
        return [[false, swing * 0.8 - 0.2], [true, swing]];
    },

    /**
     * いまのポーズの両脚の関節座標を、描く順（奥脚→手前脚）で返す。
     * 描画（_drawLegs）と破片生成（_collectLegPoses）の唯一の供給元。
     *
     * @param {boolean} isCrouched しゃがみ姿勢か。draw() の判定をそのまま渡す
     * @returns {Array<{isNear:boolean, hipX:number, hipY:number, kx:number,
     *   ky:number, fx:number, fy:number, walkPose:number|null,
     *   hoverSwing:number|null}>}
     */
    _legJoints(isCrouched) {
        if (isCrouched) {
            return CROUCH_LEG_JOINTS.map((j) => ({ ...j, walkPose: null, hoverSwing: null }));
        }

        if (!this.onGround) {
            return this._hoverSwings().map(([isNear, hoverSwing]) => ({
                isNear, walkPose: null, hoverSwing,
                ...this._legPose(isNear, null, hoverSwing),
            }));
        }

        const frame = WALK_POSES[this.walkFrame] || WALK_POSES[2];
        return [[false, frame.far], [true, frame.near]].map(([isNear, walkPose]) => ({
            isNear, walkPose, hoverSwing: null,
            ...this._legPose(isNear, walkPose, null),
        }));
    },

    /**
     * 死亡時の両脚の関節座標を集める（描画はしない）。
     * 破片生成が「今どんなポーズだったか」を知るための唯一の入口。
     * 座標そのものは _legJoints() が決める（描画と同じ値）。
     * @returns {Array<{isNear:boolean,hipX:number,hipY:number,kneeX:number,kneeY:number,footX:number,footY:number,lineWidth:number}>}
     */
    _collectLegPoses() {
        return this._legJoints(this.crouching || this.docked).map((j) => ({
            isNear: j.isNear,
            hipX: j.hipX, hipY: j.hipY,
            kneeX: j.kx, kneeY: j.ky,
            footX: j.fx, footY: j.fy,
            lineWidth: 3,
        }));
    },

    /** 脚1本を描く。関節座標は _legJoints() が決めたものをそのまま使う。 */
    _drawSingleLeg(ctx, joint) {
        const { isNear, hipX, hipY, kx, ky, fx, fy, hoverSwing } = joint;
        const hasArc = typeof ctx.arc === 'function';

        // Leg stroke（破片ポリラインテストと完全一致）
        ctx.strokeStyle = isNear ? '#DDDDDD' : '#AAAAAA';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(kx, ky);
        ctx.lineTo(fx, fy);
        ctx.stroke();

        // ボトムズAT風 装甲ハイライト＆丸型ボルト膝関節
        ctx.strokeStyle = isNear ? '#F2F4EE' : '#B4BEB6';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(hipX + 0.5, hipY);
        ctx.lineTo(kx + 0.6, ky);
        ctx.stroke();

        if (hasArc) {
            ctx.fillStyle = isNear ? '#2B3330' : '#1E2422';
            ctx.beginPath();
            ctx.arc(kx, ky, 1.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = isNear ? '#DCE4DC' : '#96A098';
            ctx.beginPath();
            ctx.arc(kx, ky, 0.85, 0, Math.PI * 2);
            ctx.fill();
        }

        // Foot（厚底ミリタリーATブーツ＋かかとグライディングホイール＋つま先ターンピック）
        ctx.fillStyle = isNear ? '#888888' : '#666666';
        ctx.save();
        ctx.translate(fx, fy);
        if (hoverSwing !== null) {
            ctx.rotate(hoverSwing * Math.PI / 6);
        }
        ctx.fillRect(-2, 0, 5, 2);
        ctx.fillStyle = isNear ? '#3A4240' : '#262C2A';
        ctx.beginPath();
        ctx.moveTo(-2.6, -0.2);
        ctx.lineTo(2.4, -0.2);
        ctx.lineTo(3.8, 1.2);
        ctx.lineTo(3.8, 2.5);
        ctx.lineTo(-2.6, 2.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = isNear ? '#CCD4CC' : '#8A948C';
        ctx.fillRect(-2.0, -0.2, 4.0, 0.9);
        // かかとグライディングホイール（ボトムズATの象徴）
        if (hasArc) {
            ctx.fillStyle = '#181E20';
            ctx.beginPath();
            ctx.arc(-1.8, 2.0, 1.0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#9AA6AA';
            ctx.beginPath();
            ctx.arc(-1.8, 2.0, 0.4, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    },

    /**
     * 武装の回転中心（ワールド座標）。
     * 描画・射撃（CombatActions）・照準角の計算で同じ点を使うことで、
     * 銃身の向きとミサイル・弾の射出位置のずれを防ぐ。
     * @param {number} [crouchOffset=0]
     * @param {boolean} [rounded=false] 描画時は Math.round(x/y) 基準で揃える
     */
    _weaponPivot(crouchOffset = 0, rounded = false) {
        const baseX = rounded ? Math.round(this.x) : this.x;
        const baseY = rounded ? Math.round(this.y) : this.y;
        return {
            x: baseX + this.width / 2 + (this.facingRight ? WEAPON_PIVOT_X : -WEAPON_PIVOT_X),
            y: baseY + WEAPON_PIVOT_Y + crouchOffset,
        };
    },

    /**
     * 武装の向き（機体ローカル、ラジアン）。
     * 描画と破片生成の両方から使うので、ここが唯一の計算箇所。
     * Auto Aim 発動中は実際の射撃先（autoAimLeadPoint / autoAimTarget）を向き、
     * 銃身と弾道が食い違わないようにする。照準情報が取れない場合（テスト等）は水平前方を返す。
     * @param {number} crouchOffset
     */
    _aimAngle(crouchOffset) {
        const input = this.game && this.game.input;
        const targetWorld = this.game?.autoAimLeadPoint
            || this.game?.autoAimTarget
            || (input && typeof input.getTargetWorld === 'function' ? input.getTargetWorld(this.game.camera) : null);
        if (!targetWorld) return 0;

        const pivot = this._weaponPivot(crouchOffset, true);
        const dx = targetWorld.x - pivot.x;
        const dy = targetWorld.y - pivot.y;
        if (Math.hypot(dx, dy) < 1e-3) return 0;
        const raw = Math.atan2(dy, dx);
        return this.facingRight ? raw : Math.PI - raw;
    },

    _drawBazooka(ctx, x, y, crouchOffset) {
        const pivotX = x + this.width / 2 + (this.facingRight ? WEAPON_PIVOT_X : -WEAPON_PIVOT_X);
        const pivotY = y + WEAPON_PIVOT_Y + crouchOffset;
        const rawAngle = this._aimAngle(crouchOffset);

        ctx.save();
        ctx.translate(pivotX, pivotY);
        if (!this.facingRight) {
            ctx.scale(-1, 1);
        }
        ctx.rotate(rawAngle);

        // 2026年版 ソリッドシューター風ミリタリー・バズーカ（オレンジ識別ライン仕様）
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        if (hasGrad) {
            const g = ctx.createLinearGradient(0, -2.8, 0, 2.8);
            g.addColorStop(0, '#96A09A');
            g.addColorStop(0.5, '#4A524E');
            g.addColorStop(1, '#202624');
            ctx.fillStyle = g;
        } else {
            ctx.fillStyle = '#4F5753';
        }
        // 無骨な円筒砲身（中心軸 y=0）
        ctx.fillRect(-8.5, -2.4, 22.5, 4.8);
        // 大型ラッパ型バックブラスト排気口
        ctx.fillStyle = '#28302E';
        ctx.beginPath();
        ctx.moveTo(-8.0, -2.2);
        ctx.lineTo(-11.2, -3.6);
        ctx.lineTo(-11.2, 3.6);
        ctx.lineTo(-8.0, 2.2);
        ctx.closePath();
        ctx.fill();
        // 砲身側面の細いオレンジ識別ライン（控えめな彩度・幅で武装判別だけ効かせる）
        ctx.fillStyle = BAZOOKA_ACCENT.stripe;
        ctx.fillRect(-7.2, -0.55, 18.4, 1.1);
        // 中央の補強バンド（本体同系色のガンメタルに戻してオレンジ過多を避ける）
        ctx.fillStyle = '#5E6862';
        ctx.fillRect(-3.0, -3.1, 5.8, 6.2);
        // 先端の厚肉マズルリング（先端 x = 11.6 + 3.8 = 15.4 = BAZOOKA_MUZZLE_LENGTH）
        ctx.fillStyle = '#2B3330';
        ctx.fillRect(11.6, -3.1, 3.8, 6.2);
        ctx.fillStyle = BAZOOKA_ACCENT.muzzleBand;
        ctx.fillRect(12.4, -2.5, 1.2, 5.0);
        // 砲身上面ハイライト
        ctx.fillStyle = '#CFD8D2';
        ctx.fillRect(-7.5, -2.2, 18.5, 0.7);
        // 上部照準ユニット（頭部バイザー x<=15.2 と重ならない前方 x=5.4..9.0 に配置）
        ctx.fillStyle = '#252D2B';
        ctx.fillRect(5.4, -3.6, 3.6, 1.3);
        ctx.fillStyle = BAZOOKA_ACCENT.scopeLens;
        ctx.fillRect(8.1, -3.4, 0.8, 0.9);

        ctx.restore();
    },

    _drawMachineGun(ctx, x, y, crouchOffset) {
        const pivotX = x + this.width / 2 + (this.facingRight ? WEAPON_PIVOT_X : -WEAPON_PIVOT_X);
        const pivotY = y + WEAPON_PIVOT_Y + crouchOffset;
        const rawAngle = this._aimAngle(crouchOffset);

        ctx.save();
        ctx.translate(pivotX, pivotY);
        if (!this.facingRight) {
            ctx.scale(-1, 1);
        }
        ctx.rotate(rawAngle);

        // 2026年版 GAT-22 風ヘビィマシンガン（控えめな前方グリーンスコープ仕様）
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        if (hasGrad) {
            const g = ctx.createLinearGradient(0, -2.6, 0, 3.0);
            g.addColorStop(0, '#8E9894');
            g.addColorStop(0.55, '#464E4B');
            g.addColorStop(1, '#1E2422');
            ctx.fillStyle = g;
        } else {
            ctx.fillStyle = '#4A5250';
        }
        // 太めの角型機関部（レシーバー＋上部キャリングレール）
        ctx.beginPath();
        ctx.moveTo(-4.8, -1.8);
        ctx.lineTo(6.2, -2.5);
        ctx.lineTo(6.8, 2.5);
        ctx.lineTo(-4.8, 2.4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#C6D0CA';
        ctx.fillRect(-3.5, -2.1, 9.0, 0.7);

        // 中心軸 y=0 に揃えたバレル＋スリット付きマズルブレーキ（先端 x = 11.2 + 2.6 = 13.8 = MG_MUZZLE_LENGTH）
        ctx.fillStyle = '#363E3C';
        ctx.fillRect(6.2, -1.4, 5.8, 2.8);
        ctx.fillStyle = '#222826';
        ctx.fillRect(11.2, -1.9, 2.6, 3.8);
        ctx.fillStyle = '#ABB6B0';
        ctx.fillRect(12.2, -1.3, 0.9, 2.6);

        // GAT-22 の特徴: 下部に突き出た無骨な大型ボックスマガジン（控えめな緑の識別帯）
        ctx.fillStyle = '#2D3532';
        ctx.fillRect(-0.5, 2.2, 4.2, 4.4);
        ctx.fillStyle = MG_ACCENT.magStripe;
        ctx.fillRect(0.3, 3.2, 2.6, 1.0);

        // 前方スコープ（pivotX=10 に対し x=5.4..9.6 → 機体ローカル x=15.4..19.6。
        // 頭部ターレットバイザー x<=15.2 より前へ出して重なりを防ぎ、発光ぼかしも省く）
        ctx.fillStyle = '#232C28';
        ctx.fillRect(5.4, -3.2, 4.2, 1.8);
        ctx.fillStyle = MG_ACCENT.scopeBody;
        ctx.fillRect(5.8, -2.9, 2.7, 0.9);
        ctx.fillStyle = MG_ACCENT.scopeLens;
        ctx.fillRect(8.5, -2.9, 0.9, 1.1);

        ctx.restore();
    },

    _drawHoverExhaust(ctx) {
        if (!this.hovering) return;

        const nozzle = this._hoverNozzle();
        // 残燃料で実際の推力が変わる（HOVER_THRUST → HOVER_THRUST_MIN）ので、
        // 炎の長さも同じ比に合わせる。ホバー音も playHover(fuelRatio) で同じ値を
        // 受けているため、炎・音・推力が1つの値を指すことになる
        const fuelRatio = this.hoverFuel / HOVER_MAX_FUEL;
        drawThrusterFlame(ctx, nozzle.x, nozzle.y, {
            color: COLOR_HOVER_EXHAUST,
            power: fuelRatio,
        });
    },
};
