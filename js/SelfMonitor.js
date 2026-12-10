/**
 * SelfMonitor.js — イヤホンで自分の声を聞く (2026-12-10 から。FaceVoice Studio だけで使う)
 *
 * - マイクの音を、そのまま出力 (イヤホン) に返す。処理はブラウザの中だけ (音はどこにも送らない)。
 * - ハウリングを防ぐため、オンにする前に、小さな確認音 (0.5 秒、300 Hz → 4 kHz のスイープ) を出力に流し、
 *   その音がマイクに入るか (= スピーカーから出ているか) を調べる (checkOutput)。
 *   確認音の波形とマイクの音の相互相関のピークから、出力 → マイクの回り込みの大きさ (dB) を求め、
 *     'speaker': はっきりしたピークがある (回り込みが -60 dB 以上)。スピーカーから出ているとみなし、オンにしない
 *     'noisy'  : まわりの音が大きくて、確かめられない。オンにしない
 *     'ok'     : 回り込みが見つからない (イヤホン)
 *     'silent' : マイクの音がまったく届いていない (切れている・音量 0)。確かめられないので、オンにしない
 * - 聞いている間も、ハウリングの兆しを見張る (Monitor・HowlDetector)。兆しは2つ:
 *     1つの周波数だけが目立つ音が 0.3 秒続く (ふつうのハウリング) /
 *     返している音がリミッターの近くまで大きい状態が 0.3 秒続く (回り込みがとても大きく、いろいろな周波数で鳴るとき)。
 *   兆しを見つけたら、いったん音を止めて、その音が消えるか確かめる。消えたら (出力から回り込んでいた) 止めたままにして
 *   onHowl を呼ぶ。消えなければ (声そのもの)、音をもどす。
 * - 出力の手前に、なめらかに頭打ちにする部品 (WaveShaper、tanh、-10 dBFS) を入れて、急に大きな音が耳に届かないようにする
 *   (DynamicsCompressor は小さな音まで自動で持ち上げる (メイクアップゲイン) ので使わない)。
 *
 * window.SelfMonitor = { makeProbe, analyzeLoopback, judgeLoopback, checkOutput, HowlDetector, Monitor }
 */
