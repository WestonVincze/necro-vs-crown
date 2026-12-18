/**
 * Just enough of the Web Audio API to test the engine's bookkeeping in Node:
 * nodes record what was done to them, and time only moves when told to.
 */

class FakeParam {
  value: number;
  events: { type: string; value: number; time: number }[] = [];
  constructor(value: number) {
    this.value = value;
  }
  setValueAtTime(value: number, time: number) {
    this.events.push({ type: "set", value, time });
    this.value = value;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ type: "ramp", value, time });
  }
  setTargetAtTime(value: number, time: number) {
    this.events.push({ type: "target", value, time });
    this.value = value;
  }
  cancelScheduledValues() {}
}

class FakeNode {
  connections: FakeNode[] = [];
  connect(node: FakeNode) {
    this.connections.push(node);
    return node;
  }
  disconnect() {
    this.connections = [];
  }
}

export class FakeGainNode extends FakeNode {
  gain = new FakeParam(1);
}

export class FakePannerNode extends FakeNode {
  pan = new FakeParam(0);
}

export class FakeBufferSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  playbackRate = new FakeParam(1);
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;

  start(when = 0) {
    this.startedAt = when;
  }
  stop(when = 0) {
    this.stoppedAt = when;
  }
  /** what the browser does when the sound finishes or its stop time passes */
  end() {
    this.onended?.();
  }
}

export class FakeAudioContext {
  state: "suspended" | "running" = "suspended";
  currentTime = 0;
  destination = new FakeNode();
  sources: FakeBufferSource[] = [];

  createGain() {
    return new FakeGainNode();
  }
  createStereoPanner() {
    return new FakePannerNode();
  }
  createBufferSource() {
    const source = new FakeBufferSource();
    this.sources.push(source);
    return source;
  }
  async decodeAudioData(data: ArrayBuffer) {
    return { duration: 1, length: data.byteLength } as unknown as AudioBuffer;
  }
  async resume() {
    this.state = "running";
  }
  async suspend() {
    this.state = "suspended";
  }
}
