export { isWindowAlive };

function isWindowAlive(win?: Window): boolean {
  return !!win && !Components.utils.isDeadWrapper(win) && !win.closed;
}