window.SelfMonitor = (function () {
    'use strict';

    const PROBE = { durSec: 0.5, f0: 300, f1: 4000, amp: 0.1 };
    const JUDGE = { coupledDb: -60, minRatio: 8, maxNoiseDb: -58 };

    /** 確認音: f0 → f1 Hz の指数スイープ (はじめと終わりを 20 ms でなめらかにする) */
    function makeProbe(sampleRate, opts = {}) {
        const o = Object.assign({}, PROBE, opts);
        const n = Math.round(o.durSec * sampleRate);
        const x = new Float32Array(n);
        const k = Math.log(o.f1 / o.f0);
        const fade = Math.max(1, Math.round(0.02 * sampleRate));
        for (let i = 0; i < n; i++) {
            const t = i / sampleRate;
            const ph = 2 * Math.PI * o.f0 * o.durSec / k * (Math.exp(t / o.durSec * k) - 1);
            const w = i < fade ? 0.5 - 0.5 * Math.cos(Math.PI * i / fade)
                : i >= n - fade ? 0.5 - 0.5 * Math.cos(Math.PI * (n - 1 - i) / fade) : 1;
            x[i] = o.amp * w * Math.sin(ph);
        }
        return x;
    }

    /** 基数 2 の FFT (その場で書きかえる)。inverse のときは 1/n もかける */
    function fft(re, im, inverse) {
        const n = re.length;
        for (let i = 1, j = 0; i < n; i++) {
            let bit = n >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) {
                let t = re[i]; re[i] = re[j]; re[j] = t;
                t = im[i]; im[i] = im[j]; im[j] = t;
            }
        }
        for (let len = 2; len <= n; len <<= 1) {
            const half = len >> 1;
            const ang = (inverse ? 2 : -2) * Math.PI / len;
            for (let j = 0; j < half; j++) {
                const wr = Math.cos(ang * j), wi = Math.sin(ang * j);
                for (let i = j; i < n; i += len) {
                    const b = i + half;
                    const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
                    re[b] = re[i] - xr; im[b] = im[i] - xi;
                    re[i] += xr; im[i] += xi;
                }
            }
        }
        if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
    }

    /**
     * 確認音 (probe) と、そのあいだのマイクの音 (rec) の相互相関から、出力 → マイクの回り込みを求める。
     * @returns {gainDb, noiseDb, ratio, lagSec} | null
     *   gainDb : 相互相関のピーク ÷ 確認音のエネルギー (0 dB = 確認音と同じ大きさでマイクに入った)
     *   noiseDb: ピークのまわり (±10 ms) 以外の、相互相関のばらつき (|値| の中央値 ÷ 0.6745) を同じ目盛りで
     *   ratio  : ピーク ÷ ばらつき (はっきりしたピークかどうか)
     *   lagSec : ピークの位置 (録音の先頭から)
     */
    function analyzeLoopback(probe, rec, sampleRate) {
        const nx = probe ? probe.length : 0, ny = rec ? rec.length : 0;
        if (!nx || ny < nx) return null;
        let N = 1;
        while (N < nx + ny) N <<= 1;
        const ar = new Float64Array(N), ai = new Float64Array(N), br = new Float64Array(N), bi = new Float64Array(N);
        for (let i = 0; i < ny; i++) ar[i] = rec[i];
        let ex = 0;
        for (let i = 0; i < nx; i++) { br[i] = probe[i]; ex += probe[i] * probe[i]; }
        if (!(ex > 0)) return null;
        fft(ar, ai, false);
        fft(br, bi, false);
        for (let k = 0; k < N; k++) { // A × conj(B)
            const r = ar[k] * br[k] + ai[k] * bi[k];
            const i = ai[k] * br[k] - ar[k] * bi[k];
            ar[k] = r; ai[k] = i;
        }
        fft(ar, ai, true);
        // ずれ l: rec[n + l] ≈ g × probe[n]。確認音の半分以上が録音に入っている位置まで調べる
        const L = ny - Math.floor(nx / 2);
        const g = new Float64Array(L);
        let best = 0, bl = 0;
        for (let l = 0; l < L; l++) {
            const v = Math.abs(ar[l]) / ex;
            g[l] = v;
            if (v > best) { best = v; bl = l; }
        }
        const guard = Math.round(0.01 * sampleRate);
        const rest = [];
        for (let l = 0; l < L; l++) if (Math.abs(l - bl) > guard) rest.push(g[l]);
        rest.sort((p, q) => p - q);
        const sigma = rest.length ? rest[rest.length >> 1] / 0.6745 : 0;
        const db = (v) => 20 * Math.log10(Math.max(v, 1e-12));
        return { gainDb: db(best), noiseDb: db(sigma), ratio: sigma > 0 ? best / sigma : Infinity, lagSec: bl / sampleRate };
    }

    /** analyzeLoopback の結果から 'speaker' / 'noisy' / 'ok' (結果がないときは 'error') */
    function judgeLoopback(m, opts = {}) {
        if (!m) return 'error';
        const o = Object.assign({}, JUDGE, opts);
        if (m.gainDb >= o.coupledDb && m.ratio >= o.minRatio) return 'speaker';
        if (m.noiseDb > o.maxNoiseDb) return 'noisy';
        return 'ok';
    }

    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    /** 録った音の大きさ (dBFS RMS) */
    function rmsDb(x) {
        let e = 0;
        for (let i = 0; i < x.length; i++) e += x[i] * x[i];
        return 10 * Math.log10(e / Math.max(1, x.length) + 1e-30);
    }

    /**
     * 確認音を出力に流して、マイクに入るかを調べる (約 1.6 秒)。
     * @param ctx     AudioContext (マイクの入力と同じもの。確認音も、聞くときの音も、この出力から出る)
     * @param source  マイクの MediaStreamAudioSourceNode
     * @returns Promise<{result: 'ok'|'speaker'|'noisy'|'silent'|'error', m}>
     *   音が止まっている (AudioContext が動いていない)・録れた音が確認音より短いときは 'error'
     */
    async function checkOutput(ctx, source, opts = {}) {
        const Rec = opts.Recorder || window.PcmRecorder;
        const sr = ctx.sampleRate;
        const probe = makeProbe(sr);
        let rec = null, src = null;
        try {
            if (ctx.state !== 'running') { try { await ctx.resume(); } catch (e) { /* 下で調べる */ } }
            if (ctx.state !== 'running') return { result: 'error', m: null }; // 確認音が鳴らないので、確かめられない
            rec = new Rec(ctx, source, { maxSeconds: 6 });
            await rec.init();
            await rec.start();
            await wait(200); // 確認音の前のまわりの音も録る
            const buf = ctx.createBuffer(1, probe.length, sr);
            buf.getChannelData(0).set(probe);
            src = ctx.createBufferSource();
            src.buffer = buf;
            src.connect(ctx.destination);
            src.start();
            await wait(probe.length / sr * 1000 + 900); // Bluetooth などの遅れも入るように
            const r = await rec.stop();
            if (!r || !r.samples || r.samples.length < probe.length) return { result: 'error', m: null };
            // まったくの無音 (-120 dBFS より小さい): マイクが切れている。ふつうのマイクには、かならず小さな雑音がある
            if (rmsDb(r.samples) < -120) return { result: 'silent', m: null };
            const m = analyzeLoopback(probe, r.samples, sr);
            return { result: judgeLoopback(m, opts.judge), m };
        } catch (e) {
            console.warn('SelfMonitor.checkOutput', e);
            return { result: 'error', m: null };
        } finally {
            if (src) { try { src.disconnect(); } catch (e) { /* noop */ } }
            if (rec) rec.dispose();
        }
    }

    /**
     * ハウリングの兆しを見つける。50 ms ごとに、AnalyserNode のスペクトル (dB)、マイクの音の大きさ inDb (dBFS RMS)、
     * 返している音の大きさ outDb (= inDb + 返すときの利得。リミッターの前) を渡す。
     *  - 'tone': 150 Hz〜6 kHz でいちばん強い山が、ほかのどの山 (±4 本より外) よりも domDb 以上強く、
     *            周波数がほとんど動かない (山の頂点を補間した周波数のゆれ stableHz 以内) まま persistMs 続いた
     *            (ハウリングの音は周波数がとても安定している。人の声はゆらぐので、ふつうは当たらない)
     *  - 'loud': outDb が loudOutDb 以上 (リミッターの近く) で、大きさがほとんど変わらない (ゆれ steadyDb 以内) まま
     *            persistMs 続いた (話し声は音節ごとに大きさが変わるので、ふつうは当たらない)
     * どちらかで 'suspect' を返す (呼んだ側は音を止める)。止めてから settleMs 〜 testMs の間に、その音
     * ('tone' はその山、'loud' はマイクの音の大きさ) が dropDb 以上小さくなったら 'howl' (出力から回り込んでいた)。
     * 小さくならなければ 'clear' (声そのもの。呼んだ側は音をもどす)。同じ兆しは ignoreMs のあいだ見ない
     */
    class HowlDetector {
        constructor(sampleRate, fftSize, opts = {}) {
            this.binHz = sampleRate / fftSize;
            this.lo = Math.max(1, Math.ceil(150 / this.binHz));
            this.hi = Math.min(fftSize / 2 - 1, Math.floor(6000 / this.binHz));
            this.o = Object.assign({
                levelDb: -70, domDb: 20, stableHz: 1.5, loudOutDb: -14, steadyDb: 6, persistMs: 300,
                settleMs: 100, testMs: 700, dropDb: 10, loudDropDb: 12, ignoreMs: 4000
            }, opts);
            this.reset();
        }
        reset() {
            this.state = 'watch';
            this.cand = null;
            this.loud = null;
            this.test = null;
            this.ignore = [];
            this.loudIgnoreUntil = -Infinity;
        }
        _peakAround(db, k0) {
            let p = -Infinity;
            for (let k = Math.max(this.lo, k0 - 2); k <= Math.min(this.hi, k0 + 2); k++) if (db[k] > p) p = db[k];
            return p;
        }
        _suspect(kind, k, p0, tMs) {
            this.state = 'test';
            this.test = { kind, k, p0, t0: tMs, minP: Infinity };
            this.cand = null;
            this.loud = null;
            return 'suspect';
        }
        /** @returns 'suspect' | 'howl' | 'clear' | null */
        step(db, tMs, inDb = -Infinity, outDb = -Infinity) {
            const o = this.o;
            if (this.state === 'howl') return null;
            if (this.state === 'test') {
                const t = this.test;
                const p = t.kind === 'tone' ? this._peakAround(db, t.k) : inDb;
                const dt = tMs - t.t0;
                if (dt >= o.settleMs && p < t.minP) t.minP = p;
                if (t.minP <= t.p0 - (t.kind === 'tone' ? o.dropDb : o.loudDropDb)) { this.state = 'howl'; return 'howl'; }
                if (dt >= o.testMs) {
                    if (t.kind === 'tone') this.ignore.push({ k: t.k, until: tMs + o.ignoreMs });
                    else this.loudIgnoreUntil = tMs + o.ignoreMs;
                    this.state = 'watch';
                    this.test = null;
                    return 'clear';
                }
                return null;
            }
            // 返している音が、リミッターの近くまで大きいまま
            if (outDb >= o.loudOutDb && tMs >= this.loudIgnoreUntil) {
                if (!this.loud) this.loud = { t0: tMs, lo: inDb, hi: inDb };
                this.loud.lo = Math.min(this.loud.lo, inDb);
                this.loud.hi = Math.max(this.loud.hi, inDb);
                if (this.loud.hi - this.loud.lo > o.steadyDb) this.loud = { t0: tMs, lo: inDb, hi: inDb };
                if (tMs - this.loud.t0 >= o.persistMs) return this._suspect('loud', -1, this.loud.lo, tMs);
            } else this.loud = null;
            // 1つの周波数だけが目立つ音
            let kp = this.lo, pp = -Infinity;
            for (let k = this.lo; k <= this.hi; k++) if (db[k] > pp) { pp = db[k]; kp = k; }
            this.ignore = this.ignore.filter(x => x.until > tMs);
            if (!(pp >= o.levelDb) || this.ignore.some(x => Math.abs(x.k - kp) <= 3)) { this.cand = null; return null; }
            let second = -Infinity;
            for (let k = this.lo; k <= this.hi; k++) if (Math.abs(k - kp) > 4 && db[k] > second) second = db[k];
            if (pp - second < o.domDb) { this.cand = null; return null; }
            // 山の頂点の周波数 (となりの2本との放物線で補間)
            const a = db[kp - 1], b = db[kp], c = db[kp + 1];
            const den = a - 2 * b + c;
            const f = (kp + (isFinite(den) && den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0)) * this.binHz;
            const cd = this.cand;
            if (cd && Math.abs(cd.k - kp) <= 2 && Math.max(cd.fHi, f) - Math.min(cd.fLo, f) <= o.stableHz) {
                cd.k = kp; cd.fLo = Math.min(cd.fLo, f); cd.fHi = Math.max(cd.fHi, f);
            } else this.cand = { k: kp, t0: tMs, fLo: f, fHi: f };
            if (tMs - this.cand.t0 >= o.persistMs) return this._suspect('tone', kp, pp, tMs);
            return null;
        }
    }

    /**
     * マイクの音を出力に返す。attach(source) で聞きはじめ、detach() で止める (マイクを取り直したら、また attach する)。
     * ハウリングを見つけたら、自分で止めて onHowl() を呼ぶ
     */
    class Monitor {
        constructor(ctx, opts = {}) {
            this.ctx = ctx;
            this.gainDb = opts.gainDb || 0;
            this.onHowl = opts.onHowl || null;
            this.gain = ctx.createGain();
            this.gain.gain.value = 0;
            // リミッター: -10 dBFS でなめらかに頭打ちにする (それより十分小さい音は、そのまま通す。遅れはない)
            const lim = ctx.createWaveShaper();
            const n = 4097, curve = new Float32Array(n), ceil = Math.pow(10, -10 / 20);
            for (let i = 0; i < n; i++) curve[i] = ceil * Math.tanh(((i / (n - 1)) * 2 - 1) / ceil);
            lim.curve = curve;
            lim.oversample = 'none';
            this.limiter = lim;
            this.gain.connect(lim);
            lim.connect(ctx.destination);
            this.analyser = ctx.createAnalyser();
            this.analyser.fftSize = 4096;
            this.analyser.smoothingTimeConstant = 0;
            this.spec = new Float32Array(this.analyser.frequencyBinCount);
            this.wave = new Float32Array(this.analyser.fftSize);
            this.det = new HowlDetector(ctx.sampleRate, this.analyser.fftSize, opts.detector);
            this.source = null;
            this.timer = null;
            this.muted = false;
        }
        get active() { return !!this.source; }
        _ramp() {
            const target = this.muted ? 0 : Math.pow(10, this.gainDb / 20);
            const g = this.gain.gain, t = this.ctx.currentTime;
            try {
                g.cancelScheduledValues(t);
                g.setValueAtTime(g.value, t);
                g.linearRampToValueAtTime(target, t + 0.03);
            } catch (e) { g.value = target; }
        }
        attach(source) {
            if (!source || this.source === source) return;
            this.detach();
            this.source = source;
            source.connect(this.gain);
            source.connect(this.analyser);
            this.det.reset();
            this.muted = false;
            this._ramp();
            this.timer = setInterval(() => this._tick(), 50);
        }
        detach() {
            if (this.timer) { clearInterval(this.timer); this.timer = null; }
            try { this.gain.gain.cancelScheduledValues(this.ctx.currentTime); } catch (e) { /* noop */ }
            this.gain.gain.value = 0;
            if (!this.source) return;
            try { this.source.disconnect(this.gain); } catch (e) { /* もう外れている */ }
            try { this.source.disconnect(this.analyser); } catch (e) { /* もう外れている */ }
            this.source = null;
        }
        setGainDb(db) {
            this.gainDb = db;
            if (this.source) this._ramp();
        }
        dispose() {
            this.detach();
            try { this.gain.disconnect(); } catch (e) { /* noop */ }
            try { this.limiter.disconnect(); } catch (e) { /* noop */ }
        }
        _tick() {
            if (!this.source) return;
            if (this.ctx.state !== 'running') { this.det.cand = null; return; } // 止まっている間のスペクトルは古い
            this.analyser.getFloatFrequencyData(this.spec);
            this.analyser.getFloatTimeDomainData(this.wave);
            let e = 0;
            for (let i = 0; i < this.wave.length; i++) e += this.wave[i] * this.wave[i];
            const inDb = 10 * Math.log10(e / this.wave.length + 1e-20);
            const ev = this.det.step(this.spec, performance.now(), inDb, inDb + this.gainDb);
            if (ev === 'suspect') { this.muted = true; this._ramp(); }
            else if (ev === 'clear') { this.muted = false; this._ramp(); }
            else if (ev === 'howl') {
                const cb = this.onHowl;
                this.detach();
                if (cb) cb();
            }
        }
    }

    return { makeProbe, analyzeLoopback, judgeLoopback, checkOutput, HowlDetector, Monitor, PROBE, JUDGE };
})();
