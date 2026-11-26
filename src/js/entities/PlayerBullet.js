// ============================================
// PlayerBullet - Projectile fired by Machine Gun
// ============================================

import {
    PLAYER_MG_SPEED, PLAYER_MG_RADIUS, PLAYER_MG_LIFETIME,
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

    // 自機弾はオレンジ系・敵弾は黄色系で撃ち合い中でも一目で区別できるようにする
    get bodyColor() { return '#FF7A18'; }
}
