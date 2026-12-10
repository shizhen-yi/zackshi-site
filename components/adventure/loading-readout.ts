export function loadingPercent(value: number, ready = false) {
  const percent = Math.round(Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) * 100);
  return ready ? 100 : Math.min(99, percent);
}
