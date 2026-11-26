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
        const hasArc = typeof ctx.arc === 'function';
        const hi = lerpColor(cfg.bodyColor, '#FFFFFF', 0.34);
        const lo = lerpColor(cfg.bodyColor, '#0A1014', 0.56);
        const headHi = lerpColor(cfg.headColor, '#FFFFFF', 0.28);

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

        // --- Design by Type（1: 破片パーツ整合用のベースfillRect / 2: 2026年版ボトムズATミリタリー造形） ---
        if (type === 'heavy') {
            // HEAVY-CLASS AT（スタンディングトータス／ファッティー風 重装甲AT）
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
                // 背部大型ミッションパック（角型重スラスター）
                ctx.fillStyle = lerpColor(cfg.backpackColor, '#0A120A', 0.35);
                ctx.fillRect(0.5, 3.5, 4.2, 11.2);
                ctx.fillStyle = '#94A894';
                ctx.fillRect(1.0, 4.0, 3.2, 1.0);

                // 寸胴・重装甲ハッチ胴体（リベット＋前面増加装甲）
                if (hasGrad) {
                    const g = ctx.createLinearGradient(3.5, 3.5, 16.5, 17);
                    g.addColorStop(0, hi); g.addColorStop(0.5, cfg.bodyColor); g.addColorStop(1, lo);
                    ctx.fillStyle = g;
                } else {
                    ctx.fillStyle = cfg.bodyColor;
                }
                ctx.beginPath();
                ctx.moveTo(3.5, 4.0); ctx.lineTo(15.2, 4.0);
                ctx.lineTo(16.8, 6.8); ctx.lineTo(16.0, 16.6);
                ctx.lineTo(3.8, 16.6);
                ctx.closePath();
                ctx.fill();
                // 前面ハッチ＆排熱スリット
                ctx.fillStyle = lerpColor(cfg.bodyColor, '#0A140C', 0.48);
                ctx.fillRect(9.5, 5.5, 6.0, 5.4);
                ctx.fillStyle = '#D8E8D8';
                ctx.fillRect(4.2, 4.2, 10.6, 0.9);
                ctx.fillStyle = '#222C24';
                ctx.fillRect(4.5, 13.6, 11.0, 3.0);

                // 大型リベット付き角丸ヘビィショルダーアーマー
                if (hasArc) {
                    ctx.fillStyle = lerpColor(cfg.backpackColor, '#FFFFFF', 0.22);
                    ctx.beginPath();
                    ctx.arc(7.2, 4.5, 4.2, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.strokeStyle = '#182418';
                    ctx.lineWidth = 0.9;
                    ctx.stroke();
                    ctx.fillStyle = '#E0B422';
                    ctx.fillRect(4.6, 4.4, 5.0, 1.4);
                }

                // 低プロファイル重装甲カメラドーム＋スライド式メインアイ（トータス風）
                if (hasArc) {
                    ctx.fillStyle = headHi;
                    ctx.beginPath();
                    ctx.arc(10.2, 2.2, 4.4, Math.PI, 0);
                    ctx.lineTo(14.8, 4.8);
                    ctx.lineTo(5.6, 4.8);
                    ctx.closePath();
                    ctx.fill();
                }
                // 開閉装甲スリット＆大型イエローレンズ
                ctx.fillStyle = '#141C14';
                ctx.fillRect(9.6, 0.5, 5.4, 2.8);
                ctx.save();
                ctx.shadowColor = cfg.visorColor;
                ctx.shadowBlur = 6;
                ctx.fillStyle = cfg.visorColor;
                if (hasArc) {
                    ctx.beginPath();
                    ctx.arc(13.0, 1.9, 1.35, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    ctx.fillRect(10.5, 1.1, 3.8, 1.5);
                }
                ctx.restore();

                // 無骨な重バズーカ／ハンディキャノン
                ctx.fillStyle = '#3B4240';
                ctx.fillRect(13.0, 7.2, 8.8, 5.2);
                ctx.fillStyle = '#232826';
                ctx.fillRect(19.6, 6.6, 2.8, 6.4);
                ctx.fillStyle = '#B8C4BC';
                ctx.fillRect(14.0, 7.9, 6.6, 1.0);
                ctx.fillStyle = '#1C2220';
                ctx.fillRect(14.0, 10.2, 6.6, 1.1);
            }
        }
        else if (type === 'rival') {
            // ACE CUSTOM AT（ブルティッシュドッグ／レッドショルダー風 紅のカスタムAT）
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

            // 高機動ラウンドムーバーパック（残像でも無骨なATシルエットが出る）
            ctx.fillStyle = ghost ? cfg.backpackColor : lerpColor(cfg.backpackColor, '#180608', 0.30);
            ctx.beginPath();
            ctx.moveTo(0.2, 4.2); ctx.lineTo(5.6, 4.2);
            ctx.lineTo(5.6, 13.5); ctx.lineTo(0.2, 13.5);
            ctx.closePath();
            ctx.fill();

            if (!ghost) {
                // 紅のミリタリー・コックピット胴体
                if (hasGrad) {
                    const g = ctx.createLinearGradient(5, 3.5, 15, 16);
                    g.addColorStop(0, '#F0646E'); g.addColorStop(0.5, cfg.bodyColor); g.addColorStop(1, '#4C0D12');
                    ctx.fillStyle = g;
                } else {
                    ctx.fillStyle = cfg.bodyColor;
                }
                ctx.beginPath();
                ctx.moveTo(5.2, 4.0); ctx.lineTo(14.2, 4.0);
                ctx.lineTo(15.4, 6.4); ctx.lineTo(14.4, 15.8);
                ctx.lineTo(5.4, 15.8);
                ctx.closePath();
                ctx.fill();
                // 胸部ダークハッチ＆腰部フレーム
                ctx.fillStyle = '#4A1218';
                ctx.fillRect(9.2, 5.2, 5.2, 4.8);
                ctx.fillStyle = '#261418';
                ctx.fillRect(5.8, 12.8, 8.2, 3.0);

                // 象徴的な紅の球形ショルダーアーマー（白識別帯＆リベット）
                if (hasArc) {
                    ctx.fillStyle = '#D8343E';
                    ctx.beginPath();
                    ctx.arc(8.2, 6.4, 3.6, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = '#F8EFE8';
                    ctx.fillRect(5.2, 5.6, 5.8, 1.3);
                    ctx.strokeStyle = '#2E0A0E';
                    ctx.lineWidth = 0.8;
                    ctx.beginPath();
                    ctx.arc(8.2, 6.4, 3.5, 0, Math.PI * 2);
                    ctx.stroke();
                }

                // 紅の丸ドーム頭＋高出力2連通信ロッドアンテナ＋ひさし＋ゴールド3連ターレットレンズ
                ctx.strokeStyle = '#FFD0D4';
                ctx.lineWidth = 0.9;
                ctx.beginPath();
                ctx.moveTo(8.0, 0.2); ctx.lineTo(6.6, -4.6);
                ctx.moveTo(11.6, 0.0); ctx.lineTo(12.8, -3.6);
                ctx.stroke();
                if (hasArc) {
                    ctx.fillStyle = headHi;
                    ctx.beginPath();
                    ctx.arc(10.0, 2.4, 3.8, Math.PI, 0);
                    ctx.lineTo(13.8, 4.9);
                    ctx.lineTo(6.2, 4.9);
                    ctx.closePath();
                    ctx.fill();
                }
                ctx.fillStyle = '#381014';
                ctx.fillRect(6.4, 0.8, 8.4, 1.2);
                ctx.fillStyle = '#16080A';
                ctx.fillRect(10.4, 1.3, 4.4, 2.8);
                ctx.save();
                ctx.shadowColor = cfg.visorColor;
                ctx.shadowBlur = 7;
                ctx.fillStyle = cfg.visorColor;
                if (hasArc) {
                    ctx.beginPath();
                    ctx.arc(13.2, 2.6, 1.4, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = '#FFFFFF';
                    ctx.beginPath();
                    ctx.arc(13.5, 2.2, 0.5, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();
                if (hasArc) {
                    ctx.fillStyle = '#FF3344';
                    ctx.beginPath();
                    ctx.arc(11.1, 2.2, 0.65, 0, Math.PI * 2);
                    ctx.fill();
                }

                // 腕部ガトリング・ツインランチャー（ブルティッシュドッグ風）
                ctx.fillStyle = '#3B4248';
                ctx.fillRect(11.5, 5.6, 9.8, 2.0);
                ctx.fillRect(11.5, 8.2, 8.0, 2.0);
                ctx.fillStyle = '#C8D4DE';
                ctx.fillRect(12.2, 5.9, 7.8, 0.7);
            }
        }
        else if (type === 'artillery') {
            // 4-LEGGED FIRE-SUPPORT AT（砲撃仕様AT・多脚移動砲台カスタム）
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
                // 背部弾薬コンテナ＆火器管制パック
                ctx.fillStyle = '#4A3E1E';
                ctx.fillRect(1.2, 4.5, 4.2, 7.6);
                ctx.fillStyle = '#C8B068';
                ctx.fillRect(1.6, 5.0, 3.4, 1.0);

                // 無骨な箱型砲塔ボディ（リベット＋装甲ハッチ）
                if (hasGrad) {
                    const g = ctx.createLinearGradient(4, 4.5, 17, 16);
                    g.addColorStop(0, '#F6DA78'); g.addColorStop(0.55, cfg.bodyColor); g.addColorStop(1, '#583E00');
                    ctx.fillStyle = g;
                } else {
                    ctx.fillStyle = cfg.bodyColor;
                }
                ctx.beginPath();
                ctx.moveTo(4.5, 4.8); ctx.lineTo(15.5, 4.8);
                ctx.lineTo(17.0, 7.8); ctx.lineTo(15.8, 15.8);
                ctx.lineTo(4.8, 15.8);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#4E3808';
                ctx.fillRect(6.2, 12.6, 9.2, 2.8);

                // 低頭ドーム砲塔＋大型真紅スナイパーターレットレンズ（カメラフード付き）
                if (hasArc) {
                    ctx.fillStyle = headHi;
                    ctx.beginPath();
                    ctx.arc(10.5, 3.4, 3.8, Math.PI, 0);
                    ctx.lineTo(14.4, 5.8);
                    ctx.lineTo(6.6, 5.8);
                    ctx.closePath();
                    ctx.fill();
                }
                ctx.fillStyle = '#24180A';
                ctx.fillRect(10.4, 1.5, 4.8, 3.0);
                ctx.save();
                ctx.shadowColor = '#FF2233';
                ctx.shadowBlur = 7;
                ctx.fillStyle = '#FF3344';
                if (hasArc) {
                    ctx.beginPath();
                    ctx.arc(13.4, 3.0, 1.45, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = '#FFD8D8';
                    ctx.beginPath();
                    ctx.arc(13.7, 2.6, 0.5, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();

                // 長大なソリッド・ロングキャノン＋放熱ジャケット＋マズルブレーキ
                ctx.fillStyle = '#3C4246';
                ctx.fillRect(13.5, 7.5, 13.0, 2.9);
                ctx.fillStyle = '#C8D0D4';
                ctx.fillRect(14.5, 7.9, 10.0, 0.9);
                ctx.fillStyle = '#242A2E';
                ctx.fillRect(24.0, 6.7, 2.6, 4.5);
            }
        }
        else {
            // STANDARD MASS-PRODUCTION AT（量産型スコープドッグ系ミッド級AT）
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
                // 角型ミッションパック
                ctx.fillStyle = lerpColor(cfg.backpackColor, '#0A1418', 0.32);
                ctx.fillRect(1.0, 4.8, 4.6, 8.4);
                ctx.fillStyle = hi;
                ctx.fillRect(1.4, 5.1, 3.8, 0.9);

                // 寸胴・箱型ハッチ胴体
                if (hasGrad) {
                    const g = ctx.createLinearGradient(5, 3.8, 15.5, 16);
                    g.addColorStop(0, hi); g.addColorStop(0.55, cfg.bodyColor); g.addColorStop(1, lo);
                    ctx.fillStyle = g;
                } else {
                    ctx.fillStyle = cfg.bodyColor;
                }
                ctx.beginPath();
                ctx.moveTo(4.8, 4.0); ctx.lineTo(14.6, 4.0);
                ctx.lineTo(15.6, 6.6); ctx.lineTo(14.8, 15.6);
                ctx.lineTo(5.0, 15.6);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = lerpColor(cfg.bodyColor, '#0A1620', 0.48);
                ctx.fillRect(9.2, 5.2, 5.2, 4.6);
                ctx.fillStyle = '#1E2A32';
                ctx.fillRect(5.8, 12.6, 8.4, 3.0);

                // 球形ショルダーアーマー
                if (hasArc) {
                    ctx.fillStyle = hi;
                    ctx.beginPath();
                    ctx.arc(8.0, 6.4, 3.3, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.strokeStyle = '#1A2832';
                    ctx.lineWidth = 0.8;
                    ctx.stroke();
                }

                // 丸ドーム頭＋通信ロッド＋ひさし＋3連ターレットレンズ
                ctx.strokeStyle = '#C8DCE4';
                ctx.lineWidth = 0.8;
                ctx.beginPath();
                ctx.moveTo(7.2, 0.4); ctx.lineTo(5.8, -3.6);
                ctx.stroke();
                if (hasArc) {
                    ctx.fillStyle = headHi;
                    ctx.beginPath();
                    ctx.arc(10.0, 2.4, 3.8, Math.PI, 0);
                    ctx.lineTo(13.8, 4.9);
                    ctx.lineTo(6.2, 4.9);
                    ctx.closePath();
                    ctx.fill();
                }
                ctx.fillStyle = '#1E2C34';
                ctx.fillRect(6.4, 0.8, 8.2, 1.2);
                ctx.fillStyle = '#0D1820';
                ctx.fillRect(10.2, 1.3, 4.2, 2.8);
                ctx.save();
                ctx.shadowColor = cfg.visorColor;
                ctx.shadowBlur = 6;
                ctx.fillStyle = cfg.visorColor;
                if (hasArc) {
                    ctx.beginPath();
                    ctx.arc(12.8, 2.6, 1.3, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();
                if (hasArc) {
                    ctx.fillStyle = '#FF5544';
                    ctx.beginPath();
                    ctx.arc(10.9, 2.2, 0.6, 0, Math.PI * 2);
                    ctx.fill();
                }

                // ATヘビィマシンガン
                ctx.fillStyle = '#3B464E';
                ctx.fillRect(12.2, 6.4, 7.4, 2.8);
                ctx.fillStyle = '#252E34';
                ctx.fillRect(13.8, 9.0, 2.4, 2.4);
                ctx.fillStyle = '#C2D0D8';
                ctx.fillRect(13.0, 6.8, 5.4, 0.8);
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
