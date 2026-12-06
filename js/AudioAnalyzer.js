/**
 * AudioAnalyzer
 * Handles Web Audio API for spectrum, waveform, pitch, formants and offline speech analysis.
 * Exported as global class for non-module usage
 *
 * 解析アルゴリズム (ALGO_VERSION 2)
 *  - フォルマント: LPC (FormantLPC.js)。有声フレームのみ。FormantLPC が無いページでは従来のピーク法 (相対ゲート付き)
 *  - ピッチ: 2段ローパス (約 12 kHz へ間引き → 2 kHz) + YIN。谷の深さは放物線補間した値で判定し、
 *           60〜1100 Hz (話し声〜歌の高音) を扱う
 *  - 発話速度: スペクトル変化 (spectral flux) のピークを数え、1モーラあたりの平均ピーク数で割って推定
 *  - 長期平均スペクトル・スペクトル重心: 発話区間のフレームだけで平均
 *  - 録音品質: 雑音レベル、S/N、音割れ、声の大きさを判定
 */
window.AudioAnalyzer = class AudioAnalyzer {
    constructor() {
        this.ctx = null;
        this.analyser = null;
        this.source = null;
        this.dataArray = null;
        this.waveArray = null;
        this.bufferLength = 0;
        this.sampleRate = 44100;

        // LTAS (Long-Term Average Spectrum)
        this.ltasSum = null;
        this.ltasCount = 0;

        // Formant History (smooth)
        this.lastFormants = { F1: 0, F2: 0 };
        this._formantHistory = [];

        // Pitch (F0) Detection
        this.floatTimeData = null;
        this.lastPitch = { hz: 0, confidence: 0 };
        this._pitchHistory = [];
        this.pitchMinHz = 60;
        this.pitchMaxHz = 1100;

        // 声とみなす最小の大きさ。ページごとに下げられる (スマホのように、声が小さく録音される機器のため)。
        // 既定の値は、これまでと同じ
        this.minPitchRms = 0.005;   // ピッチ検出 (2 kHz 以下の帯域の RMS)。約 -46 dBFS
        this.minFormantRms = 0.003; // リアルタイムのフォルマント推定。約 -50 dBFS
        this.quietDb = { poor: -45, fair: -38 }; // 録音品質で「声が小さい」とする境目 (発話区間の中央値, dBFS)
        // 声の高さの拾いやすさ。ページごとに変えられる (既定の値は、これまでと同じ)
        //  - yinFallbackMax: YIN の谷が 0.15 より浅いとき、いちばん深い谷がこれより深ければ、声の高さとして使う
        //    (大きくすると、かすれた声・小さい声の高さも拾うが、雑音を声と取り違えやすくなる)
        //  - pitchGateDb: 録音全体で見て、声の大きさ (95% 点) よりこれだけ小さいフレームは、声の高さを探さない
        this.yinFallbackMax = 0.3;
        this.pitchGateDb = 22;

        // 発話速度の推定: 1モーラあたりのスペクトル変化ピーク数 (音声合成9声で校正した既定値)
        this.nucleiPerMora = 0.8;

        // Peak Detection for Timing Mode
        this.isPeak = false;
        this.currentVolume = 0;
    }

    static get ALGO_VERSION() { return 2; }

    /** 暗騒音として扱う下限 (dBFS)。16bit の録音で区別できる、いちばん静かな大きさの目安 */
    static get MIN_FLOOR_DB() { return -90; }

    /**
     * リアルタイム分析に使う AnalyserNode の長さ。約 43ms ぶんの波形を確保する
     * (96kHz や 192kHz で動くオーディオ機器でも、低い声の周期が入るようにする)
     */
    static fftSizeFor(sampleRate) {
        let size = 2048;
        while (size < 32768 && size / sampleRate < 0.04) size *= 2;
        return size;
    }

    /** マイクの入力につなぐ。つなげたら true、できなかったら false を返す */
    async init(stream) {
        try {
            // ファイル分析などで作成済みの AudioContext があれば使い回す
            if (!this.ctx || this.ctx.state === 'closed') {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                this.ctx = new AudioContext();
            }
            if (this.ctx.state !== 'running') {
                try { await this.ctx.resume(); } catch (e) { /* ユーザー操作後に再開される */ }
            }
            this.sampleRate = this.ctx.sampleRate;
            // マイクを取り直したときは、前の入力の接続を外す
            if (this.source) {
                try { this.source.disconnect(); } catch (e) { /* noop */ }
                this.source = null;
            }

            this.analyser = this.ctx.createAnalyser();
            this.analyser.fftSize = AudioAnalyzer.fftSizeFor(this.sampleRate);
            this.bufferLength = this.analyser.frequencyBinCount;
            this.dataArray = new Uint8Array(this.bufferLength);
            // 波形は、スペクトルとは別の入れ物に入れる (同じ入れ物だと、あとから取ったほうで上書きされる)
            this.waveArray = new Uint8Array(this.bufferLength);
            this.floatTimeData = new Float32Array(this.analyser.fftSize);

            this.source = this.ctx.createMediaStreamSource(stream);
            this.source.connect(this.analyser);

            // Init LTAS array
            this.ltasSum = new Float32Array(this.bufferLength).fill(0);
            this.ltasCount = 0;

            console.log("AudioAnalyzer Initialized");
            return true;
        } catch (e) {
            console.error("Audio Context Init Error", e);
            return false;
        }
    }

    getFrequencyData() {
        if (!this.analyser) return new Uint8Array(0);
        this.analyser.getByteFrequencyData(this.dataArray);
        this.updateLTAS(this.dataArray);
        return this.dataArray;
    }

    getWaveformData() {
        if (!this.analyser) return new Uint8Array(0);
        this.analyser.getByteTimeDomainData(this.waveArray);
        this.detectPeak(this.waveArray);
        return this.waveArray;
    }

    detectPeak(waveData) {
        let max = 0;
        for (let i = 0; i < waveData.length; i++) {
            const diff = Math.abs(waveData[i] - 128); // 128 is zero level in ByteTimeDomainData
            if (diff > max) max = diff;
        }
        // Simple threshold for piano attack (can be adjusted)
        this.isPeak = max > 25;
        this.currentVolume = max;
    }

    updateLTAS(currentSpectrum) {
        if (!this.ltasSum) return;
        for (let i = 0; i < this.bufferLength; i++) {
            this.ltasSum[i] += currentSpectrum[i];
        }
        this.ltasCount++;
    }

    getFloatWaveformData() {
        if (!this.analyser || !this.floatTimeData) return new Float32Array(0);
        this.analyser.getFloatTimeDomainData(this.floatTimeData);
        return this.floatTimeData;
    }

    /** 現在の入力レベル (dBFS)。RMS とピーク */
    getInputLevel() {
        const buf = this.getFloatWaveformData();
        if (!buf.length) return { rmsDb: -120, peakDb: -120 };
        let sq = 0, pk = 0;
        for (let i = 0; i < buf.length; i++) {
            const v = buf[i];
            sq += v * v;
            const a = v < 0 ? -v : v;
            if (a > pk) pk = a;
        }
        return {
            rmsDb: 20 * Math.log10(Math.sqrt(sq / buf.length) + 1e-9),
            peakDb: 20 * Math.log10(pk + 1e-9)
        };
    }

    /**
     * リアルタイムのフォルマント推定 (F1, F2)。
     * LPC を使い、無音や無声のときは直前の値を保持する。
     */
    estimateFormants() {
        if (!this.analyser) return this.lastFormants;
        if (!window.FormantLPC) {
            // FormantLPC.js を読み込んでいないページ向けの従来方式
            if (!this.dataArray) return { F1: 0, F2: 0 };
            return this._calculateFormantsFromSpectrum(this.dataArray, this.sampleRate, this.bufferLength);
        }
        const buf = this.getFloatWaveformData();
        let sq = 0;
        for (let i = 0; i < buf.length; i++) sq += buf[i] * buf[i];
        const rms = Math.sqrt(sq / Math.max(1, buf.length));
        if (rms < this.minFormantRms) return this.lastFormants;
        const pitch = this._yinFromBuffer(buf, this.sampleRate);
        if (!(pitch.hz > 0 && pitch.confidence >= 0.5)) return this.lastFormants;
        const fm = window.FormantLPC.estimateBuffer(buf, this.sampleRate);
        if (!fm) return this.lastFormants;
        // 直近5回の中央値で平滑化
        this._formantHistory.push(fm);
        if (this._formantHistory.length > 5) this._formantHistory.shift();
        const med = (key) => {
            const s = this._formantHistory.map(f => f[key]).sort((a, b) => a - b);
            return s[Math.floor(s.length / 2)];
        };
        this.lastFormants = { F1: med('F1'), F2: med('F2') };
        return this.lastFormants;
    }

    // ============================================================
    //  Pitch (F0) Detection - YIN法
    // ============================================================

    /**
     * リアルタイムのピッチ推定。中央値フィルタ+EMAでオクターブ跳びを抑制。
     * 無声区間では hz を保持しつつ confidence のみ減衰させる。
     * @returns {hz, confidence}
     */
    estimatePitch() {
        if (!this.analyser) return this.lastPitch;
        const { hz, confidence } = this._yinFromBuffer(this.getFloatWaveformData(), this.sampleRate);

        const CONF_MIN = 0.5;
        if (hz > 0 && confidence >= CONF_MIN) {
            this._pitchHistory.push(hz);
            if (this._pitchHistory.length > 5) this._pitchHistory.shift();
            const sorted = [...this._pitchHistory].sort((a, b) => a - b);
            const median = sorted[Math.floor(sorted.length / 2)];
            const alpha = 0.6;
            this.lastPitch.hz = this.lastPitch.hz > 0
                ? this.lastPitch.hz * alpha + median * (1 - alpha)
                : median;
            this.lastPitch.confidence = confidence;
        } else {
            this.lastPitch.confidence *= 0.85;
        }
        return this.lastPitch;
    }

    /**
     * いまの声の高さを、ならさずに測る。estimatePitch は前の値を引きずるので (前の練習の最後の高さも残る)、
     * 抑揚なぞりのように、動きをすぐに追うときはこちらを使う。
     */
    measurePitch() {
        if (!this.analyser) return { hz: -1, confidence: 0, rms: 0 };
        return this._yinFromBuffer(this.getFloatWaveformData(), this.sampleRate);
    }

    _yinFromBuffer(buf, sampleRate) {
        const { dec, dsr } = this._pitchFrontEnd(buf, sampleRate);
        const n = Math.min(dec.length, 512);
        return this._yinPitch(dec.subarray(dec.length - n), dsr, this.pitchMinHz, this.pitchMaxHz);
    }

    // 旧実装の 1/4 ダウンサンプリング (互換のため残す)
    _decimate4(buf) {
        const out = new Float32Array(Math.floor(buf.length / 4));
        for (let i = 0; i < out.length; i++) {
            const k = i * 4;
            out[i] = (buf[k] + buf[k + 1] + buf[k + 2] + buf[k + 3]) * 0.25;
        }
        return out;
    }

    static _fir(taps, cutoffNorm) {
        const key = taps + ':' + cutoffNorm.toFixed(5);
        AudioAnalyzer._firCache = AudioAnalyzer._firCache || new Map();
        if (AudioAnalyzer._firCache.has(key)) return AudioAnalyzer._firCache.get(key);
        const h = new Float32Array(taps), M = (taps - 1) / 2;
        let sum = 0;
        for (let i = 0; i < taps; i++) {
            const k = i - M;
            const s = k === 0 ? 2 * cutoffNorm : Math.sin(2 * Math.PI * cutoffNorm * k) / (Math.PI * k);
            h[i] = s * (0.42 - 0.5 * Math.cos(2 * Math.PI * i / (taps - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (taps - 1)));
            sum += h[i];
        }
        for (let i = 0; i < taps; i++) h[i] /= sum;
        AudioAnalyzer._firCache.set(key, h);
        return h;
    }

    static _filter(x, h, step = 1) {
        const taps = h.length, M = (taps - 1) >> 1;
        const n = Math.floor(x.length / step);
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const j0 = i * step - M;
            let s = 0;
            if (j0 >= 0 && j0 + taps <= x.length) {
                for (let k = 0; k < taps; k++) s += h[k] * x[j0 + k];
            } else {
                for (let k = 0; k < taps; k++) {
                    const j = j0 + k;
                    if (j >= 0 && j < x.length) s += h[k] * x[j];
                }
            }
            out[i] = s;
        }
        return out;
    }

    /**
     * ピッチ検出の前処理: 約 12 kHz へ間引き (アンチエイリアス付き) してから 2 kHz のローパス。
     * 高い声で周期がサンプルの整数倍にならないときも、谷がなまらず検出できる。
     */
    _pitchFrontEnd(x, sampleRate) {
        const factor = Math.max(1, Math.round(sampleRate / 12000));
        const dsr = sampleRate / factor;
        const stage1 = factor > 1 ? AudioAnalyzer._filter(x, AudioAnalyzer._fir(63, 0.45 / factor), factor) : Float32Array.from(x);
        const dec = AudioAnalyzer._filter(stage1, AudioAnalyzer._fir(63, 2000 / dsr), 1);
        return { dec, dsr };
    }

    /**
     * YIN法によるF0推定 (差分関数 + 累積平均正規化 + 絶対しきい値 + 放物線補間)。
     * しきい値の判定は補間した谷の深さで行い、周期の約数も確かめてオクターブ下の誤りを減らす。
     * @returns {hz, confidence, rms}  無声・無音時は hz = -1
     */
    _yinPitch(buf, sampleRate, minHz = 60, maxHz = 1100, threshold = 0.15) {
        const n = buf.length;
        if (n < 128) return { hz: -1, confidence: 0, rms: 0 };

        let sq = 0;
        for (let i = 0; i < n; i++) sq += buf[i] * buf[i];
        const rms = Math.sqrt(sq / n);
        if (rms < this.minPitchRms) return { hz: -1, confidence: 0, rms }; // 無音ゲート

        let maxTau = Math.min(Math.floor(sampleRate / minHz), n - 10);
        const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
        // バッファが短いときは、窓長 64 を確保できる範囲まで、検出できる最低音を引き上げる
        if (n - maxTau - 1 < 64) maxTau = n - 65;
        const W = n - maxTau - 1; // 全tauで同じ窓長を使う
        if (W < 64 || maxTau <= minTau + 2) return { hz: -1, confidence: 0, rms };

        // 差分関数 d(tau)
        const d = new Float32Array(maxTau + 2);
        for (let tau = 1; tau <= maxTau + 1; tau++) {
            let s = 0;
            for (let i = 0; i < W; i++) {
                const diff = buf[i] - buf[i + tau];
                s += diff * diff;
            }
            d[tau] = s;
        }

        // 累積平均正規化差分関数 (CMNDF)
        const cm = new Float32Array(maxTau + 2);
        cm[0] = 1;
        let runningSum = 0;
        for (let tau = 1; tau <= maxTau + 1; tau++) {
            runningSum += d[tau];
            cm[tau] = runningSum > 0 ? d[tau] * tau / runningSum : 1;
        }

        // 放物線補間した谷の位置と深さ
        const interp = (t) => {
            const s0 = cm[t - 1], s1 = cm[t], s2 = cm[t + 1];
            const den = s0 - 2 * s1 + s2;
            if (den <= 1e-12) return { tau: t, val: s1 };
            let off = (s0 - s2) / (2 * den);
            if (off > 0.5) off = 0.5;
            if (off < -0.5) off = -0.5;
            return { tau: t + off, val: Math.max(0, s1 - (s0 - s2) * off / 4) };
        };

        // 絶対しきい値法: しきい値を最初に下回った谷を採用 (オクターブ誤り対策)
        let est = null;
        for (let tau = minTau; tau < maxTau; tau++) {
            if (!(cm[tau] <= cm[tau - 1] && cm[tau] <= cm[tau + 1])) continue;
            const p = interp(tau);
            if (p.val < threshold) { est = p; break; }
        }
        if (!est) {
            // フォールバック: 大域最小がそれなりに深ければ弱い確信で採用
            let bestTau = -1, bestVal = Infinity;
            for (let tau = minTau; tau < maxTau; tau++) {
                if (cm[tau] < bestVal) { bestVal = cm[tau]; bestTau = tau; }
            }
            if (bestTau > 1 && bestVal < this.yinFallbackMax) est = interp(bestTau);
            else return { hz: -1, confidence: 0, rms };
        }

        // 周期の約数 (1/3, 1/2) にも十分深い谷があれば、そちらが本来の周期
        for (const k of [3, 2]) {
            const tk = est.tau / k;
            if (tk < minTau) continue;
            let best = null;
            for (let t = Math.max(2, Math.floor(tk - 1.5)); t <= Math.ceil(tk + 1.5) && t < maxTau; t++) {
                if (!(cm[t] <= cm[t - 1] && cm[t] <= cm[t + 1])) continue;
                const p = interp(t);
                if (!best || p.val < best.val) best = p;
            }
            if (best && best.val < 0.2 && best.val < est.val + 0.1) { est = best; break; }
        }

        return {
            hz: sampleRate / est.tau,
            confidence: Math.max(0, Math.min(1, 1 - est.val)),
            rms
        };
    }

    /**
     * オフラインのピッチ時系列。
     * @returns [{t: 秒, hz, confidence}]  無声フレームは hz = -1
     */
    _offlinePitch(audioBuffer) {
        const { dec, dsr } = this._pitchFrontEnd(audioBuffer.getChannelData(0), audioBuffer.sampleRate);
        const frameSize = 512, hop = Math.max(1, Math.round(dsr * 0.0213)); // 約21msごと
        // ピッチ検出に使う帯域 (2 kHz 以下) での音量が、その録音の声の大きさより 22 dB 以上小さい
        // フレームは無声とみなす。「さ」「し」のような摩擦音は高い帯域にしか力がなく、
        // この帯域ではハム音などの雑音だけが残って、雑音の周期を声の高さと取り違えるため
        const rmsDb = [];
        for (let i = 0; i + frameSize <= dec.length; i += hop) {
            let s = 0;
            for (let j = i; j < i + frameSize; j++) s += dec[j] * dec[j];
            rmsDb.push(10 * Math.log10(s / frameSize + 1e-20));
        }
        const sortedDb = [...rmsDb].sort((a, b) => a - b);
        const refDb = sortedDb.length ? sortedDb[Math.floor(0.95 * (sortedDb.length - 1))] : 0;
        const gateDb = refDb - this.pitchGateDb;
        const out = [];
        for (let i = 0, f = 0; i + frameSize <= dec.length; i += hop, f++) {
            if (rmsDb[f] < gateDb) { out.push({ t: i / dsr, hz: -1, confidence: 0 }); continue; }
            const { hz, confidence } = this._yinPitch(dec.subarray(i, i + frameSize), dsr, this.pitchMinHz, this.pitchMaxHz);
            out.push({ t: i / dsr, hz, confidence });
        }
        return out;
    }

    /** ピッチ時系列から「その時刻は有声か」を返す関数を作る */
    static voicedLookup(pitchSeries, confMin = 0.5) {
        if (!pitchSeries || pitchSeries.length < 2) return () => true;
        const dt = pitchSeries[1].t - pitchSeries[0].t || 0.02;
        // フレームは [t, t + 窓長] を覆うので、窓の中心で引く
        const half = 256 / 12000;
        return (tSec) => {
            const idx = Math.round((tSec - half - pitchSeries[0].t) / dt);
            const p = pitchSeries[Math.max(0, Math.min(pitchSeries.length - 1, idx))];
            return !!p && p.hz > 0 && p.confidence >= confMin;
        };
    }

    // ============================================================
    //  発話区間・ポーズ・発話速度・語尾の音量変化
    // ============================================================

    /**
     * 音量包絡から発話区間とポーズを検出し、発話速度と語尾の音量変化を推定する。
     * スピーチ/プレゼン練習向けの「間の取り方」「早口かどうか」「語尾が消えていないか」用。
     *
     * @param audioBuffer 解析対象
     * @param pitchSeries _offlinePitch の結果 (あれば音節の判定を有声区間に限定して精度を上げる)
     * @param opt.nucleiPerMora 1モーラあたりのピーク数 (個人の校正値があれば渡す)
     * @returns {
     *   ready, frameMs, env: Float32Array(dB), thresholdDb, floorDb, peakDb,
     *   segments: [{start, end, dur, tailDeltaDb}],  // 発話区間 (秒)
     *   pauses:   [{start, end, dur}],
     *   speechSec, pauseSec, spanSec, speechRatio,
     *   nuclei, moraEstimate,
     *   moraPerMin     // 間を除いた推定発話速度 (モーラ/分)
     *   speakingRate   // 間を含めた推定発話速度 (モーラ/分)
     *   tailDeltaDb, tailSampleCount            // 語尾の音量変化 (負 = 尻すぼみ)
     * }
     */
    _offlineSpeech(audioBuffer, pitchSeries = null, opt = {}) {
        const data = audioBuffer.getChannelData(0);
        const sr = audioBuffer.sampleRate;
        const hop = Math.max(1, Math.round(sr * 0.01));  // 10ms
        const win = Math.max(2, Math.round(sr * 0.025)); // 25ms
        const frameMs = (hop / sr) * 1000;

        // 破裂音の閉鎖 (50-100ms) は「間」ではないので、既定は200ms以上のみをポーズと見なす
        const MIN_PAUSE_MS = opt.minPauseMs || 200;
        const MIN_SPEECH_MS = opt.minSpeechMs || 120;

        const n = Math.floor((data.length - win) / hop) + 1;
        if (n < 10) return { ready: false };

        // 1. dB包絡
        //    フレームごとに平均 (直流成分) を引いてから音量を求める。
        //    マイクや録音機器によっては波形全体がわずかに片寄っており、
        //    そのままだと無音の区間も「音がある」ように見えて、声と背景を区別できなくなる
        const raw = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            let s = 0, m = 0;
            const o = i * hop;
            for (let j = 0; j < win; j++) { const v = data[o + j]; s += v * v; m += v; }
            const mean = m / win;
            raw[i] = 10 * Math.log10(Math.max(0, s / win - mean * mean) + 1e-20);
        }

        // 2. 平滑化 (±25ms の移動平均)
        const K = 2;
        const env = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            let s = 0, c = 0;
            for (let k = -K; k <= K; k++) {
                const j = i + k;
                if (j >= 0 && j < n) { s += raw[j]; c++; }
            }
            env[i] = s / c;
        }

        // 3. 暗騒音と発話レベルをパーセンタイルで推定し、しきい値を決める
        const sorted = Array.from(env).sort((a, b) => a - b);
        const pct = (q) => sorted[Math.floor(q * (sorted.length - 1))];
        //    暗騒音は下から2%の値で見積もる。声を伸ばし続ける練習のように無音が短い録音でも、
        //    前後のわずかな無音や子音の閉鎖から背景の大きさを拾える。
        //    完全な無音 (デジタルのゼロ) が混じっても判定が崩れないよう、声との差は 50dB までとする
        const peakDb = pct(0.95);
        const floorDb = Math.max(pct(0.02), peakDb - 50);
        if (peakDb - floorDb < 8) {
            // 無音のみ / 定常騒音のみで、発話と背景を区別できない
            return { ready: false, frameMs, env, floorDb, peakDb };
        }
        const range = peakDb - floorDb;
        const thHigh = floorDb + range * 0.35; // 発話の開始判定
        const thLow = floorDb + range * 0.22;  // 発話の終了判定 (ヒステリシス)

        // 4. ヒステリシス付きVAD
        const rawSegs = [];
        let inSpeech = false, segStart = 0;
        for (let i = 0; i < n; i++) {
            if (!inSpeech && env[i] >= thHigh) { inSpeech = true; segStart = i; }
            else if (inSpeech && env[i] < thLow) { inSpeech = false; rawSegs.push([segStart, i]); }
        }
        if (inSpeech) rawSegs.push([segStart, n - 1]);
        if (rawSegs.length === 0) return { ready: false, frameMs, env, floorDb, peakDb };

        // 5. 短すぎるポーズは発話としてつなぎ、短すぎる発話は雑音として捨てる
        const minPauseFrames = MIN_PAUSE_MS / frameMs;
        const merged = [rawSegs[0]];
        for (let i = 1; i < rawSegs.length; i++) {
            const prev = merged[merged.length - 1];
            if (rawSegs[i][0] - prev[1] < minPauseFrames) prev[1] = rawSegs[i][1];
            else merged.push(rawSegs[i]);
        }
        const minSpeechFrames = MIN_SPEECH_MS / frameMs;
        const kept = merged.filter(s => (s[1] - s[0]) >= minSpeechFrames);
        if (kept.length === 0) return { ready: false, frameMs, env, floorDb, peakDb };

        const toSec = (i) => (i * hop) / sr;

        // 6. 発話区間ごとの語尾の音量変化 (前半30% と 後半30% の平均dBの差)
        //    負の値が大きいほど「尻すぼみ」
        const segments = [];
        let tailSum = 0, tailCount = 0;
        for (const [a, b] of kept) {
            const len = b - a;
            const dur = toSec(len);
            let tailDeltaDb = null;
            if (dur >= 0.6) { // 短い相槌などは対象外
                const q = Math.max(1, Math.round(len * 0.3));
                let headS = 0, tailS = 0;
                for (let i = 0; i < q; i++) { headS += env[a + i]; tailS += env[b - 1 - i]; }
                tailDeltaDb = (tailS / q) - (headS / q);
                tailSum += tailDeltaDb;
                tailCount++;
            }
            segments.push({ start: toSec(a), end: toSec(b), dur, tailDeltaDb });
        }

        // 7. 発話区間にはさまれたポーズ
        const pauses = [];
        for (let i = 1; i < segments.length; i++) {
            const start = segments[i - 1].end, end = segments[i].start;
            if (end > start) pauses.push({ start, end, dur: end - start });
        }

        // 8. 発話速度の推定: スペクトル変化 (spectral flux) のピークを数える。
        //    モーラの境目ではスペクトルが変わるため、音量の山を数えるより取りこぼしが少ない。
        //    ピーク数 ÷ (1モーラあたりのピーク数) でモーラ数を推定する (ASRは使わない概算)
        const nuclei = this._countFluxPeaks(data, sr, segments);
        let ratio = opt.nucleiPerMora || this.nucleiPerMora || 0.8;
        if (!(ratio >= 0.4 && ratio <= 1.4)) ratio = 0.8; // 壊れた補正値は使わない
        const moraEstimate = nuclei / ratio;

        const speechSec = segments.reduce((s, x) => s + x.dur, 0);
        const pauseSec = pauses.reduce((s, x) => s + x.dur, 0);
        const spanSec = segments[segments.length - 1].end - segments[0].start;
        const totalSec = audioBuffer.duration || (n * hop / sr);

        return {
            ready: true,
            frameMs, env, thresholdDb: thHigh, thresholdLowDb: thLow, floorDb, peakDb,
            segments, pauses,
            speechSec, pauseSec, spanSec,
            speechRatio: totalSec > 0 ? speechSec / totalSec : 0,
            nuclei, moraEstimate, nucleiPerMora: ratio,
            moraPerMin: speechSec > 0.5 ? (moraEstimate / speechSec) * 60 : null,
            speakingRate: spanSec > 0.5 ? (moraEstimate / spanSec) * 60 : null,
            tailDeltaDb: tailCount > 0 ? tailSum / tailCount : null,
            tailSampleCount: tailCount
        };
    }

    /**
     * スペクトル変化のピーク数。100〜4000 Hz を 24 のメル帯域に分け、帯域ごとの dB の増加分を
     * 10 ms ごとに合計した曲線を ±10 ms で平滑化し、発話区間内で
     *  「区間の中央値の 1.3 倍以上」かつ「前のピークから 90 ms 以上」の山を数える。
     */
    _countFluxPeaks(data, sr, segments) {
        if (!segments || !segments.length) return 0;
        // 約 12 kHz に間引いてから分析 (100〜4000 Hz には十分)
        const factor = Math.max(1, Math.round(sr / 12000));
        const fs = sr / factor;
        const x = factor > 1 ? AudioAnalyzer._filter(data, AudioAnalyzer._fir(63, 0.45 / factor), factor) : data;
        const hop = Math.round(fs * 0.01), win = Math.round(fs * 0.025);
        let N = 256; while (N < win) N <<= 1;
        N = Math.max(N, Math.pow(2, Math.round(Math.log2(fs / 23.4)))); // 周波数分解能を約23Hzに揃える
        const fft = new SimpleFFT(N);
        const w = new Float32Array(N);
        for (let i = 0; i < win; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (win - 1));
        const nb = 24, fLo = 100, fHi = Math.min(4000, fs / 2 - 50);
        const mel = (f) => 2595 * Math.log10(1 + f / 700), imel = (m) => 700 * (Math.pow(10, m / 2595) - 1);
        const binHz = fs / N;
        const edges = [];
        for (let i = 0; i <= nb; i++) edges.push(imel(mel(fLo) + (mel(fHi) - mel(fLo)) * i / nb));
        const nF = Math.floor((x.length - win) / hop) + 1;
        if (nF < 3) return 0;
        const bands = new Float32Array(nF * nb), E = new Float32Array(nF);
        const fr = new Float32Array(N);
        for (let f = 0; f < nF; f++) {
            const o = f * hop;
            // フレームの平均 (直流成分) を引いてから窓をかける。直流が低い帯域に漏れ込むのを防ぐ
            let dc = 0;
            for (let j = 0; j < win; j++) dc += x[o + j];
            dc /= win;
            for (let j = 0; j < N; j++) fr[j] = j < win ? (x[o + j] - dc) * w[j] : 0;
            const sp = fft.calculateSpectrum(fr);
            let tot = 0;
            for (let b = 0; b < nb; b++) {
                let e = 0;
                const k0 = Math.floor(edges[b] / binHz), k1 = Math.ceil(edges[b + 1] / binHz);
                for (let k = k0; k < k1; k++) e += sp[k] * sp[k];
                bands[f * nb + b] = 10 * Math.log10(e + 1e-9);
                tot += e;
            }
            E[f] = 10 * Math.log10(tot + 1e-9);
        }
        let maxE = -Infinity;
        for (let f = 0; f < nF; f++) if (E[f] > maxE) maxE = E[f];
        const flux = new Float32Array(nF);
        for (let f = 1; f < nF; f++) {
            if (E[f] < maxE - 30) continue;
            let s = 0;
            for (let b = 0; b < nb; b++) {
                const dlt = bands[f * nb + b] - bands[(f - 1) * nb + b];
                if (dlt > 0) s += dlt;
            }
            flux[f] = s / nb;
        }
        const sm = new Float32Array(nF);
        for (let f = 0; f < nF; f++) {
            let s = 0, c = 0;
            for (let k = -1; k <= 1; k++) { const j = f + k; if (j >= 0 && j < nF) { s += flux[j]; c++; } }
            sm[f] = s / c;
        }
        const frameSec = hop / fs, minGap = 0.09 / frameSec;
        let count = 0;
        for (const seg of segments) {
            const a = Math.max(1, Math.round(seg.start / frameSec)), b = Math.min(nF - 2, Math.round(seg.end / frameSec));
            if (b <= a + 2) continue;
            const vals = Array.from(sm.subarray(a, b)).sort((p, q) => p - q);
            const med = vals[Math.floor(vals.length / 2)];
            let last = -Infinity;
            for (let i = a + 1; i < b; i++) {
                if (!(sm[i] >= sm[i - 1] && sm[i] > sm[i + 1])) continue;
                if (sm[i] < med * 1.3) continue;
                if (i - last < minGap) continue;
                count++;
                last = i;
            }
        }
        return count;
    }

    // 旧方式のフォルマント推定 (FormantLPC.js が無いページ向け)
    _calculateFormantsFromSpectrum(spectrum, sampleRate, bufferLength) {
        const nyquist = sampleRate / 2;
        const binSize = nyquist / bufferLength;

        let peaks = [];
        for (let i = 5; i < bufferLength - 2; i++) {
            if (spectrum[i] > spectrum[i - 1] && spectrum[i] > spectrum[i + 1] && spectrum[i] > 30) {
                peaks.push({ freq: i * binSize, mag: spectrum[i] });
            }
        }

        const p1 = peaks.filter(p => p.freq > 200 && p.freq < 1000).sort((a, b) => b.mag - a.mag)[0];
        let f1 = p1 ? p1.freq : this.lastFormants.F1;

        const p2 = peaks.filter(p => p.freq > 800 && p.freq < 3500 && p.freq > f1 + 200).sort((a, b) => b.mag - a.mag)[0];
        let f2 = p2 ? p2.freq : this.lastFormants.F2;

        const alpha = 0.8;
        this.lastFormants.F1 = this.lastFormants.F1 * alpha + f1 * (1 - alpha);
        this.lastFormants.F2 = this.lastFormants.F2 * alpha + f2 * (1 - alpha);

        return this.lastFormants;
    }

    /**
     * Offline Analysis of a Blob (録音ファイルなど)
     */
    async analyzeAudioBlob(audioBlob, opts = {}) {
        if (!this.ctx) {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            this.ctx = new AudioContext();
        }
        const arrayBuffer = await audioBlob.arrayBuffer();
        const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
        return this.analyzeAudioBuffer(audioBuffer, opts);
    }

    /** Float32Array のモノラル波形を直接分析する */
    async analyzeSamples(samples, sampleRate, opts = {}) {
        const buf = {
            sampleRate,
            length: samples.length,
            duration: samples.length / sampleRate,
            numberOfChannels: 1,
            getChannelData: () => samples
        };
        return this.analyzeAudioBuffer(buf, opts);
    }

    /**
     * AudioBuffer (または getChannelData/sampleRate/duration を持つオブジェクト) を分析する。
     * 複数チャンネルの場合は1チャンネル目を使う。
     */
    async analyzeAudioBuffer(audioBuffer, opts = {}) {
        const pitch = this._offlinePitch(audioBuffer);
        const speech = this._offlineSpeech(audioBuffer, pitch, opts);
        const segments = speech.ready ? speech.segments : null;
        // 声が小さいフレーム (話している区間の外や、区間内の短い途切れ) のピッチは無効にする。
        // 電源のハム音などの周期的な雑音が「声」と数えられ、抑揚の幅が大きく出るのを防ぐ。
        // 判定には、発話区間の終わりを決めるのと同じ音量のしきい値を使う
        if (segments && speech.env && speech.thresholdLowDb != null) {
            const half = 256 / 12000, env = speech.env, fr = speech.frameMs / 1000;
            for (const p of pitch) {
                const tc = p.t + half;
                const i = Math.round((tc - 0.0125) / fr);
                const e = env[Math.max(0, Math.min(env.length - 1, i))];
                let inside = false;
                for (const s of segments) {
                    if (tc >= s.start - 0.05 && tc <= s.end + 0.05) { inside = true; break; }
                }
                if (!inside || e < speech.thresholdLowDb) { p.hz = -1; p.confidence = 0; }
            }
        }
        const formants = await this._offlineFormants(audioBuffer, pitch);
        const { mag: ltas, power: ltasPower } = this._offlineLtasBoth(audioBuffer, segments);
        const ltasBands = this._computeLtasBands(ltas, audioBuffer.sampleRate, ltasPower);
        const centroid = await this._offlineCentroid(audioBuffer, segments);
        const rms = this._offlineRMS(audioBuffer);
        const pitchDetail = this._computePitchDetail(pitch, this._offlineHnr(audioBuffer, pitch));
        const rmsStats = this._computeRmsStats(speech);
        const quality = this._recordingQuality(audioBuffer, speech);

        return {
            algo: AudioAnalyzer.ALGO_VERSION,
            duration: audioBuffer.duration,
            sampleRate: audioBuffer.sampleRate,
            ltas: ltas,
            ltasBands: ltasBands,
            formants: formants,
            centroid: centroid,
            rms: rms,
            pitch: pitch,
            pitchDetail: pitchDetail,
            rmsStats: rmsStats,
            speech: speech,
            quality: quality
        };
    }

    /**
     * RMS包絡線 (音量の時系列)。タイムライン表示用。
     * @returns [{t: 秒, v: 0-1程度のRMS値}]
     */
    _offlineRMS(audioBuffer) {
        const data = audioBuffer.getChannelData(0);
        const hop = 1024;
        const out = [];
        for (let i = 0; i < data.length; i += hop) {
            const end = Math.min(i + hop, data.length);
            let sum = 0;
            for (let j = i; j < end; j++) sum += data[j] * data[j];
            out.push({ t: i / audioBuffer.sampleRate, v: Math.sqrt(sum / (end - i)) });
        }
        return out;
    }

    /** 発話区間 (秒) の配列から「そのサンプル区間は発話か」を返す判定を作る */
    static _segmentTest(segments, sampleRate) {
        if (!segments || !segments.length) return () => true;
        return (startSample, len) => {
            const t = (startSample + len / 2) / sampleRate;
            for (const s of segments) if (t >= s.start && t <= s.end) return true;
            return false;
        };
    }

    /** スペクトル重心 (0〜8 kHz)。発話区間があればそのフレームだけで平均する */
    async _offlineCentroid(audioBuffer, segments = null) {
        const channelData = audioBuffer.getChannelData(0);
        const fftSize = 2048;
        const hopSize = 1024;
        const sampleRate = audioBuffer.sampleRate;
        const binSize = sampleRate / fftSize;
        const kMax = Math.min(fftSize / 2, Math.floor(8000 / binSize));
        const inSpeech = AudioAnalyzer._segmentTest(segments, sampleRate);

        const fft = new SimpleFFT(fftSize);
        const windowFunc = new Float32Array(fftSize);
        for (let i = 0; i < fftSize; i++) windowFunc[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (fftSize - 1)));

        let totalCentroidSum = 0;
        let count = 0;
        const frame = new Float32Array(fftSize);

        for (let i = 0; i < channelData.length - fftSize; i += hopSize) {
            if (!inSpeech(i, fftSize)) continue;
            let dc = 0;
            for (let j = 0; j < fftSize; j++) dc += channelData[i + j];
            dc /= fftSize;
            for (let j = 0; j < fftSize; j++) frame[j] = (channelData[i + j] - dc) * windowFunc[j];
            const spectrum = fft.calculateSpectrum(frame);
            let num = 0, den = 0;
            for (let k = 1; k < kMax; k++) {
                num += k * binSize * spectrum[k];
                den += spectrum[k];
            }
            if (den > 1e-6) {
                totalCentroidSum += (num / den);
                count++;
            }
        }

        return count > 0 ? totalCentroidSum / count : 0;
    }

    /** 長期平均スペクトル。発話区間があればそのフレームだけで平均する */
    async _offlineLTAS(audioBuffer, segments = null) {
        return this._offlineLtasBoth(audioBuffer, segments).mag;
    }

    /**
     * 長時間平均スペクトルを、2通りの平均で求める。
     *   mag:   振幅の平均 (画面のグラフ用。これまでの _offlineLTAS と同じ)
     *   power: パワーの平均の平方根 (帯域のエネルギー比用。「さ」「し」のような、ときどきしか
     *          出ない強い音は、振幅の平均では小さく見積もられてしまう)
     */
    _offlineLtasBoth(audioBuffer, segments = null) {
        const channelData = audioBuffer.getChannelData(0);
        const fftSize = 2048;
        const hopSize = 1024;
        const inSpeech = AudioAnalyzer._segmentTest(segments, audioBuffer.sampleRate);

        const ltasSum = new Float32Array(fftSize / 2).fill(0);
        const powerSum = new Float64Array(fftSize / 2);
        let count = 0;

        const fft = new SimpleFFT(fftSize);
        const windowFunc = new Float32Array(fftSize);
        for (let i = 0; i < fftSize; i++) windowFunc[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (fftSize - 1)));
        const frame = new Float32Array(fftSize);

        for (let i = 0; i < channelData.length - fftSize; i += hopSize) {
            if (!inSpeech(i, fftSize)) continue;
            let dc = 0;
            for (let j = 0; j < fftSize; j++) dc += channelData[i + j];
            dc /= fftSize;
            for (let j = 0; j < fftSize; j++) frame[j] = (channelData[i + j] - dc) * windowFunc[j];
            const spectrum = fft.calculateSpectrum(frame);
            for (let k = 0; k < spectrum.length; k++) {
                ltasSum[k] += spectrum[k];
                powerSum[k] += spectrum[k] * spectrum[k];
            }
            count++;
        }

        if (count > 0) {
            for (let k = 0; k < ltasSum.length; k++) ltasSum[k] /= count;
        }
        const power = new Float32Array(ltasSum.length);
        if (count > 0) for (let k = 0; k < power.length; k++) power[k] = Math.sqrt(powerSum[k] / count);
        return { mag: ltasSum, power };
    }

    /**
     * フォルマント時系列。有声フレームだけを LPC で分析する。
     * @returns [{t, F1, F2, F3, B1, B2}]
     */
    async _offlineFormants(audioBuffer, pitchSeries = null) {
        const data = audioBuffer.getChannelData(0);
        const sr = audioBuffer.sampleRate;
        const pitch = pitchSeries || this._offlinePitch(audioBuffer);
        const isVoiced = AudioAnalyzer.voicedLookup(pitch, 0.5);
        if (window.FormantLPC) {
            return window.FormantLPC.track(data, sr, { isVoiced });
        }
        return this._offlineFormantsPeak(audioBuffer, isVoiced);
    }

    // FormantLPC.js が無いページ向けの従来方式 (音量のしきい値は最大フレームからの相対値)
    _offlineFormantsPeak(audioBuffer, isVoiced) {
        const channelData = audioBuffer.getChannelData(0);
        const fftSize = 2048;
        const hopSize = 2048;
        const fft = new SimpleFFT(fftSize);
        const windowFunc = new Float32Array(fftSize);
        for (let i = 0; i < fftSize; i++) windowFunc[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (fftSize - 1)));
        const binSize = audioBuffer.sampleRate / fftSize;
        const frames = [];
        let maxE = 0;
        for (let i = 0; i < channelData.length - fftSize; i += hopSize) {
            const frame = new Float32Array(fftSize);
            let e = 0;
            for (let j = 0; j < fftSize; j++) { frame[j] = channelData[i + j] * windowFunc[j]; e += frame[j] * frame[j]; }
            frames.push({ i, frame, e });
            if (e > maxE) maxE = e;
        }
        const formants = [];
        for (const { i, frame, e } of frames) {
            if (e < maxE * 1e-3) continue; // 最大から 30 dB 以内
            const t = (i + fftSize / 2) / audioBuffer.sampleRate;
            if (isVoiced && !isVoiced(t)) continue;
            const spectrum = fft.calculateSpectrum(frame);
            const peaks = [];
            for (let k = 5; k < spectrum.length - 2; k++) {
                if (spectrum[k] > spectrum[k - 1] && spectrum[k] > spectrum[k + 1]) peaks.push({ freq: k * binSize, mag: spectrum[k] });
            }
            const p1 = peaks.filter(p => p.freq > 200 && p.freq < 1100).sort((a, b) => b.mag - a.mag)[0];
            const f1 = p1 ? p1.freq : 0;
            const p2 = peaks.filter(p => p.freq > 700 && p.freq < 3300 && p.freq > f1 + 200).sort((a, b) => b.mag - a.mag)[0];
            const f2 = p2 ? p2.freq : 0;
            if (f1 > 0 && f2 > 0) formants.push({ t, F1: f1, F2: f2 });
        }
        return formants;
    }

    /**
     * 録音品質の判定。
     * @returns {level: 'good'|'fair'|'poor', floorDb, speechDb, snrDb, clipRatio, reasons: [文字列],
     *           codes: ['clip'|'snr'|'quiet'|'nospeech']}  codes は「よくない」と判定した原因
     */
    _recordingQuality(audioBuffer, speech) {
        const data = audioBuffer.getChannelData(0);
        let clipped = 0;
        for (let i = 0; i < data.length; i++) {
            const v = data[i];
            if (v >= 0.985 || v <= -0.985) clipped++;
        }
        const clipRatio = data.length ? clipped / data.length : 0;
        const reasons = [];
        const codes = [];
        let level = 'good';
        const worsen = (to) => {
            if (to === 'poor' || (to === 'fair' && level === 'good')) level = to;
        };

        if (!speech || !speech.ready) {
            return { level: 'poor', floorDb: speech ? speech.floorDb : null, speechDb: null, snrDb: null, clipRatio, reasons: ['声と、まわりの音を区別できませんでした'], codes: ['nospeech'] };
        }
        // 発話区間の中央値レベル
        const vals = [];
        const fr = speech.frameMs / 1000;
        for (const s of speech.segments) {
            for (let i = Math.round(s.start / fr); i < Math.round(s.end / fr) && i < speech.env.length; i++) vals.push(speech.env[i]);
        }
        vals.sort((a, b) => a - b);
        const speechDb = vals.length ? vals[Math.floor(vals.length / 2)] : speech.peakDb;
        // 無音区間がほとんど無い録音では 10% 点が発話を含むので、ポーズ区間があればその中央値を優先
        let floorDb = speech.floorDb;
        if (speech.pauses && speech.pauses.length) {
            const pv = [];
            for (const p of speech.pauses) {
                for (let i = Math.round(p.start / fr); i < Math.round(p.end / fr) && i < speech.env.length; i++) pv.push(speech.env[i]);
            }
            if (pv.length > 10) { pv.sort((a, b) => a - b); floorDb = Math.min(floorDb, pv[Math.floor(pv.length / 2)]); }
        }
        // 完全な無音 (雑音を消すマイクや、編集したファイルのゼロ) は、16bit の録音で測れる下限として扱う。
        // そのままだと「声とまわりの音の差」が 170dB のような、ありえない値になる
        floorDb = Math.max(floorDb, AudioAnalyzer.MIN_FLOOR_DB);
        const snrDb = speechDb - floorDb;

        if (clipRatio > 1e-3) { worsen('poor'); codes.push('clip'); reasons.push('音が割れています。マイクから少し離れるか、声を少し小さくしてください'); }
        else if (clipRatio > 1e-4) { worsen('fair'); reasons.push('ところどころ、音が割れています'); }
        if (snrDb < 15) { worsen('poor'); codes.push('snr'); reasons.push('まわりの音にくらべて、声が小さすぎます'); }
        else if (snrDb < 25) { worsen('fair'); reasons.push('まわりの音が、少し目立ちます'); }
        const quiet = this.quietDb || { poor: -45, fair: -38 };
        if (speechDb < quiet.poor) { worsen('poor'); codes.push('quiet'); reasons.push('声がとても小さく録音されています。マイクに近づいてください'); }
        else if (speechDb < quiet.fair) { worsen('fair'); reasons.push('声が少し小さく録音されています'); }

        return { level, floorDb, speechDb, snrDb, clipRatio, reasons, codes };
    }

    /**
     * LTAS 帯域エネルギー比と、履歴・2テイク比較用の 64分割正規化 dB 配列を求める。
     * @param ltas      振幅の平均 (64分割の配列に使う。画面のグラフと同じもの)
     * @param ltasPower パワーの平均の平方根 (帯域のエネルギー比に使う)
     * @returns { alphaRatioDb, singersBandDb, highBand4to8kDb, summary64 }
     */
    _computeLtasBands(ltas, sampleRate, ltasPower = null) {
        if (!ltas || !ltas.length || !(sampleRate > 0)) {
            return { alphaRatioDb: null, singersBandDb: null, highBand4to8kDb: null, summary64: null };
        }
        const nyquist = sampleRate / 2;
        const binHz = nyquist / ltas.length;
        const src = ltasPower && ltasPower.length === ltas.length ? ltasPower : ltas;
        const energy = (fLo, fHi) => {
            const hi = Math.min(nyquist, fHi);
            if (hi <= fLo) return 0;
            // 下の端は含み、上の端は含まない (となりの帯域と重ならないようにする)
            const k0 = Math.max(1, Math.ceil(fLo / binHz));
            const k1 = Math.min(src.length, Math.ceil(hi / binHz));
            let s = 0;
            for (let k = k0; k < k1; k++) s += src[k] * src[k];
            return s;
        };
        const ratioDb = (nLo, nHi, dLo, dHi) => {
            const en = energy(nLo, nHi);
            const ed = energy(dLo, dHi);
            if (!(en > 0 && ed > 0)) return null;
            const v = 10 * Math.log10(en / ed);
            return isFinite(v) ? v : null;
        };

        const fMax = Math.min(8000, nyquist);
        const nUse = Math.max(2, Math.min(ltas.length, Math.floor(fMax / binHz)));
        let maxMag = 0;
        for (let i = 0; i < nUse; i++) if (ltas[i] > maxMag) maxMag = ltas[i];
        let summary64 = null;
        if (maxMag > 1e-9) {
            summary64 = new Array(64);
            for (let b = 0; b < 64; b++) {
                const f0 = (b / 64) * 8000;
                const f1 = ((b + 1) / 64) * 8000;
                if (f0 >= nyquist) {
                    summary64[b] = -60;
                    continue;
                }
                const k0 = Math.max(0, Math.floor(f0 / binHz));
                const k1 = Math.min(ltas.length - 1, Math.max(k0, Math.floor(Math.min(f1, nyquist) / binHz)));
                let sum = 0, cnt = 0;
                for (let k = k0; k <= k1; k++) { sum += ltas[k]; cnt++; }
                const avg = cnt > 0 ? sum / cnt : 0;
                const db = Math.max(-60, Math.min(0, 20 * Math.log10((avg + 1e-9) / maxMag)));
                summary64[b] = Math.round(db * 10) / 10;
            }
        }

        return {
            alphaRatioDb: ratioDb(1000, 5000, 50, 1000),
            singersBandDb: ratioDb(2000, 4000, 50, 2000),
            highBand4to8kDb: nyquist >= 4500 ? ratioDb(4000, 8000, 50, 4000) : null,
            summary64
        };
    }

    /**
     * HNR (声の成分と雑音の比、dB)。有声のフレームごとに、1周期ずらした波形との相関 r を求め、
     * 10 log10(r / (1 - r)) とする (Boersma 1993 と同じ考え方の、相互相関による方法)。全帯域の波形で測る。
     * YIN の信頼度は 2 kHz 以下の帯域だけで求めているため、HNR の代わりには使えない (6 dB ほど高く出る)。
     * @returns 全フレームの中央値 (dB)。測れないときは null
     */
    _offlineHnr(audioBuffer, pitchSeries) {
        const x = audioBuffer.getChannelData(0), sr = audioBuffer.sampleRate;
        const half = 256 / 12000; // ピッチのフレームの中心
        const voiced = (pitchSeries || []).filter(p => p.hz > 0 && p.confidence >= 0.5);
        if (voiced.length < 5) return null;
        const step = Math.max(1, Math.floor(voiced.length / 400)); // 多いときは間引く
        const out = [];
        for (let n = 0; n < voiced.length; n += step) {
            const T = sr / voiced[n].hz;
            const W = Math.round(2 * T); // 2周期ぶんの波形どうしをくらべる
            const spread = Math.max(3, Math.ceil(T * 0.03));
            const lagLo = Math.max(2, Math.floor(T) - spread), lagHi = Math.ceil(T) + spread;
            const start = Math.round((voiced[n].t + half) * sr - (W + T) / 2);
            if (start < 0 || start + W + lagHi + 1 >= x.length) continue;
            let mean = 0;
            for (let i = 0; i < W + lagHi; i++) mean += x[start + i];
            mean /= W + lagHi;
            let e0 = 0;
            for (let i = 0; i < W; i++) { const a = x[start + i] - mean; e0 += a * a; }
            if (!(e0 > 1e-9)) continue;
            const r = [];
            for (let lag = lagLo; lag <= lagHi; lag++) {
                let c = 0, e1 = 0;
                for (let i = 0; i < W; i++) {
                    const a = x[start + i] - mean, b = x[start + i + lag] - mean;
                    c += a * b;
                    e1 += b * b;
                }
                r.push(e1 > 0 ? c / Math.sqrt(e0 * e1) : 0);
            }
            let k = 0;
            for (let i = 1; i < r.length; i++) if (r[i] > r[k]) k = i;
            let peak = r[k];
            if (k > 0 && k < r.length - 1) { // 山の頂上を、前後の値から補って求める
                const d = r[k - 1] - 2 * r[k] + r[k + 1];
                if (d < 0) peak = r[k] - (r[k - 1] - r[k + 1]) * (r[k - 1] - r[k + 1]) / (8 * d);
            }
            peak = Math.max(0.001, Math.min(0.9999, peak));
            out.push(10 * Math.log10(peak / (1 - peak)));
        }
        if (out.length < 5) return null;
        out.sort((a, b) => a - b);
        return out[Math.floor(out.length / 2)];
    }

    /**
     * ピッチ時系列の詳細統計と、周期性の指標 (YIN 信頼度の平均、HNR)。
     */
    _computePitchDetail(pitchSeries, hnrDb = null) {
        const CONF_MIN = 0.5;
        const all = pitchSeries || [];
        const voiced = all.filter(p => p.hz > 0 && p.confidence >= CONF_MIN);
        const voicedRatio = all.length ? voiced.length / all.length : 0;
        if (voiced.length < 5) return { ready: false, voicedRatio, count: voiced.length };

        const hz = voiced.map(p => p.hz).sort((a, b) => a - b);
        const pct = (q) => hz[Math.floor(q * (hz.length - 1))];
        const p05 = pct(0.05), p10 = pct(0.10), p50 = pct(0.50), p90 = pct(0.90), p95 = pct(0.95);
        const meanHz = hz.reduce((s, x) => s + x, 0) / hz.length;
        const sdHz = Math.sqrt(hz.reduce((s, x) => s + (x - meanHz) * (x - meanHz), 0) / hz.length);
        const semis = hz.map(x => 12 * Math.log2(x / p50));
        const semiMean = semis.reduce((s, x) => s + x, 0) / semis.length;
        const sdSemitone = Math.sqrt(semis.reduce((s, x) => s + (x - semiMean) * (x - semiMean), 0) / semis.length);

        const confs = voiced.map(p => Math.max(0.001, Math.min(0.999, p.confidence)));
        const yinConfMean = confs.reduce((s, c) => s + c, 0) / confs.length;

        return {
            ready: true,
            voicedRatio,
            count: voiced.length,
            medianHz: p50,
            meanHz,
            sdHz,
            sdSemitone,
            minHz: hz[0],
            maxHz: hz[hz.length - 1],
            p05,
            p10,
            p90,
            p95,
            semitoneRange: 12 * Math.log2(p90 / p10),
            yinConfMean,
            hnrDb: typeof hnrDb === 'number' && isFinite(hnrDb) ? hnrDb : null
        };
    }

    /**
     * 発話区間内の音量分布 (平均・SD・p90-p10幅) と音節レベルの変調深さ (modDepthDb)。
     * modDepthDb は、各発話区間内で局所 ±250ms 移動平均からの残差 RMS (dB) として計算する。
     */
    _computeRmsStats(speech) {
        if (!speech || !speech.ready || !speech.env || !speech.segments || !speech.segments.length) {
            return { ready: false, rmsMeanDb: null, rmsSdDb: null, rmsRangeDb: null, modDepthDb: null };
        }
        const env = speech.env;
        const frSec = (speech.frameMs || 10) / 1000;
        const vals = [];
        const halfWin = Math.max(5, Math.round(0.25 / frSec)); // ±250ms
        let sqResid = 0, residCount = 0;

        for (const s of speech.segments) {
            const a = Math.max(0, Math.round(s.start / frSec));
            const b = Math.min(env.length - 1, Math.round(s.end / frSec));
            for (let i = a; i <= b; i++) vals.push(env[i]);
            if (b - a + 1 >= Math.max(10, Math.round(0.2 / frSec))) {
                for (let i = a; i <= b; i++) {
                    const w0 = Math.max(a, i - halfWin);
                    const w1 = Math.min(b, i + halfWin);
                    let sum = 0;
                    for (let j = w0; j <= w1; j++) sum += env[j];
                    const diff = env[i] - sum / (w1 - w0 + 1);
                    sqResid += diff * diff;
                    residCount++;
                }
            }
        }
        if (vals.length < 3) return { ready: false, rmsMeanDb: null, rmsSdDb: null, rmsRangeDb: null, modDepthDb: null };
        const meanDb = vals.reduce((s, x) => s + x, 0) / vals.length;
        const sdDb = Math.sqrt(vals.reduce((s, x) => s + (x - meanDb) * (x - meanDb), 0) / vals.length);
        const sorted = [...vals].sort((a, b) => a - b);
        const p10 = sorted[Math.floor(0.10 * (sorted.length - 1))];
        const p90 = sorted[Math.floor(0.90 * (sorted.length - 1))];
        return {
            ready: true,
            rmsMeanDb: meanDb,
            rmsSdDb: sdDb,
            rmsRangeDb: p90 - p10,
            modDepthDb: residCount >= 10 ? Math.sqrt(sqResid / residCount) : null
        };
    }
}

