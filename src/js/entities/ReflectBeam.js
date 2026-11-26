// ============================================
// ReflectBeam - 地形で跳ね返るビーム
// ============================================
//
// 7面の反射ビームキャノンが撃つ。母艦レーザー（BaseLaser）とは別物で、
// あちらは速度12の直線が地形を貫通する。こちらは遅く、地形で跳ねる。
//
// 当たり判定は**帯全体**（ユーザーの決定）。見えている帯と当たる帯が食い違うと
// そのまま理不尽さになるので、描画も CollisionManager も segments() の
// 同じ戻り値を使う。判定そのものは CollisionManager が持つ（他の弾と同じ分担）。
//
// 帯は「節を積み上げ、節ごとに寿命で消える」形にしてある（beamPath.js 参照）。
// 固定長で切り出す旧方式は、節が反射の折れ点をまたぐと角をショートカットする
// 直線になり、反射のたびに帯が角でがたついて見えた。反射の瞬間に節を閉じれば
// その問題が消える。上限に達したときも帯ごと一瞬で消さず、先端だけ止めて
// （spent）節を後ろから寿命切れさせることで、唐突さを無くしている。

import {
    REFLECT_BEAM_SPEED, REFLECT_BEAM_SEGMENT_FRAMES, REFLECT_BEAM_SEGMENT_LIFE,
    REFLECT_BEAM_WIDTH, REFLECT_BEAM_MAX_BOUNCES, REFLECT_BEAM_MAX_TICKS,
    COLOR_REFLECT_BEAM_CORE, COLOR_REFLECT_BEAM_MID, COLOR_REFLECT_BEAM_EDGE,
} from '../utils/Constants.js';
import { ageSegments, stepBeam } from '../utils/beamPath.js';
import { audioManager } from '../audio/AudioManager.js';

export class ReflectBeam {
    constructor(game, x, y, angle) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.vx = Math.cos(angle) * REFLECT_BEAM_SPEED;
        this.vy = Math.sin(angle) * REFLECT_BEAM_SPEED;
        this.bounces = 0;
        // 寿命はフレーム数で数える（距離ではない）。距離で数えていた頃は速度を
        // 上げると寿命まで短くなり、1つの値が速さと寿命の2つの意味を持っていた
        this.ticks = 0;

        // 今伸びている途中の節。segStart が始点、(this.x, this.y) が終点。
        // SEGMENT_FRAMES ごと・反射の瞬間に閉じて segs へ積む
        this.segStart = { x, y };
        this.segFrames = 0;
        // 閉じ終わった節。[0] が最新（先端側）。beamPath.ageSegments() で歳を取る
        this.segs = [];
        // 先端が止まったか。alive は segs が残っている間 true のまま
        // （spent の瞬間に alive を false にすると、節が残っているのに
        // CollisionManager が enemyBullets から取り除いてしまう）
        this.spent = false;
        this.alive = true;
        // CollisionManager が「点ではなく帯で見る」相手だと見分けるための印
        this.isReflectBeam = true;
        // 3面の町では全部貫通して、通り道の建物を1棟1回ずつ欠かせる（TOWN_PROJECTILE_IMPACT.beam）
        this.townKind = 'beam';
        // 敵のビーム。町（敵の陣地）の建物は、このビームでは欠けない（Town.sweepProjectile が見る）
        this.isPlayerOwned = false;

