/**
 * FormantLPC.js
 * 線形予測分析 (LPC) によるフォルマント推定。
 *
 * FFT スペクトルの最大ピークを取る方法は、声の倍音の位置を拾ってしまい、
 * 声の高い話者ほど誤差が大きくなる。ここでは音声分析で標準的な
 *   1. 約 11〜12 kHz へのダウンサンプリング (FIR ローパス付き)
 *   2. プリエンファシス (50 Hz 以上を +6 dB/oct)
 *   3. ハミング窓 25 ms
 *   4. 自己相関法 + Levinson-Durbin で 12 次の LPC 係数
 *   5. 予測多項式の根からフォルマント周波数と帯域幅を求める
 * という手順で推定する。
 *
 * stabilize (2026-12-10 から): 同じ母音をのばしている区間で F1・F2 がゆれているときだけ、分析の上限周波数を下げた設定
 * (約 4.8 kHz・約 4 kHz。どちらも 10 次 = フォルマント 5 つぶん) も試し、F1・F2 がいちばん安定するものを選ぶ
 * (Escudero ら 2009 の、話者・母音ごとに上限を選ぶ考え方)。部屋の響きや雑音で F2 の山の帯域が広がり、
 * 帯域の広い根を外すきまりで F2 が外れて、F3 を F2 と取り違えるのを減らす (「お」「う」で起きやすい)。
 * Exported as global object for non-module usage
 */
