import { createHash } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { toLuniiMp3 } from "../media/ffmpeg.ts";

type Sherpa = {
  OfflineTts: new (cfg: unknown) => {
    generate(o: { text: string; sid: number; speed: number; enableExternalBuffer?: boolean }): { samples: Float32Array; sampleRate: number };
  };
  writeWave(path: string, a: { samples: Float32Array; sampleRate: number }): void;
};

/**
 * Speaks titles with a Piper voice through sherpa-onnx (runs in-process on macOS and Windows).
 * `voiceDir` is a sherpa-onnx Piper voice folder: <name>.onnx, tokens.txt, espeak-ng-data/.
 */
export class TitleVoice {
  private tts: InstanceType<Sherpa["OfflineTts"]>;

  private constructor(private sherpa: Sherpa, voiceDir: string, readonly modelFile: string, private cacheDir: string, private speed: number) {
    this.tts = new sherpa.OfflineTts({
      model: {
        vits: { model: join(voiceDir, modelFile), tokens: join(voiceDir, "tokens.txt"), dataDir: join(voiceDir, "espeak-ng-data") },
        numThreads: 2,
        provider: "cpu",
      },
      maxNumSentences: 1,
    });
  }

  /** Loads the native engine lazily (works from ESM, tsx and the bundled Electron worker). */
  static async create(voiceDir: string, modelFile: string, cacheDir: string, speed = 1.0): Promise<TitleVoice> {
    const mod = (await import("sherpa-onnx-node")) as unknown as Sherpa & { default?: Sherpa };
    return new TitleVoice(mod.default ?? mod, voiceDir, modelFile, cacheDir, speed);
  }

  /** Returns an MP3 (Lunii format) for `text`, cached by text + voice. */
  async speak(text: string): Promise<string> {
    const key = createHash("sha1").update(`${this.modelFile}|${this.speed}|${text}`).digest("hex");
    const mp3 = join(this.cacheDir, `${key}.mp3`);
    if (await stat(mp3).catch(() => null)) return mp3;
    await mkdir(this.cacheDir, { recursive: true });
    // Copy samples into JS memory: Electron's V8 sandbox rejects native "external" buffers.
    const audio = this.tts.generate({ text, sid: 0, speed: this.speed, enableExternalBuffer: false });
    // Pad with 300 ms of silence on each side so the device doesn't clip the first syllable.
    const pad = new Float32Array(Math.round(audio.sampleRate * 0.3));
    const samples = new Float32Array(pad.length * 2 + audio.samples.length);
    samples.set(audio.samples, pad.length);
    const wav = join(this.cacheDir, `${key}.wav`);
    this.sherpa.writeWave(wav, { samples, sampleRate: audio.sampleRate });
    await toLuniiMp3(wav, `${mp3}.part.mp3`, { normalize: false, bitrate: 64 });
    await rename(`${mp3}.part.mp3`, mp3);
    await rm(wav);
    return mp3;
  }
}
