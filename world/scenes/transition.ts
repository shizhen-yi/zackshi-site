/** Capture the current GPU positions, including any displacement from the
 * visitor's pointer. The flight, the first sound and its completion share the
 * scene clock; tab visibility and resize cannot advance a separate UI timer.
 */
export interface SceneContext {
  snapshotDeparture(): void;
  startDescent(): void;
  finished: Promise<void>;
}
export function playTransition(scene: SceneContext): Promise<void> {
  scene.snapshotDeparture();
  scene.startDescent();
  return scene.finished;
}