        // 以前は1発が2本の扇型（同一フレーム・同一座標）だったため、両方鳴らすと
        // playWeapon が重なり実効+6dBになる問題があり、2本目以降を silent にしていた。
        // 今は2連弾（EnemyTurret の burstDelay=24 フレーム=0.4秒離して撃つ）なので
        // 音が重なる心配は無い。「2発来た」ことが分かる方が良いという判断で、
        // 2発とも普通に鳴らす（silent 引数は削除した）
        audioManager.playWeapon('reflectBeam', x, y);
    }

    /** 開いている節を (endX, endY) で閉じて segs の先頭へ積む。長さ0なら積まない（反射直後にすぐ上限へ達した場合など） */
    _closeSegment(endX, endY) {
        const { x: sx, y: sy } = this.segStart;
        if (sx === endX && sy === endY) return;
        this.segs.unshift({ x1: sx, y1: sy, x2: endX, y2: endY, life: REFLECT_BEAM_SEGMENT_LIFE });
    }

    update() {
        if (!this.alive) return;

        if (this.spent) {
            // 先端は止まったまま。節だけ歳を取らせ、尽きたら消す
            this.segs = ageSegments(this.segs);
            if (this.segs.length === 0) this.alive = false;
            return;
        }

        const next = stepBeam(this, this.game.map);

        if (next.bounced) {
            // 反射点（＝現在位置。stepBeam は元の位置から新しい速度で動かす）で
            // 節を閉じる。閉じずに伸ばし続けると、節が折れ点をまたいで角を
            // ショートカットする直線になり、反射のたびに帯が角でがたついて見えた
            this._closeSegment(this.x, this.y);
            this.segStart = { x: this.x, y: this.y };
            this.segFrames = 0;
            this.bounces++;
            if (next.waterBounced) {
                const r = this.game.env && this.game.env.renderer;
                if (r && r.addRipple) {
                    r.addRipple(this.x, 1.5);
                }
            }
        }

        this.x = next.x;
        this.y = next.y;
        this.vx = next.vx;
        this.vy = next.vy;
        this.ticks++;
        this.segFrames++;

        if (this.segFrames >= REFLECT_BEAM_SEGMENT_FRAMES) {
            this._closeSegment(this.x, this.y);
            this.segStart = { x: this.x, y: this.y };
            this.segFrames = 0;
        }

        this.segs = ageSegments(this.segs);

        // マップ外（BaseLaser と同じ扱い）
        const map = this.game.map;
        const outOfMap = map && map.width !== undefined
            && (this.x < 0 || this.x > map.width || this.y < 0 || this.y > map.height);

        // 設計上は「上限に達したら先端を止める」。ticks 側の判定が `>=` なのに
        // 揃える（`>` のままだと上限回数を跳ねた後もう1回生き残ってしまい、
        // 実質の反射回数が設計より1回多くなっていた：旧実装の教訓）
        if (this.bounces >= REFLECT_BEAM_MAX_BOUNCES || this.ticks >= REFLECT_BEAM_MAX_TICKS || outOfMap) {
            // 先端を止める前に、伸びかけの節を今の位置で閉じる。閉じないと
            // その節だけ segs に入らず歳を取らないまま残り続けて消えなくなる
            this._closeSegment(this.x, this.y);
            this.segStart = { x: this.x, y: this.y };
            this.spent = true;
        }
    }

    /** 今この瞬間の帯。伸びている途中の節も含める（先端が見えないと不自然）。描画と当たり判定が**同じものを**使う。 */
    segments() {
        const open = this._openSegment();
        return open ? [open, ...this.segs] : [...this.segs];
    }

    /** 伸びている途中の節。閉じた瞬間や spent 中は始点＝終点になるので null */
    _openSegment() {
        if (this.spent) return null;
        const { x: sx, y: sy } = this.segStart;
        if (sx === this.x && sy === this.y) return null;
        // 伸びている途中の節は常に最新なので寿命は満タン扱い
        return { x1: sx, y1: sy, x2: this.x, y2: this.y, life: REFLECT_BEAM_SEGMENT_LIFE };
    }

    draw(ctx) {
        if (!this.alive) return;
        const segs = this.segments();
        if (segs.length === 0) return;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // 1) 2026年版 加算合成の広域パープルプラズマオーラ
        const prevComp = ctx.globalCompositeOperation;
        ctx.globalCompositeOperation = 'lighter';
        for (const seg of segs) {
            const lifeRatio = seg.life / REFLECT_BEAM_SEGMENT_LIFE;
            ctx.globalAlpha = lifeRatio * 0.34;
            ctx.strokeStyle = '#B86BFF';
            ctx.lineWidth = REFLECT_BEAM_WIDTH + 9;
            ctx.beginPath();
            ctx.moveTo(seg.x1, seg.y1);
            ctx.lineTo(seg.x2, seg.y2);
            ctx.stroke();
        }
        ctx.globalCompositeOperation = prevComp;

        // 2) 外周（暗紫）→ 中間 → 芯（白っぽい紫）＋極細純白フィラメントの多層描写。
        // 節ごとに globalAlpha を寿命に応じて下げ、古い節ほど薄くする
        // （唐突に消えず、後ろからぼやけながら消えていくように）
        const passes = [
            { color: COLOR_REFLECT_BEAM_EDGE, width: REFLECT_BEAM_WIDTH + 4 },
            { color: COLOR_REFLECT_BEAM_MID, width: REFLECT_BEAM_WIDTH },
            { color: COLOR_REFLECT_BEAM_CORE, width: Math.max(1, REFLECT_BEAM_WIDTH * 0.45) },
            { color: '#FFFFFF', width: Math.max(0.8, REFLECT_BEAM_WIDTH * 0.2) },
        ];
        for (const seg of segs) {
            ctx.globalAlpha = seg.life / REFLECT_BEAM_SEGMENT_LIFE;
            for (const pass of passes) {
                ctx.strokeStyle = pass.color;
                ctx.lineWidth = pass.width;
                ctx.beginPath();
                ctx.moveTo(seg.x1, seg.y1);
                ctx.lineTo(seg.x2, seg.y2);
                ctx.stroke();
            }
        }

        // 3) 2026年版 反射折れ点ノード光点＆先端プラズマヘッド閃光
        ctx.globalCompositeOperation = 'lighter';
        if (typeof ctx.createRadialGradient === 'function') {
            // 反射角（隣接節の傾きが変わった接合点）にプラズマ節点を光らせる
            for (let i = 0; i + 1 < segs.length; i++) {
                const a = segs[i];
                const b = segs[i + 1];
                const d1x = a.x2 - a.x1, d1y = a.y2 - a.y1;
                const d2x = b.x2 - b.x1, d2y = b.y2 - b.y1;
                const cross = Math.abs(d1x * d2y - d1y * d2x);
                if (cross > 0.5) {
                    const ratio = b.life / REFLECT_BEAM_SEGMENT_LIFE;
                    const nr = 5.5 * ratio + 1.5;
                    const nGrad = ctx.createRadialGradient(a.x1, a.y1, 0.3, a.x1, a.y1, nr);
                    nGrad.addColorStop(0, `rgba(255, 245, 255, ${0.88 * ratio})`);
                    nGrad.addColorStop(0.5, `rgba(195, 110, 255, ${0.48 * ratio})`);
                    nGrad.addColorStop(1, 'rgba(130, 40, 220, 0)');
                    ctx.globalAlpha = 1;
                    ctx.fillStyle = nGrad;
                    ctx.beginPath();
                    ctx.arc(a.x1, a.y1, nr, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            // 飛行中の先端ヘッド（spent になると収束して消える）
            if (!this.spent) {
                const headR = REFLECT_BEAM_WIDTH * 1.9;
                const hGrad = ctx.createRadialGradient(this.x, this.y, 0.5, this.x, this.y, headR);
                hGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
                hGrad.addColorStop(0.4, 'rgba(225, 155, 255, 0.72)');
                hGrad.addColorStop(1, 'rgba(140, 45, 240, 0)');
                ctx.globalAlpha = 1;
                ctx.fillStyle = hGrad;
                ctx.beginPath();
                ctx.arc(this.x, this.y, headR, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.globalCompositeOperation = prevComp;

        // 戻し忘れると以降の描画が全部薄くなる
        ctx.globalAlpha = 1;
        ctx.restore();
    }
}
