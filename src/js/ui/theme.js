// ============================================
// UI Theme - HoverAttack2026 ネオ・タクティカル SF デザイン規律
// ============================================
//
// 80年代 CRT（緑＋黒＋走査線）から、2020年代のタクティカル SF インターフェースへ刷新。
// - ディープミッドナイトブルーのグラスパネル＋45度カットコーナー（面取り）フレーム
// - 主アクセントはエレクトリックシアン、強調はタクティカルアンバー、警告はクリムゾン
// - 文字は等幅の JetBrains Mono を基準に、見出しは Orbitron に対応（桁揃え契約を保持）

/** UI の色。ゲーム内キャラクターの色は Constants / 各エンティティ側。 */
export const UI = {
    bg: '#050A14',                    // ディープスペースネイビー
    panelFill: 'rgba(10, 18, 34, 0.90)',
    panelHead: '#122442',
    border: '#3296E6',                // タクティカルシアンブルー
    borderDim: '#1A3B63',

    ink: '#ECF6FF',                   // クリアアイスホワイト
    dim: '#86A5C6',                   // クールスレート
    faint: '#3B516E',                 // 補助・非選択

    ok: '#2EE6FF',                    // 主見出し（ネオ・シアン）
    accent: '#FFB930',                // 見出し・強調（タクティカルアンバー）
    info: '#62D8FF',                  // 補助情報（スカイシアン）
    warn: '#FF3D5E',                  // 警告（クリムゾン）

    gold: '#FFD644',                  // 1位
    silver: '#D6E2EE',                // 2位
    bronze: '#DF8B49',                // 3位
};

const FAMILY = '"JetBrains Mono", "Rajdhani", monospace';
const DISPLAY_FAMILY = '"Orbitron", "Rajdhani", sans-serif';
// Orbitron のワイドな SF 感に合う幾何学固定幅フォント（ランキングの数字・名前列・操作説明本文用）
const TECH_MONO_FAMILY = '"Azeret Mono", "JetBrains Mono", monospace';

export const SIZE = {
    title: 36,
    head: 24,
    sub: 18,
    body: 16,
    small: 13,
    micro: 11,
};

/**
 * ctx.font 用の文字列（等幅ベース。ランキング表などの桁揃えを維持）。
 * @param {keyof SIZE} step
 * @param {boolean} [bold]
 */
export function font(step, bold = false) {
    return `${bold ? 'bold ' : ''}${SIZE[step]}px ${FAMILY}`;
}

/** タイトル・大見出し用の幾何学 SF ディスプレイフォント */
export function displayFont(px, weight = 800) {
    return `${weight} ${px}px ${DISPLAY_FAMILY}`;
}

/**
 * Orbitron ベースのディスプレイフォント（SIZE の段階指定版）。
 * デモ画面・ランキング・メニュー・パネル見出し・結果画面をタイトルロゴと同一書体で統一する。
 * Google Fonts で読み込み済みのウェイト（600 / 800）を使い、サイズ体系 SIZE はそのまま保つ。
 * @param {keyof SIZE} step
 * @param {boolean} [bold]
 */
export function headingFont(step, bold = false) {
    return `${bold ? '800 ' : '600 '}${SIZE[step]}px ${DISPLAY_FAMILY}`;
}

/**
 * Orbitron の SF 感に合うワイドなネオグロテスク固定幅フォント（Azeret Mono、ウェイト 500 / 700）。
 * ランキング表の数字・名前列・タイム、操作説明の本文、カウントアップ数値・名前入力欄に使う。
 * @param {keyof SIZE} step
 * @param {boolean} [bold]
 */
export function tabularFont(step, bold = false) {
    return `${bold ? '700 ' : '500 '}${SIZE[step]}px ${TECH_MONO_FAMILY}`;
}

export const SPACE = { xs: 4, sm: 8, md: 16, lg: 24, xl: 40 };

export function lineHeight(step) {
    return Math.round(SIZE[step] * 1.45);
}

export const GLOW = { soft: 6, mid: 14, hard: 24 };

export function glow(ctx, color, level = 'mid') {
    ctx.shadowColor = color;
    ctx.shadowBlur = GLOW[level];
}

/**
 * タクティカル・グラスパネルの枠パス。
 * roundRect が無い環境では矩形パスに落とす（レイアウトテストのパネル検出互換を維持）。
 */
export function framePath(ctx, x, y, w, h, radius) {
    const r = Math.min(radius, w / 2, h / 2);
    if (typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        return;
    }
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
}

/**
 * タクティカル・グラスフレーム。塗りと発光は任意。
 */
export function drawFrame(ctx, x, y, w, h, color, opts = {}) {
    const { fill = null, glow: level = null, radius = 6, lineWidth = 1 } = opts;
    ctx.save();
    if (fill) {
        framePath(ctx, x, y, w, h, radius);
        ctx.fillStyle = fill;
        ctx.fill();
    }
    if (level) glow(ctx, color, level);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    framePath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
    ctx.stroke();

    // 上辺の繊細なリムハイライト（fillRect で描き、枠の stroke 数を増やさない）
    const c = Math.min(radius, w / 2, h / 2);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(200, 238, 255, 0.24)';
    if (w - c * 2 - 4 > 0) ctx.fillRect(x + c + 2, y + 1, w - c * 2 - 4, 1);
    ctx.restore();
}

