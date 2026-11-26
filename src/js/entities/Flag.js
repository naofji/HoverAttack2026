import {
    FLAG_WIDTH,
    FLAG_HEIGHT,
    FLAG_SCORE
} from '../utils/Constants.js';

export class Flag {
    constructor(game, x, y) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.width = FLAG_WIDTH;
        this.height = FLAG_HEIGHT;
        this.scoreValue = FLAG_SCORE;
        this.alive = true;
        this.animTimer = 0;
    }

    update() {
        this.animTimer += 0.1;
    }

    draw(ctx) {
        if (!this.alive) return;

        ctx.save();
        ctx.translate(this.x, this.y);

        const h = this.height;
        const w = this.width;
        const wave1 = Math.sin(this.animTimer) * 3.2;
        const wave2 = Math.cos(this.animTimer * 1.45) * 2.0;
        const pulse = 0.55 + 0.45 * Math.sin(this.animTimer * 1.8);
        const hasGrad = typeof ctx.createLinearGradient === 'function';
        const hasRad = typeof ctx.createRadialGradient === 'function';

        // 1) 頂上ビーコンの勝利オーラ（クリア目標を遠目でも視認させる）
        if (hasRad) {
            const prevComp = ctx.globalCompositeOperation;
            ctx.globalCompositeOperation = 'lighter';
            const glow = ctx.createRadialGradient(1.5, -1, 1, 1.5, -1, 16 + pulse * 4);
            glow.addColorStop(0, `rgba(255, 240, 175, ${0.55 + pulse * 0.35})`);
            glow.addColorStop(0.45, `rgba(255, 95, 70, ${0.24 + pulse * 0.14})`);
            glow.addColorStop(1, 'rgba(255, 60, 40, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(1.5, -1, 16 + pulse * 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalCompositeOperation = prevComp;
        }

        // 2) 床接地アンカー台座（下端 h にぴったり接地）
        ctx.fillStyle = '#2B3646';
        ctx.beginPath();
        ctx.moveTo(-4, h);
        ctx.lineTo(7, h);
        ctx.lineTo(5, h - 4);
        ctx.lineTo(-2, h - 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#7C93AA';
        ctx.fillRect(-2, h - 4, 7, 1.4);

        // 3) 立体メタリックポール＆黄金フィニアル球
        if (hasGrad) {
            const poleGrad = ctx.createLinearGradient(0, 0, 3, 0);
            poleGrad.addColorStop(0, '#5E7086');
            poleGrad.addColorStop(0.45, '#E4F0FA');
            poleGrad.addColorStop(1, '#324154');
            ctx.fillStyle = poleGrad;
        } else {
            ctx.fillStyle = '#C8D6E5';
        }
        ctx.fillRect(0, 0, 3, h - 3);

        // 頂上の黄金オーブ
        ctx.fillStyle = '#FFD859';
        ctx.beginPath();
        ctx.arc(1.5, -1, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0.8, -1.8, 1.0, 0, Math.PI * 2);
        ctx.fill();

        // 4) 風になびく立体ペナント旗（ベジェ曲線＋クリムゾン勾配＋金の縁取り）
        const tipX = 3 + w + wave1;
        const tipY = h * 0.24 + wave2 * 0.6;
        const midX = 3 + w * 0.52;
        const botY = h * 0.48;

        if (hasGrad) {
            const clothGrad = ctx.createLinearGradient(3, 0, tipX, botY);
            clothGrad.addColorStop(0, '#A61224');
            clothGrad.addColorStop(0.42, '#F22A3B');
            clothGrad.addColorStop(0.75, '#FF5C4D');
            clothGrad.addColorStop(1, '#B31628');
            ctx.fillStyle = clothGrad;
        } else {
            ctx.fillStyle = '#E62233';
        }
        ctx.beginPath();
        ctx.moveTo(3, 1);
        ctx.quadraticCurveTo(midX, 1 + wave2 * 0.85, tipX, tipY);
        ctx.quadraticCurveTo(midX, botY - wave2 * 0.7, 3, botY);
        ctx.closePath();
        ctx.fill();

        // 旗の布地の陰影折り目
        ctx.fillStyle = 'rgba(255, 220, 190, 0.26)';
        ctx.beginPath();
        ctx.moveTo(3, 2);
        ctx.quadraticCurveTo(midX * 0.85, 2 + wave2 * 0.6, tipX - 3, tipY - 0.5);
        ctx.lineTo(3, botY * 0.42);
        ctx.closePath();
        ctx.fill();

        // 金色の縁取りトリム
        ctx.strokeStyle = '#FFD45E';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(3, 1.2);
        ctx.quadraticCurveTo(midX, 1.2 + wave2 * 0.85, tipX, tipY);
        ctx.quadraticCurveTo(midX, botY - wave2 * 0.7, 3, botY);
        ctx.stroke();

        // 中央の星章エンブレム（4芒ダイヤ星）
        const sx = 3 + w * 0.34;
        const sy = h * 0.24 + wave2 * 0.25;
        ctx.fillStyle = '#FFF6D6';
        ctx.beginPath();
        ctx.moveTo(sx, sy - 3.2);
        ctx.lineTo(sx + 1.1, sy - 1.0);
        ctx.lineTo(sx + 3.2, sy);
        ctx.lineTo(sx + 1.1, sy + 1.0);
        ctx.lineTo(sx, sy + 3.2);
        ctx.lineTo(sx - 1.1, sy + 1.0);
        ctx.lineTo(sx - 3.2, sy);
        ctx.lineTo(sx - 1.1, sy - 1.0);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
    }

    collidesWith(entity) {
        return (
            this.x < entity.x + entity.width &&
            this.x + this.width > entity.x &&
            this.y < entity.y + entity.height &&
            this.y + this.height > entity.y
        );
    }
}
