/**
 * PcmRecorder.js
 * マイク入力を圧縮せずに Float32 の波形としてためる録音器。
 *  - AudioWorklet が使える環境ではそれを使い、無い環境では ScriptProcessorNode で代替する
 *  - 録音の先頭サンプルに対応する時刻 (Date.now() 基準) を返すので、
 *    ガイド練習の提示時刻やカメラのフレームと正確に突き合わせられる
 *  - encodeWav で 16bit PCM の WAV に変換できる (圧縮音声を展開した WAV ではない)
 * Exported as global class for non-module usage
 */
window.PcmRecorder = class PcmRecorder {
    constructor(audioCtx, sourceNode, opts = {}) {
        this.ctx = audioCtx;
        this.source = sourceNode;
        this.sampleRate = audioCtx.sampleRate;
        this.maxSeconds = opts.maxSeconds || 600;
        this.onLimit = null; // 最大長に達したときのコールバック

        this.node = null;
        this.sink = null;
        this.mode = null; // 'worklet' | 'script'
        this.chunks = [];
        this.length = 0;
        this.recording = false;
        this.startWall = 0;

        this._session = 0;      // 録音1回ごとの番号。前の録音の遅れて届いたデータを捨てるのに使う
        this._waiter = null;    // worklet からの返事待ち
        this._op = Promise.resolve(); // start/stop を順番に実行するための待ち行列
        this._scriptSkip = 0;
        this._scriptFirst = null;
    }

    static get WORKLET_SOURCE() {
        return `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.id = 0;
    this.buf = new Float32Array(4096);
    this.n = 0;
    this.port.onmessage = (e) => {
      const cmd = e.data && e.data.cmd;
      if (cmd === 'start') {
        this.n = 0;
        this.id = e.data.id;
        this.on = true;
        this.port.postMessage({ type: 'started', id: this.id, frame: currentFrame });
      } else if (cmd === 'stop') {
        this.flush();
        this.on = false;
        this.port.postMessage({ type: 'stopped', id: e.data.id, frame: currentFrame });
      }
    };
  }
  flush() {
    if (this.n > 0) {
      const out = this.buf.slice(0, this.n);
      this.port.postMessage({ type: 'data', id: this.id, samples: out }, [out.buffer]);
      this.n = 0;
    }
  }
  process(inputs) {
    if (!this.on) return true;
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const ch = input[0];
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.buf.length) this.flush();
    }
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;
    }

    // 録音用の処理を AudioContext に読み込む。同じ AudioContext には1回だけ読み込む
    // (マイクを取り直して録音器を作り直したときに、二重に登録して失敗しないように)
    static _loadWorklet(ctx) {
        if (!PcmRecorder._worklets) PcmRecorder._worklets = new WeakMap();
        let ready = PcmRecorder._worklets.get(ctx);
        if (!ready) {
            const url = URL.createObjectURL(new Blob([PcmRecorder.WORKLET_SOURCE], { type: 'application/javascript' }));
            const release = () => URL.revokeObjectURL(url);
            ready = ctx.audioWorklet.addModule(url);
            ready.then(release, release);
            PcmRecorder._worklets.set(ctx, ready);
            // 読み込めなかったときは、次の機会にもう一度ためせるようにする
            ready.catch(() => { if (PcmRecorder._worklets.get(ctx) === ready) PcmRecorder._worklets.delete(ctx); });
        }
        return ready;
    }

    async init() {
        if (this.node) return;
        const ctx = this.ctx;
        this.sink = ctx.createGain();
        this.sink.gain.value = 0; // 処理を駆動するためだけに出力へつなぐ (音は出さない)
        this.sink.connect(ctx.destination);

        if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
            try {
                await PcmRecorder._loadWorklet(ctx);
                this.node = new AudioWorkletNode(ctx, 'pcm-capture-processor', {
                    numberOfInputs: 1,
                    numberOfOutputs: 1,
                    outputChannelCount: [1],
                    channelCount: 1,
                    channelCountMode: 'explicit',
                    channelInterpretation: 'speakers'
                });
                this.node.port.onmessage = (e) => this._onMessage(e.data);
                this.mode = 'worklet';
            } catch (e) {
                console.warn('PcmRecorder: AudioWorklet を使えないため ScriptProcessor で録音します', e);
                this.node = null;
            }
        }
        if (!this.node) {
            const sp = ctx.createScriptProcessor(4096, 1, 1);
            sp.onaudioprocess = (ev) => {
                if (!this.recording) return;
                // 開始直後の1個目のバッファには、開始より前の音が含まれるので捨てる
                if (this._scriptSkip > 0) { this._scriptSkip--; return; }
                const data = Float32Array.from(ev.inputBuffer.getChannelData(0));
                if (this.length === 0) {
                    this.startWall = Date.now() - (data.length / this.sampleRate) * 1000;
                    if (this._scriptFirst) this._scriptFirst();
                }
                this._push(data);
            };
            this.node = sp;
            this.mode = 'script';
        }
        this.source.connect(this.node);
        this.node.connect(this.sink);
    }

    /** 録音を止めて、ノードの接続を外す (マイクを作り直すときに使う) */
    dispose() {
        this.recording = false;
        this._session++;
        try { if (this.node) { this.source.disconnect(this.node); this.node.disconnect(); } } catch (e) { /* 接続済みでない */ }
        try { if (this.sink) this.sink.disconnect(); } catch (e) { /* noop */ }
        if (this.node && this.node.port) this.node.port.onmessage = null;
        if (this.node && 'onaudioprocess' in this.node) this.node.onaudioprocess = null;
        this.node = null;
        this.chunks = [];
        this.length = 0;
    }

    _onMessage(msg) {
        // 前の録音の、遅れて届いたメッセージは無視する
        if (!msg || msg.id !== this._session) return;
        if (msg.type === 'data') {
            if (this.recording) this._push(msg.samples);
        } else if (msg.type === 'started') {
            // AudioContext の時刻と壁時計の差から、先頭サンプルの時刻を求める
            const lagMs = Math.max(0, (this.ctx.currentTime - msg.frame / this.sampleRate) * 1000);
            this.startWall = Date.now() - lagMs;
            if (this._waiter && this._waiter.type === 'started') this._waiter.resolve();
        } else if (msg.type === 'stopped') {
            if (this._waiter && this._waiter.type === 'stopped') this._waiter.resolve();
        }
    }

    // worklet に命令を送り、返事 (または 1 秒の時間切れ) を待つ
    _request(cmd, replyType) {
        return new Promise((resolve) => {
            const timer = setTimeout(() => { this._waiter = null; resolve(false); }, 1000);
            this._waiter = { type: replyType, resolve: () => { clearTimeout(timer); this._waiter = null; resolve(true); } };
            this.node.port.postMessage({ cmd, id: this._session });
        });
    }

    // start / stop が重なって呼ばれても、1つずつ順番に実行する
    _serial(fn) {
        const run = this._op.then(fn, fn);
        this._op = run.catch(() => { });
        return run;
    }

    _push(samples) {
        this.chunks.push(samples);
        this.length += samples.length;
        if (this.length >= this.maxSeconds * this.sampleRate && this.onLimit) {
            const cb = this.onLimit;
            this.onLimit = null;
            setTimeout(cb, 0);
        }
    }

    /** 録音開始。先頭サンプルの時刻 (Date.now() 基準, ms) を返す。録音中に呼ばれたら、そのまま続ける */
    start() {
        return this._serial(async () => {
            await this.init();
            if (this.recording) return this.startWall;
            if (this.ctx.state !== 'running') {
                try { await this.ctx.resume(); } catch (e) { /* ユーザー操作の後に再開される */ }
            }
            this.chunks = [];
            this.length = 0;
            this._session++;
            this.recording = true;
            if (this.mode === 'worklet') {
                const ok = await this._request('start', 'started');
                if (!ok) this.startWall = Date.now();
            } else {
                this._scriptSkip = 1;
                this.startWall = 0;
                await new Promise((resolve) => {
                    this._scriptFirst = resolve;
                    setTimeout(resolve, 600);
                });
                this._scriptFirst = null;
                if (!this.startWall) this.startWall = Date.now();
            }
            return this.startWall;
        });
    }

    /** 録音停止。{samples, sampleRate, startWall, duration} を返す。録音していなければ null */
    stop() {
        return this._serial(async () => {
            if (!this.recording) return null;
            if (this.mode === 'worklet') await this._request('stop', 'stopped');
            this.recording = false;
            const samples = this.getSamples(0, this.length);
            this.chunks = [samples];
            return { samples, sampleRate: this.sampleRate, startWall: this.startWall, duration: samples.length / this.sampleRate };
        });
    }

    /** 録音を破棄 */
    cancel() {
        return this._serial(async () => {
            if (this.recording && this.mode === 'worklet') await this._request('stop', 'stopped');
            this.recording = false;
            this.chunks = [];
            this.length = 0;
        });
    }

    get capturedSeconds() { return this.length / this.sampleRate; }

    /** これまでに録れたサンプルのうち [from, to) を連結して返す */
    getSamples(from = 0, to = this.length) {
        from = Math.max(0, Math.floor(from));
        to = Math.min(this.length, Math.floor(to));
        const out = new Float32Array(Math.max(0, to - from));
        let pos = 0, o = 0;
        for (const c of this.chunks) {
            const cEnd = pos + c.length;
            if (cEnd > from && pos < to) {
                const s = Math.max(from, pos) - pos;
                const e = Math.min(to, cEnd) - pos;
                out.set(c.subarray(s, e), o);
                o += e - s;
            }
            pos = cEnd;
            if (pos >= to) break;
        }
        return out;
    }

    /** 16bit PCM モノラル WAV (ArrayBuffer) */
    static encodeWav(samples, sampleRate) {
        const n = samples.length;
        const buffer = new ArrayBuffer(44 + n * 2);
        const view = new DataView(buffer);
        const writeStr = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + n * 2, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, n * 2, true);
        let o = 44;
        for (let i = 0; i < n; i++) {
            const s = Math.max(-1, Math.min(1, samples[i]));
            view.setInt16(o, s < 0 ? s * 32768 : s * 32767, true);
            o += 2;
        }
        return buffer;
    }
};
