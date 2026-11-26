// ============================================
// EnemyTurret - 描画（台座・ピボット・砲身・ビーム砲のフィンと放射器・パイロットランプと充填の輪）
// ============================================
//
// 砲台の見た目。照準・射撃・充填の状態は EnemyTurret.js が持っていて、ここは読むだけ。
// 618行のうち約170行が絵だったので分けた（2026-11-25、中身は動かしただけ。敵基地の base/draw.js と
// 同じ切り方）。型ごとの色・フィン・放射器は EnemyTurret.js の TURRET_TYPES の1行（spec）から引く。
//
// **EnemyTurret.prototype へ Object.assign で混ぜる前提**のオブジェクトリテラルで、
// `this` はインスタンスを指す（理由は attacker/legs.js の冒頭）。

import {
    REFLECT_BEAM_MUZZLE_FLASH_FRAMES, REFLECT_BEAM_MUZZLE_FLASH_RADIUS, COLOR_REFLECT_BEAM_CORE,
    COLOR_BEAM_CANNON_LAMP_BACK, BEAM_LAMP_RING_OUTER, BEAM_LAMP_RING_INNER,
} from '../../utils/Constants.js';
import { lerpColor } from '../../utils/color.js';

// 砲身の見た目。描画専用のパラメータなので Constants ではなくここに置く
// （entities/attacker/legs.js の LEG_STYLES と同じ扱い）。砲口の位置（EnemyTurret._muzzleOffset）も同じ砲身の
// 寸法から出すので、本体はここから import する
export const BARREL_BASE = 4;    // 砲身が始まる位置（中心から）
export const BARREL_LENGTH = 14; // 砲身の長さ

// beam 型のパイロットランプ（充填の進み具合を示す脈動）。描画専用のパラメータ
// なので Constants ではなくここに置く。「外周から中心にかけて脈打つ」を、
// 同じ半径から縮んでいく複数の輪を位相をずらして重ねる形で表現する
// （1本が中心に着いたら次の輪が外周に現れる。(t + k/本数) % 1 が肝）
const BEAM_LAMP_RINGS = 3;
const BEAM_LAMP_CYCLE_SLOW = 50;   // 充填直後(進み0)の脈の周期。ゆったり
const BEAM_LAMP_CYCLE_FAST = 14;   // 充填しきった(進み1)ときの周期。速くして「そろそろ撃つ」を伝える
const BEAM_LAMP_RING_LINE_WIDTH = 1.75; // 輪1本1本が独立して見える太さ(1.5〜2の指定内)
// 中心の塗りつぶし本体。輪(stroke)と別に残す。2→3（「中心のランプの大きさは
// もう少し大きくても大丈夫」）。座(BEAM_LAMP_BACK_RADIUS)より必ず小さいこと。
// 座との差が「ランプを受けるくぼみの縁」として見えるので、差は2px確保する
const BEAM_LAMP_CORE_RADIUS = 3;
// 暗い座の半径。ランプ本体より一回り大きい「受け皿」で、ピボットの円(半径8)の
// 上に敷かれる。**ランプ本体との差がくぼみの縁として見える**ので、差は2px 保つ。
//
// 7→4→5 と動かした。7 は「輪(最大半径6)を覆う」大きさとして選んだ値だが、輪を
// 砲台の外へ出した時点で基準はランプ本体に変わっており、値だけが取り残されて
// いた。ピボットの面積の 77% を黒く覆っていて、明るい面は外周1pxのリングだけ
// ＝実機で「PIVOT に黒いマスクを掛けていないか」と指摘された（ピボットを明るく
// するほど悪化する組み合わせで、ほぼ白にしたことであらわになった）。
// 現在の 5 はランプ本体(3)＋縁2px。覆うのは面積の39%で明るい面は広く残る。
// **ここを上げるときは「ピボットを塗り潰していないか」を必ず見ること**
// （tests/beam-cannon.test.js が面積比で縛っている）
const BEAM_LAMP_BACK_RADIUS = 5;
// 輪の濃さ（globalAlpha）の範囲。軌道の両端(外周に現れた瞬間・中心の縁に着いた瞬間)で
// 薄く、中間で濃くする。0まで下げると「消えている」瞬間ができて明滅に戻ってしまうため、
// 下限は0にしない
const BEAM_LAMP_RING_ALPHA_MIN = 0.1;
// 0.85→0.6。輪を砲台の下に回して形は隠れなくなったが、機体の外へはみ出す弧が
// 濃いままだと今度は地形の上で目立ちすぎる。脈が読める下限として 0.6 を選んだ
const BEAM_LAMP_RING_ALPHA_MAX = 0.6;