/**
 * 見出し付きタクティカルパネル。グラデーションヘッダ＋コーナーアクセント。
 */
export function drawPanel(ctx, x, y, w, h, title, titleColor = UI.accent) {
    drawFrame(ctx, x, y, w, h, UI.border, { fill: UI.panelFill, radius: 10, lineWidth: 1.25 });

    // 四隅の小さなタクティカル・ブラケットアクセント
    ctx.save();
    ctx.strokeStyle = UI.ok;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 12, y + 1); ctx.lineTo(x + 28, y + 1);
    ctx.moveTo(x + w - 28, y + h - 1); ctx.lineTo(x + w - 12, y + h - 1);
    ctx.stroke();
    ctx.restore();

    if (!title) return;
    const headH = 30;
    ctx.save();
    const headGrad = ctx.createLinearGradient(x + 6, y + 6, x + w - 6, y + 6 + headH);
    headGrad.addColorStop(0, 'rgba(22, 48, 86, 0.92)');
    headGrad.addColorStop(0.5, 'rgba(16, 36, 68, 0.85)');
    headGrad.addColorStop(1, 'rgba(12, 24, 48, 0.75)');
    ctx.fillStyle = headGrad;
    ctx.fillRect(x + 6, y + 6, w - 12, headH);

    // ヘッダ下部のシアン分割ライン
    const lineGrad = ctx.createLinearGradient(x + 6, 0, x + w - 6, 0);
    lineGrad.addColorStop(0, 'rgba(46, 230, 255, 0.05)');
    lineGrad.addColorStop(0.5, 'rgba(46, 230, 255, 0.55)');
    lineGrad.addColorStop(1, 'rgba(46, 230, 255, 0.05)');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 6, y + 6 + headH + 0.5);
    ctx.lineTo(x + w - 6, y + 6 + headH + 0.5);
    ctx.stroke();

    ctx.fillStyle = titleColor;
    ctx.font = headingFont('sub', true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    glow(ctx, titleColor, 'soft');
    ctx.fillText(title, x + w / 2, y + 6 + headH / 2);
    ctx.restore();
}

/**
 * 2020年代ホログラフィック微細テクスチャ（旧80年代の濃い CRT 走査線からの進化）。
 * 関数名 drawScanlines と引数シグネチャは既存画面・テスト互換のため維持する。
 */
export function drawScanlines(ctx, w, h, spacing = 3, alpha = 0.025) {
    ctx.save();
    ctx.fillStyle = `rgba(120, 210, 255, ${alpha})`;
    for (let y = 0; y < h; y += spacing) {
        ctx.fillRect(0, y, w, 1);
    }
    ctx.restore();
}

/**
 * ランキング3画面の階調（2020年代ディープSFトーン＋ブロンズ／シルバー／ゴールド）。
 */
export const TIER = {
    local: {
        bg: '#100B06', title: '#DF8B49', subtitle: '#A87442',
        rowBright: '#F4BC7E', rowDim: '#7E5730',
    },
    global: {
        bg: '#060C18', title: '#DCE8F5', subtitle: '#8CA6C2',
        rowBright: '#FFFFFF', rowDim: '#5B718A',
    },
    fame: {
        bg: '#120D28', title: '#FFD644', subtitle: '#CBB158',
        rowBright: '#FFEE94', rowDim: '#9A8134',
    },
};

/** ランキング行のハイライト（自分の記録の点滅）。 */
export const ROW_HIGHLIGHT = '#FF2EE6';

/**
 * アトラクト画面の土台。ディープスペースのグラデーション＋微細グリッド。
 */
export function drawScreenBg(ctx, w, h) {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.32, 40, w * 0.5, h * 0.5, Math.hypot(w * 0.65, h * 0.65));
    grad.addColorStop(0, '#0D1B34');
    grad.addColorStop(0.55, '#070F20');
    grad.addColorStop(1, '#030710');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 繊細なタクティカル座標グリッド
    ctx.save();
    ctx.strokeStyle = 'rgba(70, 150, 230, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 64) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
    }
    for (let y = 0; y <= h; y += 64) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
    ctx.restore();

    drawScanlines(ctx, w, h);
}

/** ランキングの順位色（1=金, 2=銀, 3=銅, 4位以降=本文）。 */
export function rankColor(index) {
    if (index === 0) return UI.gold;
    if (index === 1) return UI.silver;
    if (index === 2) return UI.bronze;
    return UI.ink;
}

/** #rrggbb を 'r, g, b' 文字列に変換（rgba() 組み立て用）。 */
export function hexToRgbString(hex) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
    if (!m) return '46, 230, 255';
    return `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}`;
}

