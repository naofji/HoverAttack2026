// ============================================
// EnemyAttacker - 描画（胴体・頭・腕・スラスター）
// ============================================
//
// 脚以外の見た目。脚は attacker/legs.js が持っていて、ここからは
// this._drawLegs() / this._drawArtilleryLegs() で呼ぶだけ。
//
// **EnemyAttacker.prototype へ Object.assign で混ぜる前提**のオブジェクト
// リテラルで、`this` はインスタンスを指す（理由は attacker/legs.js の冒頭）。

import { drawThrusterFlame, attackerFlamePower } from '../thrusterFlame.js';
import { bodyDrop } from './stance.js';
import { lerpColor } from '../../utils/color.js';

export const AttackerDraw = {
    draw(ctx) {
        if (!this.alive) return;

        // 残像は本体より先＝後ろに。_ghostPass 中は残像自身の描画なので飛ばす
        if (!this._ghostPass) this._drawAfterimages(ctx);

        const x = Math.round(this.x);
        const y = Math.round(this.y);
        const cfg = this.config;
        const type = cfg.name;
        const ghost = !!this._ghostPass;
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        const hi = lerpColor(cfg.bodyColor, '#FFFFFF', 0.36);
        const lo = lerpColor(cfg.bodyColor, '#0A1020', 0.52);
        const headHi = lerpColor(cfg.headColor, '#FFFFFF', 0.30);

        ctx.save();

        if (!this.facingRight) {
            ctx.translate(x + this.width, y);
            ctx.scale(-1, 1);
        } else {
            ctx.translate(x, y);
        }

        // しゃがみ 4px、ローラーダッシュ 2px（attacker/stance.js の bodyDrop）
        const crouchOffset = bodyDrop(this);
        ctx.translate(0, crouchOffset);

        // --- Design by Type（1: 破片パーツ整合用のベースfillRect / 2: 2026年版多面体メカ造形） ---
        if (type === 'heavy') {
            // BULKY / ARMORED JUGGERNAUT（重装甲ジャガーノート）
            ctx.fillStyle = cfg.backpackColor;
            ctx.fillRect(3, 2, 6, 4);
            ctx.fillStyle = cfg.bodyColor;
            ctx.fillRect(4, 4, 12, 13);
            this._drawLegs(ctx, crouchOffset);
            ctx.fillStyle = cfg.headColor;
            ctx.fillRect(6, -1, 9, 6);
            ctx.fillStyle = cfg.visorColor;
            ctx.fillRect(10, 1, 4, 2);
            ctx.fillStyle = '#666666';
            ctx.fillRect(14, 8, 6, 4);
            ctx.fillStyle = '#999999';
            ctx.fillRect(18, 8, 3, 4);

            if (!ghost) {
                // バックパック重ブースター
                ctx.fillStyle = '#1B2D1E';
                ctx.beginPath();
                ctx.moveTo(0.5, 4); ctx.lineTo(4.5, 3);
                ctx.lineTo(4.5, 14.5); ctx.lineTo(1, 14.5);
                ctx.closePath();
                ctx.fill();

                // 面取り重装甲チェスト
                if (hasGrad) {
                    const g = ctx.createLinearGradient(3.5, 3.5, 16.5, 17);
                    g.addColorStop(0, hi); g.addColorStop(0.5, cfg.bodyColor); g.addColorStop(1, lo);
                    ctx.fillStyle = g;
                } else {
                    ctx.fillStyle = cfg.bodyColor;
                }
                ctx.beginPath();
                ctx.moveTo(3.5, 4.5); ctx.lineTo(14.5, 3.5);
                ctx.lineTo(17.2, 7.2); ctx.lineTo(16.0, 16.5);
                ctx.lineTo(4.0, 16.5); ctx.lineTo(3.0, 9);
                ctx.closePath();
                ctx.fill();

                // 大型多面体ショルダーシールド＋警戒ストライプ
                ctx.fillStyle = lerpColor(cfg.backpackColor, '#FFFFFF', 0.18);
                ctx.beginPath();
                ctx.moveTo(2, 2.5); ctx.lineTo(9.5, 0.5);
                ctx.lineTo(11, 5.5); ctx.lineTo(3, 6.8);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#E8B828';
                ctx.fillRect(3.5, 4.4, 5.5, 1.3);

                // 重装甲ヘルメット＆防護ガード＋発光スリットバイザー
                ctx.fillStyle = headHi;
                ctx.beginPath();
                ctx.moveTo(5.5, -0.5); ctx.lineTo(13.5, -1.6);
                ctx.lineTo(15.6, 1.0); ctx.lineTo(14.8, 5.2);
                ctx.lineTo(5.8, 5.2);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#101812';
                ctx.fillRect(9.8, 0.8, 5.0, 2.4);
                ctx.save();
                ctx.shadowColor = cfg.visorColor;
                ctx.shadowBlur = 6;
                ctx.fillStyle = cfg.visorColor;
                ctx.fillRect(10.3, 1.3, 4.0, 1.3);
                ctx.restore();

                // ヘビーガトリング／大型キャノン
                ctx.fillStyle = '#3A4652';
                ctx.beginPath();
                ctx.moveTo(13, 7.2); ctx.lineTo(20.5, 7.2);
                ctx.lineTo(22.2, 8.4); ctx.lineTo(22.2, 11.6);
                ctx.lineTo(20.5, 12.6); ctx.lineTo(13, 12.6);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#B8C8D8';
                ctx.fillRect(14, 8.2, 7.2, 1.1);
                ctx.fillStyle = '#1F262E';
                ctx.fillRect(14, 10.2, 7.2, 1.1);
            }
        }
        else if (type === 'rival') {
            // SLEEK / HIGH-MOBILITY ACE FRAME（紅の高速カスタム機）
            ctx.fillStyle = cfg.bodyColor;
            ctx.fillRect(6, 4, 8, 12);
            ctx.fillStyle = cfg.headColor;
            ctx.fillRect(7, 0, 6, 5);
            ctx.fillRect(10, -3, 2, 2);
            ctx.fillRect(11, -2, 2, 3);
            ctx.fillStyle = '#000000';
            ctx.fillRect(10, 1, 5, 2);
            ctx.fillStyle = cfg.visorColor;
            ctx.fillRect(10, 1, 3, 2);
            ctx.fillStyle = '#777777';
            ctx.fillRect(13, 6, 8, 2);
            ctx.fillRect(16, 7, -6, 3);
            this._drawLegs(ctx, crouchOffset);
            ctx.fillStyle = cfg.backpackColor;
            ctx.fillRect(1, 6, 5, 5);
            ctx.fillRect(5, 4, -3, 9);

            // スラスターウイング＆鋭利エアロシルエット（残像でも映える）
            ctx.fillStyle = ghost ? cfg.backpackColor : lerpColor(cfg.backpackColor, '#180408', 0.25);
            ctx.beginPath();
            ctx.moveTo(4, 5); ctx.lineTo(-4.5, -1.5);
            ctx.lineTo(-2.5, 5.5); ctx.lineTo(3, 12);
            ctx.closePath();
            ctx.fill();

            if (!ghost) {
                // エアロ胸甲（流線型）
                if (hasGrad) {
                    const g = ctx.createLinearGradient(5, 3, 15, 16);
                    g.addColorStop(0, '#FF6B78'); g.addColorStop(0.5, cfg.bodyColor); g.addColorStop(1, '#4A0A12');
                    ctx.fillStyle = g;
                } else {
                    ctx.fillStyle = cfg.bodyColor;
                }
                ctx.beginPath();
                ctx.moveTo(5.5, 4.2); ctx.lineTo(13.5, 3.2);
                ctx.lineTo(15.5, 6.8); ctx.lineTo(13.5, 15.8);
                ctx.lineTo(6.0, 15.8);
                ctx.closePath();
                ctx.fill();

                // 鋭角ショルダー＆胸部ホワイトアクセント
                ctx.fillStyle = '#FFE4E8';
                ctx.beginPath();
                ctx.moveTo(5.5, 4.2); ctx.lineTo(12.2, 3.4);
                ctx.lineTo(11.4, 4.8); ctx.lineTo(6.2, 5.4);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#24080E';
                ctx.fillRect(7.5, 12.8, 6.2, 3.0);

                // エース機ツインブレードホーン＆シャープヘルメット
                ctx.fillStyle = '#FF9AA4';
                ctx.beginPath();
                ctx.moveTo(10.5, 0.4); ctx.lineTo(14.5, -4.6);
                ctx.lineTo(13.2, 0.2);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = headHi;
                ctx.beginPath();
                ctx.moveTo(6.8, 0.5); ctx.lineTo(12.2, -0.8);
                ctx.lineTo(14.8, 1.2); ctx.lineTo(13.6, 5.0);
                ctx.lineTo(6.8, 4.8);
                ctx.closePath();
                ctx.fill();

                // 輝くゴールドモノアイ
                ctx.fillStyle = '#0D0608';
                ctx.fillRect(9.8, 1.0, 4.8, 2.2);
                ctx.save();
                ctx.shadowColor = cfg.visorColor;
                ctx.shadowBlur = 7;
                ctx.fillStyle = cfg.visorColor;
                ctx.fillRect(10.4, 1.3, 3.4, 1.4);
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(11.8, 1.5, 1.2, 0.8);
                ctx.restore();

                // デュアル高速ツインバレル
                ctx.fillStyle = '#4A5666';
                ctx.fillRect(11.5, 5.8, 9.8, 1.8);
                ctx.fillRect(11.5, 8.2, 8.0, 1.8);
                ctx.fillStyle = '#D8E8FA';
                ctx.fillRect(12.5, 6.0, 7.5, 0.7);
            }
        }
        else if (type === 'artillery') {
            // 4-LEGGED RAIL SNIPER WALKER（4脚レールスナイパー）
            ctx.strokeStyle = cfg.exhaustColor;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(3, 4); ctx.lineTo(3, -2);
            ctx.lineTo(6, -4); ctx.stroke();
            ctx.fillStyle = cfg.bodyColor;
            ctx.fillRect(5, 5, 11, 11);
            ctx.fillStyle = cfg.headColor;
            ctx.fillRect(7, 1, 7, 5);
            ctx.fillStyle = cfg.visorColor;
            ctx.fillRect(11, 2, 3, 2);
            ctx.fillStyle = '#555555';
            ctx.fillRect(14, 8, 12, 2);
            ctx.fillStyle = '#888888';
            ctx.fillRect(24, 7, 2, 4);
            this._drawArtilleryLegs(ctx, crouchOffset);

            if (!ghost) {
                // 背部展開式レーダーディッシュ
                ctx.fillStyle = '#4A4228';
                ctx.beginPath();
                ctx.moveTo(1.5, 4); ctx.lineTo(5.5, 1.5);
                ctx.lineTo(5.5, 8.5); ctx.lineTo(1.5, 7);
                ctx.closePath();
                ctx.fill();

                // 多面体砲塔ボディ
                if (hasGrad) {
                    const g = ctx.createLinearGradient(4, 4, 17, 16);
                    g.addColorStop(0, '#FFE478'); g.addColorStop(0.55, cfg.bodyColor); g.addColorStop(1, '#583E00');
                    ctx.fillStyle = g;
                } else {
                    ctx.fillStyle = cfg.bodyColor;
                }
                ctx.beginPath();
                ctx.moveTo(4.5, 5.5); ctx.lineTo(15, 4.5);
                ctx.lineTo(17.2, 8.5); ctx.lineTo(15.5, 15.8);
                ctx.lineTo(5, 15.8);
                ctx.closePath();
                ctx.fill();

                // 狙撃センサーヘッド＆真紅のスコープアイ
                ctx.fillStyle = headHi;
                ctx.beginPath();
                ctx.moveTo(6.5, 1.2); ctx.lineTo(13.5, 0.2);
                ctx.lineTo(15.2, 2.4); ctx.lineTo(14.2, 5.8);
                ctx.lineTo(6.8, 5.8);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#180A08';
                ctx.fillRect(10.5, 1.6, 4.2, 2.6);
                ctx.save();
                ctx.shadowColor = '#FF2233';
                ctx.shadowBlur = 7;
                ctx.fillStyle = '#FF3344';
                ctx.fillRect(11.2, 2.1, 3.0, 1.6);
                ctx.fillStyle = '#FFD0D0';
                ctx.fillRect(12.2, 2.3, 1.0, 0.8);
                ctx.restore();

                // 長大なレールスナイパー砲＋マズルブレーキ
                ctx.fillStyle = '#3C444E';
                ctx.fillRect(13.5, 7.6, 13, 2.8);
                ctx.fillStyle = '#D4DCE6';
                ctx.fillRect(14.5, 8.0, 10, 0.9);
                ctx.fillStyle = '#FF5544';
                ctx.fillRect(16, 9.2, 6, 0.7);
                ctx.fillStyle = '#222830';
                ctx.fillRect(24, 6.8, 2.6, 4.4);
            }
        }
        else {
            // STANDARD TACTICAL ASSAULT FRAME（量産型アサルトフレーム）
            ctx.fillStyle = cfg.bodyColor;
            ctx.fillRect(5, 4, 10, 12);
            ctx.fillStyle = cfg.headColor;
            ctx.fillRect(6, 0, 8, 5);
            ctx.fillStyle = cfg.visorColor;
            ctx.fillRect(10, 1, 3, 3);
            ctx.fillStyle = cfg.backpackColor;
            ctx.fillRect(2, 5, 4, 8);
            ctx.fillStyle = cfg.exhaustColor;
            ctx.fillRect(2, 12, 4, 2);
            this._drawLegs(ctx, crouchOffset);
            ctx.fillStyle = '#777777';
            ctx.fillRect(13, 7, 5, 2);
            ctx.fillStyle = '#999999';
            ctx.fillRect(17, 7, 2, 2);

            if (!ghost) {
                // ジャンプパック＆スタビライザーフィン
                ctx.fillStyle = lerpColor(cfg.backpackColor, '#0A1422', 0.35);
                ctx.beginPath();
                ctx.moveTo(2, 5); ctx.lineTo(-1.2, 2.8);
                ctx.lineTo(0.2, 8.5); ctx.lineTo(2, 13);
                ctx.closePath();
                ctx.fill();

                // 面取りチェストアーマー
                if (hasGrad) {
                    const g = ctx.createLinearGradient(5, 3.5, 15.5, 16);
                    g.addColorStop(0, hi); g.addColorStop(0.55, cfg.bodyColor); g.addColorStop(1, lo);
                    ctx.fillStyle = g;
                } else {
                    ctx.fillStyle = cfg.bodyColor;
                }
                ctx.beginPath();
                ctx.moveTo(5.2, 4); ctx.lineTo(14.4, 3.6);
                ctx.lineTo(15.8, 7.0); ctx.lineTo(14.6, 15.6);
                ctx.lineTo(5.2, 15.6);
                ctx.closePath();
                ctx.fill();

                // 傾斜ショルダー＆腰ダークフレーム
                ctx.fillStyle = hi;
                ctx.beginPath();
                ctx.moveTo(4.2, 4.5); ctx.lineTo(10.2, 3.0);
                ctx.lineTo(11.4, 6.8); ctx.lineTo(5.2, 7.6);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#1B2A3C';
                ctx.fillRect(6, 12.6, 8.2, 3.0);

                // タクティカルヘルメット＆発光モノアイバイザー
                ctx.fillStyle = headHi;
                ctx.beginPath();
                ctx.moveTo(6.0, 0.4); ctx.lineTo(12.2, -0.8);
                ctx.lineTo(14.5, 1.2); ctx.lineTo(13.8, 4.9);
                ctx.lineTo(6.2, 4.9);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#0B1624';
                ctx.fillRect(9.6, 0.9, 4.4, 2.8);
                ctx.save();
                ctx.shadowColor = cfg.visorColor;
                ctx.shadowBlur = 6;
                ctx.fillStyle = cfg.visorColor;
                ctx.fillRect(10.2, 1.4, 3.2, 1.6);
                ctx.restore();

                // タクティカルパルスライフル
                ctx.fillStyle = '#3E4C5E';
                ctx.fillRect(12.2, 6.4, 7.2, 2.8);
                ctx.fillStyle = '#C8DAEC';
                ctx.fillRect(13.2, 6.8, 5.2, 0.8);
            }
        }

        // --- Hover Exhaust (Common) ---
        if (this.hovering && !this._ghostPass) {
            drawThrusterFlame(ctx, cfg.flameX, cfg.flameY, {
                color: cfg.flameColor,
                width: cfg.flameWidth,
                power: attackerFlamePower(cfg.climbThrust),
            });
        }

        ctx.restore();
    },
};
