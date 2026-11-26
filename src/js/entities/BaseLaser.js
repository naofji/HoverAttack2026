import { BASE_LASER_SPEED } from '../utils/Constants.js';

export class BaseLaser {
    constructor(game, x, y, angle) {
        this.game = game;
        this.x = x;
        this.y = y;
        this.dx = Math.cos(angle) * BASE_LASER_SPEED;
        this.dy = Math.sin(angle) * BASE_LASER_SPEED;
        this.angle = angle;
        this.width = 100;  // Increased from 16
        this.height = 6;  // Increased from 4
        // x,y は左上ではなくビームの中心。描画も translate(x,y) してから
        // -width/2 を基準にしている（Physics.centerOf）
        this.originIsCenter = true;
        this.alive = true;
        this.life = 120; // Maximum life in frames
        this.isBaseLaser = true;
    }

    update() {
        if (!this.alive) return;

        this.x += this.dx;
        this.y += this.dy;

        // Laser passes through blocks, so no map collision check here

        this.life--;
        if (this.life <= 0) {
            this.alive = false;
        }

        // Screen boundary check
        if (this.x < 0 || this.x > this.game.map.width * 16 ||
            this.y < 0 || this.y > this.game.map.height * 16) {
            this.alive = false;
        }
    }

    draw(ctx) {
        if (!this.alive) return;

        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.angle);
        ctx.globalCompositeOperation = 'lighter';

        // 1) 外周エネルギーオーラ
        const outerGrad = ctx.createLinearGradient(-this.width / 2, 0, this.width / 2, 0);
        outerGrad.addColorStop(0, 'rgba(0, 255, 170, 0)');
        outerGrad.addColorStop(0.55, 'rgba(0, 255, 170, 0.32)');
        outerGrad.addColorStop(1, 'rgba(180, 255, 235, 0.65)');
        ctx.fillStyle = outerGrad;
        ctx.fillRect(-this.width / 2, -this.height * 1.15, this.width, this.height * 2.3);

        // 2) 高輝度エメラルド・ビーム本体
        const gradient = ctx.createLinearGradient(-this.width / 2, 0, this.width / 2, 0);
        gradient.addColorStop(0, 'rgba(0, 255, 170, 0)');
        gradient.addColorStop(0.45, '#18FFB8');
        gradient.addColorStop(1, '#FFFFFF');
        ctx.fillStyle = gradient;
        ctx.fillRect(-this.width / 2, -this.height / 2, this.width, this.height);

        // 3) 純白コア＆先端プラズマヘッド
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(-this.width / 2 + 6, -1.2, this.width - 8, 2.4);
        ctx.beginPath();
        ctx.arc(this.width / 2 - 2, 0, this.height * 0.75, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    }
}