export const TurretDraw = {
    /**
     * beam 型のパイロットランプ。ユーザー指定の「打ち終わると暗紫、充填が高まると
     * 紫に輝く、外周から中心にかけて脈打つ」の実装。
     *
     * - 色: 充填の進み具合（`_beamChargeProgress()`）で暗紫→明るい紫を
     *   `lerpColor()` で補間する（自前で色を混ぜない。既存の共通機構を使う）
     * - 座: ランプ本体を描く**前**に、COLOR_BEAM_CANNON_LAMP_BACK（ほぼ黒の紫）の
     *   円を敷く。COLOR_BEAM_CANNON_BASE/_PIVOT が明るい灰色のため、紫を直接その
     *   上に乗せてもコントラストが出ない（実機で「機体の白と重なってインパクトが
     *   弱め」と指摘された）。半径はランプ本体より一回り大きい
     *   BEAM_LAMP_BACK_RADIUS(4)。**ピボットを覆い隠さない大きさであること**が
     *   条件で、7 の頃はピボットの面積の77%を黒く塗り潰していた（定数側の
     *   コメント参照）
     *
     * **輪はこのメソッドでは描かない。** 砲台の実体より先に描く必要があるので
     * `_drawChargeRings()` に分けてあり、draw() の先頭から呼んでいる。
     * - 本体: 中心の小さな塗りつぶし円（BEAM_LAMP_CORE_RADIUS）。輪と違って
     *   縮まない、常にそこにある「ランプそのもの」
     * - 脈: 輪を BEAM_LAMP_RINGS 本、位相をずらして重ねる。「経過フレーム数」は
     *   専用のカウンタを持たず `chargeTotal - cooldownTimer` から出す（充填の
     *   進みそのものが時間の代わりになる。テストからも cooldownTimer を直接
     *   動かすだけで検証できる）。以前は半透明の円を塗りつぶし(fill)で重ねて
     *   いたが、それだと輪ではなくただの明滅に見える（実機フィードバック）。
     *   ctx.stroke() の輪郭線に変え、「本体＋その外側を内向きに縮んでいく輪」
     *   という見え方にした
     * - 輪の軌道: 当初はランプの内側（半径6px）だけで動かしていたが、それだと
     *   動く距離が短すぎて「波が中心へ寄る」と読めず、ただの明滅にしか見えない
     *   と実機で指摘された。砲台の胴体（ピボット半径8、機体24×24）にこれ以上の
     *   余地が無いため、**輪を砲台の外側へ出し**、BEAM_LAMP_RING_OUTER から
     *   BEAM_LAMP_RING_INNER まで収束させることで距離を稼いだ。
     *   その代償として輪が形の上に重なり「カタチが見えにくい」と再度指摘された
     *   ので、**輪を砲台より先に描く**ことで解いた（`_drawChargeRings()`）。
     *   軌道の両端（外周に現れた瞬間・中心の縁に着いた瞬間）で濃さを
     *   BEAM_LAMP_RING_ALPHA_MIN まで落とし、中間で BEAM_LAMP_RING_ALPHA_MAX まで
     *   上げる。輪が唐突に湧いて消えるように見えないための、Windows の
     *   ファイル転送インジケーターのような「なだらかな濃淡」を狙った
     * - 充填が進むほど周期を BEAM_LAMP_CYCLE_SLOW→FAST で短くし、脈を速くする。
     *   「そろそろ撃つ」が読めるのが狙い（冷却時間を無くした代わりの手がかり）
     */
    _drawChargeLamp(ctx) {
        const color = this._chargeLampColor();

        // 座（ランプ本体より先に描く。後だと座が上に乗って隠してしまう）
        ctx.fillStyle = COLOR_BEAM_CANNON_LAMP_BACK;
        ctx.beginPath();
        ctx.arc(0, 0, BEAM_LAMP_BACK_RADIUS, 0, Math.PI * 2);
        ctx.fill();

        // ランプ本体（塗りつぶしの点。輪と違って縮まない）
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(0, 0, BEAM_LAMP_CORE_RADIUS, 0, Math.PI * 2);
        ctx.fill();
    },

    /** 充填の進み具合を表すランプの色（暗紫→明るい紫）。輪と本体で同じ色を使う。 */
    _chargeLampColor() {
        const { dim, bright } = this.spec.lampColors;
        return lerpColor(dim, bright, this._beamChargeProgress());
    },

    /**
     * 脈動の輪だけを描く。**砲台の実体を1つも描かないうちに呼ぶこと。**
     *
     * 輪を最後に描いていた頃は、輪が台座・砲身・フィン・ピボットの上に重なって
     * 「砲台のカタチが見えにくい」と実機で指摘された（3回目のフィードバック）。
     * 半径を詰めるだけでは輪が形を横切ること自体は残るので、**描画順で解いた**。
     * 先に描けば輪は機体のシルエットに隠れ、外へはみ出した弧だけが見える＝
     * 「外から機体に吸い込まれていく光」になり、形は原理的に隠れない。
     *
     * 同心円なので ctx.rotate() の前に描いても見た目は変わらない。
     */
    _drawChargeRings(ctx) {
        const color = this._chargeLampColor();
        const progress = this._beamChargeProgress();
        const cycle = BEAM_LAMP_CYCLE_SLOW + (BEAM_LAMP_CYCLE_FAST - BEAM_LAMP_CYCLE_SLOW) * progress;
        const elapsed = Math.max(0, (this.chargeTotal || 1) - this.cooldownTimer);

        // 脈動の輪（輪郭線）。BEAM_LAMP_RING_OUTER から BEAM_LAMP_RING_INNER まで
        // 収束させる。ランプの中(半径6px)では距離が短すぎて明滅にしか見えなかった
        // ため、機体の縁の外から始める（クラス冒頭のコメント参照）
        ctx.strokeStyle = color;
        ctx.lineWidth = BEAM_LAMP_RING_LINE_WIDTH;
        const ringSpan = BEAM_LAMP_RING_OUTER - BEAM_LAMP_RING_INNER;
        for (let k = 0; k < BEAM_LAMP_RINGS; k++) {
            // phase: 0=外周に現れた瞬間 → 1=中心の縁に着いた瞬間（一周したら次の輪が外周に現れる）
            const phase = ((elapsed / cycle) + k / BEAM_LAMP_RINGS) % 1;
            const r = BEAM_LAMP_RING_INNER + ringSpan * (1 - phase);
            // 軌道の両端(phase=0,1)で薄く、中間(phase=0.5)で濃くする。湧いて
            // 消えるのが唐突に見えないための「なだらかな濃淡」（実機フィードバック）。
            // sin(pi*phase) は両端で0・中央で1になるので、そのままカーブとして使える
            const fade = Math.sin(Math.PI * phase);
            ctx.globalAlpha = BEAM_LAMP_RING_ALPHA_MIN + (BEAM_LAMP_RING_ALPHA_MAX - BEAM_LAMP_RING_ALPHA_MIN) * fade;
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
    },

    draw(ctx) {
        if (!this.alive) return;

        const drawX = Math.round(this.x);
        const drawY = Math.round(this.y);
        const cx = drawX + this.width / 2;
        const cy = drawY + this.height / 2;

        ctx.save();
        ctx.translate(cx, cy);

        const colors = this.spec.colors;

        // 充填の脈動の輪は**砲台の実体より先に**描く。後に描くと形の上に重なって
        // 「カタチが見えにくい」（実機フィードバック3回目）。_drawChargeRings() の
        // コメント参照
        if (this.spec.lampColors) {
            this._drawChargeRings(ctx);
        }

        // --- Draw Base（ベース矩形＋2026年版ボトムズ風傾斜装甲マウント・油圧ストラット・ハザード帯） ---
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        const hasRad = typeof ctx.createRadialGradient === 'function';
        const isBeam = Boolean(this.spec.lampColors);
        ctx.fillStyle = colors.base;
        ctx.strokeStyle = '#141D28';
        ctx.lineWidth = 2;

        if (this.isCeilingMounted) {
            // 基本の土台矩形（テスト契約の firstBodyFill を維持）
            ctx.fillRect(-10, -12, 20, 8);
            ctx.strokeRect(-10, -12, 20, 8);
            ctx.fillRect(-4, -4, 8, 4);

            // 台座の立体メタリック勾配＋傾斜装甲スカート（多角形塗りで fillRect 契約を乱さない）
            if (hasGrad) {
                const baseGrad = ctx.createLinearGradient(-11, -12, 11, -4);
                baseGrad.addColorStop(0, 'rgba(225, 240, 255, 0.32)');
                baseGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
                baseGrad.addColorStop(1, 'rgba(8, 14, 24, 0.56)');
                ctx.fillStyle = baseGrad;
                ctx.beginPath();
                ctx.moveTo(-11, -12); ctx.lineTo(11, -12);
                ctx.lineTo(9.5, -4); ctx.lineTo(-9.5, -4);
                ctx.closePath();
                ctx.fill();
            }
            // 天井アンカーフランジ＆警戒アクセント帯
            ctx.fillStyle = isBeam ? 'rgba(165, 110, 255, 0.45)' : 'rgba(235, 178, 42, 0.52)';
            ctx.beginPath();
            ctx.moveTo(-8.5, -11.5); ctx.lineTo(8.5, -11.5);
            ctx.lineTo(8, -10); ctx.lineTo(-8, -10);
            ctx.closePath();
            ctx.fill();
            // 左右の油圧支持ストラット
            ctx.fillStyle = '#253140';
            ctx.beginPath();
            ctx.moveTo(-7.5, -4); ctx.lineTo(-5.5, -4); ctx.lineTo(-3.5, -0.5); ctx.lineTo(-5.2, -0.5);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(7.5, -4); ctx.lineTo(5.5, -4); ctx.lineTo(3.5, -0.5); ctx.lineTo(5.2, -0.5);
            ctx.closePath();
            ctx.fill();
            // 面取りハイライト＆アンカーボルト
            ctx.fillStyle = 'rgba(225, 242, 255, 0.42)';
            ctx.beginPath();
            ctx.moveTo(-9, -9.5); ctx.lineTo(9, -9.5);
            ctx.lineTo(7.5, -7.8); ctx.lineTo(-7.5, -7.8);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#0E1520';
            for (const bx of [-7.5, 7.5]) {
                ctx.beginPath();
                ctx.moveTo(bx - 1, -7.2); ctx.lineTo(bx + 1, -7.2);
                ctx.lineTo(bx + 1, -5.2); ctx.lineTo(bx - 1, -5.2);
                ctx.closePath();
                ctx.fill();
            }
        } else {
            ctx.fillRect(-10, 4, 20, 8);
            ctx.strokeRect(-10, 4, 20, 8);
            ctx.fillRect(-4, 0, 8, 4);

            if (hasGrad) {
                const baseGrad = ctx.createLinearGradient(-11, 4, 11, 12);
                baseGrad.addColorStop(0, 'rgba(225, 240, 255, 0.34)');
                baseGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
                baseGrad.addColorStop(1, 'rgba(8, 14, 24, 0.56)');
                ctx.fillStyle = baseGrad;
                ctx.beginPath();
                ctx.moveTo(-9.5, 4); ctx.lineTo(9.5, 4);
                ctx.lineTo(11, 12); ctx.lineTo(-11, 12);
                ctx.closePath();
                ctx.fill();
            }
            // 床アンカー警戒帯
            ctx.fillStyle = isBeam ? 'rgba(165, 110, 255, 0.45)' : 'rgba(235, 178, 42, 0.52)';
            ctx.beginPath();
            ctx.moveTo(-8, 10); ctx.lineTo(8, 10);
            ctx.lineTo(8.5, 11.5); ctx.lineTo(-8.5, 11.5);
            ctx.closePath();
            ctx.fill();
            // 左右の油圧ダンパーストラット
            ctx.fillStyle = '#253140';
            ctx.beginPath();
            ctx.moveTo(-7.5, 4); ctx.lineTo(-5.5, 4); ctx.lineTo(-3.5, 0.5); ctx.lineTo(-5.2, 0.5);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(7.5, 4); ctx.lineTo(5.5, 4); ctx.lineTo(3.5, 0.5); ctx.lineTo(5.2, 0.5);
            ctx.closePath();
            ctx.fill();
            // 上面面取りハイライト＆アンカーボルト
            ctx.fillStyle = 'rgba(225, 242, 255, 0.42)';
            ctx.beginPath();
            ctx.moveTo(-7.5, 4.8); ctx.lineTo(7.5, 4.8);
            ctx.lineTo(9, 6.6); ctx.lineTo(-9, 6.6);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#0E1520';
            for (const bx of [-7.5, 7.5]) {
                ctx.beginPath();
                ctx.moveTo(bx - 1, 7.2); ctx.lineTo(bx + 1, 7.2);
                ctx.lineTo(bx + 1, 9.2); ctx.lineTo(bx - 1, 9.2);
                ctx.closePath();
                ctx.fill();
            }
        }

        // --- Draw Rotating Turret Head ---
        ctx.rotate(this.currentAngle);

        // Barrel（厚みは型ごと。gun は従来どおり ±2）
        ctx.fillStyle = colors.barrel;
        const barrelLength = BARREL_LENGTH - this.recoil;
        const barrelHalf = this.spec.barrelHalfHeight ?? 2;
        ctx.fillRect(BARREL_BASE, -barrelHalf, barrelLength, barrelHalf * 2);
        ctx.strokeRect(BARREL_BASE, -barrelHalf, barrelLength, barrelHalf * 2);

        // 2026年版 砲身円筒メタリックシェーディング（多角形塗りなので色別fillRectテストに影響しない）
        if (hasGrad) {
            const bGrad = ctx.createLinearGradient(0, -barrelHalf, 0, barrelHalf);
            bGrad.addColorStop(0, 'rgba(255, 255, 255, 0.46)');
            bGrad.addColorStop(0.35, 'rgba(220, 238, 255, 0.14)');
            bGrad.addColorStop(0.65, 'rgba(15, 22, 34, 0.12)');
            bGrad.addColorStop(1, 'rgba(6, 12, 22, 0.56)');
            ctx.fillStyle = bGrad;
            ctx.beginPath();
            ctx.moveTo(BARREL_BASE, -barrelHalf);
            ctx.lineTo(BARREL_BASE + barrelLength, -barrelHalf);
            ctx.lineTo(BARREL_BASE + barrelLength, barrelHalf);
            ctx.lineTo(BARREL_BASE, barrelHalf);
            ctx.closePath();
            ctx.fill();
        }

        if (!isBeam) {
            // gun 型: ボトムズ重機関砲風の放熱ジャケット・大型マズルブレーキ・光学センサーポッド
            const muzzleX = BARREL_BASE + barrelLength;
            // 砲身付け根の装甲ブリーチ＆上部照準センサー
            ctx.fillStyle = '#384654';
            ctx.beginPath();
            ctx.moveTo(BARREL_BASE, -barrelHalf - 1.5);
            ctx.lineTo(BARREL_BASE + 5.5, -barrelHalf - 1.5);
            ctx.lineTo(BARREL_BASE + 6.5, -barrelHalf);
            ctx.lineTo(BARREL_BASE, -barrelHalf);
            ctx.closePath();
            ctx.fill();
            // センサーレンズ（連射中は赤く光る）
            ctx.fillStyle = this.state === 'bursting' ? '#FF4433' : '#4EE6FF';
            ctx.beginPath();
            ctx.moveTo(BARREL_BASE + 4.4, -barrelHalf - 1.2);
            ctx.lineTo(BARREL_BASE + 5.8, -barrelHalf - 1.2);
            ctx.lineTo(BARREL_BASE + 5.8, -barrelHalf - 0.1);
            ctx.lineTo(BARREL_BASE + 4.4, -barrelHalf - 0.1);
            ctx.closePath();
            ctx.fill();
            // バレルジャケットの冷却スリット孔
            ctx.fillStyle = 'rgba(12, 18, 28, 0.72)';
            for (let s = 0; s < 3; s++) {
                const sx = BARREL_BASE + 4.5 + s * 2.5;
                if (sx + 1.4 > muzzleX - 2.5) break;
                ctx.beginPath();
                ctx.moveTo(sx, -0.8); ctx.lineTo(sx + 1.3, -0.8);
                ctx.lineTo(sx + 1.3, 0.8); ctx.lineTo(sx, 0.8);
                ctx.closePath();
                ctx.fill();
            }
            // 角型マズルブレーキ（制退器）
            ctx.fillStyle = '#2B3746';
            ctx.beginPath();
            ctx.moveTo(muzzleX - 2.6, -barrelHalf - 1.1);
            ctx.lineTo(muzzleX + 1.0, -barrelHalf - 1.1);
            ctx.lineTo(muzzleX + 1.0, barrelHalf + 1.1);
            ctx.lineTo(muzzleX - 2.6, barrelHalf + 1.1);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = 'rgba(220, 238, 255, 0.45)';
            ctx.beginPath();
            ctx.moveTo(muzzleX - 2.3, -barrelHalf - 0.8);
            ctx.lineTo(muzzleX + 0.7, -barrelHalf - 0.8);
            ctx.lineTo(muzzleX + 0.7, -barrelHalf + 0.2);
            ctx.lineTo(muzzleX - 2.3, -barrelHalf + 0.2);
            ctx.closePath();
            ctx.fill();
            // 連射時の微弱な砲口オレンジフラッシュ（反動がある直後だけ光らせる）
            if (this.recoil > 0.6 && hasRad) {
                const gFlash = ctx.createRadialGradient(muzzleX + 1, 0, 0, muzzleX + 1, 0, 5.5);
                gFlash.addColorStop(0, 'rgba(255, 255, 230, 0.95)');
                gFlash.addColorStop(0.45, 'rgba(255, 185, 50, 0.65)');
                gFlash.addColorStop(1, 'rgba(255, 110, 20, 0)');
                ctx.fillStyle = gFlash;
                ctx.beginPath();
                ctx.moveTo(muzzleX - 1, -5.5);
                ctx.lineTo(muzzleX + 6.5, 0);
                ctx.lineTo(muzzleX - 1, 5.5);
                ctx.closePath();
                ctx.fill();
            }
        } else {
            // beam 型: 導波管の上下ガイドレールと中央プラズマスリット
            const progress = this._beamChargeProgress();
            ctx.fillStyle = `rgba(195, 125, 255, ${0.22 + progress * 0.58})`;
            ctx.beginPath();
            ctx.moveTo(BARREL_BASE + 1, -1.1);
            ctx.lineTo(BARREL_BASE + barrelLength - 2, -1.1);
            ctx.lineTo(BARREL_BASE + barrelLength - 2, 1.1);
            ctx.lineTo(BARREL_BASE + 1, 1.1);
            ctx.closePath();
            ctx.fill();
        }

        // 冷却フィン（beam 型のみ）
        const fins = this.spec.fins;
        if (fins) {
            ctx.fillStyle = fins.color;
            ctx.lineWidth = 1;
            for (let i = 0; i < fins.count; i++) {
                const fx = BARREL_BASE + barrelLength * (i + 1) / (fins.count + 1);
                ctx.fillRect(fx - fins.width / 2, -fins.halfHeight, fins.width, fins.halfHeight * 2);
                ctx.strokeRect(fx - fins.width / 2, -fins.halfHeight, fins.width, fins.halfHeight * 2);
            }
            // フィンの金属エッジハイライト（多角形塗りで COLOR_BEAM_CANNON_FIN の fillRect 数を変えない）
            ctx.fillStyle = 'rgba(235, 245, 255, 0.48)';
            for (let i = 0; i < fins.count; i++) {
                const fx = BARREL_BASE + barrelLength * (i + 1) / (fins.count + 1);
                ctx.beginPath();
                ctx.moveTo(fx - fins.width / 2, -fins.halfHeight);
                ctx.lineTo(fx + fins.width / 2, -fins.halfHeight);
                ctx.lineTo(fx + fins.width / 2, -fins.halfHeight + 2.2);
                ctx.lineTo(fx - fins.width / 2, -fins.halfHeight + 2.2);
                ctx.closePath();
                ctx.fill();
            }
            ctx.lineWidth = 2;
        }

        // 砲口の放射器（beam 型のみ）
        const emitter = this.spec.emitter;
        if (emitter) {
            const ex = BARREL_BASE + barrelLength - emitter.length;
            ctx.fillStyle = colors.pivot;
            ctx.fillRect(ex, -emitter.halfHeight, emitter.length, emitter.halfHeight * 2);
            ctx.strokeRect(ex, -emitter.halfHeight, emitter.length, emitter.halfHeight * 2);
            // 放射器の立体ハイライト＋チャージ連動プラズマ収束スリット（多角形塗り）
            const charge = isBeam ? this._beamChargeProgress() : 0;
            ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
            ctx.beginPath();
            ctx.moveTo(ex, -emitter.halfHeight);
            ctx.lineTo(ex + emitter.length, -emitter.halfHeight);
            ctx.lineTo(ex + emitter.length, -emitter.halfHeight + 2.5);
            ctx.lineTo(ex, -emitter.halfHeight + 2.5);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = `rgba(205, 130, 255, ${0.42 + charge * 0.55})`;
            ctx.beginPath();
            ctx.moveTo(ex + emitter.length - 1.4, -emitter.halfHeight + 1.2);
            ctx.lineTo(ex + emitter.length + 0.8, -emitter.halfHeight + 2.0);
            ctx.lineTo(ex + emitter.length + 0.8, emitter.halfHeight - 2.0);
            ctx.lineTo(ex + emitter.length - 1.4, emitter.halfHeight - 1.2);
            ctx.closePath();
            ctx.fill();
            if (charge > 0.55) {
                ctx.fillStyle = `rgba(255, 240, 255, ${(charge - 0.55) * 1.6})`;
                ctx.beginPath();
                ctx.moveTo(ex + emitter.length - 0.6, -2.2);
                ctx.lineTo(ex + emitter.length + 1.2, 0);
                ctx.lineTo(ex + emitter.length - 0.6, 2.2);
                ctx.closePath();
                ctx.fill();
            }
        }

        // Main pivot body (Circle) + 2026年版ボトムズ鋳造鋼ドーム＆リベット
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fillStyle = colors.pivot;
        ctx.fill();
        ctx.stroke();

        if (hasRad) {
            const pGrad = ctx.createRadialGradient(-2.6, -2.6, 0.8, 0, 0, 8);
            pGrad.addColorStop(0, 'rgba(255, 255, 255, 0.50)');
            pGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.04)');
            pGrad.addColorStop(1, 'rgba(8, 15, 28, 0.52)');
            ctx.fillStyle = pGrad;
            ctx.beginPath();
            ctx.moveTo(-7.5, -2.2); ctx.lineTo(-2.2, -7.5); ctx.lineTo(2.2, -7.5);
            ctx.lineTo(7.5, -2.2); ctx.lineTo(7.5, 2.2); ctx.lineTo(2.2, 7.5);
            ctx.lineTo(-2.2, 7.5); ctx.lineTo(-7.5, 2.2);
            ctx.closePath();
            ctx.fill();
        }
        // ピボット外周4箇所のリベット（微小多角形で arc/fillRect 契約に干渉しない）
        ctx.fillStyle = 'rgba(18, 28, 42, 0.65)';
        for (const [rx, ry] of [[-4.8, -4.8], [4.8, -4.8], [4.8, 4.8], [-4.8, 4.8]]) {
            ctx.beginPath();
            ctx.moveTo(rx - 0.7, ry - 0.7); ctx.lineTo(rx + 0.7, ry - 0.7);
            ctx.lineTo(rx + 0.7, ry + 0.7); ctx.lineTo(rx - 0.7, ry + 0.7);
            ctx.closePath();
            ctx.fill();
        }

        // Warning light。beam 型は充填の進み具合を見せるランプに差し替わる
        // （lampColors の有無で分岐。fins と同じ「型ごとの違いは表の1行」の扱い）
        if (this.spec.lampColors) {
            this._drawChargeLamp(ctx);
        } else {
            // gun 型: 暗色8角レンズベゼル（ボトムズターレットレンズ風）＋状態ランプ
            ctx.fillStyle = '#182230';
            ctx.beginPath();
            ctx.moveTo(-4.4, -1.8); ctx.lineTo(-1.8, -4.4); ctx.lineTo(1.8, -4.4);
            ctx.lineTo(4.4, -1.8); ctx.lineTo(4.4, 1.8); ctx.lineTo(1.8, 4.4);
            ctx.lineTo(-1.8, 4.4); ctx.lineTo(-4.4, 1.8);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = (this.state === 'bursting') ? '#FF2222' : '#FFCC00';
            ctx.beginPath();
            ctx.arc(0, 0, 3, 0, Math.PI * 2);
            ctx.fill();
        }
        // 光学レンズの左上グレア（極小ポリゴン）
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.beginPath();
        ctx.moveTo(-1.6, -1.8); ctx.lineTo(-0.3, -1.8);
        ctx.lineTo(-0.6, -0.5); ctx.lineTo(-1.8, -0.8);
        ctx.closePath();
        ctx.fill();

        // 発射直後の砲口の放射光。撃ったことを伝えるための演出で、遅いビームの
        // 出どころを見失わないようにする役目。**予告ではない**
        if (this.muzzleFlash > 0) {
            const t = this.muzzleFlash / REFLECT_BEAM_MUZZLE_FLASH_FRAMES;
            const r = REFLECT_BEAM_MUZZLE_FLASH_RADIUS * t;
            // 発射時点で固定した位置を使う（_muzzleOffset() だと反動で縮んだ
            // 砲身に毎フレーム追従してしまい、ビームの発射位置から光が離れる）
            const gx = this.muzzleFlashOffset;
            const grad = ctx.createRadialGradient(gx, 0, 0, gx, 0, Math.max(0.1, r));
            grad.addColorStop(0, COLOR_REFLECT_BEAM_CORE);
            // 外周は透明。不透明な暗紫のままだと「暗い円板の縁」に見えてしまう。
            // グラデーションのストップに rgba を直接書くのは BaseLaser に前例がある
            grad.addColorStop(1, 'rgba(59, 15, 107, 0)');
            ctx.globalAlpha = t;
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(gx, 0, Math.max(0.1, r), 0, Math.PI * 2);
            ctx.fill();

            // 2026年版 十字エネルギーフレア（発射の鋭い閃光）
            const prevComp = ctx.globalCompositeOperation;
            ctx.globalCompositeOperation = 'lighter';
            const spike = Math.max(2, r * 1.45);
            ctx.fillStyle = 'rgba(245, 220, 255, 0.85)';
            ctx.beginPath();
            ctx.moveTo(gx - spike, 0); ctx.lineTo(gx, -2.0 * t);
            ctx.lineTo(gx + spike, 0); ctx.lineTo(gx, 2.0 * t);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(gx, -spike * 0.85); ctx.lineTo(gx + 1.8 * t, 0);
            ctx.lineTo(gx, spike * 0.85); ctx.lineTo(gx - 1.8 * t, 0);
            ctx.closePath();
            ctx.fill();
            ctx.globalCompositeOperation = prevComp;
            ctx.globalAlpha = 1;
        }

        ctx.restore();
    },
};
