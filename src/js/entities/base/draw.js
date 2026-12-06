// ============================================
// EnemyBase - 描画（構造物・シールド・周回シールドの羽根・コア・救援パルス・巡航ミサイルの予告線）
// ============================================
//
// 敵基地の見た目。HP・シールド・武器の状態は EnemyBase.js が持っていて、ここは読むだけ。
// 1108行のうち約330行が絵で、武器のロジックと混ざって見通しが悪かったので分けた
// （2026-11-24、中身は動かしただけ。自機の player/draw.js と同じ切り方）。
//
// **EnemyBase.prototype へ Object.assign で混ぜる前提**のオブジェクトリテラルで、
// `this` はインスタンスを指す（理由は attacker/legs.js の冒頭）。
// _orbitMaxHalfHeight / _orbitCenterY は羽根の幾何で、床に収まるかのテスト
// （base-sits-on-floor）も読む。

import {
    ENEMY_BASE_DRAW_OVERHANG,
    BASE_ORBIT_SHIELD_DEPLOY, BASE_ORBIT_SHIELD_GUARD_HALF, BASE_ORBIT_SHIELD_HEIGHT,
    CRUISE_MISSILE_WARNING_TIME,
} from '../../utils/Constants.js';
import { panelOffsetX, panelDepth, isGuardAngle } from '../../utils/orbitShield.js';
import { lerpColor, withAlpha } from '../../utils/color.js';

// 周回シールドの羽根の見た目。描画専用のパラメータなので Constants ではなく
// ここに置いている（EnemyAttacker の LEG_STYLES と同じ扱い）。
const ORBIT_PANEL = {
    width: 13,          // 真正面を向いたときの見かけの幅 px
    // 真横（＝ガード成立）を向いたときに残る厚み。0 にすると一番肝心な瞬間に
    // 羽根が消えてしまうので、線として必ず残す
    edge: 3,
    dark: '#2B3440',    // 奥に回ったときの色
    light: '#F0F6FF',   // 手前に来たときの色
    // 手前／奥での拡大率。0.06 では平行投影と見分けがつかず「回っている板」に
    // 見えなかったので 0.30 まで上げた。手前で 1.3倍・奥で 0.7倍になり、
    // 幅にも高さにも掛ける（＝相似で大きくなる）
    perspective: 0.30,
    // 軌道リング（楕円）の見下ろし量。奥行きは羽根の大きさで見せ、
    // リングは「どこを回っているか」だけを示す。
    // 羽根自体はこの分ずらさない — 上下させると板の上端がふらついて落ち着かず、
    // 中心の高さを固定した方が回転が素直に読めた（ユーザー確認 2026-08-23）
    tilt: 7,
    orbitAlpha: 0.22,   // 軌道リングを薄く残す濃さ。羽根の行き先が読める
    barrierAlpha: 0.35, // ガード中にコアとの間へ引くバリア線の濃さ
};

