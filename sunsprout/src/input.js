// SUNSPROUT — input.js
// Keyboard + mouse input, kept separate from game logic. The game loop reads
// a plain snapshot each frame. The `*Pressed` flags are edge-triggered: true
// for exactly one frame after the key goes down or the mouse clicks.

export function createInput(canvas) {
  const keys = new Set();
  const state = {
    mouseX: null, // canvas-space pointer x, or null
    mouseY: null, // canvas-space pointer y, or null
    clickPressed: false, // true for one frame after a mouse click
    clickX: null,
    clickY: null,
    startPressed: false,
    pausePressed: false,
    almanacPressed: false,
    mutePressed: false,
    langPressed: false,
    dismissPressed: false, // Space: dismisses the day-summary modal
    endDayPressed: false,
    waterPressed: false,
    harvestPressed: false,
    pullPressed: false,
    compostPressed: false,
    seedPressed: 0, // 1-6 when a seed key goes down, else 0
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
    if (e.code === 'Space') { e.preventDefault(); state.dismissPressed = true; }
    if (e.repeat) return;
    if (e.code === 'Enter') state.startPressed = true;
    if (e.code === 'KeyP' || e.code === 'Escape') state.pausePressed = true;
    if (e.code === 'KeyA') state.almanacPressed = true;
    if (e.code === 'KeyM') state.mutePressed = true;
    if (e.code === 'KeyL') state.langPressed = true;
    if (e.code === 'KeyE') state.endDayPressed = true;
    if (e.code === 'KeyW') state.waterPressed = true;
    if (e.code === 'KeyH') state.harvestPressed = true;
    if (e.code === 'KeyX') state.pullPressed = true;
    if (e.code === 'KeyC') state.compostPressed = true;
    if (e.code.startsWith('Digit')) {
      const n = Number(e.code.slice(5));
      if (n >= 1 && n <= 6) state.seedPressed = n;
    }
    keys.add(e.code);
  }

  function onKeyUp(e) {
    keys.delete(e.code);
  }

  function onMouseMove(e) {
    state.mouseX = canvasX(e.clientX);
    state.mouseY = canvasY(e.clientY);
  }

  function onMouseDown(e) {
    state.mouseX = canvasX(e.clientX);
    state.mouseY = canvasY(e.clientY);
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
      return state;
    },

    /** Clear the one-frame edge flags. Call once per frame, after world.update. */
    endFrame() {
      state.clickPressed = false;
      state.clickX = null;
      state.clickY = null;
      state.startPressed = false;
      state.pausePressed = false;
      state.almanacPressed = false;
      state.mutePressed = false;
      state.langPressed = false;
      state.dismissPressed = false;
      state.endDayPressed = false;
      state.waterPressed = false;
      state.harvestPressed = false;
      state.pullPressed = false;
      state.compostPressed = false;
      state.seedPressed = 0;
    },
  };
}