/**
 * タイトル画面と共通の 2026 年版ディープスペース＋透視ホログリッド＋浮遊ダスト背景。
 * デモ・操作説明・ランキング・面セレクトの全画面で同じ空間を共有し、accentRgb だけ変えることで
 * 「同一のコックピット端末の別タブ」という統一感を出す。
 * 内部で drawScreenBg（＝走査線1パス含む）を呼ぶため、呼び出し側で drawScanlines を重ねないこと。
 */
export function drawTacticalBg(ctx, w, h, accentRgb = '46, 230, 255', t = 0) {
    drawScreenBg(ctx, w, h);

    ctx.save();
    // 上部中央の淡い環境ハロー
    if (typeof ctx.createRadialGradient === 'function') {
        const topGlow = ctx.createRadialGradient(w * 0.5, 52, 12, w * 0.5, 52, w * 0.42);
        topGlow.addColorStop(0, `rgba(${accentRgb}, 0.16)`);
        topGlow.addColorStop(0.55, `rgba(${accentRgb}, 0.045)`);
        topGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = topGlow;
        ctx.fillRect(0, 0, w, 260);
    }

    // 画面下部の透視遠近ホログリッド（タイトルと同じモチーフ。本文の邪魔にならないよう控えめ）
    const horizonY = h * 0.62;
    if (typeof ctx.createRadialGradient === 'function') {
        const horGlow = ctx.createRadialGradient(w / 2, horizonY, 10, w / 2, horizonY, w * 0.46);
        horGlow.addColorStop(0, `rgba(${accentRgb}, 0.09)`);
        horGlow.addColorStop(0.6, `rgba(${accentRgb}, 0.025)`);
        horGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = horGlow;
        ctx.fillRect(0, horizonY - 140, w, h - (horizonY - 140));
    }

    ctx.strokeStyle = `rgba(${accentRgb}, 0.075)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -7; i <= 7; i++) {
        ctx.moveTo(w / 2 + i * 64, horizonY);
        ctx.lineTo(w / 2 + i * 225, h);
    }
    const scroll = (t * 0.35) % 1;
    for (let r = 0; r < 6; r++) {
        const k = Math.pow((r + scroll) / 6, 1.85);
        const y = horizonY + k * (h - horizonY);
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
    }
    ctx.stroke();

    // 控えめに漂う光のダスト（極小矩形で軽量に）
    for (let i = 0; i < 16; i++) {
        const px = ((i * 211.7 + t * (10 + (i % 4) * 5)) % w + w) % w;
        const py = ((i * 97.3 + Math.sin(t * 0.7 + i) * 20) % (h * 0.8) + h * 0.8) % (h * 0.8);
        const alpha = 0.09 + 0.14 * Math.abs(Math.sin(t * 1.4 + i * 1.7));
        ctx.fillStyle = (i % 5 === 0)
            ? `rgba(255, 195, 75, ${alpha})`
            : `rgba(${accentRgb}, ${alpha})`;
        const s = (i % 3 === 0) ? 3 : 2;
        ctx.fillRect(px, py, s, s);
    }
    ctx.restore();
}

/**
 * タイトルロゴと同じ左右ウイング装飾ライン（見出しの左右にフェードする光線を描く）。
 */
export function drawHeaderWings(ctx, cx, y, innerHalf, outerHalf, accentRgb = '46, 230, 255') {
    ctx.save();
    ctx.lineWidth = 1.5;
    if (typeof ctx.createLinearGradient === 'function') {
        const gL = ctx.createLinearGradient(cx - outerHalf, 0, cx - innerHalf, 0);
        gL.addColorStop(0, `rgba(${accentRgb}, 0)`);
        gL.addColorStop(1, `rgba(${accentRgb}, 0.65)`);
        ctx.strokeStyle = gL;
    } else {
        ctx.strokeStyle = `rgba(${accentRgb}, 0.5)`;
    }
    ctx.beginPath();
    ctx.moveTo(cx - outerHalf, y);
    ctx.lineTo(cx - innerHalf, y);
    ctx.stroke();

    if (typeof ctx.createLinearGradient === 'function') {
        const gR = ctx.createLinearGradient(cx + innerHalf, 0, cx + outerHalf, 0);
        gR.addColorStop(0, `rgba(${accentRgb}, 0.65)`);
        gR.addColorStop(1, `rgba(${accentRgb}, 0)`);
        ctx.strokeStyle = gR;
    }
    ctx.beginPath();
    ctx.moveTo(cx + innerHalf, y);
    ctx.lineTo(cx + outerHalf, y);
    ctx.stroke();
    ctx.restore();
}

/** 四隅のタクティカル・コーナーブラケット（グラスパネルやシーン枠の統一モチーフ）。 */
export function drawCornerBrackets(ctx, x, y, w, h, color, len = 10) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + len); ctx.lineTo(x, y); ctx.lineTo(x + len, y);
    ctx.moveTo(x + w - len, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + len);
    ctx.moveTo(x, y + h - len); ctx.lineTo(x, y + h); ctx.lineTo(x + len, y + h);
    ctx.moveTo(x + w - len, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - len);
    ctx.stroke();
    ctx.restore();
}
