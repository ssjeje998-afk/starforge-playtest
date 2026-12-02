// STARFORGE — input.js
// Keyboard + mouse input, kept separate from game logic. The game loop reads
// a plain snapshot each frame: { left, right, ventPressed, mouseX, mouseActive }.
// `ventPressed` (and the other `*Pressed` flags) are edge-triggered: true for
// exactly one frame after the key goes down.

export function createInput(canvas) {
  const keys = new Set();
  const pressed = new Set();
  const state = {
    left: false,
    right: false,
    mouseX: null, // canvas-space x the pointer wants the ship at, or null
    mouseActive: false,
    ventPressed: false,
    pausePressed: false,
    bestiaryPressed: false,
    startPressed: false,
    musicPressed: false, // M toggles the background music (SFX mute is the button)
    langPressed: false, // L cycles the language (title, in-game, anywhere)
    draftPressed: 0, // 1/2/3 when a draft-choice key goes down, else 0
    clickPressed: false, // true for one frame after a mouse click
    clickX: null, // canvas-space click position (x)
    clickY: null, // canvas-space click position (y)
  };

  function canvasX(clientX) {
    const rect = canvas.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * canvas.width;
  }

  function canvasY(clientY) {
    const rect = canvas.getBoundingClientRect();
    return ((clientY - rect.top) / rect.height) * canvas.height;
  }

  function onKeyDown(e) {
    if (['ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat) {
      pressed.add(e.code);
      if (e.code === 'Space') state.ventPressed = true;
      if (e.code === 'KeyP' || e.code === 'Escape') state.pausePressed = true;
      if (e.code === 'KeyB') state.bestiaryPressed = true;
      if (e.code === 'Enter') state.startPressed = true;
      if (e.code === 'KeyM') state.musicPressed = true;
      if (e.code === 'KeyL') state.langPressed = true;
      if (e.code === 'Digit1') state.draftPressed = 1;
      if (e.code === 'Digit2') state.draftPressed = 2;
      if (e.code === 'Digit3') state.draftPressed = 3;
    }
    keys.add(e.code);
  }

  function onKeyUp(e) {
    keys.delete(e.code);
  }

  function onMouseMove(e) {
    state.mouseX = canvasX(e.clientX);
    state.mouseActive = true;
  }

  function onMouseDown(e) {
    state.mouseX = canvasX(e.clientX);
    state.mouseActive = true;
    state.clickPressed = true;
    state.clickX = canvasX(e.clientX);
    state.clickY = canvasY(e.clientY);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);

  return {
    /** Snapshot for this frame. Call once per frame, before world.update. */
    poll() {
      state.left = keys.has('ArrowLeft') || keys.has('KeyA');
      state.right = keys.has('ArrowRight') || keys.has('KeyD');
      return state;
    },

    /** Clear the one-frame edge flags. Call once per frame, after world.update. */
    endFrame() {
      state.ventPressed = false;
      state.pausePressed = false;
      state.bestiaryPressed = false;
      state.startPressed = false;
      state.musicPressed = false;
      state.langPressed = false;
      state.draftPressed = 0;
      state.clickPressed = false;
      state.clickX = null;
      state.clickY = null;
      pressed.clear();
    },
  };
}