window.FormantLPC = (function () {
    'use strict';

    // ---- FIR ローパス (Blackman 窓の windowed-sinc) ----
    const firCache = new Map();
    function designLowpass(taps, cutoffNorm) {
        const key = taps + ':' + cutoffNorm.toFixed(5);
        if (firCache.has(key)) return firCache.get(key);
        const h = new Float32Array(taps);
        const M = (taps - 1) / 2;
        let sum = 0;
        for (let i = 0; i < taps; i++) {
            const k = i - M;
            const sinc = k === 0 ? 2 * cutoffNorm : Math.sin(2 * Math.PI * cutoffNorm * k) / (Math.PI * k);
            const w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (taps - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (taps - 1));
            h[i] = sinc * w;
            sum += h[i];
        }
        for (let i = 0; i < taps; i++) h[i] /= sum;
        firCache.set(key, h);
        return h;
    }

    /** 元のサンプリング周波数から、約 11 kHz 以上を保つ整数の間引き率を選ぶ */
    function chooseFactor(sampleRate) {
        return Math.max(1, Math.floor(sampleRate / 10500));
    }

    /** FIR ローパスをかけて factor 分の 1 に間引く */
    function decimate(x, factor, taps = 63) {
        if (factor <= 1) return Float32Array.from(x);
        const h = designLowpass(taps, 0.45 / factor);
        const M = (taps - 1) >> 1;
        const n = Math.floor(x.length / factor);
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const c = i * factor;
            let s = 0;
            const j0 = c - M;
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

    // ---- LPC ----
    function levinson(r, p) {
        const a = new Float64Array(p + 1);
        const prev = new Float64Array(p + 1);
        a[0] = 1;
        let err = r[0];
        for (let i = 1; i <= p; i++) {
            let acc = r[i];
            for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
            const k = -acc / err;
            prev.set(a);
            for (let j = 1; j < i; j++) a[j] = prev[j] + k * prev[i - j];
            a[i] = k;
            err *= (1 - k * k);
            if (!(err > 0)) return null;
        }
        return a;
    }

    /** モニック多項式 z^p + a1 z^(p-1) + ... + ap の根 (Durand-Kerner 法) */
    function polyRoots(c, init) {
        const p = c.length - 1;
        const re = new Float64Array(p), im = new Float64Array(p);
        if (init && init.re.length === p) {
            re.set(init.re); im.set(init.im);
        } else {
            for (let k = 0; k < p; k++) {
                const ang = 2 * Math.PI * k / p + 0.4;
                re[k] = 0.9 * Math.cos(ang);
                im[k] = 0.9 * Math.sin(ang);
            }
        }
        let converged = false;
        for (let it = 0; it < 300; it++) {
            let md = 0;
            for (let k = 0; k < p; k++) {
                let pr = 1, pi = 0;
                for (let j = 1; j <= p; j++) {
                    const nr = pr * re[k] - pi * im[k] + c[j];
                    const ni = pr * im[k] + pi * re[k];
                    pr = nr; pi = ni;
                }
                let dr = 1, di = 0;
                for (let j = 0; j < p; j++) {
                    if (j === k) continue;
                    const xr = re[k] - re[j], xi = im[k] - im[j];
                    const nr = dr * xr - di * xi;
                    const ni = dr * xi + di * xr;
                    dr = nr; di = ni;
                }
                const den = dr * dr + di * di;
                if (den < 1e-300) { re[k] += 1e-6; im[k] += 1e-6; md = 1; continue; }
                const qr = (pr * dr + pi * di) / den;
                const qi = (pi * dr - pr * di) / den;
                re[k] -= qr; im[k] -= qi;
                const d = Math.abs(qr) + Math.abs(qi);
                if (d > md) md = d;
            }
            if (md < 1e-10) { converged = true; break; }
        }
        return { re, im, converged };
    }

    /**
     * 1フレーム (既にダウンサンプリング済み) から LPC 根を求め、フォルマント候補を返す。
     * @returns {cands: [{f, bw}], roots}
     */
    function analyzeFrame(frame, fs, order, prevRoots) {
        const W = frame.length;
        const r = new Float64Array(order + 1);
        for (let lag = 0; lag <= order; lag++) {
            let acc = 0;
            for (let i = lag; i < W; i++) acc += frame[i] * frame[i - lag];
            r[lag] = acc;
        }
        if (!(r[0] > 1e-12)) return null;
        r[0] *= 1 + 1e-9; // わずかな白色化で数値的に安定させる
        const a = levinson(r, order);
        if (!a) return null;
        let roots = polyRoots(a, prevRoots);
        if (!roots.converged && prevRoots) roots = polyRoots(a, null);
        const cands = [];
        for (let k = 0; k < order; k++) {
            if (roots.im[k] <= 0) continue;
            const mag = Math.hypot(roots.re[k], roots.im[k]);
            const f = Math.atan2(roots.im[k], roots.re[k]) * fs / (2 * Math.PI);
            const bw = -Math.log(mag) * fs / Math.PI;
            cands.push({ f, bw });
        }
        cands.sort((x, y) => x.f - y.f);
        return { cands, roots: roots.converged ? roots : null };
    }

    /** 候補から F1/F2/F3 を選ぶ (帯域が広すぎる根や極端に低い根は除外) */
    function pickFormants(cands, fs) {
        const ok = cands.filter(c => c.f > 150 && c.f < fs / 2 - 100 && c.bw > 0 && c.bw < 500);
        if (ok.length < 2) return null;
        return { F1: ok[0].f, F2: ok[1].f, F3: ok[2] ? ok[2].f : 0, B1: ok[0].bw, B2: ok[1].bw };
    }

    function hamming(W) {
        const w = new Float32Array(W);
        for (let i = 0; i < W; i++) w[i] = 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (W - 1));
        return w;
    }

    /**
     * 信号全体のフォルマント時系列を求める。
     * @param data Float32Array (モノラル)
     * @param sampleRate
     * @param opts.hopMs, opts.winMs, opts.order
     * @param opts.isVoiced (tSec) => boolean  有声フレームだけを分析する判定 (ピッチ検出結果など)
     * @param opts.gateDb  最大フレームから何 dB 以内を対象にするか (既定 35)
     * @param opts.factor  間引き率 (2026-12-10 から。省略時は chooseFactor。上限周波数 = sampleRate / factor / 2)
     * @returns [{t, F1, F2, F3, B1, B2, db}]  t はフレーム中心の秒
     */
    function track(data, sampleRate, opts = {}) {
        const factor = opts.factor >= 1 ? Math.round(opts.factor) : chooseFactor(sampleRate);
        const fs = sampleRate / factor;
        const order = opts.order || 12;
        const hopMs = opts.hopMs || 10, winMs = opts.winMs || 25;
        const gateDb = opts.gateDb || 35;
        const x = decimate(data, factor);
        const W = Math.round(fs * winMs / 1000), H = Math.max(1, Math.round(fs * hopMs / 1000));
        if (x.length < W + 2) return [];
        const win = hamming(W);
        const alpha = Math.exp(-2 * Math.PI * 50 / fs);

        // フレームごとの音量 (相対ゲート用)
        const nFrames = Math.floor((x.length - W) / H) + 1;
        const dbs = new Float32Array(nFrames);
        let maxDb = -Infinity;
        for (let f = 0; f < nFrames; f++) {
            const s = f * H;
            let e = 0;
            for (let i = 0; i < W; i++) e += x[s + i] * x[s + i];
            const db = 10 * Math.log10(e / W + 1e-20);
            dbs[f] = db;
            if (db > maxDb) maxDb = db;
        }

        const out = [];
        const frame = new Float64Array(W);
        let prevRoots = null;
        for (let f = 0; f < nFrames; f++) {
            const s = f * H;
            const tCenter = (s + W / 2) * factor / sampleRate;
            if (dbs[f] < maxDb - gateDb) { prevRoots = null; continue; }
            if (opts.isVoiced && !opts.isVoiced(tCenter)) { prevRoots = null; continue; }
            // プリエンファシス + 窓
            for (let i = 0; i < W; i++) {
                const cur = x[s + i];
                const prv = s + i > 0 ? x[s + i - 1] : 0;
                frame[i] = (cur - alpha * prv) * win[i];
            }
            const res = analyzeFrame(frame, fs, order, prevRoots);
            if (!res) { prevRoots = null; continue; }
            prevRoots = res.roots;
            const fm = pickFormants(res.cands, fs);
            if (fm) out.push({ t: tCenter, F1: fm.F1, F2: fm.F2, F3: fm.F3, B1: fm.B1, B2: fm.B2, db: dbs[f] - maxDb });
        }
        return out;
    }

    /**
     * リアルタイム用: 時間波形バッファ (AnalyserNode.getFloatTimeDomainData) の末尾 winMs を分析する。
     * @returns {F1, F2, F3} | null
     */
    function estimateBuffer(buf, sampleRate, opts = {}) {
        const factor = chooseFactor(sampleRate);
        const fs = sampleRate / factor;
        const order = opts.order || 12;
        const winMs = opts.winMs || 30;
        const x = decimate(buf, factor, 31);
        const W = Math.min(x.length - 1, Math.round(fs * winMs / 1000));
        if (W < 64) return null;
        const s = x.length - W;
        const win = hamming(W);
        const alpha = Math.exp(-2 * Math.PI * 50 / fs);
        const frame = new Float64Array(W);
        for (let i = 0; i < W; i++) frame[i] = (x[s + i] - alpha * x[s + i - 1]) * win[i];
        const res = analyzeFrame(frame, fs, order, null);
        if (!res) return null;
        return pickFormants(res.cands, fs);
    }

    // ---- 区間ごとに、分析の上限周波数を選び直す (2026-12-10 から) ----

    /** ふだんの分析の上限周波数 (Hz) */
    function ceilingOf(sampleRate, factor) {
        return sampleRate / (factor || chooseFactor(sampleRate)) / 2;
    }

    /**
     * F1・F2 のゆれ: log F1 と log F2 それぞれの「中央値からの差の絶対値」の中央値 (MAD) の和。
     * 0.10 は、F1・F2 がそれぞれ中央値から約 5 % ずつゆれている程度。5 フレーム未満は Infinity
     */
    function madLog(frames) {
        const pts = (frames || []).filter(p => p.F1 > 0 && p.F2 > 0);
        if (pts.length < 5) return Infinity;
        const med = (a) => { const q = Float64Array.from(a).sort(); return q[q.length >> 1]; };
        const l1 = pts.map(p => Math.log(p.F1)), l2 = pts.map(p => Math.log(p.F2));
        const m1 = med(l1), m2 = med(l2);
        return med(l1.map(v => Math.abs(v - m1))) + med(l2.map(v => Math.abs(v - m2)));
    }

    /** 上限周波数を下げた分析の候補: 約 4.8 kHz と約 4 kHz (間引いたあと約 9.6 kHz・約 8 kHz)。どちらも 10 次 */
    function lowerCeilings(sampleRate) {
        const base = chooseFactor(sampleRate);
        const out = [];
        for (const fsTarget of [9600, 8000]) {
            const factor = Math.max(1, Math.round(sampleRate / fsTarget));
            if (factor <= base || out.some(o => o.factor === factor)) continue;
            out.push({ factor, order: 10, ceilingHz: ceilingOf(sampleRate, factor) });
        }
        return out;
    }

    /**
     * 1つの母音をのばしている区間で、F1・F2 がゆれているとき (madLog > threshold) だけ、上限周波数を下げた分析も試し、
     * ゆれがいちばん小さいものを選ぶ。選び直すのは、ゆれがはっきり小さくなったとき (ふだんの分析の minRatio 倍以下、
     * かつ 0.005 以上小さい) だけ。ゆれが小さいときは、ふだんの分析をそのまま返す。
     * (minRatio 0.8: 44.1 kHz の高い声の「あ」で、ゆれが少し減っただけの分析に切りかえて F2 がずれたのを防ぐ)
     * @param seg   その区間の波形 (Float32Array)
     * @param sampleRate
     * @param base  その区間の、ふだんの分析 (track) の結果
     * @param opts.isVoiced (tSec: 区間の先頭からの秒) => boolean
     * @param opts.threshold  ゆれの境目 (既定 0.10)
     * @param opts.minRatio   選び直すのに必要な、ゆれの比 (既定 0.8)
     * @returns {frames, switched, ceilingHz, mad0, mad}  frames の t は区間の先頭からの秒
     */
    function stabilize(seg, sampleRate, base, opts = {}) {
        const th = opts.threshold != null ? opts.threshold : 0.10;
        const minRatio = opts.minRatio != null ? opts.minRatio : 0.8;
        const mad0 = madLog(base);
        const res = { frames: base || [], switched: false, ceilingHz: ceilingOf(sampleRate), mad0, mad: mad0 };
        if (!(mad0 > th) || !seg || !seg.length) return res;
        let best = null, bm = mad0;
        for (const alt of lowerCeilings(sampleRate)) {
            const fr = track(seg, sampleRate, { factor: alt.factor, order: alt.order, isVoiced: opts.isVoiced, gateDb: opts.gateDb });
            const m = madLog(fr);
            if (m < bm - 0.005 && m <= minRatio * mad0) { bm = m; best = { fr, alt }; }
        }
        if (best) {
            res.frames = best.fr;
            res.switched = true;
            res.ceilingHz = best.alt.ceilingHz;
            res.mad = bm;
        }
        return res;
    }

    return { track, estimateBuffer, decimate, chooseFactor, levinson, polyRoots, ceilingOf, madLog, lowerCeilings, stabilize };
})();
