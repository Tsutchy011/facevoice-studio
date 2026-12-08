/**
 * VoiceEnvelope.js (2026-12-08 から)
 * 練習中の「声の響き」のグラフ用: 声のスペクトル包絡 (倍音の山をなめらかにつないだ線)。
 *
 * 声 (有声音) のスペクトルは、声の高さ (F0) ごとに並ぶ倍音の線でできていて、その山の高さを結んだ形が
 * 声道の響き (フォルマント) を表す。ここでは、
 *   1. 約 11〜12 kHz へ間引く (FormantLPC.decimate。FIR ローパス付き。FormantLPC.js は変えない)
 *   2. 末尾 40 ms (声の低い人は 3 周期ぶん) に、プリエンファシス (50 Hz 以上を +6 dB/oct) とハン窓をかけて FFT
 *   3. F0 の整数倍のまわり (±F0/2) で、いちばん強いところを倍音の山とする (放物線で補間)
 *   4. 前後の山より 10 dB 以上低い山は使わない (F0 を半分にまちがえて、倍音の間の谷を拾ったとき用)
 *   5. 山を、行き過ぎのない 3 次補間 (Fritsch-Carlson) でなめらかにつなぐ
 *   6. 周波数の方向に、F0 の 0.4 倍 (50〜150 Hz) の幅 (σ) でぼかす (声のゆらぎや息の音による、倍音ごとの小さな凸凹を消す。
 *      倍音は F0 おきにしか並ばないので、それより細かい形は、もともと分からない。声の低い人ほど、細かい形まで残す)
 * という手順で求める。LPC は、声の高い人 (F0 が 200 Hz 以上) で倍音の位置に山を作りやすいが、この方法は
 * 倍音の山そのものを通るので、声の高さによらず、形が安定する。
 * プリエンファシス後の包絡なので、高い周波数のフォルマントも、低いものと同じくらいの山になって見える。
 * Exported as global object for non-module usage
 */