export const BaseDraw = {
    draw(ctx) {
        if (!this.alive) return;
        this._drawEmergencyPulse(ctx);

        const drawX = Math.round(this.x);
        const drawY = Math.round(this.y);
        ctx.save();
        ctx.translate(drawX, drawY);

        this._drawStructure(ctx);
        this._drawShields(ctx);
        // 奥に回っている羽根はコアより先に、手前の羽根はコアより後に描く。
        // 立体に見えるかどうかはこの順序がほぼ全て
        this._drawOrbitPanels(ctx, true);
        this._drawCore(ctx);
        this._drawOrbitPanels(ctx, false);

        ctx.restore();
    },

    /** Draw the expanding red rescue-pulse ring around the base while the alert is fresh. */
    _drawEmergencyPulse(ctx) {
        if (this.emergencyPulseTimer <= 0) return;

        const cx = this.x + this.width / 2;
        const cy = this.y + this.height / 2;
        const progress = 1 - (this.emergencyPulseTimer / this.emergencyPulseDuration); // 0 -> 1
        const radius = 20 + progress * 100;
        const alpha = 1 - progress;

        ctx.save();
        ctx.strokeStyle = `rgba(255, 40, 40, ${alpha})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    },

    /**
     * 巡航ミサイル発射前の予告ルート描画（main.js の _drawWorld から基地の画面外カリングとは独立に呼ぶ）。
     * 基地が画面外にあっても、発光コリドー＋流れる赤点線＋進行方向シェブロン＋標的ロックオン照準で
     * 襲来ルートと狙われている位置を強烈に予告する。
     */
    drawWarningPath(ctx) {
        if (!this.alive || !this.cruiseWarning || !this.preLaunchPath || this.preLaunchPath.length === 0) return;

        const now = Date.now();
        const progress = 1 - Math.max(0, Math.min(1, (this.cruiseMissileTimer || 0) / CRUISE_MISSILE_WARNING_TIME));
        const pulse = 0.5 + 0.5 * Math.sin(now * (0.012 + progress * 0.014));
        const flow = now * 0.095;
        const pts = [{ x: this.x + this.width / 2, y: this.y + this.height / 2 }, ...this.preLaunchPath];

        const traceRoute = () => {
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        };

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // 1) 加算合成のワイド・クリムゾン発光コリドー（暗い洞窟・要塞でも一目でルートが浮かぶ）
        const prevComp = ctx.globalCompositeOperation;
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(255, 24, 52, ${(0.20 + pulse * 0.24).toFixed(3)})`;
        ctx.lineWidth = 10 + pulse * 4;
        traceRoute();
        ctx.stroke();

        // 2) 基地→標的へ高速に流れる赤い点線（メイン警告線）
        ctx.globalCompositeOperation = prevComp;
        if (typeof ctx.setLineDash === 'function') {
            ctx.setLineDash([14, 8]);
            ctx.lineDashOffset = -flow;
        }
        ctx.strokeStyle = `rgba(255, 36, 62, ${(0.84 + pulse * 0.16).toFixed(3)})`;
        ctx.lineWidth = 3.5;
        traceRoute();
        ctx.stroke();

        // 3) 内側の高輝度ピンクホワイト芯線（走査線のキレを出す）
        ctx.strokeStyle = `rgba(255, 224, 232, ${(0.62 + pulse * 0.36).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        traceRoute();
        ctx.stroke();

        if (typeof ctx.setLineDash === 'function') {
            ctx.setLineDash([]);
            ctx.lineDashOffset = 0;
        }

        // 4) ルート上を流れる進行方向シェブロン（どちらから来るか即座に分かる）
        const chevronStep = 96;
        const chevronPhase = flow % chevronStep;
        let accum = 0;
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < pts.length - 1; i++) {
            const ax = pts[i].x, ay = pts[i].y;
            const bx = pts[i + 1].x, by = pts[i + 1].y;
            const segLen = Math.hypot(bx - ax, by - ay);
            if (segLen < 1) continue;
            const ux = (bx - ax) / segLen;
            const uy = (by - ay) / segLen;
            const nx = -uy;
            const ny = ux;
            const startOffset = ((chevronPhase - (accum % chevronStep)) + chevronStep) % chevronStep;
            for (let d = startOffset; d < segLen; d += chevronStep) {
                const cx = ax + ux * d;
                const cy = ay + uy * d;
                const tipX = cx + ux * 6;
                const tipY = cy + uy * 6;
                const backX = cx - ux * 5;
                const backY = cy - uy * 5;
                ctx.beginPath();
                ctx.moveTo(backX + nx * 6, backY + ny * 6);
                ctx.lineTo(tipX, tipY);
                ctx.lineTo(backX - nx * 6, backY - ny * 6);
                ctx.strokeStyle = `rgba(255, 72, 92, ${(0.55 + pulse * 0.4).toFixed(3)})`;
                ctx.lineWidth = 3;
                ctx.stroke();
                ctx.strokeStyle = 'rgba(255, 240, 244, 0.9)';
                ctx.lineWidth = 1.2;
                ctx.stroke();
            }
            accum += segLen;
        }

        // 5) 標的位置のロックオン照準リング＆回転コーナーブラケット（発射に向けて収束）
        const end = pts[pts.length - 1];
        const ringR = 34 - progress * 15 + pulse * 3;
        ctx.strokeStyle = `rgba(255, 42, 68, ${(0.72 + pulse * 0.28).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(end.x, end.y, ringR, 0, Math.PI * 2);
        ctx.stroke();

        // 回転する4方位ロックオン弧
        const rot = now * 0.0028;
        ctx.strokeStyle = 'rgba(255, 215, 224, 0.92)';
        ctx.lineWidth = 2;
        for (let k = 0; k < 4; k++) {
            const a0 = rot + k * (Math.PI / 2) - 0.26;
            const a1 = rot + k * (Math.PI / 2) + 0.26;
            ctx.beginPath();
            ctx.arc(end.x, end.y, ringR + 6, a0, a1);
            ctx.stroke();
        }

        // 標的中心の短い十字目盛り
        ctx.strokeStyle = 'rgba(255, 90, 110, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(end.x - 12, end.y); ctx.lineTo(end.x - 5, end.y);
        ctx.moveTo(end.x + 5, end.y);  ctx.lineTo(end.x + 12, end.y);
        ctx.moveTo(end.x, end.y - 12); ctx.lineTo(end.x, end.y - 5);
        ctx.moveTo(end.x, end.y + 5);  ctx.lineTo(end.x, end.y + 12);
        ctx.stroke();

        // 発射元（基地中心）のパルスリング
        ctx.strokeStyle = `rgba(255, 50, 72, ${(0.45 + pulse * 0.45).toFixed(3)})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, 18 + pulse * 14, 0, Math.PI * 2);
        ctx.stroke();

        ctx.restore();
    },

    /** 互換エイリアス */
    _drawWarningPath(ctx) {
        this.drawWarningPath(ctx);
    },

    /** Draw the base frame and structural pillars (2026 Orbital Reactor Core Fortress). */
    _drawStructure(ctx) {
        const coreX = this.width / 2;
        const coreY = this.height / 2;
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        const coreColor = this._getCoreColors().main;
        const pulse = 0.55 + 0.45 * Math.sin((this.coreAnimTimer || 0) * 0.08);

        // Dark metallic chassis frame
        if (hasGrad) {
            const bg = ctx.createLinearGradient(0, 0, this.width, this.height);
            bg.addColorStop(0, '#1B2538');
            bg.addColorStop(0.5, '#0D1320');
            bg.addColorStop(1, '#070A12');
            ctx.fillStyle = bg;
        } else {
            ctx.fillStyle = '#111824';
        }
        ctx.fillRect(0, 0, this.width, this.height);
        if (typeof ctx.strokeRect === 'function') {
            ctx.strokeStyle = 'rgba(130, 190, 255, 0.25)';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(0.5, 0.5, this.width - 1, this.height - 1);
        }

        // Structural pillars（立体メタリックグラデーション支柱）
        if (hasGrad) {
            const pg = ctx.createLinearGradient(coreX - 20, 0, coreX + 20, 0);
            pg.addColorStop(0.0, '#6E829C');
            pg.addColorStop(0.25, '#E4F0FF');
            pg.addColorStop(0.55, '#8FA5C0');
            pg.addColorStop(0.85, '#3E4F66');
            pg.addColorStop(1.0, '#1D2838');
            ctx.fillStyle = pg;
        } else {
            ctx.fillStyle = '#CCCCCC';
        }
        ctx.fillRect(coreX - 20, 0, 40, coreY - 25);
        ctx.fillRect(coreX - 20, coreY + 25, 40, this.height - (coreY + 25));

        // 支柱中央のエネルギー導管（支柱の実範囲 -9..0 / 32..41 に合わせて描画し、コア色で脈動）
        const topPillarY = Math.min(0, coreY - 25);
        const topPillarH = Math.abs(coreY - 25);
        const botPillarY = Math.min(this.height, coreY + 25);
        const botPillarH = Math.abs(this.height - (coreY + 25));
        ctx.fillStyle = '#0D1522';
        ctx.fillRect(coreX - 4, topPillarY, 8, topPillarH);
        ctx.fillRect(coreX - 4, botPillarY, 8, botPillarH);
        ctx.fillStyle = withAlpha(coreColor, 0.45 + 0.45 * pulse);
        ctx.fillRect(coreX - 1.5, topPillarY, 3, topPillarH);
        ctx.fillRect(coreX - 1.5, botPillarY, 3, botPillarH);

        // 斜め補強トラス（上下クランプの張り出し端から支柱付け根へ内側向きに繋ぐ。上下端の外へはみ出さない）
        ctx.strokeStyle = 'rgba(160, 200, 240, 0.40)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(coreX - 24, coreY - 22); ctx.lineTo(coreX - 18, 0);
        ctx.moveTo(coreX + 24, coreY - 22); ctx.lineTo(coreX + 18, 0);
        ctx.moveTo(coreX - 24, coreY + 22); ctx.lineTo(coreX - 18, this.height);
        ctx.moveTo(coreX + 24, coreY + 22); ctx.lineTo(coreX + 18, this.height);
        ctx.stroke();

        // Horizontal clamps（面取りメタリッククランプ＋エッジ発光。下端は coreY + 28 = 床面ちょうど）
        ctx.fillStyle = '#3B4C64';
        ctx.fillRect(coreX - 26, coreY - 28, 52, 6);
        ctx.fillRect(coreX - 26, coreY + 22, 52, 6);
        ctx.fillStyle = '#D8E8FA';
        ctx.fillRect(coreX - 24, coreY - 27, 48, 2);
        ctx.fillRect(coreX - 24, coreY + 23, 48, 2);
        ctx.fillStyle = withAlpha(coreColor, 0.7);
        ctx.fillRect(coreX - 18, coreY - 23.5, 36, 1.5);
        ctx.fillRect(coreX - 18, coreY + 22, 36, 1.5);
    },

    /** Draw all active shield rings (2026 holographic & metallic composite rings). */
    _drawShields(ctx) {
        const cx = this.width / 2;
        const cy = this.height / 2;
        const t = this.coreAnimTimer;
        const rot1 = t * 0.020;
        const rot2 = -t * 0.030;
        const rot3 = t * 0.015;
        const coreColor = this._getCoreColors().main;

        // Shield 3 (Outer)
        if (this.shields >= 3) {
            ctx.lineWidth = 3;
            this._drawSegmentedShield(ctx, cx, cy, 45, '#D4E6FA', rot3, 8, coreColor);
            ctx.strokeStyle = withAlpha(coreColor, 0.42);
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(cx, cy, 49, 0, Math.PI * 2);
            ctx.stroke();
        }

        // Shield 2 (Middle)
        if (this.shields >= 2) {
            ctx.lineWidth = 4;
            this._drawSegmentedShield(ctx, cx, cy, 35, '#9DB8D6', rot2, 6, coreColor);
        }

        // Shield 1 (Inner)
        if (this.shields >= 1) {
            ctx.lineWidth = 5;
            this._drawSegmentedShield(ctx, cx, cy, 25, '#F0F8FF', rot1, 4, coreColor);
            // Inner energy hex
            ctx.save();
            ctx.shadowColor = coreColor;
            ctx.shadowBlur = 8;
            ctx.strokeStyle = withAlpha(coreColor, 0.65);
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let i = 0; i <= 6; i++) {
                const a = i * (Math.PI / 3) + rot1;
                const hx = cx + Math.cos(a) * 20;
                const hy = cy + Math.sin(a) * 20;
                if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
            }
            ctx.stroke();
            ctx.restore();
        }
    },

    /**
     * Draw metallic segmented arc shield ring with glowing connector nodes.
     */
    _drawSegmentedShield(ctx, cx, cy, radius, color, rotOffset, segments = 8, accent = '#3EF2FF') {
        ctx.strokeStyle = color;
        ctx.beginPath();
        const step = (Math.PI * 2) / segments;
        const gap = 0.15;
        for (let i = 0; i < segments; i++) {
            const a = i * step + rotOffset;
            ctx.arc(cx, cy, radius, a + gap, a + step - gap);
        }
        ctx.stroke();

        // Connector nodes with energy core
        for (let i = 0; i < segments; i++) {
            const a = i * step + rotOffset;
            const nx = cx + Math.cos(a) * radius;
            const ny = cy + Math.sin(a) * radius;
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(nx - 2, ny - 2, 4, 4);
            ctx.fillStyle = accent;
            ctx.fillRect(nx - 1, ny - 1, 2, 2);
        }
    },

    /**
     * 周回シールドの羽根を描く。
     *
     * 羽根はコア中心を通る鉛直軸のまわりを回る板で、それを真横から見ている。
     * 見かけの幅は正面を向いたとき最大、真横（＝ガード成立）で最小になる。
     * 一番守っている瞬間が一番細く見えるという困った性質があるので、
     * そのときだけコア色で縁を光らせ、コアとの間にバリア線を引いて補っている。
     *
     * @param {boolean} behind true なら奥に回っている羽根だけ（コアより先に描く）
     */
    _drawOrbitPanels(ctx, behind) {
        if (!this.orbitShieldActive) return;

        const cx = this.width / 2;
        const cy = this._orbitCenterY();
        const r = this.orbitRadius();
        // 展開が終わるまでは角度に関係なく無敵なので、見た目も全部光らせる
        const deploying = this.orbitDeployTimer < BASE_ORBIT_SHIELD_DEPLOY;
        const coreColor = this._getCoreColors().main;

        // 軌道リングを薄い楕円で残す。奥半分は羽根より先に、手前半分は後に
        // 描くので、コアの前後を線がくぐって見える
        this._drawOrbitTrail(ctx, cx, cy, r, behind);

        for (const a of this.orbitAngles()) {
            const depth = panelDepth(a);
            if ((depth < 0) !== behind) continue;

            const px = cx + panelOffsetX(a, r);
            // 手前ほど相似で大きく。幅は「板を斜めから見た見かけの幅」に
            // この拡大率を掛ける
            const scale = 1 + ORBIT_PANEL.perspective * depth;
            const w = (ORBIT_PANEL.edge + ORBIT_PANEL.width * Math.abs(depth)) * scale;
            const h = BASE_ORBIT_SHIELD_HEIGHT * scale;
            // 縦の中心は奥行きによらず一定。拡大は上下へ均等に伸びる
            const x = px - w / 2;
            const y = cy - h / 2;

            // 板の地の色。奥ほど暗く、手前ほど明るい
            ctx.fillStyle = lerpColor(ORBIT_PANEL.dark, ORBIT_PANEL.light, 0.5 + 0.5 * depth);
            ctx.fillRect(x, y, w, h);

            const guarding = deploying || isGuardAngle(a, BASE_ORBIT_SHIELD_GUARD_HALF);
            if (!guarding) continue;

            // ガード中の合図。縁をコア色で光らせる
            ctx.strokeStyle = coreColor;
            ctx.lineWidth = 1;
            ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);

            // コアとの間に薄いバリア線。細い羽根だけでは「今は防いでいる」が
            // 視界の端で拾えないので、面積のある手がかりを足している
            ctx.strokeStyle = withAlpha(coreColor, ORBIT_PANEL.barrierAlpha);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(px, y);
            ctx.lineTo(px, y + h);
            ctx.stroke();
        }
    },

    /** 一番大きくなる（手前に来た）羽根の、中心から下端までの距離。 */
    _orbitMaxHalfHeight() {
        return (BASE_ORBIT_SHIELD_HEIGHT * (1 + ORBIT_PANEL.perspective)) / 2;
    },

    /**
     * 羽根の縦の中心。奥行きによらず一定に保つ（動かすと板の端がふらつく）。
     *
     * 素直にコアの高さ（箱の中心）でよい。基地は構造物のはみ出し
     * （ENEMY_BASE_DRAW_OVERHANG）ぶん持ち上げて置いてあるので、床の表面は
     * 箱の下端より 12px 下にある。手前で 1.3倍に伸びた羽根の下端（箱の下端 +7.4px）
     * でも届かない。それでも届く大きさにしたときのために、床で頭打ちにしておく。
     */
    _orbitCenterY() {
        const floorY = this.height + ENEMY_BASE_DRAW_OVERHANG;
        return Math.min(this.height / 2, floorY - this._orbitMaxHalfHeight());
    },

    /**
     * 軌道リングの楕円。rx は周回半径、ry は見下ろしぶん（ORBIT_PANEL.tilt）。
     * 楕円の媒介変数 t は y = cy + ry*sin t なので、t が π..2π の側が上＝奥、
     * 0..π の側が下＝手前になる。behind に合わせて半分ずつ描く。
     */
    _drawOrbitTrail(ctx, cx, cy, r, behind) {
        if (r <= 0) return;
        ctx.save();
        ctx.strokeStyle = withAlpha(ORBIT_PANEL.light, ORBIT_PANEL.orbitAlpha);
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (behind) ctx.ellipse(cx, cy, r, ORBIT_PANEL.tilt, 0, Math.PI, Math.PI * 2);
        else ctx.ellipse(cx, cy, r, ORBIT_PANEL.tilt, 0, 0, Math.PI);
        ctx.stroke();
        ctx.restore();
    },

    /** Draw the pulsating energy core with bloom, sparkles, and charge particles. */
    _drawCore(ctx) {
        let cx = this.width / 2 || 16;
        let cy = this.height / 2 || 24;
        if (!isFinite(cx)) cx = 16;
        if (!isFinite(cy)) cy = 24;

        const t = this.coreAnimTimer || 0;
        const pulse = (Math.sin(t / 8) + 1) / 2;
        const radius = Math.max(1, 8 + pulse * 3);

        try {
            const { main: coreColor, glow: coreGlow } = this._getCoreColors();

            // Bloom
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const bloom = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 4);
            bloom.addColorStop(0, coreColor);
            bloom.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = bloom;
            ctx.beginPath();
            ctx.arc(cx, cy, radius * 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Primary glow gradient
            const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 2);
            grad.addColorStop(0, '#FFFFFF');
            grad.addColorStop(0.2, '#FFFFFF');
            grad.addColorStop(0.5 + pulse * 0.2, coreColor);
            grad.addColorStop(1, coreGlow);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(cx, cy, radius * 2, 0, Math.PI * 2);
            ctx.fill();

            // Sparkles
            ctx.fillStyle = '#FFFFFF';
            for (let i = 0; i < 4; i++) {
                const sa = t * 0.1 + i * (Math.PI / 2);
                const sd = ((Math.sin(t * 0.2 + i) + 1) / 2) * radius;
                const sx = cx + Math.cos(sa) * sd;
                const sy = cy + Math.sin(sa) * sd;
                const ss = Math.random() * 2 + 1;
                ctx.fillRect(sx - ss / 2, sy - 0.5, ss, 1);
                ctx.fillRect(sx - 0.5, sy - ss / 2, 1, ss);
            }

            // Solid inner core
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(cx, cy, radius * 0.5, 0, Math.PI * 2);
            ctx.fill();

            // Charge particles
            if (this.attackState === 'charging') {
                ctx.fillStyle = coreColor;
                for (const p of this.chargeParticles) {
                    const s = 1 + (p.life / 30) * 2;
                    ctx.fillRect(cx + p.x - s / 2, cy + p.y - s / 2, s, s);
                }
            }
        } catch (e) {
            console.error('Gradient error in base:', e);
        }
    },

    /** Return the core color pair for the current mission index. */
    _getCoreColors() {
        const COLORS = [
            { main: '#FF2222', glow: 'rgba(255, 34, 34, 0)' },
            { main: '#FFAA11', glow: 'rgba(255, 170, 17, 0)' },
            { main: '#FFFF33', glow: 'rgba(255, 255, 51, 0)' },
            { main: '#33FF33', glow: 'rgba(51, 255, 51, 0)' },
            { main: '#22CCFF', glow: 'rgba(34, 204, 255, 0)' },
            { main: '#8344C0', glow: 'rgba(131, 68, 192, 0)' },
            { main: '#F68DF6', glow: 'rgba(246, 141, 246, 0)' },
        ];
        const idx = ((this.game && this.game.missionsCompleted) || 0) % COLORS.length;
        return COLORS[idx];
    },
};