class SimpleFFT {
    constructor(size) {
        this.size = size;
        this.reverseTable = new Uint32Array(size);
        this._real = new Float32Array(size);
        this._imag = new Float32Array(size);

        let limit = 1;
        let bit = size >> 1;

        while (limit < size) {
            for (let i = 0; i < limit; i++) {
                this.reverseTable[i + limit] = this.reverseTable[i] + bit;
            }
            bit >>= 1;
            limit <<= 1;
        }
    }

    calculateSpectrum(inputReal) {
        const size = this.size;
        const real = this._real;
        const imag = this._imag;

        for (let i = 0; i < size; i++) {
            real[i] = inputReal[i];
            imag[i] = 0;
        }

        this.fft(real, imag);

        const output = new Float32Array(size / 2);
        for (let i = 0; i < size / 2; i++) {
            output[i] = Math.sqrt(real[i] * real[i] + imag[i] * imag[i]);
        }
        return output;
    }

    fft(rex, imx) {
        const n = this.size;
        const m = Math.log2(n);

        // Bit Reversal
        for (let i = 0; i < n; i++) {
            const j = this.reverseTable[i];
            if (i < j) {
                let tr = rex[i]; rex[i] = rex[j]; rex[j] = tr;
                let ti = imx[i]; imx[i] = imx[j]; imx[j] = ti;
            }
        }

        // Butterfly
        for (let l = 1; l <= m; l++) {
            const le = 1 << l;
            const le2 = le >> 1;
            const sr = Math.cos(Math.PI / le2);
            const si = -Math.sin(Math.PI / le2);

            let wr = 1.0;
            let wi = 0.0;

            for (let j = 1; j <= le2; j++) {
                for (let i = j - 1; i < n; i += le) {
                    const ip = i + le2;
                    const tr = rex[ip] * wr - imx[ip] * wi;
                    const ti = rex[ip] * wi + imx[ip] * wr;
                    rex[ip] = rex[i] - tr;
                    imx[ip] = imx[i] - ti;
                    rex[i] += tr;
                    imx[i] += ti;
                }
                const tr = wr;
                wr = tr * sr - wi * si;
                wi = tr * si + wi * sr;
            }
        }
    }
}
