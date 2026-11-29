import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/js/utils/Input.js';
import { Game } from '../src/js/main.js';
import { DEFAULT_SETTINGS } from '../src/js/utils/settings.js';
import { initialHoldState } from '../src/js/utils/holdKey.js';
import { audioManager } from '../src/js/audio/AudioManager.js';

/** 簡易イベントターゲット（window / document の代わり） */
function createFakeEventTarget(extra = {}) {
  const listeners = new Map();
  return Object.assign({
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of (listeners.get(type) || [])) {
        fn({ preventDefault() {}, ...event });
      }
    },
  }, extra);
}

/** 偽の window / document を一時的に差し込んで Input を作るヘルパ */
function withFakeDom(fn) {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const fakeWindow = createFakeEventTarget();
  const fakeDocument = createFakeEventTarget({ hidden: false });
  const fakeCanvas = {
    width: 1366,
    height: 768,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1366, height: 768 }),
  };
  globalThis.window = fakeWindow;
  globalThis.document = fakeDocument;
  try {
    fn({ window: fakeWindow, document: fakeDocument, canvas: fakeCanvas });
  } finally {
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
    if (origDocument === undefined) delete globalThis.document;
    else globalThis.document = origDocument;
  }
}

test('Input: window blur で押しっぱなしの移動キー・射撃キー・マウスボタンが全てリセットされる', () => {
  withFakeDom(({ window, canvas }) => {
    const input = new Input(canvas);
    window.dispatch('keydown', { code: 'KeyD', key: 'd', repeat: false });
    window.dispatch('keydown', { code: 'ArrowRight', key: 'ArrowRight', repeat: false });
    window.dispatch('keydown', { code: 'Space', key: ' ', repeat: false });
    window.dispatch('mousedown', { button: 0 });
    window.dispatch('mousedown', { button: 2 });
    input.endFrame(); // prevKeys / prevMouse / rightHoldFrames を進める
    input.crosshairLocked = true;

    assert.equal(input.isKeyDown('KeyD'), true);
    assert.equal(input.isKeyDown('ArrowRight'), true);
    assert.equal(input.mouse.left, true);
    assert.equal(input.mouse.right, true);
    assert.equal(input.rightHoldFrames, 1);

    // 他アプリへフォーカス移動（keyup / mouseup は届かない）
    window.dispatch('blur');

    assert.equal(input.isKeyDown('KeyD'), false, 'KeyD が押しっぱなしのまま');
    assert.equal(input.isKeyDown('ArrowRight'), false, 'ArrowRight が押しっぱなしのまま');
    assert.equal(input.isKeyDown('Space'), false, 'Space が押しっぱなしのまま');
    assert.equal(input.mouse.left, false);
    assert.equal(input.mouse.right, false);
    // 右クリックを離した誤判定（グレネード暴発）が起きないこと
    assert.equal(input.isRightClickReleased(), false, 'blur 時に右クリック離し判定が立っている');
    assert.equal(input.rightHoldFrames, 0);
    assert.deepEqual(input.getTypedChars(), []);
    assert.equal(input.isCharPressed('d'), false);
    // 明示的なロックオン状態は維持されること
    assert.equal(input.crosshairLocked, true);
  });
});

test('Input: visibilitychange で hidden=true のとき全入力がリセットされ、復帰時(hidden=false)は消さない', () => {
  withFakeDom(({ window, document, canvas }) => {
    const input = new Input(canvas);
    window.dispatch('keydown', { code: 'KeyA', key: 'a', repeat: false });

    // hidden=false の visibilitychange では消えない
    document.hidden = false;
    document.dispatch('visibilitychange');
    assert.equal(input.isKeyDown('KeyA'), true);

    // タブ非表示でリセットされる
    document.hidden = true;
    document.dispatch('visibilitychange');
    assert.equal(input.isKeyDown('KeyA'), false);
  });
});

test('Game._handleFocusLoss: プレイ中に呼ばれると入力をリセットし、ポーズ（設定画面）へ遷移してループSEを止める', () => {
  withFakeDom(({ window, canvas }) => {
    const input = new Input(canvas);
    window.dispatch('keydown', { code: 'KeyD', key: 'd', repeat: false });

    const calls = [];
    const origStopLoopingSe = audioManager.stopLoopingSe;
    audioManager.stopLoopingSe = () => { calls.push('stopLoopingSe'); };
    try {
      const g = Object.create(Game);
      g.gameState = 'playing';
      g.settings = { ...DEFAULT_SETTINGS };
      g.settingsIndex = 0;
      g.settingsReturnTo = null;
      g.confirmingQuit = false;
      g.showingControls = false;
      g.shiftHold = { heldMs: 400, fired: false };
      g.input = input;

      g._handleFocusLoss();

      assert.equal(input.isKeyDown('KeyD'), false, '移動キーがリセットされていない');
      assert.equal(g.gameState, 'settings', 'ポーズ（設定画面）へ遷移していない');
      assert.equal(g.settingsReturnTo, 'playing', '戻り先が playing になっていない');
      assert.deepEqual(g.shiftHold, initialHoldState(), 'shiftHold が初期化されていない');
      assert.deepEqual(calls, ['stopLoopingSe']);
    } finally {
      audioManager.stopLoopingSe = origStopLoopingSe;
    }
  });
});

test('Game._handleFocusLoss: すでにポーズ中(settings)に重ねて呼ばれても戻り先やカーソルを壊さない', () => {
  withFakeDom(({ window, canvas }) => {
    const input = new Input(canvas);
    window.dispatch('keydown', { code: 'KeyD', key: 'd', repeat: false });

    const g = Object.create(Game);
    g.gameState = 'settings';
    g.settingsReturnTo = 'playing';
    g.settingsIndex = 4;
    g.confirmingQuit = true;
    g.showingControls = true;
    g.input = input;

    g._handleFocusLoss();

    assert.equal(input.isKeyDown('KeyD'), false, '入力自体はリセットされる');
    assert.equal(g.gameState, 'settings');
    assert.equal(g.settingsReturnTo, 'playing', '戻り先が上書きされてしまっている');
    assert.equal(g.settingsIndex, 4, 'カーソル位置が初期化されてしまっている');
    assert.equal(g.confirmingQuit, true);
    assert.equal(g.showingControls, true);
  });
});

test('Game._handleFocusLoss: タイトル画面や名前入力中など playing 以外では勝手にポーズ画面へ遷移しない', () => {
  for (const state of ['title', 'ranking_entry', 'gameover', 'stage_select', 'mission_clear']) {
    withFakeDom(({ window, canvas }) => {
      const input = new Input(canvas);
      window.dispatch('keydown', { code: 'KeyD', key: 'd', repeat: false });

      const g = Object.create(Game);
      g.gameState = state;
      g.settingsReturnTo = null;
      g.input = input;

      g._handleFocusLoss();

      assert.equal(input.isKeyDown('KeyD'), false, `${state}: 入力はリセットされる`);
      assert.equal(g.gameState, state, `${state}: 勝手に別状態へ遷移している`);
    });
  }
});
