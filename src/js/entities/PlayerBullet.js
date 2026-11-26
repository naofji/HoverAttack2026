// ============================================
// PlayerBullet - Projectile fired by Machine Gun
// ============================================

import {
    PLAYER_MG_SPEED, PLAYER_MG_RADIUS, PLAYER_MG_LIFETIME, ENEMY_BULLET_RADIUS,
} from '../utils/Constants.js';
import { Bullet } from './Bullet.js';

export class PlayerBullet extends Bullet {
    constructor(game, x, y, angle) {
        super(game, x, y, angle, {
            speed: PLAYER_MG_SPEED,
            radius: PLAYER_MG_RADIUS,
            lifetime: PLAYER_MG_LIFETIME,
            sound: 'playerMg',
        });
        // CollisionManager が自機の弾かどうかを見る
        this.isPlayerOwned = true;
    }

    // 当たり判定の radius(1.5) は変えず、見た目サイズだけ敵弾(2)と同等に揃える
    get drawRadius() { return ENEMY_BULLET_RADIUS; }

    // 自機弾は明るいオレンジ系・敵弾は黄色系で、同じ存在感のまま一目で区別できるようにする
    get bodyColor() { return '#FF8C24'; }
}