window.VoiceEnvelope = (function () {
    'use strict';

    // ---- FFT (基数 2、その場で計算) ----
    const twCache = new Map();
    function fft(re, im) {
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
        let tw = twCache.get(n);
        if (!tw) {
            tw = { c: new Float64Array(n / 2), s: new Float64Array(n / 2) };
            for (let k = 0; k < n / 2; k++) { tw.c[k] = Math.cos(-2 * Math.PI * k / n); tw.s[k] = Math.sin(-2 * Math.PI * k / n); }
            twCache.set(n, tw);
        }
        for (let len = 2; len <= n; len <<= 1) {
            const step = n / len, h = len >> 1;
            for (let i = 0; i < n; i += len) {
                for (let j = 0; j < h; j++) {
                    const wr = tw.c[j * step], wi = tw.s[j * step], a = i + j, b = a + h;
                    const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - tr; im[b] = im[a] - ti;
                    re[a] += tr; im[a] += ti;
                }
            }
        }
    }

    const hannCache = new Map();
    function hann(L) {
        if (hannCache.has(L)) return hannCache.get(L);
        const w = new Float64Array(L);
        for (let i = 0; i < L; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / L);
        hannCache.set(L, w);
        return w;
    }

    /** 点 (x 昇順) を通る、行き過ぎのない 3 次補間 (Fritsch-Carlson) で、xs の位置の値を求める */
    function monotoneCubic(px, py, xs) {
        const m = px.length;
        const out = new Float32Array(xs.length);
        if (m === 1) { out.fill(py[0]); return out; }
        const d = new Float64Array(m - 1), t = new Float64Array(m);
        for (let i = 0; i < m - 1; i++) d[i] = (py[i + 1] - py[i]) / Math.max(1e-9, px[i + 1] - px[i]);
        t[0] = d[0]; t[m - 1] = d[m - 2];
        for (let i = 1; i < m - 1; i++) t[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
        let i = 0;
        for (let k = 0; k < xs.length; k++) {
            const x = xs[k];
            while (i < m - 2 && px[i + 1] < x) i++;
            const h = px[i + 1] - px[i];
            if (!(h > 0)) { out[k] = py[i]; continue; }
            const u = Math.min(1, Math.max(0, (x - px[i]) / h)), u2 = u * u, u3 = u2 * u;
            out[k] = (2 * u3 - 3 * u2 + 1) * py[i] + (u3 - 2 * u2 + u) * h * t[i] + (-2 * u3 + 3 * u2) * py[i + 1] + (u3 - u2) * h * t[i + 1];
        }
        return out;
    }

    /**
     * 時間波形バッファ (AnalyserNode.getFloatTimeDomainData) の末尾から、スペクトル包絡を求める。
     * @param buf Float32Array
     * @param sampleRate
     * @param f0 いまの声の高さ (Hz)。声の高さが分からないとき (0 以下) は、包絡を求めない
     * @param opts.points (既定 128), opts.maxHz (既定 5000。間引いたあとのナイキスト周波数まで), opts.winMs (既定 40),
     *        opts.smoothHz (ぼかしの幅 σ。既定は F0 の 0.4 倍を 50〜150 Hz におさめた値)
     * @returns {hz: Float32Array, db: Float32Array, maxHz} | null   db の 0 の位置に意味はない (形だけを見る)
     */
    function fromBuffer(buf, sampleRate, f0, opts = {}) {
        const LPC = window.FormantLPC;
        if (!LPC || !buf || !(buf.length > 0) || !(sampleRate > 0) || !(f0 > 0)) return null;
        const n = Math.max(16, opts.points || 128);
        const factor = LPC.chooseFactor(sampleRate);
        const fs = sampleRate / factor;
        const maxHz = Math.min(opts.maxHz || 5000, fs / 2);
        if (!(f0 < maxHz / 2)) return null;
        const x = LPC.decimate(buf, factor, 31);
        // 窓の長さ: 40 ms。声の低い人は、倍音を分けて見られるよう 3 周期ぶん (バッファに入るだけ)
        const L = Math.min(x.length - 1, Math.max(Math.round(fs * (opts.winMs || 40) / 1000), Math.round(3 * fs / f0)));
        if (L < 64) return null;
        let N = 256;
        while (N < 2 * L) N <<= 1;
        const re = new Float64Array(N), im = new Float64Array(N);
        const s = x.length - L, w = hann(L), alpha = Math.exp(-2 * Math.PI * 50 / fs);
        let energy = 0;
        for (let i = 0; i < L; i++) {
            const v = (x[s + i] - alpha * x[s + i - 1]) * w[i];
            re[i] = v;
            energy += v * v;
        }
        if (!(energy > 1e-14)) return null;
        fft(re, im);
        const half = N / 2, binHz = fs / N;
        const mag = new Float64Array(half + 1);
        let mx = 0;
        for (let k = 0; k <= half; k++) { const m = re[k] * re[k] + im[k] * im[k]; mag[k] = m; if (m > mx) mx = m; }
        const floor = mx * 1e-10;   // -100 dB より下は、まとめて -100 dB
        for (let k = 0; k <= half; k++) mag[k] = 10 * Math.log10(mag[k] + floor);

        // 倍音の山
        const px = [], py = [];
        for (let h = 1; ; h++) {
            const fc = h * f0;
            if (fc > maxHz + f0) break;
            const lo = Math.max(1, Math.floor((fc - f0 / 2) / binHz)), hi = Math.min(half - 1, Math.ceil((fc + f0 / 2) / binHz));
            if (lo > hi) break;
            let bi = lo;
            for (let b = lo + 1; b <= hi; b++) if (mag[b] > mag[bi]) bi = b;
            const a = mag[bi - 1], b0 = mag[bi], c = mag[bi + 1], den = a - 2 * b0 + c;
            const dlt = den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0;
            px.push((bi + dlt) * binHz);
            py.push(b0 - 0.25 * (a - c) * dlt);
        }
        if (px.length < 2) return null;
        // 前後の山より 10 dB 以上低い山を外す (倍音の間の谷を拾ったとき)
        const kx = [px[0]], ky = [py[0]];
        for (let i = 1; i < px.length - 1; i++) {
            if (py[i] < (py[i - 1] + py[i + 1]) / 2 - 10) continue;
            kx.push(px[i]); ky.push(py[i]);
        }
        kx.push(px[px.length - 1]); ky.push(py[py.length - 1]);
        kx.unshift(0); ky.unshift(ky[0]);   // 0 Hz から最初の倍音までは、最初の倍音の高さ

        const hz = new Float32Array(n);
        for (let i = 0; i < n; i++) hz[i] = maxHz * i / (n - 1);
        const raw = monotoneCubic(kx, ky, hz);
        // 倍音ごとの小さな凸凹 (声のゆらぎや息の音) をならす: 周波数の方向に、ガウスでぼかす
        const smoothHz = opts.smoothHz || Math.max(50, Math.min(150, 0.4 * f0));
        const sig = smoothHz / (maxHz / (n - 1)), R = Math.ceil(3 * sig);
        const kern = new Float64Array(R + 1);
        for (let j = 0; j <= R; j++) kern[j] = Math.exp(-0.5 * (j / sig) * (j / sig));
        const db = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            let s = 0, ws = 0;
            for (let j = -R; j <= R; j++) {
                const k = i + j;
                if (k < 0 || k >= n) continue;
                const wj = kern[j < 0 ? -j : j];
                s += wj * raw[k]; ws += wj;
            }
            db[i] = s / ws;
        }
        return { hz, db, maxHz };
    }

    return { fromBuffer };
})();
