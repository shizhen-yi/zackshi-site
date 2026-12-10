export function prepareEntryAudioOutput(): Promise<AudioContext | null> | null {
  if (!globalThis.isSecureContext || typeof AudioContext === 'undefined' || !('setSinkId' in AudioContext.prototype)) return null;
  const options: AudioContextOptions & {sinkId: {type: 'none'}} = {sinkId: {type: 'none'}};
  let context: AudioContext | undefined;
  try {
    const output = new AudioContext(options) as AudioContext & {setSinkId: (id: string) => Promise<void>};
    context = output;
    // Open the default output asynchronously while the title starts painting.
    return output.setSinkId('').then(() => output, async () => {
      await output.close().catch(() => {});
      return null;
    });
  } catch {
    void context?.close().catch(() => {});
    return null;
  }
}
